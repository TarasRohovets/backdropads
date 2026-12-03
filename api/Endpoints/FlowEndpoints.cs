using BackdropAds.Api.Data;
using BackdropAds.Api.Domain;
using BackdropAds.Api.Services;

namespace BackdropAds.Api.Endpoints;

public static class FlowEndpoints
{
    private const int MaxNodes = 40;

    public static IEndpointRouteBuilder MapFlowEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/flows").WithTags("Flows");

        // The list leaves out each flow's chat and versions (the board loads them with the flow).
        group.MapGet("/", (AppStore store, IUserContext user) =>
            Results.Ok(store.ListFlows(user.WorkspaceId).Select(f => new { f.Id, f.Name, f.Nodes, f.Edges, f.CreatedAt, f.UpdatedAt, f.LastRun, f.LastBatch })));

        group.MapGet("/{id}", (string id, AppStore store, IUserContext user) =>
            store.GetFlow(id, user.WorkspaceId) is { } flow ? Results.Ok(flow) : Results.NotFound(new { error = $"Flow '{id}' not found." }));

        // Starter flows a new flow can begin from.
        group.MapGet("/templates", () => Results.Ok(FlowTemplates.All.Select(t => new
        {
            t.Id,
            t.Name,
            t.Description,
            t.Mode,
            t.Ratio,
            steps = t.Steps.Select(s => s.Title),
        })));

        // Import a flow file made by "Export". Everything is re-checked and gets fresh ids; photos never travel.
        group.MapPost("/import", (ImportFlowRequest request, AppStore store, IUserContext user) =>
        {
            var (imported, error) = FlowFiles.Read(request.Format, request.Name, request.Nodes, request.Edges);
            if (imported is null) return Results.BadRequest(new { error });

            var now = DateTimeOffset.UtcNow;
            var flow = store.AddFlow(new Flow
            {
                Id = Ids.New("flow"),
                UserId = user.UserId,
                WorkspaceId = user.WorkspaceId,
                Name = imported.Name,
                Nodes = imported.Nodes,
                Edges = imported.Edges,
                CreatedAt = now,
                UpdatedAt = now,
            });
            return Results.Created($"/api/flows/{flow.Id}", flow);
        });

        // "Create with AI": one message → a flow with one output card per image (or video), each with its own prompt.
        // Uses Claude with your Anthropic key (like Improve with AI); nothing is generated until the flow is run.
        group.MapPost("/compose", async (ComposeFlowRequest request, AppStore store, IUserContext userContext,
            AiTextGate gate, FlowComposer composer, MediaStore media, ClaudeText claude, CancellationToken ct) =>
        {
            var message = request.Message?.Trim() ?? "";
            if (message.Length < 5) return Results.BadRequest(new { error = "Tell us what you'd like to make — a sentence is enough." });
            if (message.Length > TextLimits.Idea) return Results.BadRequest(new { error = $"Keep it under {TextLimits.Idea:N0} characters." });
            var photos = (request.PhotoUrls ?? []).Prepend(request.PhotoUrl)
                .Where(u => !string.IsNullOrWhiteSpace(u)).Select(u => u!.Trim()).Distinct().ToList();
            if (photos.Count > FlowComposer.MaxImages) return Results.BadRequest(new { error = $"Pick up to {FlowComposer.MaxImages} photos." });
            if (photos.Any(u => !media.IsOwn(u))) return Results.BadRequest(new { error = "Pick photos from your upload library." });

            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();
            var (ticket, refusal) = await gate.OpenAsync(user, request.TextModel);
            if (refusal is not null) return refusal;

            ComposedFlow plan;
            try
            {
                var brand = store.FindBrandKit(userContext.WorkspaceId, "primary")?.BrandName;
                // Claude looks at the photos it writes edits for (only image types it reads, and not huge files).
                var seen = new List<(byte[] Bytes, string MimeType)>();
                if (claude.Live)
                    foreach (var url in photos)
                        if (await media.TryReadOwnAsync(url, ct) is { } file && file.Bytes.Length <= 3_500_000
                            && file.MimeType is "image/jpeg" or "image/png" or "image/webp" or "image/gif")
                            seen.Add(file);
                if (seen.Count != photos.Count) seen.Clear(); // numbering must match: all or none
                plan = await composer.ComposeAsync(message, photos.Count, seen, brand, ticket!.Model.Id, ct);
            }
            catch (OperationCanceledException)
            {
                await gate.CancelAsync(ticket!);
                throw;
            }
            var (used, limit) = await gate.CloseAsync(ticket, plan.ByAi, plan.Model, plan.CostUsd);

            var made = CardsFlow(user.Id, userContext.WorkspaceId, plan.Name, plan.Mode, plan.Ratio,
                plan.Items.Select(i => (i.Title, i.Prompt, (string?)null, i.Photo is { } p && photos.Count > 0 ? photos[Math.Clamp(p, 1, photos.Count) - 1] : null, i.From)),
                textOnImage: AdText.FromPrompt(message));
            var noun = plan.Mode == "video" ? (plan.Items.Count == 1 ? "video" : "videos") : plan.Items.Count == 1 ? "image" : "images";
            // "2 and 3 start from image 1": say so, so the order of the run is clear.
            var chained = plan.Items.Select((i, n) => (i, n)).Where(x => x.i.From is not null)
                .GroupBy(x => x.i.From!.Value).Select(g => $"{string.Join(" and ", g.Select(x => $"“{x.i.Title}”"))} start{(g.Count() == 1 ? "s" : "")} from “{plan.Items[g.Key - 1].Title}” once it's made")
                .ToList();
            StartHistory(made, message, $"Planned {plan.Items.Count} {noun}: {string.Join(", ", plan.Items.Select(i => i.Title))}." +
                                        (chained.Count > 0 ? $" {string.Join("; ", chained)}." : ""), message);
            var flow = store.AddFlow(made);
            var price = FlowRunner.Plan(flow);
            return Results.Created($"/api/flows/{flow.Id}", new
            {
                flow,
                cost = price.EstimatedCostUsd,
                // Why it can't run as is (a step without a prompt, for example); null when it can.
                runError = price.Error,
                byAi = plan.ByAi,
                model = plan.ByAi && plan.Model is not null ? AiPlans.NameOf(plan.Model) : null,
                used,
                limit,
            });
        });

        // Saved prompts → a flow: a prompt group (or picked prompts) becomes one output card per prompt, ready to run.
        // No AI writing here; nothing is generated until the flow is run.
        group.MapPost("/from-prompts", (FlowFromPromptsRequest request, AppStore store, IUserContext userContext, MediaStore media) =>
        {
            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();
            var photo = string.IsNullOrWhiteSpace(request.PhotoUrl) ? null : request.PhotoUrl.Trim();
            if (photo is not null && !media.IsOwn(photo)) return Results.BadRequest(new { error = "Pick a photo from your upload library." });

            PromptGroup? promptGroup = null;
            List<SavedPrompt> prompts;
            if (!string.IsNullOrWhiteSpace(request.GroupId))
            {
                promptGroup = store.GetPromptGroup(request.GroupId, userContext.WorkspaceId);
                if (promptGroup is null) return Results.NotFound(new { error = "That prompt group doesn't exist any more." });
                prompts = store.ListGroupPrompts(promptGroup.Id, userContext.WorkspaceId);
            }
            else
            {
                var ids = (request.PromptIds ?? []).Distinct().ToList();
                var all = store.ListPrompts(userContext.WorkspaceId).ToDictionary(p => p.Id);
                prompts = [.. ids.Where(all.ContainsKey).Select(id => all[id])];
            }
            // Analyses (Analyze image) join as cards with their prompt, after the picked prompts.
            var analyses = (request.AnalysisIds ?? []).Distinct()
                .Select(aid => store.GetAnalysis(aid, userContext.WorkspaceId)).OfType<MediaAnalysis>().ToList();
            var cards = prompts.Select(p => (Title: p.Title, Text: p.Text, TargetModel: p.TargetModel, Kind: p.Kind))
                .Concat(analyses.Select(a => (Title: a.Title, Text: a.Prompt, TargetModel: (string?)null, Kind: a.Kind))).ToList();
            if (cards.Count == 0) return Results.BadRequest(new { error = "Pick at least one prompt." });
            if (cards.Count > FlowComposer.MaxImages)
                return Results.BadRequest(new { error = $"Send up to {FlowComposer.MaxImages} prompts at a time." });

            var mode = promptGroup?.Kind ?? (cards.All(c => c.Kind == "video") ? "video" : "image");
            var ratio = promptGroup?.Ratio ?? (mode == "video" ? "9:16" : "4:5");
            var made = CardsFlow(user.Id, userContext.WorkspaceId, promptGroup?.Name ?? cards[0].Title, mode, ratio,
                cards.Select(c => (c.Title, c.Text, c.TargetModel, photo, (int?)null)));
            var source = promptGroup is not null ? $"the prompt set “{promptGroup.Name}”"
                : analyses.Count > 0 && prompts.Count == 0 ? (analyses.Count == 1 ? "an image analysis" : "image analyses")
                : cards.Count == 1 ? "a saved prompt" : "saved prompts";
            StartHistory(made, promptGroup?.Message, $"Made from {source}: one card per prompt.", promptGroup?.Message ?? $"From {source}");
            var flow = store.AddFlow(made);
            foreach (var p in prompts) store.MarkPromptUsed(p.Id, userContext.WorkspaceId);
            foreach (var a in analyses) { a.UseCount++; store.SaveAnalysis(a); }
            var price = FlowRunner.Plan(flow);
            return Results.Created($"/api/flows/{flow.Id}", new { flow, cost = price.EstimatedCostUsd, runError = price.Error, byAi = false, model = (string?)null });
        });

        // The chat inside a flow: "now add x, y, z to the images" → AI edits the cards in the context of this flow.
        // Every change is a new version (v1 = how it started); the chat and versions are saved on the flow.
        group.MapPost("/{id}/chat", async (string id, FlowChatRequest request, AppStore store, IUserContext userContext,
            AiTextGate gate, FlowEditor editor, MediaStore media, ClaudeText claude, CancellationToken ct) =>
        {
            var message = request.Message?.Trim() ?? "";
            if (message.Length < 2) return Results.BadRequest(new { error = "Say what to change." });
            if (message.Length > TextLimits.Idea) return Results.BadRequest(new { error = $"Keep it under {TextLimits.Idea:N0} characters." });
            var flow = store.GetFlow(id, userContext.WorkspaceId);
            if (flow is null) return Results.NotFound(new { error = $"Flow '{id}' not found." });
            if (flow.LastRun?.Status == "running" || FlowRunner.IsRunning(flow.LastBatch))
                return Results.Conflict(new { error = "Wait for the run to finish, then change the flow." });
            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();

            var (ticket, refusal) = await gate.OpenAsync(user, request.TextModel);
            if (refusal is not null) return refusal;
            FlowEdit edit;
            try
            {
                // The history starts with how the flow is now; hand edits since the last version are kept as their own.
                if (flow.Versions.Count == 0) Snapshot(flow, "How it started");
                else if (Shape(flow.Nodes, flow.Edges) != Shape(flow.Versions[^1].Nodes, flow.Versions[^1].Edges)) Snapshot(flow, "Your edits");
                // Claude looks at what each card shows now: its last result, or the photo it starts from.
                var images = new List<(string NodeId, string Label, byte[] Bytes, string MimeType)>();
                if (claude.Live)
                    foreach (var n in flow.Nodes.Where(n => n.Type == "output").Take(6))
                    {
                        var last = flow.LastRun?.Steps.FirstOrDefault(s => s.NodeId == n.Id && s.Status == "done")?.ResultUrls.FirstOrDefault(u => !string.IsNullOrWhiteSpace(u));
                        var url = last ?? n.Data.Attachments?.FirstOrDefault(a => a.Kind == "image" && !string.IsNullOrWhiteSpace(a.Url))?.Url;
                        if (url is not null && await media.TryReadOwnAsync(url, ct) is { } file && file.Bytes.Length <= 3_500_000
                            && file.MimeType is "image/jpeg" or "image/png" or "image/webp" or "image/gif")
                            images.Add((n.Id, last is not null ? $"Card \"{n.Data.Title}\" (id {n.Id}) — its last result" : $"Card \"{n.Data.Title}\" (id {n.Id}) — the product photo it starts from (not generated yet)", file.Bytes, file.MimeType));
                    }
                var runCost = FlowRunner.Plan(flow) is { Error: null } p ? p.EstimatedCostUsd : 0;
                edit = await editor.EditAsync(flow, message, ticket!.Model.Id, ct, images, runCost);
            }
            catch (OperationCanceledException)
            {
                await gate.CancelAsync(ticket!);
                throw;
            }
            var (used, limit) = await gate.CloseAsync(ticket, edit.ByAi, edit.Model, edit.CostUsd);

            Say(flow, "user", message);
            var changed = Apply(flow, edit);
            if (AdText.WantsNoText(message))
                foreach (var n in flow.Nodes.Where(n => n.Type == "output" && n.Data.TextOnImage != false))
                {
                    n.Data.TextOnImage = false;
                    changed = true;
                }
            var version = changed ? Snapshot(flow, message) : null;
            Say(flow, "assistant", changed ? edit.Reply : edit.Cards.Count == 0 ? edit.Reply : $"{edit.Reply} (Nothing needed changing.)", version?.Version,
                changed ? null : edit.Options);
            flow.UpdatedAt = DateTimeOffset.UtcNow;

            var price = FlowRunner.Plan(flow);
            return Results.Ok(new
            {
                flow,
                reply = edit.Reply,
                changed,
                options = changed ? null : edit.Options,
                version = version?.Version,
                cost = price.EstimatedCostUsd,
                byAi = edit.ByAi,
                model = edit.ByAi && edit.Model is not null ? AiPlans.NameOf(edit.Model) : null,
                used,
                limit,
            });
        });

        // Go back to any version: the cards become that version again (saved as a new version, so nothing is lost).
        group.MapPost("/{id}/versions/{version:int}/restore", (string id, int version, AppStore store, IUserContext userContext) =>
        {
            var flow = store.GetFlow(id, userContext.WorkspaceId);
            if (flow is null) return Results.NotFound(new { error = $"Flow '{id}' not found." });
            if (flow.LastRun?.Status == "running" || FlowRunner.IsRunning(flow.LastBatch))
                return Results.Conflict(new { error = "Wait for the run to finish." });
            var target = flow.Versions.FirstOrDefault(v => v.Version == version);
            if (target is null) return Results.NotFound(new { error = $"Version {version} not found." });
            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();

            if (Shape(flow.Nodes, flow.Edges) != Shape(flow.Versions[^1].Nodes, flow.Versions[^1].Edges)) Snapshot(flow, "Your edits");
            flow.Nodes = Clone(target.Nodes);
            flow.Edges = Clone(target.Edges);
            var restored = Snapshot(flow, $"Restored v{version}");
            Say(flow, "assistant", $"Back to v{version}.", restored.Version);
            flow.UpdatedAt = DateTimeOffset.UtcNow;
            return Results.Ok(new { flow, cost = FlowRunner.Plan(flow).EstimatedCostUsd });
        });

        // New flows start blank (one prompt step connected to one output card) or from a starter flow.
        group.MapPost("/", (CreateFlowRequest request, AppStore store, IUserContext user) =>
        {
            var template = FlowTemplates.Blank;
            if (!string.IsNullOrWhiteSpace(request.TemplateId))
            {
                if (FlowTemplates.Find(request.TemplateId) is not { } found)
                    return Results.BadRequest(new { error = $"Unknown starter flow '{request.TemplateId}'." });
                template = found;
            }

            var now = DateTimeOffset.UtcNow;
            var (nodes, edges) = FlowTemplates.Build(template);
            var flow = store.AddFlow(new Flow
            {
                Id = Ids.New("flow"),
                UserId = user.UserId,
                WorkspaceId = user.WorkspaceId,
                Name = !string.IsNullOrWhiteSpace(request.Name) ? request.Name.Trim() : template == FlowTemplates.Blank ? "Untitled flow" : template.Name,
                Nodes = nodes,
                Edges = edges,
                CreatedAt = now,
                UpdatedAt = now,
            });
            return Results.Created($"/api/flows/{flow.Id}", flow);
        });

        // Autosave from the board: name, cards and arrows.
        group.MapPut("/{id}", (string id, UpdateFlowRequest request, AppStore store, IUserContext user) =>
        {
            var flow = store.GetFlow(id, user.WorkspaceId);
            if (flow is null) return Results.NotFound(new { error = $"Flow '{id}' not found." });

            if (request.Nodes is { Count: > MaxNodes })
                return Results.BadRequest(new { error = $"A flow can have up to {MaxNodes} cards." });

            if (!string.IsNullOrWhiteSpace(request.Name)) flow.Name = request.Name.Trim();
            if (request.Nodes is not null)
            {
                foreach (var n in request.Nodes)
                {
                    if (n.Type is not ("prompt" or "output"))
                        return Results.BadRequest(new { error = $"Unknown card type '{n.Type}'." });
                    n.Data.Kind = n.Type;
                }
                flow.Nodes = request.Nodes;
            }
            if (request.Edges is not null)
            {
                var ids = flow.Nodes.Select(n => n.Id).ToHashSet();
                var outputs = flow.Nodes.Where(n => n.Type == "output").Select(n => n.Id).ToHashSet();
                // Keep only arrows between existing cards; an output card only feeds other output cards (they start from its image).
                flow.Edges = request.Edges
                    .Where(e => ids.Contains(e.Source) && ids.Contains(e.Target) && e.Source != e.Target && (!outputs.Contains(e.Source) || outputs.Contains(e.Target)))
                    .GroupBy(e => (e.Source, e.Target)).Select(g => g.First())
                    .ToList();
            }
            flow.UpdatedAt = DateTimeOffset.UtcNow;
            return Results.Ok(flow);
        });

        // Copy: same cards and arrows under new ids, no results.
        group.MapPost("/{id}/duplicate", (string id, AppStore store, IUserContext user) =>
        {
            var source = store.GetFlow(id, user.WorkspaceId);
            if (source is null) return Results.NotFound(new { error = $"Flow '{id}' not found." });

            var idMap = source.Nodes.ToDictionary(n => n.Id, n => Ids.New(n.Type == "output" ? "out" : "step"));
            var now = DateTimeOffset.UtcNow;
            var copy = store.AddFlow(new Flow
            {
                Id = Ids.New("flow"),
                UserId = user.UserId,
                WorkspaceId = user.WorkspaceId,
                Name = $"{source.Name} (copy)",
                Nodes = source.Nodes.Select(n => new FlowNode
                {
                    Id = idMap[n.Id],
                    Type = n.Type,
                    Position = new FlowPosition { X = n.Position.X, Y = n.Position.Y },
                    Data = new FlowStepData
                    {
                        Kind = n.Data.Kind,
                        Title = n.Data.Title,
                        Prompt = n.Data.Prompt,
                        Attachments = n.Data.Attachments?.Select(a => new FlowAttachment { Id = Ids.New("att"), Name = a.Name, Kind = a.Kind, Size = a.Size, Url = a.Url }).ToList(),
                        UsePrevious = n.Data.UsePrevious,
                        Mode = n.Data.Mode,
                        Ratio = n.Data.Ratio,
                        Platform = n.Data.Platform,
                        Placement = n.Data.Placement,
                        Count = n.Data.Count,
                        Quality = n.Data.Quality,
                        BrandKitId = n.Data.BrandKitId,
                        Model = n.Data.Model,
                        DurationSeconds = n.Data.DurationSeconds,
                        TextOnImage = n.Data.TextOnImage,
                        EditSourceUrl = n.Data.EditSourceUrl,
                        EditInstruction = n.Data.EditInstruction,
                    },
                }).ToList(),
                Edges = source.Edges
                    .Where(e => idMap.ContainsKey(e.Source) && idMap.ContainsKey(e.Target))
                    .Select(e => new FlowEdge { Id = Ids.New("e"), Source = idMap[e.Source], Target = idMap[e.Target] })
                    .ToList(),
                CreatedAt = now,
                UpdatedAt = now,
            });
            return Results.Created($"/api/flows/{copy.Id}", copy);
        });

        group.MapDelete("/{id}", (string id, AppStore store, IUserContext user) =>
        {
            var flow = store.GetFlow(id, user.WorkspaceId);
            if (flow?.LastRun?.Status == "running")
                return Results.Conflict(new { error = "This flow is running — wait for it to finish." });
            return store.RemoveFlow(id, user.WorkspaceId) ? Results.NoContent() : Results.NotFound(new { error = $"Flow '{id}' not found." });
        });

        // Run: validate → one run at a time → rate limit → execute in background.
        group.MapPost("/{id}/run", (string id, HttpContext http, AppStore store, IUserContext userContext,
            RateLimitService limits, FlowRunner runner) =>
        {
            var flow = store.GetFlow(id, userContext.WorkspaceId);
            if (flow is null) return Results.NotFound(new { error = $"Flow '{id}' not found." });
            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();

            if (flow.LastRun?.Status == "running" || FlowRunner.IsRunning(flow.LastBatch))
                return Results.Conflict(new { error = "This flow is already running." });

            var plan = FlowRunner.Plan(flow);
            if (plan.Error is not null) return Results.BadRequest(new { error = plan.Error });

            if (!limits.TryAcquireImage(user.Id, out var retryAfter) || (plan.HasVideo && !limits.TryAcquireVideo(user.Id, out retryAfter)))
                return Guards.TooManyRequests(http, "You've hit the generation rate limit. Take a breather.", retryAfter);

            var run = runner.Start(flow, user, plan);
            return Results.Accepted($"/api/flows/{flow.Id}/runs/{run.Id}", run);
        });

        // Run on several photos: the same flow once per photo, queued one after another (max 10).
        group.MapPost("/{id}/run-batch", (string id, RunFlowBatchRequest request, HttpContext http, AppStore store,
            IUserContext userContext, RateLimitService limits, MediaStore media, FlowRunner runner) =>
        {
            var flow = store.GetFlow(id, userContext.WorkspaceId);
            if (flow is null) return Results.NotFound(new { error = $"Flow '{id}' not found." });
            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();

            var inputs = (request.InputUrls ?? []).Where(u => !string.IsNullOrWhiteSpace(u)).Select(u => u.Trim()).Distinct().ToList();
            if (inputs.Count == 0) return Results.BadRequest(new { error = "Pick at least one photo." });
            if (inputs.Count > FlowRunner.MaxBatchInputs)
                return Results.BadRequest(new { error = $"Pick up to {FlowRunner.MaxBatchInputs} photos at a time." });
            if (inputs.Any(u => !media.IsOwn(u)))
                return Results.BadRequest(new { error = "Pick photos from your upload library." });

            if (flow.LastRun?.Status == "running" || FlowRunner.IsRunning(flow.LastBatch))
                return Results.Conflict(new { error = "This flow is already running." });

            var plan = FlowRunner.Plan(flow);
            if (plan.Error is not null) return Results.BadRequest(new { error = plan.Error });
            if (FlowRunner.EntrySteps(flow).Count == 0)
                return Results.BadRequest(new { error = "Add a step first: each photo goes into the flow's first step." });

            if (!limits.TryAcquireImage(user.Id, out var retryAfter) || (plan.HasVideo && !limits.TryAcquireVideo(user.Id, out retryAfter)))
                return Guards.TooManyRequests(http, "You've hit the generation rate limit. Take a breather.", retryAfter);

            var batch = runner.StartBatch(flow, user, plan, inputs);
            return Results.Accepted($"/api/flows/{flow.Id}/batch", batch);
        });

        // Poll the batch (progress per photo).
        group.MapGet("/{id}/batch", (string id, AppStore store, IUserContext user) =>
        {
            var flow = store.GetFlow(id, user.WorkspaceId);
            if (flow is null) return Results.NotFound(new { error = $"Flow '{id}' not found." });
            return flow.LastBatch is null ? Results.NoContent() : Results.Ok(flow.LastBatch);
        });

        // Poll a run (the board polls this while it animates).
        group.MapGet("/{id}/runs/{runId}", (string id, string runId, AppStore store, IUserContext user) =>
        {
            var flow = store.GetFlow(id, user.WorkspaceId);
            return flow?.LastRun?.Id == runId
                ? Results.Ok(flow.LastRun)
                : Results.NotFound(new { error = "Run not found." });
        });

        return app;
    }

    // ---- versions & the flow chat ---------------------------------------------------------

    private const int MaxVersions = 30;
    private const int MaxChatTurns = 100;

    private static T Clone<T>(T value) => System.Text.Json.JsonSerializer.Deserialize<T>(System.Text.Json.JsonSerializer.Serialize(value))!;

    /// <summary>What a version is about: the cards' words and settings (not where they sit on the board).</summary>
    private static string Shape(IEnumerable<FlowNode> nodes, IEnumerable<FlowEdge> edges) =>
        System.Text.Json.JsonSerializer.Serialize(new
        {
            n = nodes.Select(n => new { n.Id, n.Type, n.Data.Title, n.Data.Prompt, n.Data.Mode, n.Data.Ratio, n.Data.Count, n.Data.Model, n.Data.Quality, n.Data.TextOnImage, n.Data.EditSourceUrl, n.Data.EditInstruction }),
            e = edges.Select(e => $"{e.Source}>{e.Target}").OrderBy(x => x),
        });

    /// <summary>Saves the cards as they are now as the next version (v1 stays; the oldest others go past the limit).</summary>
    private static FlowVersion Snapshot(Flow flow, string note)
    {
        var version = new FlowVersion
        {
            Version = (flow.Versions.LastOrDefault()?.Version ?? 0) + 1,
            Note = TextLimits.Cut(note, 300) ?? "",
            CreatedAt = DateTimeOffset.UtcNow,
            Nodes = Clone(flow.Nodes),
            Edges = Clone(flow.Edges),
        };
        flow.Versions.Add(version);
        while (flow.Versions.Count > MaxVersions) flow.Versions.RemoveAt(1);
        return version;
    }

    private static void Say(Flow flow, string role, string text, int? version = null, List<string>? options = null)
    {
        flow.Chat.Add(new FlowChatTurn { Id = Ids.New("msg"), Role = role, Text = TextLimits.Cut(text, TextLimits.Idea) ?? "", Version = version, Options = options, CreatedAt = DateTimeOffset.UtcNow });
        while (flow.Chat.Count > MaxChatTurns) flow.Chat.RemoveAt(0);
    }

    /// <summary>A new flow made from a request starts its history: the request, what was made, and v1.</summary>
    private static void StartHistory(Flow flow, string? userMessage, string reply, string note)
    {
        var v1 = Snapshot(flow, note);
        if (!string.IsNullOrWhiteSpace(userMessage)) Say(flow, "user", userMessage);
        Say(flow, "assistant", reply, v1.Version);
    }

    /// <summary>Applies AI's card list: updates cards by id, adds new standalone outputs, removes outputs it left out. True when anything changed.</summary>
    private static bool Apply(Flow flow, FlowEdit edit)
    {
        if (edit.Cards.Count == 0) return false;
        var before = Shape(flow.Nodes, flow.Edges);
        var byId = flow.Nodes.ToDictionary(n => n.Id);
        var template = flow.Nodes.FirstOrDefault(n => n.Type == "output");
        var kept = new HashSet<string>();
        var added = new List<FlowNode>();
        // "new1" (AI's name for a card it adds) → the new card's real id, so other cards can start from it.
        var newIds = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var links = new List<(EditedCard Card, string NodeId)>();

        foreach (var card in edit.Cards)
        {
            if (card.Id is not null && byId.TryGetValue(card.Id, out var node))
            {
                kept.Add(node.Id);
                if (card.From is not null) links.Add((card, node.Id));
                if (card.Title.Length > 0) node.Data.Title = card.Title;
                if (node.Type == "output" && !string.IsNullOrWhiteSpace(card.Edit))
                {
                    // Edit the image the user has: this card's last result (or the photo it started from).
                    if (EditSource(flow, node) is { } source)
                    {
                        node.Data.EditSourceUrl = source;
                        node.Data.EditInstruction = TextLimits.Cut(card.Edit, TextLimits.Prompt);
                    }
                    else node.Data.Prompt = $"{node.Data.Prompt?.TrimEnd('.', ' ')}. {card.Edit}".Trim('.', ' ');
                }
                else if (card.Prompt.Length > 0 && card.Prompt != node.Data.Prompt)
                {
                    // A new picture from a new prompt: no longer an edit of the last one.
                    node.Data.Prompt = card.Prompt;
                    node.Data.EditSourceUrl = null;
                    node.Data.EditInstruction = null;
                }
                else if (node.Type == "prompt" && card.Prompt.Length > 0) node.Data.Prompt = card.Prompt;
                if (node.Type != "output") continue;
                if (card.Ratio is not null) node.Data.Ratio = card.Ratio;
                if (card.Count is not null) node.Data.Count = card.Count;
                var kind = node.Data.Mode == "video" ? ModelKind.Video : ModelKind.Image;
                if (card.Model is not null && ModelCatalog.Find(kind, card.Model) is { } m) node.Data.Model = m.Id;
                if (card.Text is not null) node.Data.TextOnImage = card.Text;
            }
            else if (card.Prompt.Length > 0 && flow.Nodes.Count + added.Count < FlowEditor.MaxCards)
            {
                // A new image: a standalone output card like the others (same kind, size, model, photo).
                var d = template?.Data;
                var mode = d?.Mode == "video" ? "video" : "image";
                var kind = mode == "video" ? ModelKind.Video : ModelKind.Image;
                var slot = flow.Nodes.Count(n => n.Type == "output") + added.Count;
                var newId = Ids.New("out");
                if (card.Id is not null) newIds[card.Id] = newId;
                if (card.From is not null) links.Add((card, newId));
                added.Add(new FlowNode
                {
                    Id = newId,
                    Type = "output",
                    Position = new FlowPosition { X = (flow.Nodes.Count == 0 ? 0 : flow.Nodes.Min(n => n.Position.X)) + slot % 3 * 320, Y = (flow.Nodes.Count == 0 ? 0 : flow.Nodes.Min(n => n.Position.Y)) + slot / 3 * 560 },
                    Data = new FlowStepData
                    {
                        Kind = "output", Title = card.Title.Length > 0 ? card.Title : $"Output {slot + 1}", Prompt = card.Prompt,
                        Attachments = d?.Attachments?.Where(a => a.Kind == "image").Select(a => new FlowAttachment { Id = Ids.New("att"), Name = a.Name, Kind = a.Kind, Size = a.Size, Url = a.Url }).ToList() ?? [],
                        Mode = mode, Ratio = card.Ratio ?? d?.Ratio ?? (mode == "video" ? "9:16" : "4:5"), Count = card.Count ?? 1,
                        Quality = d?.Quality ?? "standard", BrandKitId = d?.BrandKitId ?? "primary", TextOnImage = card.Text ?? d?.TextOnImage,
                        Model = card.Model is not null && ModelCatalog.Find(kind, card.Model) is { } m ? m.Id : d?.Model ?? (mode == "video" ? ModelCatalog.DefaultVideoModel : ModelCatalog.DefaultImageModel),
                    },
                });
            }
        }

        // Output cards AI left out are removed; prompt steps always stay.
        var removed = flow.Nodes.Where(n => n.Type == "output" && !kept.Contains(n.Id)).Select(n => n.Id).ToHashSet();
        if (removed.Count == flow.Nodes.Count(n => n.Type == "output") && added.Count == 0) removed.Clear(); // never empty the flow by accident
        flow.Nodes = [.. flow.Nodes.Where(n => !removed.Contains(n.Id)), .. added];
        flow.Edges = [.. flow.Edges.Where(e => !removed.Contains(e.Source) && !removed.Contains(e.Target))];
        foreach (var (card, nodeId) in links) Link(flow, nodeId, card.From!, newIds);
        return Shape(flow.Nodes, flow.Edges) != before;
    }

    /// <summary>
    /// "Card 2 starts from card 1's image": the arrow from that card replaces any arrow from another card ("none" removes
    /// it). Only from an image card, never to itself or in a circle. A new card moves to the right of the one it starts from.
    /// </summary>
    private static void Link(Flow flow, string nodeId, string from, Dictionary<string, string> newIds)
    {
        var node = flow.Nodes.FirstOrDefault(n => n.Id == nodeId);
        if (node is null || node.Type != "output") return;
        var outputs = flow.Nodes.Where(n => n.Type == "output").Select(n => n.Id).ToHashSet();
        if (string.Equals(from, "none", StringComparison.OrdinalIgnoreCase))
        {
            flow.Edges = [.. flow.Edges.Where(e => !(e.Target == nodeId && outputs.Contains(e.Source)))];
            return;
        }
        var sourceId = newIds.GetValueOrDefault(from, from);
        var source = flow.Nodes.FirstOrDefault(n => n.Id == sourceId);
        if (source is null || source.Type != "output" || source.Data.Mode == "video" || source.Id == nodeId) return;
        if (flow.Edges.Any(e => e.Source == sourceId && e.Target == nodeId)) return;
        // No circles: the source must not already come (directly or not) from this card.
        var seen = new HashSet<string>();
        var stack = new Stack<string>([sourceId]);
        while (stack.Count > 0)
        {
            var id = stack.Pop();
            foreach (var e in flow.Edges.Where(e => e.Target == id))
            {
                if (e.Source == nodeId) return;
                if (seen.Add(e.Source)) stack.Push(e.Source);
            }
        }
        var isNew = newIds.ContainsValue(nodeId);
        flow.Edges = [.. flow.Edges.Where(e => !(e.Target == nodeId && outputs.Contains(e.Source))),
            new FlowEdge { Id = Ids.New("e"), Source = sourceId, Target = nodeId }];
        if (isNew)
        {
            var siblings = flow.Edges.Count(e => e.Source == sourceId && e.Target != nodeId && outputs.Contains(e.Target));
            node.Position = new FlowPosition { X = source.Position.X + 360, Y = source.Position.Y + siblings * 560 };
        }
    }

    /// <summary>The image a card's edit works on: its last result, else its pending edit's image, else its product photo.</summary>
    private static string? EditSource(Flow flow, FlowNode node) =>
        flow.LastRun?.Steps.FirstOrDefault(s => s.NodeId == node.Id && s.Status == "done")?.ResultUrls.FirstOrDefault(u => !string.IsNullOrWhiteSpace(u))
        ?? node.Data.EditSourceUrl
        ?? node.Data.Attachments?.FirstOrDefault(a => a.Kind == "image" && !string.IsNullOrWhiteSpace(a.Url))?.Url;

    /// <summary>
    /// A flow of output cards, one per prompt (its own prompt, the product photo when given), side by side three to a
    /// row. `model` per item: the image/video model the prompt was written for, when this install has it. `from`: the
    /// earlier item (1-based) whose image this one starts from; it gets an arrow from that card and sits to its right.
    /// </summary>
    private static Flow CardsFlow(string userId, string workspaceId, string name, string mode, string ratio,
        IEnumerable<(string Title, string Prompt, string? Model, string? Photo, int? From)> items, bool? textOnImage = null)
    {
        var kind = mode == "video" ? ModelKind.Video : ModelKind.Image;
        var list = items.ToList();
        var from = list.Select((item, i) => item.From is { } f && f >= 1 && f <= i ? f - 1 : -1).ToList();
        var chained = from.Any(f => f >= 0);
        // Chains: a column per step of the chain (cards that start from column-1 cards), a row per card in the column.
        var column = new int[list.Count];
        for (var i = 0; i < list.Count; i++) column[i] = from[i] >= 0 ? column[from[i]] + 1 : 0;
        var row = list.Select((_, i) => column.Take(i).Count(c => c == column[i])).ToList();
        var nodes = list.Select((item, i) => new FlowNode
        {
            Id = Ids.New("out"),
            Type = "output",
            Position = chained ? new FlowPosition { X = column[i] * 360, Y = row[i] * 560 } : new FlowPosition { X = i % 3 * 320, Y = i / 3 * 560 },
            Data = new FlowStepData
            {
                Kind = "output", Title = TextLimits.Cut(item.Title, 80) ?? $"Output {i + 1}", Prompt = TextLimits.Cut(item.Prompt, FlowFiles.MaxPromptLength),
                Attachments = item.Photo is null ? [] : [new FlowAttachment { Id = Ids.New("att"), Name = "Product photo", Kind = "image", Url = item.Photo }],
                Mode = mode == "video" ? "video" : "image", Ratio = ratio, Count = 1, Quality = "standard", BrandKitId = "primary",
                TextOnImage = textOnImage ?? AdText.FromPrompt(item.Prompt),
                Model = ModelCatalog.Find(kind, item.Model) is { } m && !string.IsNullOrWhiteSpace(item.Model) ? m.Id
                    : kind == ModelKind.Video ? ModelCatalog.DefaultVideoModel : ModelCatalog.DefaultImageModel,
            },
        }).ToList();
        var now = DateTimeOffset.UtcNow;
        return new Flow
        {
            Id = Ids.New("flow"),
            UserId = userId,
            WorkspaceId = workspaceId,
            Name = TextLimits.Cut(name, 80) ?? "Prompt flow",
            Nodes = nodes,
            Edges = [.. from.Select((f, i) => (f, i)).Where(x => x.f >= 0)
                .Select(x => new FlowEdge { Id = Ids.New("e"), Source = nodes[x.f].Id, Target = nodes[x.i].Id })],
            CreatedAt = now,
            UpdatedAt = now,
        };
    }
}
