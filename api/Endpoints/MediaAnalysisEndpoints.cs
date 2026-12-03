using BackdropAds.Api.Data;
using BackdropAds.Api.Domain;
using BackdropAds.Api.Services;

namespace BackdropAds.Api.Endpoints;

/// <summary>A picture or clip to analyze. The browser sends the frames (one for an image, up to 8 for a video, in order).</summary>
public class AnalyzeMediaRequest
{
    /// <summary>image | video</summary>
    public string? Kind { get; set; }
    /// <summary>JPEG / PNG / WebP frames, base64 (a data: prefix is fine).</summary>
    public List<string>? Frames { get; set; }
    /// <summary>The time of each frame in the clip (seconds), same order as Frames.</summary>
    public List<double>? FrameTimes { get; set; }
    public double? DurationSeconds { get; set; }
    /// <summary>The picture or clip in the upload library, kept with the analysis.</summary>
    public string? SourceUrl { get; set; }
    /// <summary>What to look at ("focus on the lighting"); optional.</summary>
    public string? Focus { get; set; }
}

public class UpdateAnalysisRequest
{
    public string? Title { get; set; }
    public string? Prompt { get; set; }
}

/// <summary>
/// Analyze image / video: Claude Opus says what happens in a picture or clip; each analysis is kept so it can be
/// reused like a saved prompt. Rate-limited like roasts; the estimated Claude cost is kept with each analysis.
/// </summary>
public static class MediaAnalysisEndpoints
{
    public const int MaxAnalyses = 500;

    /// <summary>Base64 frames from the browser (one image, or up to 8 of a clip), decoded and checked. Error = why not.</summary>
    public static (List<(byte[] Bytes, string MimeType, double? At)> Frames, string? Error) ReadFrames(string kind, List<string>? raw, List<double>? times)
    {
        var frames = new List<(byte[] Bytes, string MimeType, double? At)>();
        raw ??= [];
        if (raw.Count == 0) return (frames, "Add an image or a video.");
        if (kind == "image" && raw.Count != 1) return (frames, "Send one image.");
        if (raw.Count > MediaAnalyzer.MaxFrames) return (frames, $"Send up to {MediaAnalyzer.MaxFrames} frames.");
        for (var i = 0; i < raw.Count; i++)
        {
            byte[] bytes;
            var s = raw[i] ?? "";
            var comma = s.StartsWith("data:", StringComparison.OrdinalIgnoreCase) ? s.IndexOf(',') : -1;
            try { bytes = Convert.FromBase64String(comma >= 0 ? s[(comma + 1)..] : s); }
            catch (FormatException) { return (frames, "A frame couldn't be read."); }
            if (bytes.Length > MediaAnalyzer.MaxFrameBytes) return (frames, "A frame is too large.");
            if (MediaAnalyzer.ImageType(bytes) is not { } mime) return (frames, "Frames must be JPEG, PNG or WebP.");
            frames.Add((bytes, mime, times is not null && i < times.Count ? Math.Round(times[i], 1) : null));
        }
        return (frames, null);
    }

    public static IEndpointRouteBuilder MapMediaAnalysisEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/media-analyses").WithTags("Analyze image");

        group.MapGet("/", (AppStore store, IUserContext userContext) => Results.Ok(store.ListAnalyses(userContext.WorkspaceId)));

        group.MapGet("/{id}", (string id, AppStore store, IUserContext userContext) =>
            store.GetAnalysis(id, userContext.WorkspaceId) is { } a ? Results.Ok(a) : Results.NotFound(new { error = "That analysis doesn't exist any more." }));

        group.MapPost("/", async (AnalyzeMediaRequest request, HttpContext http, AppStore store, IUserContext userContext,
            RateLimitService limits, MediaAnalyzer analyzer, ClaudeText claude, MediaStore media, CancellationToken ct) =>
        {
            var user = store.GetUser(userContext.UserId);
            if (user is null) return Results.Unauthorized();
            var kind = request.Kind == "video" ? "video" : "image";

            // Frames: decoded, checked and small enough before anything goes to Claude.
            var (frames, frameError) = ReadFrames(kind, request.Frames, request.FrameTimes);
            if (frameError is not null) return Results.BadRequest(new { error = frameError });
            var source = string.IsNullOrWhiteSpace(request.SourceUrl) ? null : request.SourceUrl.Trim();
            if (source is not null && !media.IsOwn(source)) source = null; // only our own uploads are kept with it
            var focus = TextLimits.Cut(request.Focus, TextLimits.Instruction);
            var duration = request.DurationSeconds is > 0 and < 36_000 ? Math.Round(request.DurationSeconds.Value, 1) : (double?)null;

            if (!claude.Live) return Results.Json(new { error = "Image analysis is unavailable right now." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            if (store.ListAnalyses(userContext.WorkspaceId).Count >= MaxAnalyses)
                return Results.BadRequest(new { error = $"That's the limit of {MaxAnalyses} analyses. Delete some first." });
            if (!limits.TryAcquireRoast(user.Id, out var retryAfter))
                return Guards.TooManyRequests(http, "You've hit the analysis rate limit. Take a breather.", retryAfter);

            var result = await analyzer.AnalyzeAsync(kind, frames, duration, focus, ct);
            if (result is null)
                return Results.Json(new { error = "Claude couldn't analyze that right now. Try again in a bit." }, statusCode: StatusCodes.Status503ServiceUnavailable);

            var analysis = new MediaAnalysis
            {
                Id = Ids.New("ana"),
                WorkspaceId = userContext.WorkspaceId,
                UserId = user.Id,
                Kind = kind,
                SourceUrl = source,
                DurationSeconds = duration,
                Focus = focus,
                Title = result.Title,
                Summary = result.Summary,
                Sections = result.Sections,
                Prompt = result.Prompt,
                Model = result.Model,
                EstimatedCostUsd = MediaAnalyzer.EstimatedCostUsd(kind),
                CreatedAt = DateTimeOffset.UtcNow,
            };
            store.SaveAnalysis(analysis);
            return Results.Created($"/api/media-analyses/{analysis.Id}", analysis);
        });

        group.MapPut("/{id}", (string id, UpdateAnalysisRequest request, AppStore store, IUserContext userContext) =>
        {
            var a = store.GetAnalysis(id, userContext.WorkspaceId);
            if (a is null) return Results.NotFound(new { error = "That analysis doesn't exist any more." });
            if (TextLimits.Cut(request.Title, 80) is { Length: > 0 } title) a.Title = title;
            if (TextLimits.Cut(request.Prompt, TextLimits.Prompt) is { Length: >= 10 } prompt) a.Prompt = prompt;
            store.SaveAnalysis(a);
            return Results.Ok(a);
        });

        group.MapPost("/{id}/use", (string id, AppStore store, IUserContext userContext) =>
        {
            var a = store.GetAnalysis(id, userContext.WorkspaceId);
            if (a is null) return Results.NotFound(new { error = "That analysis doesn't exist any more." });
            a.UseCount++;
            store.SaveAnalysis(a);
            return Results.Ok(a);
        });

        group.MapDelete("/{id}", (string id, AppStore store, IUserContext userContext) =>
            store.RemoveAnalysis(id, userContext.WorkspaceId) ? Results.NoContent() : Results.NotFound(new { error = "That analysis doesn't exist any more." }));

        return app;
    }
}
