import { api } from "./client";
import type { SavedPrompt } from "@/models";

export interface AnalysisSection {
  heading: string;
  text: string;
}

/** Analyze image / video: what Claude saw in a picture or clip, kept so it can be reused like a saved prompt. */
export interface MediaAnalysis {
  id: string;
  kind: "image" | "video";
  sourceUrl?: string | null;
  durationSeconds?: number | null;
  focus?: string | null;
  title: string;
  summary: string;
  sections: AnalysisSection[];
  /** a prompt that recreates the look for an ad (image prompt, or video prompt for videos) */
  prompt: string;
  model?: string | null;
  /** estimated provider cost in USD (when the API reports it) */
  estimatedCostUsd?: number;
  useCount: number;
  createdAt: string;
}

export interface AnalyzeRequest {
  kind: "image" | "video";
  /** JPEG frames as base64 (one for an image) */
  frames: string[];
  frameTimes?: number[];
  durationSeconds?: number | null;
  sourceUrl?: string | null;
  focus?: string | null;
}

export const AnalysesApi = {
  list: async (): Promise<MediaAnalysis[]> => (await api.get<MediaAnalysis[]>("/media-analyses")).data,
  get: async (id: string): Promise<MediaAnalysis> => (await api.get<MediaAnalysis>(`/media-analyses/${id}`)).data,
  /** Claude Opus can take a while on a video: allow two minutes. */
  analyze: async (body: AnalyzeRequest): Promise<MediaAnalysis> =>
    (await api.post<MediaAnalysis>("/media-analyses", body, { timeout: 120_000 })).data,
  update: async (id: string, body: { title?: string; prompt?: string }): Promise<MediaAnalysis> =>
    (await api.put<MediaAnalysis>(`/media-analyses/${id}`, body)).data,
  use: async (id: string): Promise<MediaAnalysis> => (await api.post<MediaAnalysis>(`/media-analyses/${id}/use`)).data,
  remove: async (id: string): Promise<void> => {
    await api.delete(`/media-analyses/${id}`);
  },
};

/** An analysis as a saved prompt, so Create and the prompt pickers can use it the same way. */
export const analysisAsPrompt = (a: MediaAnalysis): SavedPrompt => ({
  id: a.id,
  title: a.title,
  text: a.prompt,
  kind: a.kind,
  targetModel: null,
  groupId: null,
  useCount: a.useCount,
  createdAt: a.createdAt,
  updatedAt: a.createdAt,
});

/** True for ids of analyses (they start with "ana_"). */
export const isAnalysisId = (id: string) => id.startsWith("ana_");
