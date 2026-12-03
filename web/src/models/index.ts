// Types mirror API_CONTRACT.md in the project_ads_creator_api repo.

export type Platform =
  | "instagram"
  | "facebook"
  | "tiktok"
  | "youtube"
  | "pinterest"
  | "googleDisplay";

export type Placement =
  | "feed"
  | "story"
  | "reel"
  | "short"
  | "video"
  | "pin"
  | "display";

export type CreativeType = "image" | "video" | "carousel";

export type AsyncStatus = "processing" | "completed" | "failed";
export type AdStatus = "draft" | "ready";

export interface Brief {
  productName: string;
  productUrl?: string | null;
  productDescription?: string | null;
  targetAudience: string;
  targetMarket: string;
  language: string;
  tone: string;
  offer?: string | null;
  keyBenefit: string;
  callToAction: string;
  referenceCreativeUrl?: string | null;
  /** more reference images after referenceCreativeUrl, in order (image 2, image 3, …) */
  referenceImageUrls?: string[];
  /** attached PDFs / text — an LLM reads them first; only its notes reach the image/video prompt */
  documentUrls?: string[];
  requiredText?: string | null;
  prohibitedClaims?: string | null;
  /** text on the image: true/undefined = a headline, false = none */
  textOnImage?: boolean | null;
}

/** Draft returned by a website scan — reviewed by the user before saving. */
export interface BrandScanResult {
  sourceUrl: string;
  brandName: string;
  logoUrl?: string | null;
  logoCandidates: string[];
  colors: string[];
  fonts: string[];
  context?: string | null;
}

export interface ConceptVideo {
  durationSeconds: number;
  voiceover: string;
  captions: string[];
}

export interface CarouselSlide {
  id: string;
  order: number;
  imageSeed: string;
  headline: string;
  text: string;
}

export interface Concept {
  id: string;
  generationId: string;
  creativeType: CreativeType;
  aspectRatio: string;
  hook: string;
  primaryText: string;
  callToAction: string;
  score: number;
  imageSeed: string;
  palette: string[];
  video?: ConceptVideo | null;
  slides?: CarouselSlide[] | null;
  /** the ad this concept is (every finished image or video is one) */
  adId?: string | null;
  /** which model produced it: "mock", "gpt-image-flare", "nano-banana", "seedance", "gemini-omni-flash" (older ads may name a retired model) */
  model?: string | null;
  /** real media URL from a provider; null in mock mode (render from imageSeed) */
  mediaUrl?: string | null;
  /** refine loop: the concept this one was edited from (null for originals) */
  parentConceptId?: string | null;
  /** 1 for originals, parent + 1 per refinement */
  version?: number;
  /** the instruction that produced this version */
  editInstruction?: string | null;
}

/** One saved state of an ad's creative — the refine loop's history. */
export interface AdVersion {
  id: string;
  version: number;
  imageSeed: string;
  palette: string[];
  mediaUrl?: string | null;
  model: string;
  editInstruction?: string | null;
  createdAt: string;
}

export interface Generation {
  id: string;
  platform: Platform;
  placement: Placement;
  creativeType: CreativeType;
  aspectRatio: string;
  brief: Brief;
  roastId?: string | null;
  templateId?: string | null;
  /** product anchor this generation was built from */
  productId?: string | null;
  conceptCount?: number;
  styleId?: string | null;
  quality?: "standard" | "high";
  /** model picked for this generation ("auto" by default); concepts record the model actually used */
  model?: string;
  durationSeconds?: number | null;
  /** estimated provider cost in USD: the quote while it runs, then what really ran */
  estimatedCostUsd?: number;
  /** why it (or part of it) failed */
  error?: string | null;
  /** the ad it was started from with a changed prompt */
  sourceAdId?: string | null;
  /** a working model to try instead when the picked one failed (catalog id) */
  suggestedModel?: string | null;
  status: AsyncStatus;
  createdAt: string;
  concepts: Concept[];
  /** the chats under its images: one thread per image (threadId = the first version's concept id) */
  chat?: ImageChatTurn[];
}

/** One message in the chat under a single image. */
export interface ImageChatTurn {
  id: string;
  /** generations: the image's first version (concept id); null on ads */
  threadId?: string | null;
  role: "user" | "assistant";
  text: string;
  /** AI asked before editing: answers to tap */
  options?: string[] | null;
  /** the version this turn produced */
  version?: number | null;
  createdAt: string;
}

export interface Ad {
  id: string;
  name: string;
  platform: Platform;
  placement: Placement;
  creativeType: CreativeType;
  aspectRatio: string;
  status: AdStatus;
  hook: string;
  primaryText: string;
  callToAction: string;
  imageSeed: string;
  palette: string[];
  video?: ConceptVideo | null;
  slides?: CarouselSlide[] | null;
  score?: number | null;
  /** real media carried over from the saved concept; null in mock mode */
  mediaUrl?: string | null;
  /** product anchor, carried from the generation */
  productId?: string | null;
  model?: string;
  /** refine history, oldest first; empty until the first refinement */
  versions?: AdVersion[];
  currentVersion?: number;
  /** the chat under the image */
  chat?: ImageChatTurn[];
  /** the folder it's saved in, if any */
  folderId?: string | null;
  /** the user's own version label ("v1", "v2"…), shown on the card */
  versionTag?: string | null;
  createdAt: string;
  // One ad = one generated image or video, made once and never changed.
  /** the generation it came from (its settings) */
  generationId?: string | null;
  conceptId?: string | null;
  /** the prompt that made it (what was written, or the edit instruction) */
  prompt?: string | null;
  /** the ad it was made from (edited, or its prompt changed) */
  parentAdId?: string | null;
  /** the model picked when it was made ("auto", "nano-banana-pro"…) */
  modelPicked?: string | null;
  quality?: "standard" | "high" | null;
  durationSeconds?: number | null;
}

export type FolderColor = "violet" | "pink" | "lime" | "sky" | "honey" | "mint";

/** A folder of saved ads; folders nest through parentId (null = top level). */
export interface Folder {
  id: string;
  parentId?: string | null;
  name: string;
  color: FolderColor;
  position: number;
  createdAt: string;
  /** ads directly in this folder */
  adCount: number;
}

export interface RoastScores {
  hook: number;
  visual: number;
  offer: number;
  message: number;
  cta: number;
  platformFit: number;
}

export interface Recommendation {
  id: string;
  priority: number;
  title: string;
  problem: string;
  recommendation: string;
  improvedText?: string | null;
}

export interface ImprovedCopy {
  hook: string;
  primaryText: string;
  callToAction: string;
  imageSeed: string;
  palette: string[];
}

export interface Roast {
  id: string;
  adId?: string | null;
  sourceUrl?: string | null;
  sourceImageSeed: string;
  platform: Platform;
  targetMarket: string;
  language: string;
  status: AsyncStatus;
  createdAt: string;
  overallScore?: number | null;
  scores?: RoastScores | null;
  roastText?: string | null;
  recommendations?: Recommendation[] | null;
  improved?: ImprovedCopy | null;
}

export interface Template {
  id: string;
  name: string;
  platform: Platform;
  placement: Placement;
  creativeType: CreativeType;
  category: string;
  description: string;
  imageSeed: string;
  palette: string[];
  hook: string;
  callToAction: string;
}

export interface BrandKit {
  /** "primary" for the main kit; bk_xxx for additional kits */
  id?: string;
  brandName: string;
  logoUrl?: string | null;
  colors: string[];
  fonts: string[];
  tone: string;
  defaultCta: string;
  productInfo?: string | null;
  guidelines?: string | null;
  /** free-form brand context the AI reads before every generation */
  context?: string | null;
  websiteUrl?: string | null;
}

// ---- Workspaces, model catalog ----

/** A pickable generation model (GET /api/catalog). Costs are the provider's list price in USD — estimates. */
export interface AiModel {
  id: string;
  name: string;
  vendor: string;
  tagline: string;
  /** per image, or per second of video */
  costUsd: number;
  /** "high" quality: 2K images / 1080p video */
  costUsdHigh: number;
  unit: "image" | "second";
  durations: number[];
  defaultDuration: number;
  tags: string[];
  /** the model can't run without an attached photo (none on the menu today) */
  needsImage: boolean;
  /** uses attached photos (the Gemini / OpenAI image models; Seedance and Gemini Omni take them as video references) */
  acceptsImages?: boolean;
  /** false = its API key isn't set (Settings → System shows which one) */
  configured?: boolean;
}

export interface ModelMenu {
  image: AiModel[];
  video: AiModel[];
}

/** Top organization layer — one per brand / store / client. */
export interface Workspace {
  id: string;
  name: string;
  createdAt: string;
}

export interface WorkspaceList {
  workspaces: Workspace[];
  currentId: string;
  /** null = unlimited */
  limit: number | null;
}

export interface Catalog {
  models: ModelMenu;
  /** Pre-selected model per mode (API: AI:DefaultModels) — Nano Banana Pro for images. */
  defaultModels: { image: string; video: string };
  /** estimated provider cost of one image edit (refine, flow step) */
  editCostUsd: number;
  /** estimated cost of Analyze image, per picture / per clip */
  analysisCostUsd?: { image: number; video: number };
  /** estimated cost of Ad copy, per picture / per clip */
  adCopyCostUsd?: { image: number; video: number };
  /** demo mode: nothing is sent to a provider and results are placeholders */
  mockMode: boolean;
}

/** A product anchor: the hero image generations reference (Brand Kit → Products). */
export interface Product {
  id: string;
  name: string;
  notes?: string | null;
  sourceImageUrl?: string | null;
  heroImageUrl?: string | null;
  heroImageSeed: string;
  palette: string[];
  rebranded: boolean;
  model: string;
  createdAt: string;
}

/** A prompt saved to reuse in Create. */
export interface SavedPrompt {
  id: string;
  title: string;
  text: string;
  /** which kind of model it was written for */
  kind: "image" | "video";
  /** the image / video model it was written for ("nano-banana-pro"); null = any */
  targetModel?: string | null;
  /** the group it was written in; null = a prompt on its own */
  groupId?: string | null;
  position?: number;
  useCount: number;
  lastUsedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Prompts written together from one message ("3 photos: cosy, gift, sale"): one image each in Flows. */
export interface PromptGroup {
  id: string;
  name: string;
  kind: "image" | "video";
  ratio: string;
  targetModel?: string | null;
  targetModelName?: string | null;
  /** what the user asked for */
  message?: string | null;
  createdAt: string;
  prompts: SavedPrompt[];
}
