using System.Text;
using System.Text.Json;
using Anthropic.Exceptions;
using Anthropic.Models.Beta.Messages;
using BackdropAds.Api.Domain;

namespace BackdropAds.Api.Services;

/// <summary>
/// AI's answer in the chat under one image: an edit to run (a precise instruction for the image-edit model), or — only
/// when the request is really open — a short question with answers to tap (then Edit is null).
/// </summary>
public sealed record ImageChatAnswer(string Reply, string? Edit, List<string>? Options, bool ByAi, string? Model = null, decimal CostUsd = 0);

/// <summary>
/// The chat under a single image ("make her smile", "swap the mug for a glass"): Claude looks at the image as it is now and
/// the chat so far, and turns the user's words into one precise edit — or asks first when a wrong guess would clearly miss.
/// Without Claude the user's words are used as the edit, as written.
/// </summary>
public class ImageChat(ClaudeText claude, IConfiguration configuration, ILogger<ImageChat> logger)
{
    private const string FallbackBeta = "server-side-fallback-2026-07-01";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>Same threshold as the flow chat: asking pays off only when a wrong guess wastes at least this much (USD).</summary>
    private decimal AskAboveUsd => configuration.GetValue("AI:Flows:AskAboveUsd", 0.10m);

    private const string Instructions =
        "You help the user edit one ad image in a chat. You see the image as it is now. The user says what to change, in their own words.\n\n" +
        "Rules:\n" +
        "- edit: one precise instruction for an image-editing model, in English. Change only what the user asks; everything else " +
        "stays exactly as it is (composition, product, people, background, light, colours, any text already there). Name what to " +
        "change concretely, using what you see (\"Replace the woman on the right with a man in his 30s in a grey sweater\", not " +
        "\"change the person\").\n" +
        "- The chat so far is context: \"bigger\", \"the other one\", \"go back to blue\" refer to what was said before.\n" +
        "- Text: add no text, words, headlines or prices to the image unless the user asks for them. Text already in the image " +
        "stays unless they ask to change it. When they ask for text, put the exact words in the edit, quoted.\n" +
        "- Never invent prices, discounts, numbers or claims.\n" +
        "- reply: one short sentence saying what you are changing, in the user's language.\n" +
        "- Asking: one edit is cheap (its cost and the ask threshold are given below), so almost always just do it with the most " +
        "likely reading and say in the reply which reading you took. Ask only when you can't tell what to change at all, or the " +
        "request clearly means different things the user would care about — for example \"change the person\" when there are " +
        "several people (which one?), or \"replace it\" with nothing named. Never ask about small details (exact shades, wording). " +
        "If your previous message was a question, don't ask again: act. \"You decide\", \"any\", \"whatever\" mean: decide and do it.\n" +
        "- When you ask: no edit; one short question in reply, and 2 to 4 short answers the user can tap in \"options\".\n\n" +
        "Answer with JSON only, no other text: {\"reply\": string, \"edit\"?: string, \"options\"?: [string]}";

    private sealed record Answer(string? Reply, string? Edit, List<string>? Options);

    /// <param name="image">The image as it is now (null when it can't be read — Claude then works from the words).</param>
    /// <param name="about">A line about the ad (product, headline), for context.</param>
    /// <param name="history">The chat so far under this image (oldest first).</param>
    /// <param name="editCost">What one edit costs (estimated USD at list prices).</param>
    public async Task<ImageChatAnswer> DecideAsync(string message, (byte[] Bytes, string MimeType)? image, string? about,
        IReadOnlyList<ImageChatTurn> history, string? model, decimal editCost, CancellationToken ct)
    {
        if (!claude.Live) return AsWritten(message);
        var spent = 0m;
        foreach (var m in new[] { model ?? claude.Model, claude.Model }.Distinct())
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                var (answer, cost) = await AskAsync(message, image, about, history, m, editCost, ct);
                spent += cost;
                if (answer is not null) return answer with { CostUsd = spent };
            }
            catch (Exception ex) when (ex is AnthropicException or HttpRequestException
                                       || (ex is TaskCanceledException && !ct.IsCancellationRequested))
            {
                logger.LogWarning(ex, "Image chat ({Model}) failed.", m);
                claude.Refused(m, ex);
            }
        }
        return AsWritten(message) with { CostUsd = spent };
    }

    private async Task<(ImageChatAnswer? Answer, decimal Cost)> AskAsync(string message, (byte[] Bytes, string MimeType)? image,
        string? about, IReadOnlyList<ImageChatTurn> history, string model, decimal editCost, CancellationToken ct)
    {
        var text = new StringBuilder();
        if (!string.IsNullOrWhiteSpace(about)) text.AppendLine($"THE AD: {about.Trim()}");
        if (image is null) text.AppendLine("(The image could not be shown; work from the words.)");
        var recent = history.TakeLast(12).ToList();
        if (recent.Count > 0)
        {
            text.AppendLine().AppendLine("THE CHAT SO FAR");
            foreach (var t in recent) text.AppendLine($"{(t.Role == "user" ? "User" : "You")}: {t.Text}");
        }
        text.AppendLine().AppendLine(FormattableString.Invariant($"COST: one edit costs about ${editCost:0.00}. Ask threshold: ${AskAboveUsd:0.00}."));
        if (history.LastOrDefault() is { Role: "assistant", Options.Count: > 0 })
            text.AppendLine("Your previous message was a question: act now, don't ask again.");
        text.AppendLine().AppendLine("WHAT THE USER WANTS NOW").AppendLine(message.Trim());

        var content = new List<BetaContentBlockParam>();
        if (image is { } img)
        {
            content.Add(new BetaTextBlockParam { Text = "The image now:" });
            content.Add(new BetaImageBlockParam { Source = new BetaBase64ImageSource { Data = Convert.ToBase64String(img.Bytes), MediaType = img.MimeType } });
        }
        content.Add(new BetaTextBlockParam { Text = text.ToString() });

        var response = await claude.Client.Beta.Messages.Create(new MessageCreateParams
        {
            Model = model,
            MaxTokens = 4000,
            System = Instructions,
            OutputConfig = new BetaOutputConfig { Effort = Effort.Low },
            // If Claude's safety checks decline the request, the API retries it on its default fallback model.
            Betas = [FallbackBeta],
            Fallbacks = new Default(),
            Messages = [new BetaUserMessageParam { Content = content }],
        }, ct);
        claude.Spent(model, response.Usage.InputTokens, response.Usage.OutputTokens);
        var cost = ClaudeText.Cost(model, response.Usage.InputTokens, response.Usage.OutputTokens);
        if (response.StopReason == BetaStopReason.Refusal) return (null, cost);

        var raw = string.Concat(response.Content.Select(b => b.TryPickText(out var t) ? t.Text : null));
        var (start, end) = (raw.IndexOf('{'), raw.LastIndexOf('}'));
        if (start < 0 || end <= start) return (null, cost);
        Answer? parsed;
        try { parsed = JsonSerializer.Deserialize<Answer>(raw[start..(end + 1)], Json); }
        catch (JsonException) { return (null, cost); }
        if (parsed is null) return (null, cost);

        var edit = string.IsNullOrWhiteSpace(parsed.Edit) ? null : TextLimits.Cut(parsed.Edit.Trim(), 800);
        var options = edit is null
            ? (parsed.Options ?? []).Select(o => TextLimits.Cut(o, 60)).Where(o => !string.IsNullOrWhiteSpace(o)).Select(o => o!).Distinct().Take(4).ToList()
            : [];
        // Neither an edit nor a question to answer: not a usable answer.
        if (edit is null && string.IsNullOrWhiteSpace(parsed.Reply)) return (null, cost);
        var reply = TextLimits.Cut(parsed.Reply, 600) ?? "Editing it now.";
        return (new ImageChatAnswer(reply, edit, options.Count > 0 ? options : null, true, model, cost), cost);
    }

    /// <summary>The most turns kept per generation or ad (oldest go first).</summary>
    public const int MaxTurns = 80;

    /// <summary>The thread a concept belongs to: its first version's id.</summary>
    public static string RootOf(Generation generation, Concept concept)
    {
        var cur = concept;
        var seen = new HashSet<string>();
        while (cur.ParentConceptId is { } parent && seen.Add(cur.Id) && generation.Concepts.FirstOrDefault(c => c.Id == parent) is { } up)
            cur = up;
        return cur.Id;
    }

    public static void Say(List<ImageChatTurn> chat, string? thread, string role, string text, int? version = null, List<string>? options = null)
    {
        chat.Add(new ImageChatTurn
        {
            Id = Ids.New("msg"), ThreadId = thread, Role = role, Text = TextLimits.Cut(text, 800) ?? "",
            Options = options, Version = version, CreatedAt = DateTimeOffset.UtcNow,
        });
        if (chat.Count > MaxTurns) chat.RemoveRange(0, chat.Count - MaxTurns);
    }

    /// <summary>The image for Claude to look at (our own uploads only, small enough, a type it reads).</summary>
    public async Task<(byte[] Bytes, string MimeType)?> ReadAsync(MediaStore media, string? url, CancellationToken ct) =>
        claude.Live && !string.IsNullOrWhiteSpace(url) && await media.TryReadOwnAsync(url, ct) is { } file && file.Bytes.Length <= 3_500_000
        && file.MimeType is "image/jpeg" or "image/png" or "image/webp" or "image/gif"
            ? file
            : null;

    private static ImageChatAnswer AsWritten(string message) =>
        new("AI chat is unavailable right now, so your words go to the image model as written.", message.Trim(), null, false);

    /// <summary>
    /// The edit the image model gets: AI's instruction, plus "add no new text" unless the user asked for words on the image.
    /// </summary>
    public static string EditFor(string edit, string message) =>
        AdText.WantsText(message) || AdText.WantsText(edit)
            ? edit
            : $"{edit.Trim().TrimEnd('.')}. Add no new text to the image";
}
