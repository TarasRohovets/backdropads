namespace BackdropAds.Api.Domain;

/// <summary>One part of an analysis ("Setting and light": what Claude saw there).</summary>
public class AnalysisSection
{
    public string Heading { get; set; } = "";
    public string Text { get; set; } = "";
}

/// <summary>
/// "Analyze image / video": what Claude (Opus) saw in a picture or clip the user added, kept like a saved prompt so it can be
/// reused. `Prompt` is a ready-to-use image or video prompt that recreates the look, written for an ad: it goes into
/// Create and Flows like any saved prompt.
/// </summary>
public class MediaAnalysis
{
    public string Id { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore] public string WorkspaceId { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore] public string UserId { get; set; } = "";

    /// <summary>image | video</summary>
    public string Kind { get; set; } = "image";

    /// <summary>The picture or clip in the user's upload library (null when it wasn't kept).</summary>
    public string? SourceUrl { get; set; }

    /// <summary>Length of the clip, for videos.</summary>
    public double? DurationSeconds { get; set; }

    /// <summary>What the user asked to look at, if anything ("focus on the lighting").</summary>
    public string? Focus { get; set; }

    public string Title { get; set; } = "";
    public string Summary { get; set; } = "";
    public List<AnalysisSection> Sections { get; set; } = [];

    /// <summary>A prompt that recreates the look for an ad (image prompt for images, video prompt for videos).</summary>
    public string Prompt { get; set; } = "";

    /// <summary>The Claude model that wrote it.</summary>
    public string? Model { get; set; }
    /// <summary>Estimated Claude cost in USD at list prices (you pay Anthropic directly).</summary>
    public decimal EstimatedCostUsd { get; set; }
    public int UseCount { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}
