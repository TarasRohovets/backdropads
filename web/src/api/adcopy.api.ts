import { api } from "./client";

export interface CopyField {
  key: string;
  label: string;
  limit: number;
  multiline: boolean;
  hint?: string | null;
}

export interface CopyPlatform {
  id: string;
  name: string;
  /** what the text is called there: Caption, Ad text, Product page… */
  kind: string;
  fields: CopyField[];
  minTags: number;
  maxTags: number;
  guidance: string;
}

export interface CopyVariant {
  fields: Record<string, string>;
  hashtags: string[];
}

/** Ad copy Claude Opus wrote for one image or clip, for one platform. */
export interface AdCopy {
  id: string;
  platform: string;
  kind: "image" | "video";
  sourceUrl?: string | null;
  /** the ad this copy was written for */
  adId?: string | null;
  seen?: string | null;
  tone?: string | null;
  language?: string | null;
  notes?: string | null;
  hashtags: boolean;
  brandKitId?: string | null;
  variants: CopyVariant[];
  model?: string | null;
  /** estimated provider cost in USD (when the API reports it) */
  estimatedCostUsd?: number;
  createdAt: string;
}

export interface WriteCopyRequest {
  kind: "image" | "video";
  frames: string[];
  frameTimes?: number[];
  sourceUrl?: string | null;
  /** link the copy to this ad */
  adId?: string | null;
  platform: string;
  tone?: string | null;
  language?: string | null;
  notes?: string | null;
  hashtags: boolean;
  variants: number;
  brandKitId?: string | null;
}

export const AdCopyApi = {
  platforms: async (): Promise<CopyPlatform[]> => (await api.get<CopyPlatform[]>("/ad-copy/platforms")).data,
  /** All copy, or the copy written for one ad. */
  list: async (adId?: string): Promise<AdCopy[]> => (await api.get<AdCopy[]>("/ad-copy", { params: adId ? { adId } : undefined })).data,
  get: async (id: string): Promise<AdCopy> => (await api.get<AdCopy>(`/ad-copy/${id}`)).data,
  write: async (body: WriteCopyRequest): Promise<AdCopy> => (await api.post<AdCopy>("/ad-copy", body, { timeout: 150_000 })).data,
  updateVariant: async (id: string, index: number, body: Partial<CopyVariant>): Promise<AdCopy> =>
    (await api.put<AdCopy>(`/ad-copy/${id}/variants/${index}`, body)).data,
  remove: async (id: string): Promise<void> => {
    await api.delete(`/ad-copy/${id}`);
  },
};

/** One version as plain text, ready to paste: each field on its own, then the hashtags. */
export const variantText = (platform: CopyPlatform | undefined, v: CopyVariant) => {
  const fields = (platform?.fields ?? Object.keys(v.fields).map((key) => ({ key, label: key }) as CopyField))
    .filter((f) => v.fields[f.key])
    .map((f) => (platform && platform.fields.length > 1 ? `${f.label}: ${v.fields[f.key]}` : v.fields[f.key]));
  if (v.hashtags.length) fields.push(v.hashtags.join(platform?.id === "shopify" ? ", " : " "));
  return fields.join("\n\n");
};
