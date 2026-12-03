using System.Text;
using System.Text.Json;
using Anthropic.Exceptions;
using Anthropic.Models.Beta.Messages;
using BackdropAds.Api.Domain;

namespace BackdropAds.Api.Services;

public sealed record CopyBrief(CopyPlatform Platform, string? Tone, string? Language, string? Notes, bool Hashtags, int Variants, BrandKit? Brand);

public sealed record CopyResult(string? Seen, List<CopyVariant> Variants, string Model);

/// <summary>
/// "Ad copy": Claude Opus looks at an image (or frames of a clip) and writes the text that goes with it on one platform —
/// an Instagram caption, a Facebook ad's primary text and headline, a Shopify product page, Google Ads headlines — within
/// that platform's limits, with hashtags when asked. Separate from CopyLibrary, which writes the words of generated ads.
/// </summary>
public class CaptionWriter(ClaudeText claude, ILogger<CaptionWriter> logger)
{
    /// <summary>Estimated Claude Opus cost of one ad copy request (USD at list prices), shown before you run it.</summary>
    public static decimal EstimatedCostUsd(string kind) => kind == "video" ? 0.11m : 0.08m;

    private const string FallbackBeta = "server-side-fallback-2026-07-01";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private const string Instructions =
        "You write ad copy and social captions for the image or video the user shows you (a video comes as frames in order). " +
        "Look at it first: write about what is really there, and never invent prices, discounts, numbers, reviews, awards or " +
        "claims the user didn't give you. If the user gives facts (product name, offer, link), use them exactly.\n\n" +
        "You get the platform, its fields with character limits, and how many hashtags to write. Rules:\n" +
        "- Every field stays within its limit (count characters; the limit includes spaces and emoji).\n" +
        "- Each version takes a different angle (for example: the benefit, the feeling, the problem it solves), not the same " +
        "text reworded.\n" +
        "- Hashtags: specific and relevant to what is shown, a mix of broad and niche, no spaces, no banned or spammy tags; " +
        "start each with #. For Shopify they are product tags: plain words, no #. Write none when the count is 0.\n" +
        "- Use the requested tone and language. Emoji only where the platform's style uses them, and sparingly.\n" +
        "- seen: one short sentence saying what the picture or clip shows.\n\n" +
        "Answer with JSON only, no other text: {\"seen\": string, \"variants\": [{\"fields\": {\"<field key>\": string}, " +
        "\"hashtags\": [string]}]}";

    private sealed record Answer(string? Seen, List<CopyVariant>? Variants);

    public async Task<CopyResult?> WriteAsync(string kind, IReadOnlyList<(byte[] Bytes, string MimeType, double? At)> frames,
        CopyBrief brief, CancellationToken ct)
    {
        if (!claude.Live || frames.Count == 0) return null;
        foreach (var model in new[] { AiPlans.Opus.Id, claude.Model }.Distinct())
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                if (await AskAsync(kind, frames, brief, model, ct) is { } result) return result;
            }
            catch (Exception ex) when (ex is AnthropicException or HttpRequestException
                                       || (ex is TaskCanceledException && !ct.IsCancellationRequested))
            {
                logger.LogWarning(ex, "Ad copy ({Model}) failed.", model);
                claude.Refused(model, ex);
            }
        }
        return null;
    }

    private async Task<CopyResult?> AskAsync(string kind, IReadOnlyList<(byte[] Bytes, string MimeType, double? At)> frames,
        CopyBrief brief, string model, CancellationToken ct)
    {
        var p = brief.Platform;
        var content = new List<BetaContentBlockParam>
        {
            new BetaTextBlockParam { Text = kind == "video" ? $"A video, shown as {frames.Count} frames in order:" : "The image:" },
        };
        foreach (var f in frames)
        {
            if (kind == "video" && f.At is { } at) content.Add(new BetaTextBlockParam { Text = $"Frame at {at:0.#} s:" });
            content.Add(new BetaImageBlockParam { Source = new BetaBase64ImageSource { Data = Convert.ToBase64String(f.Bytes), MediaType = f.MimeType } });
        }

        var tags = brief.Hashtags ? p.MaxTags : 0;
        var text = new StringBuilder();
        text.AppendLine($"PLATFORM: {p.Name} — {p.Kind}. {p.Guidance}");
        text.AppendLine("FIELDS (key: label, limit):");
        foreach (var f in p.Fields)
            text.AppendLine($"- {f.Key}: {f.Label}, at most {f.Limit} characters{(f.Hint is null ? "" : $" ({f.Hint})")}");
        text.AppendLine(tags == 0 ? "HASHTAGS: none." : $"HASHTAGS: {Math.Max(1, p.MinTags)} to {tags} per version.");
        text.AppendLine($"VERSIONS: {brief.Variants}.");
        text.AppendLine($"TONE: {(string.IsNullOrWhiteSpace(brief.Tone) ? "natural for the platform" : brief.Tone)}.");
        text.AppendLine($"LANGUAGE: {(string.IsNullOrWhiteSpace(brief.Language) ? "English" : brief.Language)}.");
        if (brief.Brand is { } b && (b.BrandName.Length > 0 || !string.IsNullOrWhiteSpace(b.Context) || b.Tone.Length > 0))
        {
            text.AppendLine().AppendLine("THE BRAND");
            if (b.BrandName.Length > 0) text.AppendLine($"Name: {b.BrandName}");
            if (b.Tone.Length > 0) text.AppendLine($"Voice: {b.Tone}");
            if (b.DefaultCta.Length > 0) text.AppendLine($"Usual call to action: {b.DefaultCta}");
            if (!string.IsNullOrWhiteSpace(b.Context)) text.AppendLine(TextLimits.Cut(b.Context, 1500));
            if (!string.IsNullOrWhiteSpace(b.Guidelines)) text.AppendLine($"Guidelines: {TextLimits.Cut(b.Guidelines, 800)}");
        }
        if (!string.IsNullOrWhiteSpace(brief.Notes)) text.AppendLine().AppendLine("FROM THE USER (facts to use, wishes)").AppendLine(brief.Notes.Trim());
        content.Add(new BetaTextBlockParam { Text = text.ToString() });

        var response = await claude.Client.Beta.Messages.Create(new MessageCreateParams
        {
            Model = model,
            MaxTokens = 8000,
            System = Instructions,
            OutputConfig = new BetaOutputConfig { Effort = Effort.Medium },
            Betas = [FallbackBeta],
            Fallbacks = new Default(),
            Messages = [new BetaUserMessageParam { Content = content }],
        }, ct);
        claude.Spent(model, response.Usage.InputTokens, response.Usage.OutputTokens);
        if (response.StopReason == BetaStopReason.Refusal) return null;

        var raw = string.Concat(response.Content.Select(c => c.TryPickText(out var t) ? t.Text : null));
        var (start, end) = (raw.IndexOf('{'), raw.LastIndexOf('}'));
        if (start < 0 || end <= start) return null;
        Answer? parsed;
        try { parsed = JsonSerializer.Deserialize<Answer>(raw[start..(end + 1)], Json); }
        catch (JsonException) { return null; }

        // Keep only this platform's fields, each cut to its limit; hashtags cleaned and capped.
        var variants = (parsed?.Variants ?? []).Take(brief.Variants).Select(v =>
        {
            var fields = new Dictionary<string, string>();
            foreach (var f in p.Fields)
                if (v.Fields?.TryGetValue(f.Key, out var value) == true && TextLimits.Cut(value, f.Limit) is { Length: > 0 } cut)
                    fields[f.Key] = cut;
            var hashtags = tags == 0 ? [] : (v.Hashtags ?? [])
                .Select(h => new string((h ?? "").Trim().TrimStart('#').Where(ch => char.IsLetterOrDigit(ch) || ch == '_').ToArray()))
                .Where(h => h.Length is > 1 and <= 60)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .Take(tags)
                .Select(h => p.Id == "shopify" ? h : "#" + h)
                .ToList();
            return new CopyVariant { Fields = fields, Hashtags = hashtags };
        }).Where(v => v.Fields.Count > 0).ToList();
        if (variants.Count == 0) return null;
        return new CopyResult(TextLimits.Cut(parsed?.Seen, 300), variants, model);
    }
}
