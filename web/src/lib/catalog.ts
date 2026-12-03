import type { AiModel, Catalog, ModelMenu } from "@/models";

const LONG = [5, 10, 15];

function m(id: string, name: string, vendor: string, tagline: string, costUsd: number, costUsdHigh: number, tags: string[]): AiModel {
  return { id, name, vendor, tagline, costUsd, costUsdHigh, unit: "image", durations: [], defaultDuration: 0, tags, needsImage: false };
}

function v(id: string, name: string, vendor: string, tagline: string, costUsd: number, costUsdHigh: number, tags: string[], durations: number[], defaultDuration: number): AiModel {
  return { id, name, vendor, tagline, costUsd, costUsdHigh, unit: "second", durations, defaultDuration, tags, needsImage: false };
}

/**
 * Mirror of GET /api/catalog. The API is the source of truth — this is only the first-paint fallback;
 * `useCatalog()` swaps in the live catalog (which also knows which models have an API key).
 */
export const DEFAULT_CATALOG: Catalog = {
  defaultModels: { image: "nano-banana-pro", video: "gemini-omni-flash" },
  editCostUsd: 0.034,
  analysisCostUsd: { image: 0.06, video: 0.09 },
  adCopyCostUsd: { image: 0.08, video: 0.11 },
  mockMode: false,
  models: {
    image: [
      m("auto", "Auto", "BackdropAds", "Best model for the job, with automatic fallback", 0.053, 0.211, ["Recommended"]),
      m("gpt-image-flare", "GPT Image 2.6 Flare", "OpenAI", "OpenAI's fast model — sharp text and layouts, great for ad copy", 0.053, 0.211, ["Best text"]),
      m("nano-banana", "Nano Banana 2.1", "Google", "Google's everyday model — fast, photoreal, strong product consistency", 0.0336, 0.0504, ["Fast"]),
      m("nano-banana-pro", "Nano Banana Pro", "Google", "Highest fidelity and reasoning for complex scenes", 0.134, 0.134, ["Premium"]),
    ],
    video: [
      v("auto", "Auto", "BackdropAds", "Best model for the job, with automatic fallback", 0.231, 0.569, [], LONG, 10),
      v("gemini-omni-flash", "Gemini Omni 1.2 Flash", "Google", "Google's video model with native audio — best results, lowest price per second; works with just a Google key", 0.07, 0.104, ["Recommended", "Cheapest"], LONG, 10),
      v("seedance", "Seedance 2.5", "ByteDance", "ByteDance's newest video model — sharper motion and detail, native audio", 0.231, 0.569, ["Premium"], LONG, 10),
      v("seedance-flash", "Seedance 2.5 Flash", "ByteDance", "Seedance 2.5, quicker and cheaper (720p), native audio", 0.151, 0.151, ["Fast"], LONG, 10),
    ],
  },
};

/** "$0.13", "$1.60", "$0.007" — an estimate at the provider's list price. */
export const usd = (amount: number): string =>
  amount === 0 ? "$0" : amount < 0.01 ? `$${amount.toFixed(3)}` : `$${amount.toFixed(2)}`;

/** Image models that take attached photos as input (mirrors the API's PhotoInputModels). */
const PHOTO_INPUT_MODELS = new Set(["auto", "gpt-image-flare", "nano-banana", "nano-banana-pro"]);

/** Video models that take attached photos as reference images (mirrors the API's VideoPhotoModels). */
const VIDEO_PHOTO_MODELS = new Set(["auto", "gemini-omni-flash", "seedance", "seedance-flash"]);

/** True when the model actually uses attached photos. */
export const modelUsesPhotos = (m: AiModel): boolean =>
  m.acceptsImages ?? (m.needsImage || (m.unit === "image" ? PHOTO_INPUT_MODELS.has(m.id) : VIDEO_PHOTO_MODELS.has(m.id)));

/** The model new generations start on (images: Nano Banana Pro). */
export const defaultModelId = (catalog: Catalog, mode: "image" | "video"): string =>
  catalog.defaultModels?.[mode] ?? DEFAULT_CATALOG.defaultModels[mode];

export const findModel = (menu: ModelMenu, mode: "image" | "video", id?: string | null): AiModel =>
  menu[mode].find((x) => x.id === (id || "auto")) ?? menu[mode][0];

/** False for video models that make 720p only (the Flash ones): their "1080p" would change nothing. */
export const hasHighQuality = (m: AiModel): boolean => m.unit !== "second" || m.costUsdHigh !== m.costUsd;

/** Estimated provider cost (USD) of one image, or one clip of `seconds`. */
export const modelUnitCost = (model: AiModel, quality: "standard" | "high" | string | null | undefined, seconds?: number | null): number => {
  const rate = quality === "high" ? model.costUsdHigh : model.costUsd;
  return model.unit === "second" ? rate * (seconds || model.defaultDuration || 1) : rate;
};

/** Snap a length to the model's allowed ones (nearest, ties go shorter). */
export const snapDuration = (model: AiModel, seconds?: number | null): number => {
  if (!model.durations.length) return 0;
  if (!seconds) return model.defaultDuration;
  return [...model.durations].sort((a, b) => Math.abs(a - seconds) - Math.abs(b - seconds) || a - b)[0];
};
