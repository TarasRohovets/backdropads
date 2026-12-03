import { api } from "./client";
import type { Ad, AdStatus, CreativeType, Generation, Platform } from "@/models";

export interface AdFilters {
  platform?: Platform;
  creativeType?: CreativeType;
  status?: AdStatus;
  search?: string;
  folderId?: string;
}

export interface SaveAdRequest {
  generationId: string;
  conceptId: string;
  name?: string;
  /** save straight into this folder */
  folderId?: string;
}

export interface UpdateAdRequest {
  name?: string;
  hook?: string;
  primaryText?: string;
  callToAction?: string;
  palette?: string[];
  status?: AdStatus;
  /** move to this folder; "" = out of its folder */
  folderId?: string;
  /** version label like "v2"; "" = clear */
  versionTag?: string;
}

export const AdsApi = {
  list: async (filters: AdFilters = {}): Promise<Ad[]> => {
    const res = await api.get<Ad[]>("/ads", { params: filters });
    return res.data;
  },
  get: async (id: string): Promise<Ad> => {
    const res = await api.get<Ad>(`/ads/${id}`);
    return res.data;
  },
  save: async (body: SaveAdRequest): Promise<Ad> => {
    const res = await api.post<Ad>("/ads", body);
    return res.data;
  },
  update: async (id: string, body: UpdateAdRequest): Promise<Ad> => {
    const res = await api.put<Ad>(`/ads/${id}`, body);
    return res.data;
  },
  duplicate: async (id: string): Promise<Ad> => {
    const res = await api.post<Ad>(`/ads/${id}/duplicate`);
    return res.data;
  },
  remove: async (id: string): Promise<void> => {
    await api.delete(`/ads/${id}`);
  },
  /** Edit the ad's image with an instruction → a NEW ad made from this one. This ad never changes. */
  refine: async (id: string, instruction: string): Promise<Ad> => {
    const res = await api.post<Ad>(`/ads/${id}/refine`, { instruction });
    return res.data;
  },
  /** A new ad from this one with a changed prompt, same settings unless given. Returns the generation making it. */
  generate: async (id: string, body: { prompt: string; model?: string; quality?: string; durationSeconds?: number | null }): Promise<Generation> => {
    const res = await api.post<Generation>(`/ads/${id}/generate`, body);
    return res.data;
  },
  /** The chat under the ad's image: AI writes the edit (or asks first) and runs it → a NEW ad (`ad`) when it changed. */
  chat: async (
    id: string,
    body: { message: string; textModel?: string }
  ): Promise<{ reply: string; options?: string[] | null; changed: boolean; ad: Ad; byAi: boolean; model?: string | null }> => {
    const res = await api.post(`/ads/${id}/chat`, body);
    return res.data;
  },
  /** Roll back (or forward) to a saved version. */
  restoreVersion: async (id: string, version: number): Promise<Ad> => {
    const res = await api.post<Ad>(`/ads/${id}/versions/${version}/restore`);
    return res.data;
  },
};
