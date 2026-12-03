namespace BackdropAds.Api.Domain;

/// <summary>One text field a platform shows ("Primary text", 125 characters before "See more").</summary>
public sealed record CopyField(string Key, string Label, int Limit, bool Multiline = false, string? Hint = null);

/// <summary>
/// Where the copy goes, what it is called there, the fields the platform has and their limits, and how many hashtags
/// fit. Limits come from each platform's own ad specs (Dec 2026); `Hint` tells the writer what really shows.
/// </summary>
public sealed record CopyPlatform(string Id, string Name, string Kind, List<CopyField> Fields, int MinTags, int MaxTags, string Guidance);

public static class CopyPlatforms
{
    public static readonly CopyPlatform[] All =
    [
        new("instagram", "Instagram", "Caption",
            [new("caption", "Caption", 2200, true, "about 125 characters show before \"more\"")], 3, 8,
            "A scroll-stopping first line, then a short body and a call to action. Line breaks help. Links aren't clickable in captions."),
        new("tiktok", "TikTok", "Caption",
            [new("caption", "Caption", 2200, true, "keep it under 150 characters; most people only see the first line")], 3, 5,
            "Short and native: talk like a creator, not a brand. Hook in the first words."),
        new("facebook", "Facebook", "Ad text",
            [new("primaryText", "Primary text", 500, true, "about 125 characters show before \"See more\""),
             new("headline", "Headline", 40, false, "shown under the image, next to the button"),
             new("description", "Description", 30, false, "small line under the headline; often hidden")], 0, 3,
            "Primary text sells; the headline names the offer or benefit; keep claims concrete."),
        new("linkedin", "LinkedIn", "Post",
            [new("post", "Post text", 3000, true, "about 150 characters show before \"see more\""),
             new("headline", "Headline", 70, false, "for a sponsored post")], 3, 5,
            "Professional and specific: the problem it solves, a proof point, a clear next step. No slang."),
        new("x", "X", "Post",
            [new("post", "Post", 280, true, "280 characters including hashtags")], 1, 2,
            "One sharp idea, conversational. The 280 characters include the hashtags."),
        new("pinterest", "Pinterest", "Pin",
            [new("title", "Pin title", 100), new("description", "Description", 500, true, "the first 50 to 60 characters matter most")], 2, 5,
            "Searchable: say plainly what it is and who it's for, with the words people search for."),
        new("shopify", "Shopify", "Product page",
            [new("title", "Product title", 70),
             new("description", "Product description", 2000, true, "a short intro, then benefits as a list"),
             new("seoTitle", "SEO title", 70), new("metaDescription", "Meta description", 160)], 3, 8,
            "A product page, not an ad: clear, specific, benefit-led, easy to scan. Tags are Shopify product tags (plain words, no #)."),
        new("google", "Google Ads", "Responsive search ad",
            [new("headline1", "Headline 1", 30), new("headline2", "Headline 2", 30), new("headline3", "Headline 3", 30),
             new("description1", "Description 1", 90), new("description2", "Description 2", 90)], 0, 0,
            "Headlines must each make sense alone; include the product or category word; one call to action."),
    ];

    public static CopyPlatform? Find(string? id) => All.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.OrdinalIgnoreCase));
}

/// <summary>One version of the copy: a value per field, plus hashtags (or Shopify tags).</summary>
public class CopyVariant
{
    public Dictionary<string, string> Fields { get; set; } = [];
    public List<string> Hashtags { get; set; } = [];
}

/// <summary>"Ad copy": text Claude Opus wrote for one image or clip, for one platform. Kept so it can be found again.</summary>
public class AdCopy
{
    public string Id { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore] public string WorkspaceId { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore] public string UserId { get; set; } = "";
    public string Platform { get; set; } = "instagram";
    /// <summary>image | video</summary>
    public string Kind { get; set; } = "image";
    public string? SourceUrl { get; set; }
    /// <summary>The ad this copy is for (one image = one ad), shown on that ad's page.</summary>
    public string? AdId { get; set; }
    /// <summary>What Claude saw (one sentence), shown above the copy.</summary>
    public string? Seen { get; set; }
    public string? Tone { get; set; }
    public string? Language { get; set; }
    public string? Notes { get; set; }
    public bool Hashtags { get; set; }
    public string? BrandKitId { get; set; }
    public List<CopyVariant> Variants { get; set; } = [];
    public string? Model { get; set; }
    /// <summary>Estimated Claude cost in USD at list prices (you pay Anthropic directly).</summary>
    public decimal EstimatedCostUsd { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

