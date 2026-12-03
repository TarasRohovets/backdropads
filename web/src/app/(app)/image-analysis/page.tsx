"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Clapperboard, Image as ImageIcon, ImagePlus, Loader2, ScanEye, Sparkles, X } from "lucide-react";
import { AnalysesApi, type MediaAnalysis } from "@/api/analyses.api";
import { UploadsApi } from "@/api/uploads.api";
import { apiError } from "@/api/client";
import { useCatalog } from "@/hooks/use-catalog";
import { DEFAULT_CATALOG, usd } from "@/lib/catalog";
import { imageFrames, isImageFile, isVideoFile, videoFrames, type Frames } from "@/lib/media-frames";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const MAX_VIDEO_MB = 200;

type Step = "idle" | "reading" | "uploading" | "analyzing";
const STEP_LABEL: Record<Step, string> = {
  idle: "",
  reading: "Reading the frames…",
  uploading: "Saving it to your uploads…",
  analyzing: "Claude Opus is looking at it…",
};

export default function ImageAnalysisPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const catalog = useCatalog();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [frames, setFrames] = useState<Frames | null>(null);
  const [focus, setFocus] = useState("");
  const [step, setStep] = useState<Step>("idle");
  const [dragging, setDragging] = useState(false);
  const analyses = useQuery({ queryKey: ["media-analyses"], queryFn: () => AnalysesApi.list() });

  const prices = catalog.analysisCostUsd ?? DEFAULT_CATALOG.analysisCostUsd!;
  const cost = frames?.kind === "video" ? prices.video : prices.image;
  const busy = step !== "idle";

  const choose = useCallback(async (f: File | null | undefined) => {
    if (!f) return;
    const video = isVideoFile(f);
    if (!video && !isImageFile(f)) return toast.error("Add an image (JPG, PNG, WebP) or a video (MP4, MOV, WebM).");
    if (video && f.size > MAX_VIDEO_MB * 1024 * 1024) return toast.error(`That video is over ${MAX_VIDEO_MB} MB.`);
    setFile(f);
    setFrames(null);
    setStep("reading");
    try {
      setFrames(video ? await videoFrames(f) : await imageFrames(f));
    } catch (e) {
      setFile(null);
      toast.error(e instanceof Error ? e.message : "That file couldn't be read.");
    } finally {
      setStep("idle");
    }
  }, []);

  // Paste an image straight from the clipboard (Ctrl / Cmd + V) anywhere on the page.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.files ?? []).find((f) => isImageFile(f) || isVideoFile(f));
      if (item && !busy) {
        e.preventDefault();
        choose(item);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [choose, busy]);

  const analyze = useMutation({
    mutationFn: async () => {
      if (!file || !frames) throw new Error("Add an image or a video first.");
      setStep("uploading");
      let sourceUrl: string | null = null;
      try {
        sourceUrl = (await UploadsApi.upload(file, frames.kind === "video" ? "ad" : undefined)).url;
      } catch {
        sourceUrl = null; // the analysis still works; it just isn't kept with the file
      }
      setStep("analyzing");
      return AnalysesApi.analyze({
        kind: frames.kind,
        frames: frames.frames,
        frameTimes: frames.times,
        durationSeconds: frames.durationSeconds,
        sourceUrl,
        focus: focus.trim() || null,
      });
    },
    onSuccess: (a) => {
      qc.invalidateQueries({ queryKey: ["media-analyses"] });
      qc.invalidateQueries({ queryKey: ["uploads"] });
      router.push(`/image-analysis/${a.id}`);
    },
    onError: (e) => toast.error(apiError(e).message),
    onSettled: () => setStep("idle"),
  });

  const clear = () => {
    setFile(null);
    setFrames(null);
    setFocus("");
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <p className="eyebrow mb-2">Tools</p>
      <h1 className="font-display text-3xl font-bold">Analyze image</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        Add a picture or a short video. Claude Opus describes what&apos;s happening in it: the people and products, the setting, light, style,
        camera and any text. It also writes a prompt that recreates the look, so you can reuse it in Create and in Flows.
      </p>

      <section
        className={cn(
          "mt-8 rounded-2xl border bg-card/70 p-4 backdrop-blur-sm transition-colors sm:p-6",
          dragging ? "border-iris bg-iris/5" : "border-border"
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          choose(e.dataTransfer.files?.[0]);
        }}
      >
        {!file ? (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border px-4 py-14 text-center transition-colors hover:border-iris/60"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-iris/15 text-iris">
              <ImagePlus className="h-5 w-5" />
            </span>
            <span className="text-sm font-semibold">Drop an image or a video here, or click to choose</span>
            <span className="text-xs text-muted-foreground">
              You can also paste an image (Ctrl / ⌘ + V) · Images ≈ {usd(prices.image)} · Videos up to {MAX_VIDEO_MB} MB,{" "}
              ≈ {usd(prices.video)}
            </span>
          </button>
        ) : (
          <div className="grid gap-5 md:grid-cols-[minmax(0,280px)_1fr]">
            <div className="relative">
              {frames ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={frames.preview} alt="" className="max-h-80 w-full rounded-xl border border-border bg-black/40 object-contain" />
              ) : (
                <Skeleton className="h-56 w-full rounded-xl" />
              )}
              {!busy && (
                <button
                  type="button"
                  onClick={clear}
                  aria-label="Remove"
                  className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white hover:bg-flame"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              {frames?.kind === "video" && (
                <div className="mt-2 grid grid-cols-8 gap-1">
                  {frames.frames.map((f, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={i} src={`data:image/jpeg;base64,${f}`} alt={`Frame at ${frames.times[i]} s`} className="aspect-square w-full rounded object-cover" />
                  ))}
                </div>
              )}
            </div>
            <div className="flex min-w-0 flex-col">
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                {frames?.kind === "video" ? <Clapperboard className="h-4 w-4 text-muted-foreground" /> : <ImageIcon className="h-4 w-4 text-muted-foreground" />}
                <span className="truncate">{file.name}</span>
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {frames?.kind === "video"
                  ? `Video · ${frames.durationSeconds} s · Claude sees ${frames.frames.length} frames taken across the clip`
                  : frames
                    ? "Image"
                    : "Reading…"}
              </p>
              <label className="mt-5 text-xs font-semibold" htmlFor="focus">
                Anything to look at in particular? <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <Input
                id="focus"
                value={focus}
                onChange={(e) => setFocus(e.target.value)}
                maxLength={500}
                placeholder="e.g. the lighting and how the product is placed"
                className="mt-1.5"
                disabled={busy}
              />
              <div className="mt-auto flex flex-wrap items-center gap-3 pt-5">
                <Button size="lg" onClick={() => analyze.mutate()} disabled={!frames || busy} className="h-11 px-5">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanEye className="h-4 w-4" />}
                  {busy ? "Analyzing…" : "Analyze"}
                  <span className="rounded-full bg-primary-foreground/15 px-2 py-0.5 font-mono text-[10px]" title="Estimated cost at your AI provider's list price">≈ {usd(cost)}</span>
                </Button>
                {busy && <span className="text-xs text-muted-foreground">{STEP_LABEL[step]}</span>}
              </div>
            </div>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/mp4,video/quicktime,video/webm"
          className="sr-only"
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </section>

      <section className="mt-12 pb-8">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <p className="eyebrow mb-1">Saved</p>
            <h2 className="font-display text-xl font-bold">Your analyses</h2>
          </div>
          <p className="text-xs text-muted-foreground">Use them like prompts: in Create, or in a flow from the Flows chat.</p>
        </div>
        {analyses.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-64 rounded-2xl" />
            ))}
          </div>
        ) : (analyses.data ?? []).length === 0 ? (
          <EmptyState icon={ScanEye} title="No analyses yet" description="Add an image or a video above. Each analysis is saved here." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(analyses.data ?? []).map((a) => (
              <AnalysisCard key={a.id} analysis={a} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function AnalysisCard({ analysis: a }: { analysis: MediaAnalysis }) {
  return (
    <Link href={`/image-analysis/${a.id}`} className="card-hover group flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
      <div className="relative aspect-[16/10] bg-black/40">
        {a.sourceUrl ? (
          a.kind === "video" ? (
            <video src={`${a.sourceUrl}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={a.sourceUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
          )
        ) : (
          <span className="flex h-full items-center justify-center text-muted-foreground">
            <ScanEye className="h-6 w-6" />
          </span>
        )}
        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white">
          {a.kind === "video" ? <Clapperboard className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />} {a.kind}
          {a.kind === "video" && a.durationSeconds ? ` · ${a.durationSeconds}s` : ""}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="truncate text-sm font-bold group-hover:underline">{a.title}</p>
        <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted-foreground">{a.summary}</p>
        <p className="mt-auto flex items-center gap-1.5 pt-3 text-[11px] text-muted-foreground">
          <Sparkles className="h-3 w-3" />
          {formatDistanceToNow(new Date(a.createdAt), { addSuffix: true })}
          {a.useCount > 0 ? ` · used ${a.useCount}×` : ""}
        </p>
      </div>
    </Link>
  );
}
