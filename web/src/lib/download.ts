import { api } from "@/api/client";

/** Saves a file through a hidden link (the browser keeps the current page). */
function save(href: string, fileName?: string) {
  const a = document.createElement("a");
  a.href = href;
  if (fileName) a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const extOf = (url: string) => (url.split(/[?#]/)[0].match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? "png").toLowerCase();
const slug = (s?: string) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "backdropads";

/**
 * Downloads a generated image or video as a file (no new tab). Our media gets a short-lived link from the API that
 * tells the browser to save it; anything else is fetched and saved locally, and only opens in a tab as a last resort.
 * `name` becomes the file name ("Summer sale" → summer-sale-1a2b3c.png).
 */
export async function downloadMedia(url: string, name?: string): Promise<void> {
  try {
    const { data } = await api.get<{ url: string; direct?: boolean }>("/media/download", { params: { url, name } });
    if (data.direct !== false) {
      save(data.url);
      return;
    }
  } catch {
    // not our file (or the API is down): try the browser's own copy below
  }
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) throw new Error(String(res.status));
    const blob = URL.createObjectURL(await res.blob());
    save(blob, `${slug(name)}.${extOf(url)}`);
    setTimeout(() => URL.revokeObjectURL(blob), 30_000);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}
