"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import {
  AtSign,
  Check,
  Clapperboard,
  Copy,
  Facebook,
  Hash,
  ImagePlus,
  Images,
  Instagram,
  Linkedin,
  Loader2,
  Music2,
  Pin,
  Search,
  ShoppingBag,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { AdCopyApi, variantText, type AdCopy, type CopyPlatform, type CopyVariant } from "@/api/adcopy.api";
import { AdsApi } from "@/api/ads.api";
import { UploadsApi } from "@/api/uploads.api";
import { BrandKitApi } from "@/api/brandkit.api";
import { apiError } from "@/api/client";
import { useCatalog } from "@/hooks/use-catalog";
import { DEFAULT_CATALOG, usd } from "@/lib/catalog";
import { imageFrames, isImageFile, isVideoFile, urlFrames, videoFrames, type Frames } from "@/lib/media-frames";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const PLATFORM_ICON: Record<string, React.ElementType> = {
  instagram: Instagram,
  tiktok: Music2,
  facebook: Facebook,
  linkedin: Linkedin,
  x: AtSign,
  pinterest: Pin,
  shopify: ShoppingBag,
  google: Search,
};
const TONES = ["Natural", "Friendly", "Bold", "Playful", "Luxury", "Professional", "Minimal", "Funny"];
const LANGUAGES = ["English", "German", "French", "Spanish", "Italian", "Dutch", "Portuguese", "Polish", "Ukrainian", "Swedish", "Danish", "Czech", "Turkish", "Japanese"];

type Media = { url: string | null; adId?: string | null; file: File | null; preview: string; kind: "image" | "video"; frames: Frames };

const pill = "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors";

function CopyButton({ text, label = "Copy", small = false }: { text: string; label?: string; small?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        } catch {
          toast.error("Couldn't copy — select the text instead.");
        }
      }}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
        small ? "h-7 px-2 text-[11px]" : "h-8 px-3 text-xs"
      )}
    >
      {done ? <Check className="h-3.5 w-3.5 text-mint" /> : <Copy className="h-3.5 w-3.5" />} {done ? "Copied" : label}
    </button>
  );
}

function VariantCard({ copy, platform, index, variant }: { copy: AdCopy; platform?: CopyPlatform; index: number; variant: CopyVariant }) {
  const fields = platform?.fields ?? Object.keys(variant.fields).map((key) => ({ key, label: key, limit: 0, multiline: true }));
  const tagJoin = platform?.id === "shopify" ? ", " : " ";
  return (
    <article className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card p-4">
      <header className="flex items-center justify-between gap-2">
        <p className="eyebrow">Version {index + 1}</p>
        <CopyButton text={variantText(platform, variant)} label="Copy all" />
      </header>
      <div className="mt-2 space-y-3">
        {fields
          .filter((f) => variant.fields[f.key])
          .map((f) => {
            const value = variant.fields[f.key];
            const over = f.limit > 0 && value.length > f.limit;
            return (
              <div key={f.key} className="group rounded-xl bg-secondary/40 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{f.label}</span>
                  <span className="flex items-center gap-1">
                    {f.limit > 0 && (
                      <span className={cn("font-mono text-[10px]", over ? "text-flame" : "text-muted-foreground")}>
                        {value.length}/{f.limit}
                      </span>
                    )}
                    <CopyButton text={value} small />
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed [overflow-wrap:anywhere]">{value}</p>
              </div>
            );
          })}
        {variant.hashtags.length > 0 && (
          <div className="rounded-xl bg-secondary/40 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {platform?.id === "shopify" ? "Product tags" : "Hashtags"}
              </span>
              <CopyButton text={variant.hashtags.join(tagJoin)} small />
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {variant.hashtags.map((h) => (
                <span key={h} className="max-w-full truncate rounded-full bg-iris/15 px-2 py-0.5 text-xs font-medium text-iris">
                  {h}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
      <span className="sr-only">{copy.id}</span>
    </article>
  );
}

export default function CopyPage() {
  const qc = useQueryClient();
  const catalog = useCatalog();
  const fileRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const platforms = useQuery({ queryKey: ["copy-platforms"], queryFn: () => AdCopyApi.platforms(), staleTime: Infinity });
  const copies = useQuery({ queryKey: ["ad-copies"], queryFn: () => AdCopyApi.list() });
  const ads = useQuery({ queryKey: ["ads"], queryFn: () => AdsApi.list() });
  const brandKits = useQuery({ queryKey: ["brand-kits"], queryFn: () => BrandKitApi.list() });

  const [source, setSource] = useState<"ads" | "upload">("ads");
  const [media, setMedia] = useState<Media | null>(null);
  const [reading, setReading] = useState(false);
  const [platformId, setPlatformId] = useState("instagram");
  const [tone, setTone] = useState("Natural");
  const [language, setLanguage] = useState("English");
  const [variants, setVariants] = useState(3);
  const [hashtags, setHashtags] = useState(true);
  const [brandKitId, setBrandKitId] = useState("none");
  const [notes, setNotes] = useState("");
  const [current, setCurrent] = useState<AdCopy | null>(null);
  const [q, setQ] = useState("");

  const platform = platforms.data?.find((p) => p.id === platformId);
  const byId = useMemo(() => new Map((platforms.data ?? []).map((p) => [p.id, p])), [platforms.data]);
  const madeImages = useMemo(
    () =>
      (ads.data ?? [])
        .filter((a) => a.creativeType !== "video" && a.mediaUrl)
        .map((a) => ({ url: a.mediaUrl!, name: a.name, at: a.createdAt, adId: a.id }))
        .sort((x, y) => +new Date(y.at) - +new Date(x.at))
        .slice(0, 36),
    [ads.data]
  );
  const prices = catalog.adCopyCostUsd ?? DEFAULT_CATALOG.adCopyCostUsd!;
  const cost = media?.kind === "video" ? prices.video : prices.image;

  const pickUrl = useCallback(async (url: string, adId?: string | null) => {
    setReading(true);
    try {
      const frames = await urlFrames(url);
      setMedia({ url, adId: adId ?? null, file: null, preview: frames.preview, kind: "image", frames });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That image couldn't be loaded.");
    } finally {
      setReading(false);
    }
  }, []);

  const pickFile = useCallback(async (f?: File | null) => {
    if (!f) return;
    const video = isVideoFile(f);
    if (!video && !isImageFile(f)) return toast.error("Add an image (JPG, PNG, WebP) or a video (MP4, MOV, WebM).");
    if (video && f.size > 200 * 1024 * 1024) return toast.error("That video is over 200 MB.");
    setReading(true);
    try {
      const frames = video ? await videoFrames(f) : await imageFrames(f);
      setMedia({ url: null, file: f, preview: frames.preview, kind: frames.kind, frames });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That file couldn't be read.");
    } finally {
      setReading(false);
    }
  }, []);

  // Deep links: /copy?adId=… (from an ad: the copy is linked to it) or /copy?imageUrl=…; paste an image anywhere.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const adId = q.get("adId");
    const url = q.get("imageUrl");
    if (adId)
      AdsApi.get(adId)
        .then((a) => {
          if (a.mediaUrl && a.creativeType !== "video") pickUrl(a.mediaUrl, a.id);
          else toast.message("For a video ad, upload the clip to write its copy.");
        })
        .catch(() => toast.error("That ad doesn't exist any more."));
    else if (url) pickUrl(url);
  }, [pickUrl]);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => isImageFile(x) || isVideoFile(x));
      if (f && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        setSource("upload");
        pickFile(f);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [pickFile]);

  const write = useMutation({
    mutationFn: async () => {
      if (!media) throw new Error("Pick an image first.");
      let sourceUrl = media.url;
      if (!sourceUrl && media.file) {
        try {
          sourceUrl = (await UploadsApi.upload(media.file, media.kind === "video" ? "ad" : undefined)).url;
        } catch {
          sourceUrl = null;
        }
      }
      return AdCopyApi.write({
        kind: media.kind,
        frames: media.frames.frames,
        frameTimes: media.frames.times,
        sourceUrl,
        adId: media.adId ?? null,
        platform: platformId,
        tone: tone === "Natural" ? null : tone,
        language,
        notes: notes.trim() || null,
        hashtags: hashtags && (platform?.maxTags ?? 0) > 0,
        variants,
        brandKitId: brandKitId === "none" ? null : brandKitId,
      });
    },
    onSuccess: (c) => {
      setCurrent(c);
      qc.invalidateQueries({ queryKey: ["ad-copies"] });
      qc.invalidateQueries({ queryKey: ["uploads"] });
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    },
    onError: (e) => toast.error(apiError(e).message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => AdCopyApi.remove(id),
    onSuccess: (_, id) => {
      if (current?.id === id) setCurrent(null);
      qc.invalidateQueries({ queryKey: ["ad-copies"] });
    },
    onError: (e) => toast.error(apiError(e).message),
  });

  const needle = q.trim().toLowerCase();
  const saved = (copies.data ?? []).filter(
    (c) => !needle || c.variants.some((v) => Object.values(v.fields).some((t) => t.toLowerCase().includes(needle))) || (byId.get(c.platform)?.name ?? "").toLowerCase().includes(needle)
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <p className="eyebrow mb-2">Tools</p>
      <h1 className="font-display text-3xl font-bold">Ad copy</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        The words that go with your image: a caption, ad text, a product description. Pick an ad you made or add your own picture,
        choose where it will run, and Claude Opus looks at it and writes the copy, with hashtags if you want them.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Settings */}
        <section className="space-y-5 rounded-2xl border border-border bg-card/70 p-4 backdrop-blur-sm sm:p-5">
          <div>
            <p className="mb-2 text-xs font-semibold">1 · The image</p>
            {media ? (
              <div className="relative overflow-hidden rounded-xl border border-border bg-black/40">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={media.preview} alt="" className="max-h-72 w-full object-contain" />
                <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white">
                  {media.kind === "video" ? <Clapperboard className="h-3 w-3" /> : <Images className="h-3 w-3" />}
                  {media.kind === "video" ? `video · ${media.frames.durationSeconds}s` : media.url ? "your ad" : "image"}
                </span>
                <button
                  type="button"
                  onClick={() => setMedia(null)}
                  aria-label="Choose another"
                  className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white hover:bg-flame"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <>
                <div className="mb-2 flex rounded-full bg-secondary/60 p-1 text-xs font-semibold">
                  {(["ads", "upload"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSource(s)}
                      className={cn("flex-1 rounded-full px-3 py-1.5 transition-colors", source === s ? "bg-background shadow" : "text-muted-foreground hover:text-foreground")}
                    >
                      {s === "ads" ? "Your ads" : "Upload"}
                    </button>
                  ))}
                </div>
                {reading ? (
                  <Skeleton className="h-48 w-full rounded-xl" />
                ) : source === "ads" ? (
                  madeImages.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-xs text-muted-foreground">
                      No images made yet. Use <span className="font-semibold text-foreground">Upload</span> to add your own.
                    </p>
                  ) : (
                    <div className="grid max-h-64 grid-cols-4 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-6 lg:grid-cols-4">
                      {madeImages.map((m) => (
                        <button
                          key={m.url}
                          type="button"
                          onClick={() => pickUrl(m.url, m.adId)}
                          title={m.name}
                          className="aspect-square overflow-hidden rounded-lg border border-border transition hover:border-iris hover:opacity-90"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={m.url} alt={m.name} loading="lazy" className="h-full w-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      pickFile(e.dataTransfer.files?.[0]);
                    }}
                    className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center transition-colors hover:border-iris/60"
                  >
                    <ImagePlus className="h-5 w-5 text-iris" />
                    <span className="text-sm font-semibold">Drop, paste or choose an image or video</span>
                    <span className="text-[11px] text-muted-foreground">JPG, PNG, WebP · MP4, MOV, WebM up to 200 MB</span>
                  </button>
                )}
              </>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*,video/mp4,video/quicktime,video/webm"
              className="sr-only"
              onChange={(e) => {
                pickFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold">2 · Where it runs</p>
            <div className="flex flex-wrap gap-1.5">
              {(platforms.data ?? []).map((p) => {
                const Icon = PLATFORM_ICON[p.id] ?? Type;
                const on = p.id === platformId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPlatformId(p.id)}
                    className={cn(pill, on ? "border-iris bg-iris/15 text-foreground" : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground")}
                  >
                    <Icon className="h-3.5 w-3.5" /> {p.name}
                  </button>
                );
              })}
              {platforms.isLoading && <Skeleton className="h-9 w-full rounded-full" />}
            </div>
            {platform && (
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">{platform.kind}:</span> {platform.fields.map((f) => `${f.label} (${f.limit})`).join(" · ")}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold">
              Tone
              <select value={tone} onChange={(e) => setTone(e.target.value)} className="mt-1.5 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm font-normal">
                {TONES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold">
              Language
              <select value={language} onChange={(e) => setLanguage(e.target.value)} className="mt-1.5 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm font-normal">
                {LANGUAGES.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold">
              Versions
              <div className="mt-1.5 flex rounded-lg border border-input p-0.5">
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setVariants(n)}
                    className={cn("h-8 flex-1 rounded-md text-sm font-semibold", variants === n ? "bg-secondary text-foreground" : "font-normal text-muted-foreground")}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </label>
            <label className="text-xs font-semibold">
              Brand voice
              <select value={brandKitId} onChange={(e) => setBrandKitId(e.target.value)} className="mt-1.5 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm font-normal">
                <option value="none">None</option>
                {(brandKits.data ?? []).filter((k) => k.brandName).map((k) => (
                  <option key={k.id ?? "primary"} value={k.id ?? "primary"}>
                    {k.brandName}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className={cn("flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5", (platform?.maxTags ?? 0) === 0 && "opacity-50")}>
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Hash className="h-4 w-4 text-iris" /> {platformId === "shopify" ? "Product tags" : "Hashtags"}
              <span className="text-xs font-normal text-muted-foreground">
                {(platform?.maxTags ?? 0) === 0 ? `not used on ${platform?.name ?? "this platform"}` : `up to ${platform?.maxTags}`}
              </span>
            </span>
            <Switch checked={hashtags && (platform?.maxTags ?? 0) > 0} disabled={(platform?.maxTags ?? 0) === 0} onCheckedChange={setHashtags} aria-label="Hashtags" />
          </label>

          <label className="block text-xs font-semibold">
            Facts and wishes <span className="font-normal text-muted-foreground">(optional)</span>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1500}
              rows={3}
              placeholder="e.g. Amber soy candle, 40 h burn time, 15% off with code GLOW until Sunday, link in bio"
              className="mt-1.5 text-sm font-normal"
            />
            <span className="mt-1 block text-[11px] font-normal text-muted-foreground">Prices, offers and claims are only used when you write them here.</span>
          </label>

          <Button size="lg" className="h-11 w-full" onClick={() => write.mutate()} disabled={!media || reading || write.isPending}>
            {write.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Type className="h-4 w-4" />}
            {write.isPending ? "Claude Opus is writing…" : `Write ${platform?.kind.toLowerCase() ?? "copy"}`}
            <span className="rounded-full bg-primary-foreground/15 px-2 py-0.5 font-mono text-[10px]" title="Estimated cost at your AI provider's list price">≈ {usd(cost)}</span>
          </Button>
        </section>

        {/* Result */}
        <section ref={resultRef} className="min-w-0 scroll-mt-24">
          {write.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: variants }).map((_, i) => (
                <Skeleton key={i} className="h-44 rounded-2xl" />
              ))}
            </div>
          ) : current ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {(() => {
                  const Icon = PLATFORM_ICON[current.platform] ?? Type;
                  return (
                    <span className="inline-flex items-center gap-1 rounded-full bg-iris/15 px-2.5 py-1 font-semibold text-iris">
                      <Icon className="h-3.5 w-3.5" /> {byId.get(current.platform)?.name} · {byId.get(current.platform)?.kind}
                    </span>
                  );
                })()}
                {current.language && <span>{current.language}</span>}
                {current.tone && <span>· {current.tone}</span>}
                {!!current.estimatedCostUsd && <span title="Estimated cost at your AI provider's list price">· ≈ {usd(current.estimatedCostUsd)}</span>}
              </div>
              {current.seen && (
                <p className="rounded-xl border border-border bg-card px-3 py-2 text-xs">
                  <span className="font-semibold">Claude saw:</span> <span className="text-muted-foreground">{current.seen}</span>
                </p>
              )}
              {current.variants.map((v, i) => (
                <VariantCard key={i} copy={current} platform={byId.get(current.platform)} index={i} variant={v} />
              ))}
            </div>
          ) : (
            <div className="flex h-full min-h-[22rem] flex-col items-center justify-center rounded-2xl border border-dashed border-border px-6 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-iris/15 text-iris">
                <Type className="h-5 w-5" />
              </span>
              <p className="mt-3 text-sm font-semibold">Your copy shows up here</p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                Up to 3 versions, each with its own angle, within {platform?.name ?? "the platform"}&apos;s limits. Copy a field, or a whole version.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Saved copy */}
      <section className="mt-14 pb-8">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow mb-1">Saved</p>
            <h2 className="font-display text-xl font-bold">Your copy</h2>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search your copy"
              className="h-9 w-full rounded-lg border border-input bg-background pl-8 pr-3 text-sm"
              aria-label="Search your copy"
            />
          </div>
        </div>
        {copies.isLoading ? (
          <Skeleton className="h-40 rounded-2xl" />
        ) : saved.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
            {needle ? "Nothing matches that search." : "Nothing written yet. Everything you write is saved here."}
          </p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {saved.map((c) => {
              const p = byId.get(c.platform);
              const Icon = PLATFORM_ICON[c.platform] ?? Type;
              const first = c.variants[0];
              const lead = first ? first.fields[p?.fields[0]?.key ?? ""] ?? Object.values(first.fields)[0] : "";
              return (
                <li key={c.id} className={cn("flex items-center gap-3 px-4 py-3", current?.id === c.id && "bg-iris/5")}>
                  <button type="button" onClick={() => { setCurrent(c); resultRef.current?.scrollIntoView({ behavior: "smooth" }); }} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-secondary">
                      {c.sourceUrl ? (
                        c.kind === "video" ? (
                          <video src={`${c.sourceUrl}#t=0.1`} muted preload="metadata" className="h-full w-full object-cover" />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={c.sourceUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                        )
                      ) : (
                        <Type className="m-auto mt-4 h-4 w-4 text-muted-foreground" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-xs font-semibold">
                        <Icon className="h-3.5 w-3.5 text-iris" /> {p?.name ?? c.platform}
                        <span className="font-normal text-muted-foreground">
                          · {c.variants.length} version{c.variants.length === 1 ? "" : "s"} · {formatDistanceToNow(new Date(c.createdAt), { addSuffix: true })}
                        </span>
                      </span>
                      <span className="mt-0.5 line-clamp-1 text-sm [overflow-wrap:anywhere]">{lead}</span>
                    </span>
                  </button>
                  {first && <CopyButton text={variantText(p, first)} small />}
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-flame" aria-label="Delete" onClick={() => remove.mutate(c.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}


