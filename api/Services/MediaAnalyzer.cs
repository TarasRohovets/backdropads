using System.Text;
using System.Text.Json;
using Anthropic.Exceptions;
using Anthropic.Models.Beta.Messages;
using BackdropAds.Api.Domain;

namespace BackdropAds.Api.Services;

/// <summary>What Claude wrote about one picture or clip (null fields = it didn't answer usefully).</summary>
public sealed record AnalysisResult(string Title, string Summary, List<AnalysisSection> Sections, string Prompt, string Model);

/// <summary>
/// "Analyze image / video": Claude Opus looks at a picture (or frames sampled from a clip, in order) and says what is
/// happening there: subjects, setting, light, style, camera, text, mood, and for a clip what happens over time. It also
/// writes a prompt that recreates the look for an ad, so the analysis can be reused in Create and Flows.
/// Claude reads images only; the browser samples a clip's frames, so no video ever goes to Claude.
/// </summary>
public class MediaAnalyzer(ClaudeText claude, ILogger<MediaAnalyzer> logger)
{
    public const int MaxFrames = 8;
    public const int MaxFrameBytes = 1_500_000;
    private const string FallbackBeta = "server-side-fallback-2026-07-01";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>Estimated Claude Opus cost of one analysis (USD at list prices), shown before you run it.</summary>
    public static decimal EstimatedCostUsd(string kind) => kind == "video" ? 0.09m : 0.06m;

    /// <summary>Opus first (what the feature promises); the app's standard model if Opus can't answer.</summary>
    public static string PreferredModel => AiPlans.Opus.Id;

    private const string Instructions =
        "You analyze images and videos for people who make ads. You are shown one image, or frames taken from a video in " +
        "order (with their times). Describe what is actually there and what happens; never guess at things you can't see.\n\n" +
        "Write:\n" +
        "- title: 3 to 7 words naming what it shows.\n" +
        "- summary: 2 or 3 sentences: what is happening, and what the picture or clip is doing (selling, showing, telling).\n" +
        "- sections: short paragraphs, each {\"heading\", \"text\"}, in this order, leaving out any that don't apply:\n" +
        "  \"What's in it\" (people, products, objects, what they do), \"Setting\" (place, background, time of day),\n" +
        "  \"Light and colour\", \"Style and camera\" (photo or illustration, framing, angle, lens feel, movement for video),\n" +
        "  \"Text on it\" (quote any words exactly), \"Mood\", and for a video \"What happens\" (a short timeline using the " +
        "frame times). Plain, specific words; no marketing language.\n" +
        "- prompt: one prompt for an AI image model (for a video: an AI video model) that recreates this look for an ad, in " +
        "English, 60 to 140 words: scene, subject placement, light, colours, style, camera (for video: the movement and what " +
        "happens). Where a product is shown, write \"the product\" so it works for any product. Add no text, logos or brand " +
        "names unless the user asked for them.\n" +
        "Write title, summary and sections in the language of the user's focus note if there is one, otherwise in English.\n\n" +
        "Answer with JSON only, no other text: {\"title\": string, \"summary\": string, \"sections\": [{\"heading\": string, " +
        "\"text\": string}], \"prompt\": string}";

    private sealed record Answer(string? Title, string? Summary, List<AnalysisSection>? Sections, string? Prompt);

    /// <param name="frames">One image, or a clip's frames in order with their times (seconds).</param>
    public async Task<AnalysisResult?> AnalyzeAsync(string kind, IReadOnlyList<(byte[] Bytes, string MimeType, double? At)> frames,
        double? durationSeconds, string? focus, CancellationToken ct)
    {
        if (!claude.Live || frames.Count == 0) return null;
        foreach (var model in new[] { PreferredModel, claude.Model }.Distinct())
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                if (await AskAsync(kind, frames, durationSeconds, focus, model, ct) is { } result) return result;
            }
            catch (Exception ex) when (ex is AnthropicException or HttpRequestException
                                       || (ex is TaskCanceledException && !ct.IsCancellationRequested))
            {
                logger.LogWarning(ex, "Media analysis ({Model}) failed.", model);
                claude.Refused(model, ex);
            }
        }
        return null;
    }

    private async Task<AnalysisResult?> AskAsync(string kind, IReadOnlyList<(byte[] Bytes, string MimeType, double? At)> frames,
        double? durationSeconds, string? focus, string model, CancellationToken ct)
    {
        var content = new List<BetaContentBlockParam>();
        var video = kind == "video";
        content.Add(new BetaTextBlockParam
        {
            Text = video
                ? $"A video{(durationSeconds is { } d ? $" of {d:0.#} seconds" : "")}, shown as {frames.Count} frames in order:"
                : "The image:",
        });
        foreach (var f in frames)
        {
            if (video && f.At is { } at) content.Add(new BetaTextBlockParam { Text = $"Frame at {at:0.#} s:" });
            content.Add(new BetaImageBlockParam { Source = new BetaBase64ImageSource { Data = Convert.ToBase64String(f.Bytes), MediaType = f.MimeType } });
        }
        var text = new StringBuilder();
        text.AppendLine(video ? "Analyze this video." : "Analyze this image.");
        if (!string.IsNullOrWhiteSpace(focus)) text.AppendLine().AppendLine("THE USER'S FOCUS NOTE").AppendLine(focus.Trim());
        content.Add(new BetaTextBlockParam { Text = text.ToString() });

        var response = await claude.Client.Beta.Messages.Create(new MessageCreateParams
        {
            Model = model,
            MaxTokens = 6000,
            System = Instructions,
            OutputConfig = new BetaOutputConfig { Effort = Effort.Medium },
            // If Claude's safety checks decline the request, the API retries it on its default fallback model.
            Betas = [FallbackBeta],
            Fallbacks = new Default(),
            Messages = [new BetaUserMessageParam { Content = content }],
        }, ct);
        claude.Spent(model, response.Usage.InputTokens, response.Usage.OutputTokens);
        if (response.StopReason == BetaStopReason.Refusal) return null;

        var raw = string.Concat(response.Content.Select(b => b.TryPickText(out var t) ? t.Text : null));
        var (start, end) = (raw.IndexOf('{'), raw.LastIndexOf('}'));
        if (start < 0 || end <= start) return null;
        Answer? parsed;
        try { parsed = JsonSerializer.Deserialize<Answer>(raw[start..(end + 1)], Json); }
        catch (JsonException) { return null; }
        if (parsed is null || string.IsNullOrWhiteSpace(parsed.Summary) || string.IsNullOrWhiteSpace(parsed.Prompt)) return null;

        var sections = (parsed.Sections ?? [])
            .Where(s => !string.IsNullOrWhiteSpace(s.Heading) && !string.IsNullOrWhiteSpace(s.Text))
            .Take(10)
            .Select(s => new AnalysisSection { Heading = TextLimits.Cut(s.Heading, 60)!, Text = TextLimits.Cut(s.Text, 1500)! })
            .ToList();
        return new AnalysisResult(
            TextLimits.Cut(parsed.Title, 80) is { Length: > 0 } t ? t : (video ? "Video analysis" : "Image analysis"),
            TextLimits.Cut(parsed.Summary, 1000)!,
            sections,
            TextLimits.Cut(parsed.Prompt, TextLimits.Prompt)!,
            model);
    }

    /// <summary>The image type of a frame, from its first bytes (null = not an image Claude reads).</summary>
    public static string? ImageType(byte[] b) =>
        b.Length > 3 && b[0] == 0xFF && b[1] == 0xD8 ? "image/jpeg"
        : b.Length > 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47 ? "image/png"
        : b.Length > 12 && b[0] == 0x52 && b[1] == 0x49 && b[2] == 0x46 && b[3] == 0x46 && b[8] == 0x57 && b[9] == 0x45 ? "image/webp"
        : null;
}
