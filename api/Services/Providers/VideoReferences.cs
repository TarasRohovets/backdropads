using BackdropAds.Api.Domain;

namespace BackdropAds.Api.Services.Providers;

/// <summary>
/// Photos attached to a video generation go to the video model as reference images. How they are used (the person,
/// the product, the scene, the first frame) is up to the prompt, so they are passed as references, not as a fixed
/// first frame. At most 4, and only the workspace's own media (uploads, earlier results).
/// </summary>
public static class VideoReferences
{
    public const int Max = 4;
    private const int MaxInlineBytes = 7_000_000;

    /// <summary>The attached photos, in order (the first one first), without duplicates.</summary>
    public static List<string> UrlsOf(Brief brief) =>
        new[] { brief.ReferenceCreativeUrl }.Concat(brief.ReferenceImageUrls ?? [])
            .Where(u => !string.IsNullOrWhiteSpace(u)).Select(u => u!.Trim()).Distinct().Take(Max).ToList();

    /// <summary>Each photo's bytes and type (our own media only, images only, not too large for an inline request).</summary>
    public static async Task<List<(byte[] Bytes, string MimeType)>> ReadAsync(MediaStore media, Brief brief, CancellationToken ct)
    {
        var images = new List<(byte[] Bytes, string MimeType)>();
        foreach (var url in UrlsOf(brief))
            if (media.IsOwn(url) && await media.TryReadOwnAsync(url, ct) is { } f && f.MimeType.StartsWith("image/") && f.Bytes.Length <= MaxInlineBytes)
                images.Add(f);
        return images;
    }

    /// <summary>The line added to the prompt so the model knows what the images are.</summary>
    public static string Note(int count, bool atNames) => count == 0 ? "" :
        atNames
            ? $"\n\nReference image{(count == 1 ? "" : "s")}: {string.Join(", ", Enumerable.Range(1, count).Select(i => $"@Image {i}"))} " +
              $"— the photo{(count == 1 ? "" : "s")} the user attached. Use {(count == 1 ? "it" : "them")} as the prompt above says."
            : $"\n\nThe attached image{(count == 1 ? " is the photo" : "s are the photos")} the user added. Use {(count == 1 ? "it" : "them")} as the prompt above says.";
}
