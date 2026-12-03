using System.Net.Http.Headers;
using System.Text.Json;
using BackdropAds.Api.Domain;

namespace BackdropAds.Api.Services.Providers;

/// <summary>
/// ByteDance Seedance 2.5 via the BytePlus Ark API (reference images, multi-scene continuity, native audio) —
/// POST /contents/generations/tasks, then poll the task until succeeded.
/// Endpoint/model overridable via AI:Seedance:BaseUrl / AI:Seedance:Model.
/// Only attempted when AI:Seedance:ApiKey is configured.
/// </summary>
public class SeedanceProvider(IHttpClientFactory httpClientFactory, IConfiguration configuration, MediaStore mediaStore) : IVideoModelProvider
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan PollTimeout = TimeSpan.FromMinutes(8);

    public virtual string Name => "seedance";
    public bool IsConfigured => !string.IsNullOrWhiteSpace(configuration["AI:Seedance:ApiKey"]);

    protected IConfiguration Config => configuration;
    protected virtual string ModelId => configuration["AI:Seedance:Model"] is { Length: > 0 } m ? m : ModelDefaults.Seedance;
    protected virtual bool Supports1080p => true;

    public async Task<GeneratedMedia> GenerateAsync(Brief brief, MediaSpec spec, CancellationToken cancellationToken = default)
    {
        var apiKey = configuration["AI:Seedance:ApiKey"];
        var baseUrl = (configuration["AI:Seedance:BaseUrl"] is { Length: > 0 } configured ? configured : "https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks").TrimEnd('/');
        var model = ModelId;
        var client = httpClientFactory.CreateClient();

        var ratio = spec.AspectRatio is "16:9" or "9:16" or "1:1" or "4:3" or "3:4" or "21:9" ? spec.AspectRatio : "9:16";
        var duration = Math.Clamp(spec.DurationSeconds ?? 10, 4, 15);
        var resolution = Supports1080p && spec.Quality == "high" ? "1080p" : "720p";

        // Attached photos go along as reference images (role reference_image: the prompt says how to use them; ratio and
        // duration stay free). A public https link (Azure Blob Storage) is enough; files in local folder storage go
        // inline as base64.
        var content = new List<object>();
        var references = new List<object>();
        foreach (var url in VideoReferences.UrlsOf(brief))
        {
            string? image = url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ? url
                : mediaStore.IsOwn(url) && await mediaStore.TryReadOwnAsync(url, cancellationToken) is { } f && f.MimeType.StartsWith("image/")
                    ? $"data:{f.MimeType};base64,{Convert.ToBase64String(f.Bytes)}"
                    : null;
            if (image is not null) references.Add(new { type = "image_url", image_url = new { url = image }, role = "reference_image" });
            if (references.Count >= VideoReferences.Max) break;
        }
        content.Add(new { type = "text", text = spec.Prompt + VideoReferences.Note(references.Count, atNames: true) });
        content.AddRange(references);

        // ModelArk Seedance 2.x: generation settings are top-level fields. Note: Seedance 2.5 renders 1080p as
        // 10-bit HEVC, which a few older browsers can't play; 720p is plain H.264.
        using var start = new HttpRequestMessage(HttpMethod.Post, baseUrl);
        start.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        start.Content = JsonContent.Create(new
        {
            model,
            content,
            ratio,
            duration,
            resolution,
            generate_audio = true,
            watermark = false,
        });

        using var startResponse = await client.SendAsync(start, cancellationToken);
        startResponse.EnsureSuccessStatusCode();

        string taskId;
        using (var json = JsonDocument.Parse(await startResponse.Content.ReadAsStringAsync(cancellationToken)))
            taskId = json.RootElement.GetProperty("id").GetString()
                ?? throw new InvalidOperationException("Seedance did not return a task id.");

        var deadline = DateTimeOffset.UtcNow + PollTimeout;
        while (DateTimeOffset.UtcNow < deadline)
        {
            await Task.Delay(PollInterval, cancellationToken);

            using var poll = new HttpRequestMessage(HttpMethod.Get, $"{baseUrl}/{taskId}");
            poll.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
            using var pollResponse = await ProviderHttp.TryPollAsync(client, poll, cancellationToken);
            if (pollResponse is null) continue; // temporary error — the job is still running
            pollResponse.EnsureSuccessStatusCode();

            using var json = JsonDocument.Parse(await pollResponse.Content.ReadAsStringAsync(cancellationToken));
            var status = json.RootElement.GetProperty("status").GetString();
            if (status is "failed" or "cancelled")
                throw new InvalidOperationException($"Seedance task ended with status '{status}'.");
            if (status == "succeeded")
            {
                var url = json.RootElement.GetProperty("content").GetProperty("video_url").GetString();
                return new GeneratedMedia { Url = url, Model = Name, DurationSeconds = duration };
            }
        }

        throw new TimeoutException("Seedance video generation did not complete in time.");
    }
}

/// <summary>Seedance 2.5 Flash — same BytePlus API, cheaper and quicker, 720p only. Model via AI:Seedance:FlashModel.</summary>
public class SeedanceFlashProvider(IHttpClientFactory httpClientFactory, IConfiguration config, MediaStore mediaStore)
    : SeedanceProvider(httpClientFactory, config, mediaStore)
{
    public override string Name => "seedance-flash";
    protected override string ModelId => Config["AI:Seedance:FlashModel"] is { Length: > 0 } m ? m : ModelDefaults.SeedanceFlash;
    protected override bool Supports1080p => false;
}
