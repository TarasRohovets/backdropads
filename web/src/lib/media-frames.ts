/**
 * Turns a picture or a clip into the JPEG frames Analyze image sends to the API. Claude reads images only, so a video is
 * sampled here in the browser: evenly spaced frames, small enough that a whole clip stays well under a few megabytes.
 */

export interface Frames {
  kind: "image" | "video";
  /** base64 JPEGs, without the data: prefix */
  frames: string[];
  /** seconds into the clip, one per frame (videos) */
  times: number[];
  durationSeconds: number | null;
  /** the first frame, as a data URL, for a preview */
  preview: string;
}

const toJpeg = (source: CanvasImageSource, width: number, height: number, maxSide: number, quality: number) => {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't read images.");
  ctx.fillStyle = "#fff"; // transparent PNGs get a white background, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
};

const strip = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);

export async function imageFrames(file: File): Promise<Frames> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That image couldn't be opened."));
      el.src = url;
    });
    // 1568 px on the long side is the most Claude looks at; JPEG keeps it to a few hundred KB.
    const jpeg = toJpeg(img, img.naturalWidth, img.naturalHeight, 1568, 0.85);
    return { kind: "image", frames: [strip(jpeg)], times: [], durationSeconds: null, preview: jpeg };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const seek = (video: HTMLVideoElement, t: number) =>
  new Promise<void>((resolve, reject) => {
    const done = () => { video.removeEventListener("seeked", done); resolve(); };
    video.addEventListener("seeked", done);
    video.onerror = () => reject(new Error("That video couldn't be read."));
    video.currentTime = t;
  });

export async function videoFrames(file: File, count = 8): Promise<Frames> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("This browser can't play that video. Try an MP4."));
    });
    // Some recordings report an unknown length until the end has been read.
    if (!Number.isFinite(video.duration)) {
      await seek(video, 1e7).catch(() => undefined);
      await seek(video, 0);
    }
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    if (!duration) throw new Error("That video seems to be empty.");
    const n = duration < 3 ? 3 : count;
    const times = Array.from({ length: n }, (_, i) => Math.min(duration - 0.05, ((i + 0.5) * duration) / n));
    const frames: string[] = [];
    let preview = "";
    for (const t of times) {
      await seek(video, Math.max(0, t));
      const jpeg = toJpeg(video, video.videoWidth, video.videoHeight, 768, 0.72);
      if (!preview) preview = jpeg;
      frames.push(strip(jpeg));
    }
    return { kind: "video", frames, times: times.map((t) => Math.round(t * 10) / 10), durationSeconds: Math.round(duration * 10) / 10, preview };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

/**
 * An image that is already online (a generated ad, an upload): fetched through the site's own image optimizer, which is
 * same-origin (so the canvas may read it) and already scaled down, then turned into a frame.
 */
export async function urlFrames(url: string): Promise<Frames> {
  // Our own media (/media/…) is same-origin already; anything else goes through the optimizer first.
  const optimized = `/_next/image?url=${encodeURIComponent(url)}&w=1920&q=85`;
  const tries = url.startsWith("/") ? [url, optimized] : [optimized, url];
  for (const src of tries) {
    try {
      const res = await fetch(src);
      if (!res.ok) continue;
      const blob = await res.blob();
      if (!blob.type.startsWith("image/")) continue;
      return await imageFrames(new File([blob], "image", { type: blob.type }));
    } catch {
      // try the next way
    }
  }
  throw new Error("That image couldn't be loaded.");
}

export const isVideoFile =(f: File) => f.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(f.name);
export const isImageFile = (f: File) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name);
