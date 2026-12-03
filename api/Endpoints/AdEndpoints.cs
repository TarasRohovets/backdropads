using BackdropAds.Api.Data;
using BackdropAds.Api.Domain;
using BackdropAds.Api.Services;
using BackdropAds.Api.Services.Providers;

namespace BackdropAds.Api.Endpoints;

public static class AdEndpoints
{
    public static IEndpointRouteBuilder MapAdEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/ads").WithTags("Ads");

        group.MapGet("/", (string? platform, string? creativeType, string? status, string? search, string? productId, string? folderId,
            AppStore store, IUserContext userContext) =>
        {
            store.BackfillAds(userContext.WorkspaceId); // older images and videos become ads too (once)
            IEnumerable<Ad> ads = store.ListAds(userContext.WorkspaceId);

            if (!string.IsNullOrWhiteSpace(productId))
                ads = ads.Where(a => a.ProductId == productId);

            if (!string.IsNullOrWhiteSpace(folderId))
                ads = ads.Where(a => a.FolderId == folderId);

            if (!string.IsNullOrWhiteSpace(platform))
            {
                if (!Enum.TryParse<Platform>(platform, true, out var p))
                    return Results.BadRequest(new { error = $"Unknown platform '{platform}'." });
                ads = ads.Where(a => a.Platform == p);
            }

            if (!string.IsNullOrWhiteSpace(creativeType))
            {
                if (!Enum.TryParse<CreativeType>(creativeType, true, out var ct))
                    return Results.BadRequest(new { error = $"Unknown creativeType '{creativeType}'." });
                ads = ads.Where(a => a.CreativeType == ct);
            }

            if (!string.IsNullOrWhiteSpace(status))
            {
                if (!Enum.TryParse<AdStatus>(status, true, out var s))
                    return Results.BadRequest(new { error = $"Unknown status '{status}'." });
                ads = ads.Where(a => a.Status == s);
            }

            if (!string.IsNullOrWhiteSpace(search))
                ads = ads.Where(a =>
                    a.Name.Contains(search, StringComparison.OrdinalIgnoreCase) ||
                    a.Hook.Contains(search, StringComparison.OrdinalIgnoreCase) ||
                    a.PrimaryText.Contains(search, StringComparison.OrdinalIgnoreCase));

            return Results.Ok(ads.ToList());
        });

        group.MapGet("/{id}", (string id, AppStore store, IUserContext userContext) =>
            store.GetAd(id, userContext.WorkspaceId) is { } ad
                ? Results.Ok(ad)
                : Results.NotFound(new { error = $"Ad '{id}' not found." }));

        // Save a generated concept as an ad.
        group.MapPost("/", (CreateAdRequest request, AppStore store, IUserContext userContext) =>
        {
            if (string.IsNullOrWhiteSpace(request.GenerationId) || string.IsNullOrWhiteSpace(request.ConceptId))
                return Results.BadRequest(new { error = "generationId and conceptId are required." });

            var generation = store.GetGeneration(request.GenerationId, userContext.WorkspaceId);
            if (generation is null)
                return Results.NotFound(new { error = $"Generation '{request.GenerationId}' not found." });

            var concept = generation.Concepts.FirstOrDefault(c => c.Id == request.ConceptId);
            if (concept is null)
                return Results.NotFound(new { error = $"Concept '{request.ConceptId}' not found in generation '{generation.Id}'." });

            var folderId = string.IsNullOrWhiteSpace(request.FolderId) ? null : request.FolderId;
            if (folderId is not null && store.GetFolder(folderId, userContext.WorkspaceId) is null)
                return Results.BadRequest(new { error = "That folder doesn't exist any more." });

            // Every finished image already is an ad: "save" just files it (and renames it), it never makes a copy.
            if (store.AdForConcept(generation, concept) is { } existing)
            {
                if (folderId is not null) existing.FolderId = folderId;
                if (!string.IsNullOrWhiteSpace(request.Name)) existing.Name = TextLimits.Cut(request.Name, TextLimits.Name)!;
                return Results.Ok(existing);
            }

            var ad = store.AddAd(new Ad
            {
                Id = Ids.New("ad"),
                UserId = userContext.UserId,
                WorkspaceId = userContext.WorkspaceId,
                Name = string.IsNullOrWhiteSpace(request.Name)
                    ? $"{generation.Brief.ProductName} — {concept.Hook}"
                    : request.Name,
                Platform = generation.Platform,
                Placement = generation.Placement,
                CreativeType = concept.CreativeType,
                AspectRatio = concept.AspectRatio,
                Status = AdStatus.Ready,
                Hook = concept.Hook,
                PrimaryText = concept.PrimaryText,
                CallToAction = concept.CallToAction,
                ImageSeed = concept.ImageSeed,
                Palette = [.. concept.Palette],
                Video = concept.Video,
                Slides = concept.Slides,
                Score = concept.Score,
                MediaUrl = concept.MediaUrl,
                Model = concept.Model,
                ProductId = generation.ProductId,
                FolderId = folderId,
                CreatedAt = DateTimeOffset.UtcNow,
                // The chat under that image comes along (its version numbers belong to the generation, so they're dropped).
                Chat = generation.Chat.Where(t => t.ThreadId == ImageChat.RootOf(generation, concept))
                    .Select(t => new ImageChatTurn { Id = Ids.New("msg"), Role = t.Role, Text = t.Text, CreatedAt = t.CreatedAt }).ToList(),
            });

            return Results.Created($"/api/ads/{ad.Id}", ad);
        });

        group.MapPut("/{id}", (string id, UpdateAdRequest request, AppStore store, IUserContext userContext) =>
        {
            var ad = store.GetAd(id, userContext.WorkspaceId);
            if (ad is null)
                return Results.NotFound(new { error = $"Ad '{id}' not found." });

            if (request.Name is not null) ad.Name = TextLimits.Cut(request.Name, TextLimits.Name)!;
            if (request.Hook is not null) ad.Hook = TextLimits.Cut(request.Hook, TextLimits.ShortText)!;
            if (request.PrimaryText is not null) ad.PrimaryText = TextLimits.Cut(request.PrimaryText, 1000)!;
            if (request.CallToAction is not null) ad.CallToAction = TextLimits.Cut(request.CallToAction, 60)!;
            if (request.Palette is not null) ad.Palette = request.Palette;
            if (request.Status is not null) ad.Status = request.Status.Value;

            if (request.FolderId is not null)
            {
                if (request.FolderId.Length == 0) ad.FolderId = null;
                else if (store.GetFolder(request.FolderId, userContext.WorkspaceId) is null)
                    return Results.BadRequest(new { error = "That folder doesn't exist any more." });
                else ad.FolderId = request.FolderId;
            }

            if (request.VersionTag is not null)
            {
                if (request.VersionTag.Trim().Length == 0) ad.VersionTag = null;
                else if (FolderEndpoints.CleanVersionTag(request.VersionTag) is { } tag) ad.VersionTag = tag;
                else return Results.BadRequest(new { error = "Keep the version label short, like v2 (up to 12 characters)." });
            }

            return Results.Ok(ad);
        });

        group.MapPost("/{id}/duplicate", (string id, AppStore store, IUserContext userContext) =>
        {
            var source = store.GetAd(id, userContext.WorkspaceId);
            if (source is null)
                return Results.NotFound(new { error = $"Ad '{id}' not found." });

            var copy = store.AddAd(new Ad
            {
                Id = Ids.New("ad"),
                UserId = userContext.UserId,
                WorkspaceId = userContext.WorkspaceId,
                Name = source.Name + " (copy)",
                Platform = source.Platform,
                Placement = source.Placement,
                CreativeType = source.CreativeType,
                AspectRatio = source.AspectRatio,
                Status = AdStatus.Draft,
                Hook = source.Hook,
                PrimaryText = source.PrimaryText,
                CallToAction = source.CallToAction,
                ImageSeed = source.ImageSeed,
                Palette = [.. source.Palette],
                Video = source.Video,
                Slides = source.Slides,
                Score = source.Score,
                MediaUrl = source.MediaUrl,
                Model = source.Model,
                ProductId = source.ProductId,
                FolderId = source.FolderId,
                CreatedAt = DateTimeOffset.UtcNow,
            });

            return Results.Created($"/api/ads/{copy.Id}", copy);
        });

        // Refine loop on a saved ad: apply an instruction → new current version, history kept.
        group.MapPost("/{id}/refine", async (string id, RefineRequest request, HttpContext http, AppStore store,
            IUserContext userContext, RateLimitService limits, ImageEditRouter editor, CancellationToken cancellationToken) =>
        {
            if (request.Instruction is { Length: > TextLimits.Instruction })
                return Results.BadRequest(new { error = $"Keep the change under {TextLimits.Instruction} characters." });
            if (string.IsNullOrWhiteSpace(request.Instruction) || request.Instruction.Trim().Length < 3)
                return Results.BadRequest(new { error = "Tell us what to change (at least a few words)." });

            var ad = store.GetAd(id, userContext.WorkspaceId);
            if (ad is null) return Results.NotFound(new { error = $"Ad '{id}' not found." });
            if (ad.CreativeType == CreativeType.Video)
                return Results.BadRequest(new { error = "Refine works on image and carousel ads. Regenerate video instead." });

            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();

            var instruction = request.Instruction.Trim();
            var guard = Guards.CheckEdit(http, limits, user);
            if (guard is not null) return guard;

            var media = await editor.EditAsync(new EditSpec(ad.MediaUrl, ad.ImageSeed, ImageChat.EditFor(instruction, instruction), ad.AspectRatio), cancellationToken);
            if (media.IsFallback)
                return Results.Json(new { error = "No image-edit model is responding right now. Check your API keys in Settings." },
                    statusCode: StatusCodes.Status503ServiceUnavailable);

            // An ad never changes: the edit is a new ad, made from this one.
            return Results.Ok(store.AddAd(EditedFrom(ad, media, instruction, ad.Chat)));
        });

        // The chat under the ad's image: AI writes the edit (or asks first, only when it really can't tell) → new current version.
        group.MapPost("/{id}/chat", async (string id, ImageChatRequest request, HttpContext http, AppStore store,
            IUserContext userContext, RateLimitService limits, AiTextGate gate, ImageChat chat, ImageEditRouter editor,
            MediaStore mediaStore, CancellationToken ct) =>
        {
            var message = request.Message?.Trim() ?? "";
            if (message.Length < 2) return Results.BadRequest(new { error = "Say what to change." });
            if (message.Length > TextLimits.Instruction)
                return Results.BadRequest(new { error = $"Keep it under {TextLimits.Instruction} characters." });

            var ad = store.GetAd(id, userContext.WorkspaceId);
            if (ad is null) return Results.NotFound(new { error = $"Ad '{id}' not found." });
            if (ad.CreativeType == CreativeType.Video)
                return Results.BadRequest(new { error = "The chat edits images. Regenerate video instead." });
            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();

            var (ticket, refusal) = await gate.OpenAsync(user, request.TextModel);
            if (refusal is not null) return refusal;
            ImageChatAnswer answer;
            try
            {
                var image = await chat.ReadAsync(mediaStore, ad.MediaUrl, ct);
                var about = $"{ad.Name} · {ad.Platform} {ad.AspectRatio} · headline next to it: \"{ad.Hook}\"";
                answer = await chat.DecideAsync(message, image, about, ad.Chat, ticket!.Model.Id, ModelCatalog.EditCostUsd, ct);
            }
            catch (OperationCanceledException)
            {
                await gate.CancelAsync(ticket!);
                throw;
            }
            var (used, limit) = await gate.CloseAsync(ticket, answer.ByAi, answer.Model, answer.CostUsd);
            var aiModel = answer.ByAi && answer.Model is not null ? AiPlans.NameOf(answer.Model) : null;

            if (answer.Edit is null)
            {
                ImageChat.Say(ad.Chat, null, "user", message);
                ImageChat.Say(ad.Chat, null, "assistant", answer.Reply, options: answer.Options);
                return Results.Ok(new { reply = answer.Reply, options = answer.Options, changed = false, ad, byAi = answer.ByAi, model = aiModel, used, limit });
            }

            var guard = Guards.CheckEdit(http, limits, user);
            if (guard is not null) return guard;
            var media = await editor.EditAsync(new EditSpec(ad.MediaUrl, ad.ImageSeed, ImageChat.EditFor(answer.Edit, message), ad.AspectRatio), ct);
            ImageChat.Say(ad.Chat, null, "user", message);
            if (media.IsFallback)
            {
                ImageChat.Say(ad.Chat, null, "assistant", "Image editing is unavailable right now. Check your API keys in Settings, or try again in a bit.");
                return Results.Json(new { error = "No image-edit model is responding right now. Check your API keys in Settings." },
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            // An ad never changes: the edit is a new ad, made from this one; the chat carries on there.
            var made = EditedFrom(ad, media, answer.Edit, ad.Chat);
            ImageChat.Say(made.Chat, null, "assistant", answer.Reply);
            store.AddAd(made);
            return Results.Ok(new { reply = answer.Reply, options = (List<string>?)null, changed = true, ad = made, byAi = answer.ByAi, model = aiModel, used, limit });
        });

        // A new ad from this one with a changed prompt: the same settings (platform, format, model, quality, length,
        // product photos, brand kit) and the new words. The new ad says it was made from this one.
        group.MapPost("/{id}/generate", (string id, GenerateFromAdRequest request, HttpContext http, AppStore store,
            IUserContext userContext, RateLimitService limits) =>
        {
            var ad = store.GetAd(id, userContext.WorkspaceId);
            if (ad is null) return Results.NotFound(new { error = $"Ad '{id}' not found." });
            var prompt = TextLimits.Cut(request.Prompt, TextLimits.Prompt) ?? "";
            if (prompt.Length < 4) return Results.BadRequest(new { error = "Write the prompt for the new ad (at least a few words)." });
            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();

            var source = ad.GenerationId is { } gid ? store.GetGeneration(gid, userContext.WorkspaceId) : null;
            var isVideo = ad.CreativeType == CreativeType.Video;
            var kind = isVideo ? ModelKind.Video : ModelKind.Image;
            var model = ModelCatalog.Find(kind, request.Model ?? ad.ModelPicked ?? source?.Model) ?? ModelCatalog.Preferred(kind);
            var quality = ModelCatalog.IsHigh(request.Quality ?? ad.Quality ?? source?.Quality) ? "high" : "standard";
            var duration = isVideo ? ModelCatalog.Duration(model, request.DurationSeconds ?? ad.DurationSeconds ?? source?.DurationSeconds) : 0;
            var guard = Guards.CheckGeneration(http, store, limits, user, isVideo);
            if (guard is not null) return guard;

            // The brief of the generation it came from, with the new prompt (an edit's instruction doesn't carry over).
            var brief = source is null
                ? new Brief { ProductName = ad.Name, TargetAudience = "General consumers", TargetMarket = "United States", Language = "English (US)", Tone = "Bold & punchy", CallToAction = ad.CallToAction }
                : JsonColumns.Deserialize<Brief>(JsonColumns.Serialize(source.Brief));
            brief.ProductDescription = prompt;
            brief.KeyBenefit = TextLimits.Cut(prompt.Split('.', '!', '\n')[0], 400) ?? "";
            brief.EditInstruction = null;
            brief.DocumentNotes = null;
            if (ad.ParentAdId is not null && ad.ConceptId is null && ad.MediaUrl is not null && source?.Brief.ReferenceCreativeUrl is null)
                brief.ReferenceCreativeUrl = null;

            var generation = store.AddGeneration(new Generation
            {
                Id = Ids.New("gen"),
                UserId = user.Id,
                WorkspaceId = userContext.WorkspaceId,
                Platform = ad.Platform,
                Placement = ad.Placement,
                CreativeType = ad.CreativeType,
                AspectRatio = ad.AspectRatio,
                Brief = brief,
                ConceptCount = 1,
                Quality = quality,
                StyleId = source?.StyleId,
                Model = model.Id,
                DurationSeconds = isVideo ? duration : null,
                EstimatedCostUsd = ModelCatalog.CostUsd(model, quality, duration, 1),
                ProductId = ad.ProductId ?? source?.ProductId,
                ProductImageSeed = source?.ProductImageSeed,
                ProductPalette = source?.ProductPalette,
                Brand = source?.Brand,
                SourceAdId = ad.Id,
                Status = GenerationStatus.Processing,
                CreatedAt = DateTimeOffset.UtcNow,
                Concepts = [],
            });
            return Results.Created($"/api/generations/{generation.Id}", generation);
        });

        // Roll the ad back (or forward) to any saved version.
        group.MapPost("/{id}/versions/{version:int}/restore", (string id, int version, AppStore store, IUserContext userContext) =>
        {
            var ad = store.GetAd(id, userContext.WorkspaceId);
            if (ad is null) return Results.NotFound(new { error = $"Ad '{id}' not found." });

            var target = ad.Versions.FirstOrDefault(v => v.Version == version);
            if (target is null) return Results.NotFound(new { error = $"Version {version} not found." });

            ad.ImageSeed = target.ImageSeed;
            ad.Palette = [.. target.Palette];
            ad.MediaUrl = target.MediaUrl;
            ad.Model = target.Model;
            ad.CurrentVersion = target.Version;
            return Results.Ok(ad);
        });

        // Delete an ad. It is the image: the generated concept goes too (so it doesn't come back as an ad), and the file is
        // deleted unless something else still uses it. Ads made from it now point at its parent.
        group.MapDelete("/{id}", async (string id, AppStore store, MediaStore media, IUserContext userContext, CancellationToken ct) =>
        {
            var ad = store.GetAd(id, userContext.WorkspaceId);
            if (ad is null) return Results.NotFound(new { error = $"Ad '{id}' not found." });
            if (ad.GenerationId is { } gid && ad.ConceptId is { } cid && store.GetGeneration(gid, userContext.WorkspaceId) is { } g
                && g.Concepts.FirstOrDefault(c => c.Id == cid) is { } concept)
            {
                g.Concepts.Remove(concept);
                foreach (var child in g.Concepts.Where(c => c.ParentConceptId == concept.Id)) child.ParentConceptId = concept.ParentConceptId;
                if (g.Concepts.Count == 0) store.RemoveGeneration(gid, userContext.WorkspaceId);
            }
            store.RemoveAdLinks(id, userContext.WorkspaceId);
            store.Save();
            if (!string.IsNullOrWhiteSpace(ad.MediaUrl) && !store.IsMediaReferenced(ad.MediaUrl))
                await media.DeleteAsync(ad.MediaUrl, ct);
            return Results.NoContent();
        });

        return app;
    }

    /// <summary>A new ad made by editing another: same format and settings, the edited image, the instruction as its prompt.</summary>
    private static Ad EditedFrom(Ad source, GeneratedMedia media, string instruction, List<ImageChatTurn> chat) => new()
    {
        Id = Ids.New("ad"),
        UserId = source.UserId,
        WorkspaceId = source.WorkspaceId,
        Name = source.Name,
        Platform = source.Platform,
        Placement = source.Placement,
        CreativeType = source.CreativeType,
        AspectRatio = source.AspectRatio,
        Status = AdStatus.Ready,
        Hook = source.Hook,
        PrimaryText = source.PrimaryText,
        CallToAction = source.CallToAction,
        ImageSeed = media.ImageSeed ?? source.ImageSeed,
        Palette = [.. source.Palette],
        Slides = source.Slides,
        Score = source.Score,
        MediaUrl = media.Url ?? (media.ImageSeed is null ? source.MediaUrl : null),
        Model = media.Model,
        ProductId = source.ProductId,
        FolderId = source.FolderId,
        GenerationId = source.GenerationId,
        Prompt = TextLimits.Cut(instruction, TextLimits.Prompt),
        ParentAdId = source.Id,
        ModelPicked = source.ModelPicked,
        Quality = source.Quality,
        Chat = [.. chat.Select(t => new ImageChatTurn { Id = Ids.New("msg"), Role = t.Role, Text = t.Text, Options = t.Options, CreatedAt = t.CreatedAt })],
        CreatedAt = DateTimeOffset.UtcNow,
    };

    private static AdVersion Snapshot(Ad ad, int version, string? instruction, DateTimeOffset createdAt) => new()
    {
        Id = Ids.New("ver"),
        Version = version,
        ImageSeed = ad.ImageSeed,
        Palette = [.. ad.Palette],
        MediaUrl = ad.MediaUrl,
        Model = ad.Model,
        EditInstruction = instruction,
        CreatedAt = createdAt,
    };
}
