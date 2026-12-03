using System.Text;
using System.Text.Json;
using Anthropic.Exceptions;
using Anthropic.Models.Beta.Messages;
using BackdropAds.Api.Domain;

namespace BackdropAds.Api.Services;

/// <summary>One card as AI returns it: an existing card (id) or a new one (no id), with only what changes.</summary>
/// <summary>From: the id of the card whose image this one starts from ("none" = stand alone again; null = leave as is).</summary>
public sealed record EditedCard(string? Id, string Title, string Prompt, string? Ratio, int? Count, string? Model, bool? Text = null, string? Edit = null, string? From = null);

/// <summary>AI's answer: a short reply and the full list of cards after the change.</summary>
/// <summary>Options: when AI asks instead of changing anything, the answers the user can tap.</summary>
public sealed record FlowEdit(string Reply, List<EditedCard> Cards, bool ByAi, string? Model = null, decimal CostUsd = 0, List<string>? Options = null);

/// <summary>
/// The chat inside a flow: "keep the 3 images, but now add x, y, z" → Claude rewrites the cards' prompts (and, when asked,
/// adds or removes images, or changes their size, count or model), in the context of this flow and its chat so far.
/// Without Claude the instruction is added to every card as a note, and the reply says so.
/// </summary>
public class FlowEditor(ClaudeText claude, IConfiguration configuration, ILogger<FlowEditor> logger)
{
    public const int MaxCards = 12;

    /// <summary>AI asks before guessing only when a wrong guess would waste at least this much, in USD (or touch several images).</summary>
    private decimal AskAboveUsd => configuration.GetValue("AI:Flows:AskAboveUsd", 0.10m);
    private const string FallbackBeta = "server-side-fallback-2026-07-01";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly string[] Ratios = ["4:5", "1:1", "9:16", "16:9", "2:3"];

    private static readonly string Instructions =
        "You edit an ad flow for the user. The flow is a set of cards; each output card makes images (or videos) from its prompt, " +
        "and prompt steps feed the cards after them. The user tells you what to change, in their own words.\n\n" +
        "Rules:\n" +
        "- You see the images: for cards already generated, their last result; for the others, the product photo they start from. " +
        "Use them to know what is in each picture (people, objects, background).\n" +
        "- Two ways to change an image card. EDIT (\"edit\"): one short instruction that changes the card's current image and keeps " +
        "everything else exactly — use it whenever the user wants to change something in the images they already have (a person, " +
        "an object, a colour, the background, \"in the generated images\"); name what to change concretely, using what you see. " +
        "When you edit a card, return its prompt unchanged. REWRITE (\"prompt\"): a new prompt when the user wants a different " +
        "picture or idea. Never both on one card. A card with a pending edit (not run yet): fold the new request into one edit.\n" +
        "- \"All\", \"every\", \"each\", \"both\", \"the 3 images\" mean every card: apply the change to each of them the same way.\n" +
        "- Change only what the user asks. Keep everything else in each card exactly as it is, word for word.\n" +
        "- When they ask for something in all images (\"add x, y, z\"), work it into every relevant prompt naturally, not as an appended list.\n" +
        "- Prompts stay concrete and visual, written for an image or video model, in English (quote words meant to appear in the ad in " +
        "the user's language). Cards have no text on the image unless their text is \"headline\" (the app adds it). Never invent prices, discounts, numbers or claims.\n" +
        $"- To add an image, add a card with id \"new1\", \"new2\"… To remove one, leave it out (only output cards can be removed; always keep prompt steps). At most {MaxCards} cards.\n" +
        "- A card can start from another image card's result: it waits for that card, then makes its picture from that image. " +
        "Use this when the user wants images made from one made earlier (\"make image 1, then use it for 2 and 3\", \"the same " +
        "person in other poses\", \"a close-up of the first one\"): set \"from\" to that card's id (or \"new1\"… for a card you " +
        "add now) and write the prompt as what to make from that image: what stays exactly and what changes. \"from\": \"none\" " +
        "makes a card stand alone again; leave \"from\" out to keep it as it is. Never from a video card, never in a circle.\n" +
        "- ratio (4:5, 1:1, 9:16, 16:9, 2:3), count (images per card, 1 to 4) and model (an id from the list) only when the user asks to change them.\n" +
        "- text: true when the user asks for text on the images (a headline, a title, a slogan, a price…; put the exact words in the prompt, quoted), " +
        "false when they want it gone; otherwise leave it out.\n" +
        "- reply: one or two short sentences saying what you changed, in the user's language.\n" +
        "- Asking: every run costs the user money at their AI providers, so a wrong guess costs them. Ask a question only when BOTH are true: " +
        "(1) the request leaves open a choice that clearly changes the result and that the user would care about — for example " +
        "\"change the person\" across several photos (the same new person in all of them, or a different one in each?), which " +
        "of several people or products, edit the current images or start again, what to replace something with when it isn't " +
        "said; and (2) guessing wrong would waste a real amount: the change touches more than one image, or one run costs at " +
        "least the ask threshold given below. Otherwise don't ask: do it with the most likely reading and say in the reply " +
        "which reading you took. Never ask about small details (exact colour shades, wording) or about things the user already " +
        "said. If your previous message was a question, don't ask again: act on the answer, or on the most likely reading. " +
        "\"You decide\", \"any\", \"whatever\" mean: decide and do it.\n" +
        "- When you ask: return no cards, put one short question in reply, and give 2 to 4 short answers the user can tap in " +
        "\"options\" (a few words each, e.g. \"The same person in all 3\", \"A different person in each\").\n\n" +
        "Answer with JSON only, no other text: " +
        "{\"reply\": string, \"options\"?: [string], \"cards\": [{\"id\": string | null, \"title\": string, \"prompt\": string, \"ratio\"?: string, \"count\"?: number, \"model\"?: string, \"text\"?: boolean, \"edit\"?: string, \"from\"?: string}]}";

    private sealed record Answer(string? Reply, List<AnswerCard>? Cards, List<string>? Options);
    private sealed record AnswerCard(string? Id, string? Title, string? Prompt, string? Ratio, int? Count, string? Model, bool? Text, string? Edit, string? From);

    /// <param name="images">What each card shows now (last result or product photo), for Claude to look at.</param>
    /// <param name="runCost">What one run of the flow costs now (estimated USD), so AI can weigh asking against guessing.</param>
    public async Task<FlowEdit> EditAsync(Flow flow, string instruction, string? model, CancellationToken ct,
        IReadOnlyList<(string NodeId, string Label, byte[] Bytes, string MimeType)>? images = null, decimal runCost = 0)
    {
        if (claude.Live)
        {
            var spent = 0m;
            foreach (var m in new[] { model ?? claude.Model, claude.Model }.Distinct())
            {
                ct.ThrowIfCancellationRequested();
                try
                {
                    var (edit, cost) = await AskAsync(flow, instruction, m, ct, images ?? [], runCost);
                    spent += cost;
                    if (edit is not null) return edit with { CostUsd = spent };
                }
                catch (Exception ex) when (ex is AnthropicException or HttpRequestException
                                           || (ex is TaskCanceledException && !ct.IsCancellationRequested))
                {
                    logger.LogWarning(ex, "Flow editor ({Model}) failed.", m);
                    claude.Refused(m, ex);
                }
            }
            return Note(flow, instruction) with { CostUsd = spent };
        }
        return Note(flow, instruction);
    }

    private async Task<(FlowEdit? Edit, decimal Cost)> AskAsync(Flow flow, string instruction, string model, CancellationToken ct,
        IReadOnlyList<(string NodeId, string Label, byte[] Bytes, string MimeType)> images, decimal runCost)
    {
        var text = new StringBuilder();
        text.AppendLine($"THE FLOW: \"{flow.Name}\"");
        foreach (var n in flow.Nodes)
        {
            var d = n.Data;
            text.AppendLine(n.Type == "output"
                ? $"- id {n.Id} · output card \"{d.Title}\" · {d.Mode} · {d.Ratio} · ×{d.Count ?? 1} · model {d.Model ?? "auto"} · text {(d.TextOnImage == true ? "headline" : "none")}" +
                  (flow.Edges.FirstOrDefault(e => e.Target == n.Id && flow.Nodes.Any(s => s.Id == e.Source && s.Type == "output")) is { } fromCard
                      ? $" · starts from card {fromCard.Source}'s image"
                      : flow.Edges.Any(e => e.Target == n.Id) ? " · fed by the steps before it" : "")
                : $"- id {n.Id} · prompt step \"{d.Title}\"");
            if (!string.IsNullOrWhiteSpace(d.Prompt)) text.AppendLine($"  prompt: {d.Prompt.Trim()}");
            if (n.Type == "output")
            {
                var done = flow.LastRun?.Steps.Any(s => s.NodeId == n.Id && s.Status == "done" && s.ResultUrls.Any(u => !string.IsNullOrWhiteSpace(u))) == true;
                text.AppendLine(done ? "  generated: yes (its last result is shown)" : "  generated: not yet");
                if (!string.IsNullOrWhiteSpace(d.EditInstruction)) text.AppendLine($"  pending edit: {d.EditInstruction.Trim()}");
            }
        }
        if (flow.Edges.Count > 0)
            text.AppendLine("Arrows: " + string.Join(", ", flow.Edges.Select(e => $"{e.Source} → {e.Target}")));
        var kinds = flow.Nodes.Where(n => n.Type == "output").Select(n => n.Data.Mode == "video" ? ModelKind.Video : ModelKind.Image).Distinct().ToList();
        if (kinds.Count == 0) kinds.Add(ModelKind.Image);
        text.AppendLine().AppendLine("MODELS (id: name): " + string.Join("; ",
            ModelCatalog.All.Where(m => kinds.Contains(m.Kind)).Select(m => $"{m.Id}: {m.Name}")));
        var history = flow.Chat.TakeLast(12).ToList();
        if (history.Count > 0)
        {
            text.AppendLine().AppendLine("THE CHAT SO FAR");
            foreach (var t in history) text.AppendLine($"{(t.Role == "user" ? "User" : "You")}: {t.Text}");
        }
        // What a wrong guess would cost: the ask threshold (AI:Flows:AskAboveUsd).
        var outputs = flow.Nodes.Count(n => n.Type == "output");
        text.AppendLine().AppendLine(FormattableString.Invariant($"COST: one run makes {outputs} card{(outputs == 1 ? "" : "s")} of images and costs about ${runCost:0.00}. ") +
                                     FormattableString.Invariant($"Ask threshold: ${AskAboveUsd:0.00}."));
        if (flow.Chat.LastOrDefault() is { Role: "assistant", Options.Count: > 0 })
            text.AppendLine("Your previous message was a question: act now, don't ask again.");
        text.AppendLine().AppendLine("WHAT THE USER WANTS NOW").AppendLine(instruction.Trim());

        var response = await claude.Client.Beta.Messages.Create(new MessageCreateParams
        {
            Model = model,
            MaxTokens = 12000,
            System = Instructions,
            OutputConfig = new BetaOutputConfig { Effort = Effort.Low },
            // If Claude's safety checks decline the request, the API retries it on its default fallback model.
            Betas = [FallbackBeta],
            Fallbacks = new Default(),
            Messages = [new BetaUserMessageParam { Content = Content(images, text.ToString()) }],
        }, ct);
        claude.Spent(model, response.Usage.InputTokens, response.Usage.OutputTokens);
        var cost = ClaudeText.Cost(model, response.Usage.InputTokens, response.Usage.OutputTokens);
        if (response.StopReason == BetaStopReason.Refusal) return (null, cost);

        var answer = string.Concat(response.Content.Select(b => b.TryPickText(out var t) ? t.Text : null));
        var (start, end) = (answer.IndexOf('{'), answer.LastIndexOf('}'));
        if (start < 0 || end <= start) return (null, cost);
        Answer? parsed;
        try { parsed = JsonSerializer.Deserialize<Answer>(answer[start..(end + 1)], Json); }
        catch (JsonException) { return (null, cost); }
        if (parsed?.Cards is null) return (null, cost);

        var cards = parsed.Cards
            .Where(c => !string.IsNullOrWhiteSpace(c.Prompt) || flow.Nodes.Any(n => n.Id == c.Id && n.Type == "prompt"))
            .Take(MaxCards)
            .Select(c => new EditedCard(
                string.IsNullOrWhiteSpace(c.Id) ? null : c.Id.Trim(),
                TextLimits.Cut(c.Title, 80) ?? "",
                TextLimits.Cut(c.Prompt, TextLimits.Prompt) ?? "",
                Ratios.Contains(c.Ratio) ? c.Ratio : null,
                c.Count is >= 1 and <= 4 ? c.Count : null,
                string.IsNullOrWhiteSpace(c.Model) ? null : c.Model.Trim(),
                c.Text,
                string.IsNullOrWhiteSpace(c.Edit) ? null : TextLimits.Cut(c.Edit, 800),
                string.IsNullOrWhiteSpace(c.From) ? null : c.From.Trim()))
            .ToList();
        var reply = TextLimits.Cut(parsed.Reply, 600) ?? "Done.";
        // A question comes with a few taps to answer it (only when nothing was changed).
        var options = cards.Count == 0
            ? (parsed.Options ?? []).Select(o => TextLimits.Cut(o, 60)).Where(o => !string.IsNullOrWhiteSpace(o)).Select(o => o!).Distinct().Take(4).ToList()
            : [];
        return (new FlowEdit(reply, cards, true, model, cost, options.Count > 0 ? options : null), cost);
    }

    private static List<BetaContentBlockParam> Content(IReadOnlyList<(string NodeId, string Label, byte[] Bytes, string MimeType)> images, string text)
    {
        var content = new List<BetaContentBlockParam>();
        foreach (var img in images)
        {
            content.Add(new BetaTextBlockParam { Text = img.Label + ":" });
            content.Add(new BetaImageBlockParam { Source = new BetaBase64ImageSource { Data = Convert.ToBase64String(img.Bytes), MediaType = img.MimeType } });
        }
        content.Add(new BetaTextBlockParam { Text = text });
        return content;
    }

    /// <summary>Without Claude: the instruction is added to every card's prompt, so the next run uses it.</summary>
    private static FlowEdit Note(Flow flow, string instruction)
    {
        var note = instruction.Trim().TrimEnd('.');
        // Generated cards edit their last result with the note as written; the others get it added to their prompt.
        var cards = flow.Nodes.Select(n =>
        {
            var generated = n.Type == "output" && flow.LastRun?.Steps.Any(s => s.NodeId == n.Id && s.Status == "done" && s.ResultUrls.Any(u => !string.IsNullOrWhiteSpace(u))) == true;
            return generated
                ? new EditedCard(n.Id, n.Data.Title, n.Data.Prompt ?? "", null, null, null, Edit: note)
                : new EditedCard(n.Id, n.Data.Title,
                    string.IsNullOrWhiteSpace(n.Data.Prompt) ? n.Data.Prompt ?? "" : $"{n.Data.Prompt.Trim()}\n\nAlso: {note}.", null, null, null);
        }).ToList();
        return new FlowEdit("AI editing is unavailable right now, so your note was applied to every card as written.", cards, false);
    }
}
