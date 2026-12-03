namespace BackdropAds.Api.Domain;

public enum ModelKind { Image, Video }

/// <summary>
/// A user-pickable generation model. `CostUsd` / `CostUsdHigh` are the provider's list price per unit
/// (per image, or per second of video) at standard / high quality (images: 2K or high detail, video: 1080p).
/// They only feed the cost estimates shown in the app — you pay your AI providers directly.
/// `Id` doubles as the provider name in ProviderRouter.
/// </summary>
public sealed record AiModel(
    string Id,
    ModelKind Kind,
    string Name,
    string Vendor,
    string Tagline,
    decimal CostUsd,
    decimal CostUsdHigh,
    string[] Tags,
    int[]? Durations = null,
    int DefaultDuration = 0,
    bool NeedsImage = false);

/// <summary>
/// The model menu. Ids name a model family, not a version ("gpt-image-flare", "nano-banana"): the version each
/// one runs is a setting (see ModelDefaults), so a newer release is a settings change — by hand or with
/// "Update models". Names and list prices below are for the versions this release ships with (checked Dec 2026
/// against OpenAI, the Google Gemini API and BytePlus ModelArk); treat prices as estimates.
/// Three providers (OpenAI, Google, BytePlus): three image models and three video models, plus Auto.
/// </summary>
public static class ModelCatalog
{
    public const string Auto = "auto";

    /// <summary>Estimated provider cost of one image edit (refine, flow step) — Nano Banana at 1K.</summary>
    public const decimal EditCostUsd = 0.034m;

    private static readonly int[] LongDurations = [5, 10, 15];

    public static readonly AiModel[] All =
    [
        // ---- Images — cost per image: 1K standard / 2K or high ------------------------------------
        new(Auto, ModelKind.Image, "Auto", "BackdropAds", "Best model for the job, with automatic fallback",
            0.053m, 0.211m, ["Recommended"]),                                    // GPT Image Flare → Nano Banana
        new("gpt-image-flare", ModelKind.Image, "GPT Image 2.6 Flare", "OpenAI", "OpenAI's fast model — sharp text and layouts, great for ad copy",
            0.053m, 0.211m, ["Best text"]),                                      // medium / high, 1024²
        new("nano-banana", ModelKind.Image, "Nano Banana 2.1", "Google", "Google's everyday model — fast, photoreal, strong product consistency",
            0.0336m, 0.0504m, ["Fast"]),                                         // 1K / 2K
        new("nano-banana-pro", ModelKind.Image, "Nano Banana Pro", "Google", "Highest fidelity and reasoning for complex scenes",
            0.134m, 0.134m, ["Premium"]),                                        // 1K and 2K same price

        // ---- Video — cost per second: 720p / 1080p -------------------------------------------------
        new(Auto, ModelKind.Video, "Auto", "BackdropAds", "Best model for the job, with automatic fallback",
            0.231m, 0.569m, [], LongDurations, 10),                             // Gemini Omni Flash → Seedance (priced for the fallback)
        new("gemini-omni-flash", ModelKind.Video, "Gemini Omni 1.2 Flash", "Google", "Google's video model with native audio — best results, lowest price per second",
            0.07m, 0.104m, ["Recommended", "Cheapest"], LongDurations, 10),
        new("seedance", ModelKind.Video, "Seedance 2.5", "ByteDance", "ByteDance's newest video model — sharper motion and detail, native audio",
            0.231m, 0.569m, ["Premium"], LongDurations, 10),                    // BytePlus ModelArk: 5 s 720p $1.156, 1080p $2.843
        new("seedance-flash", ModelKind.Video, "Seedance 2.5 Flash", "ByteDance", "Seedance 2.5, quicker and cheaper (720p), native audio",
            0.151m, 0.151m, ["Fast"], LongDurations, 10),                       // no 1080p
    ];

    /// <summary>
    /// Models taken off the menu (Dec 2026: fal, Kling and GPT Image Sunburst). Saved prompts, flows, defaults and
    /// old generations may still name them: they run on the replacement, and keep their name for display.
    /// </summary>
    private static readonly Dictionary<string, (string Name, string ReplacedBy)> Retired = new(StringComparer.OrdinalIgnoreCase)
    {
        ["gpt-image-sunburst"] = ("GPT Image Sunburst", "gpt-image-flare"),
        ["seedream"] = ("Seedream", "nano-banana-pro"),
        ["seedream-flash"] = ("Seedream Flash", "nano-banana"),
        ["flux"] = ("FLUX", "nano-banana"),
        ["kling"] = ("Kling", "seedance"),
        ["wan"] = ("Wan", "gemini-omni-flash"),
        ["omnihuman"] = ("OmniHuman", "seedance"),
    };

    /// <summary>Display name of a model that is no longer offered ("kling" → "Kling"); null for anything else.</summary>
    public static string? RetiredName(string? id) => id is not null && Retired.TryGetValue(id, out var r) ? r.Name : null;

    /// <summary>
    /// The name to show for a model: the one "Update models" saved when it moved the family to a newer version
    /// (AI:ModelNames:{id}), otherwise the name of the version this release ships with.
    /// </summary>
    public static string DisplayName(IConfiguration configuration, string id, ModelKind? kind = null)
    {
        if (RetiredName(id) is { } retired) return retired;
        if (!string.Equals(id, Auto, StringComparison.OrdinalIgnoreCase)
            && configuration[$"AI:ModelNames:{id}"] is { Length: > 0 } updated) return updated;
        var model = kind is { } k ? Find(k, id) : All.FirstOrDefault(m => string.Equals(m.Id, id, StringComparison.OrdinalIgnoreCase));
        return model?.Name ?? id;
    }

    /// <summary>The catalog model for an id (a retired id finds its replacement); null when the id is unknown.</summary>
    public static AiModel? Find(ModelKind kind, string? id)
    {
        var wanted = string.IsNullOrWhiteSpace(id) ? Auto : id;
        if (Retired.TryGetValue(wanted, out var retired)) wanted = retired.ReplacedBy;
        return All.FirstOrDefault(m => m.Kind == kind && string.Equals(m.Id, wanted, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>Auto: walks the configured provider chain.</summary>
    public static AiModel Default(ModelKind kind) => Find(kind, Auto)!;

    /// <summary>Pre-selected model for new generations and flow outputs (AI:DefaultModels:Image / Video).</summary>
    public static string DefaultImageModel { get; private set; } = "nano-banana-pro";
    public static string DefaultVideoModel { get; private set; } = "gemini-omni-flash";

    /// <summary>Set at startup from config; unknown ids are ignored.</summary>
    public static void ConfigureDefaults(string? image, string? video)
    {
        if (Find(ModelKind.Image, image) is { } i && !string.IsNullOrWhiteSpace(image)) DefaultImageModel = i.Id;
        if (Find(ModelKind.Video, video) is { } v && !string.IsNullOrWhiteSpace(video)) DefaultVideoModel = v.Id;
    }

    /// <summary>The model a generation uses when it doesn't name one.</summary>
    public static AiModel Preferred(ModelKind kind) =>
        Find(kind, kind == ModelKind.Image ? DefaultImageModel : DefaultVideoModel) ?? Default(kind);

    public static IEnumerable<AiModel> OfKind(ModelKind kind) => All.Where(m => m.Kind == kind);

    /// <summary>Image models that take attached photos as input (Gemini / OpenAI edit route).</summary>
    public static readonly HashSet<string> PhotoInputModels =
        new(StringComparer.OrdinalIgnoreCase) { Auto, "gpt-image-flare", "nano-banana", "nano-banana-pro" };

    /// <summary>Video models that take attached photos as reference images (Seedance's reference_image, Gemini Omni's image input).</summary>
    public static readonly HashSet<string> VideoPhotoModels =
        new(StringComparer.OrdinalIgnoreCase) { Auto, "seedance", "seedance-flash", "gemini-omni-flash" };

    /// <summary>True when the model uses attached photos (photo-input image models, and video models with reference images).</summary>
    public static bool AcceptsImages(AiModel m) => m.NeedsImage
        || (m.Kind == ModelKind.Image ? PhotoInputModels.Contains(m.Id) : VideoPhotoModels.Contains(m.Id));

    public static bool IsHigh(string? quality) => string.Equals(quality, "high", StringComparison.OrdinalIgnoreCase);

    /// <summary>Snap a requested length to the model's allowed durations (nearest, ties go shorter).</summary>
    public static int Duration(AiModel model, int? requested)
    {
        if (model.Durations is not { Length: > 0 } options) return 0;
        if (requested is null) return model.DefaultDuration;
        return options.OrderBy(d => Math.Abs(d - requested.Value)).ThenBy(d => d).First();
    }

    /// <summary>Estimated provider cost of one image / one clip.</summary>
    public static decimal UnitCostUsd(AiModel model, string? quality, int durationSeconds)
    {
        var rate = IsHigh(quality) ? model.CostUsdHigh : model.CostUsd;
        return model.Kind == ModelKind.Video ? rate * Math.Max(1, durationSeconds) : rate;
    }

    public static decimal CostUsd(AiModel model, string? quality, int durationSeconds, int count) =>
        UnitCostUsd(model, quality, durationSeconds) * Math.Max(1, count);
}

