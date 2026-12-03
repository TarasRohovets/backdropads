using BackdropAds.Api.Data;
using BackdropAds.Api.Domain;
using BackdropAds.Api.Services;

namespace BackdropAds.Api.Endpoints;

public class WriteCopyRequest
{
    /// <summary>image | video</summary>
    public string? Kind { get; set; }
    public List<string>? Frames { get; set; }
    public List<double>? FrameTimes { get; set; }
    /// <summary>The picture or clip (a generated ad or an upload of this workspace), kept with the copy.</summary>
    public string? SourceUrl { get; set; }
    /// <summary>The ad the copy is for; links it to that ad (and its image becomes the source).</summary>
    public string? AdId { get; set; }
    public string? Platform { get; set; }
    public string? Tone { get; set; }
    public string? Language { get; set; }
    /// <summary>Facts and wishes: product name, offer, link, what to stress.</summary>
    public string? Notes { get; set; }
    public bool Hashtags { get; set; } = true;
    public int? Variants { get; set; }
    public string? BrandKitId { get; set; }
}

/// <summary>
/// Ad copy: Claude Opus writes the text for an image or clip, for one platform (captions, ad text, product page,
/// search ads), with hashtags when asked. Each result is kept, with its estimated Claude cost. Rate-limited like roasts.
/// </summary>
public static class AdCopyEndpoints
{
    public const int MaxCopies = 1000;

    public static IEndpointRouteBuilder MapAdCopyEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/ad-copy").WithTags("Ad copy");

        // Platforms, their fields and limits: the page builds its form and character counters from this.
        group.MapGet("/platforms", () => Results.Ok(CopyPlatforms.All));

        // ?adId= the copy written for one ad (linked to it, or written for its image before the link existed).
        group.MapGet("/", (string? adId, AppStore store, IUserContext userContext) =>
        {
            var all = store.ListCopies(userContext.WorkspaceId);
            if (string.IsNullOrWhiteSpace(adId)) return Results.Ok(all);
            var media = store.GetAd(adId, userContext.WorkspaceId)?.MediaUrl;
            return Results.Ok(all.Where(c => c.AdId == adId || (c.AdId is null && media is not null && c.SourceUrl == media)).ToList());
        });

        group.MapGet("/{id}", (string id, AppStore store, IUserContext userContext) =>
            store.GetCopy(id, userContext.WorkspaceId) is { } c ? Results.Ok(c) : Results.NotFound(new { error = "That copy doesn't exist any more." }));

        group.MapPost("/", async (WriteCopyRequest request, HttpContext http, AppStore store, IUserContext userContext,
            RateLimitService limits, CaptionWriter writer, ClaudeText claude, MediaStore media, CancellationToken ct) =>
        {
            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();
            var kind = request.Kind == "video" ? "video" : "image";
            if (CopyPlatforms.Find(request.Platform) is not { } platform)
                return Results.BadRequest(new { error = "Pick where the copy goes (Instagram, TikTok, Facebook, LinkedIn, X, Pinterest, Shopify or Google Ads)." });
            var (frames, frameError) = MediaAnalysisEndpoints.ReadFrames(kind, request.Frames, request.FrameTimes);
            if (frameError is not null) return Results.BadRequest(new { error = frameError });
            var source = string.IsNullOrWhiteSpace(request.SourceUrl) ? null : request.SourceUrl.Trim();
            if (source is not null && !media.IsOwn(source)) source = null;
            var forAd = string.IsNullOrWhiteSpace(request.AdId) ? null : store.GetAd(request.AdId, userContext.WorkspaceId);
            if (forAd?.MediaUrl is { } adMedia) source = adMedia;
            var notes = TextLimits.Cut(request.Notes, 1500);
            var tone = TextLimits.Cut(request.Tone, 80);
            var language = TextLimits.Cut(request.Language, 40);
            var variants = Math.Clamp(request.Variants ?? 3, 1, 3);
            var brand = string.IsNullOrWhiteSpace(request.BrandKitId) || request.BrandKitId == "none"
                ? null : store.FindBrandKit(userContext.WorkspaceId, request.BrandKitId);

            if (!claude.Live) return Results.Json(new { error = "Copy writing is unavailable right now." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            if (store.ListCopies(userContext.WorkspaceId).Count >= MaxCopies)
                return Results.BadRequest(new { error = $"That's the limit of {MaxCopies} saved copies. Delete some first." });
            if (!limits.TryAcquireRoast(user.Id, out var retryAfter))
                return Guards.TooManyRequests(http, "You've hit the copy-writing rate limit. Take a breather.", retryAfter);

            var result = await writer.WriteAsync(kind, frames, new CopyBrief(platform, tone, language, notes, request.Hashtags, variants, brand), ct);
            if (result is null)
                return Results.Json(new { error = "Claude couldn't write that right now. Try again in a bit." }, statusCode: StatusCodes.Status503ServiceUnavailable);

            var copy = new AdCopy
            {
                Id = Ids.New("cpy"),
                WorkspaceId = userContext.WorkspaceId,
                UserId = user.Id,
                Platform = platform.Id,
                Kind = kind,
                SourceUrl = source,
                AdId = forAd?.Id,
                Seen = result.Seen,
                Tone = tone,
                Language = language,
                Notes = notes,
                Hashtags = request.Hashtags && platform.MaxTags > 0,
                BrandKitId = brand?.Id,
                Variants = result.Variants,
                Model = result.Model,
                EstimatedCostUsd = CaptionWriter.EstimatedCostUsd(kind),
                CreatedAt = DateTimeOffset.UtcNow,
            };
            store.SaveCopy(copy);
            return Results.Created($"/api/ad-copy/{copy.Id}", copy);
        });

        // Hand edits to a version ("keep this one, but shorter"): fields are cut to the platform's limits.
        group.MapPut("/{id}/variants/{index:int}", (string id, int index, CopyVariant body, AppStore store, IUserContext userContext) =>
        {
            var copy = store.GetCopy(id, userContext.WorkspaceId);
            if (copy is null || index < 0 || index >= copy.Variants.Count) return Results.NotFound(new { error = "That copy doesn't exist any more." });
            var platform = CopyPlatforms.Find(copy.Platform)!;
            var v = copy.Variants[index];
            foreach (var f in platform.Fields)
                if (body.Fields?.TryGetValue(f.Key, out var value) == true) v.Fields[f.Key] = TextLimits.Cut(value, f.Limit) ?? "";
            if (body.Hashtags is not null) v.Hashtags = body.Hashtags.Select(h => TextLimits.Cut(h, 60) ?? "").Where(h => h.Length > 1).Take(30).ToList();
            store.SaveCopy(copy);
            return Results.Ok(copy);
        });

        group.MapDelete("/{id}", (string id, AppStore store, IUserContext userContext) =>
            store.RemoveCopy(id, userContext.WorkspaceId) ? Results.NoContent() : Results.NotFound(new { error = "That copy doesn't exist any more." }));

        return app;
    }
}
