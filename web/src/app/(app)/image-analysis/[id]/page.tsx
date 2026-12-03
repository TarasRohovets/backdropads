"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { ArrowLeft, Check, Clapperboard, Copy, Image as ImageIcon, Loader2, PenLine, ScanEye, Trash2, WandSparkles, Workflow } from "lucide-react";
import { AnalysesApi } from "@/api/analyses.api";
import { FlowsApi, type ComposedFlowResult } from "@/api/flows.api";
import { apiError } from "@/api/client";
import { usd } from "@/lib/catalog";
import { SendToFlowDialog } from "@/components/flows/SendToFlowDialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

/** "claude-opus-5-5" → "Claude Opus 5.5" */
const modelName = (id?: string | null) => {
  if (!id) return null;
  const p = id.split("-");
  if (p[0] !== "claude" || p.length < 3) return id;
  return `Claude ${p[1][0].toUpperCase()}${p[1].slice(1)} ${p.slice(2).join(".")}`;
};

export default function AnalysisPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const analysis = useQuery({ queryKey: ["media-analyses", id], queryFn: () => AnalysesApi.get(id) });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const [flow, setFlow] = useState<ComposedFlowResult | null>(null);

  const save = useMutation({
    mutationFn: () => AnalysesApi.update(id, { prompt: draft.trim() }),
    onSuccess: (a) => {
      qc.setQueryData(["media-analyses", id], a);
      qc.invalidateQueries({ queryKey: ["media-analyses"] });
      setEditing(false);
      toast.success("Prompt saved");
    },
    onError: (e) => toast.error(apiError(e).message),
  });
  const remove = useMutation({
    mutationFn: () => AnalysesApi.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["media-analyses"] });
      toast.success("Analysis deleted");
      router.push("/image-analysis");
    },
    onError: (e) => toast.error(apiError(e).message),
  });
  const toFlow = useMutation({
    mutationFn: () => FlowsApi.fromPrompts({ analysisIds: [id] }),
    onSuccess: (res) => {
      setFlow(res);
      qc.invalidateQueries({ queryKey: ["flows"] });
      qc.invalidateQueries({ queryKey: ["media-analyses"] });
    },
    onError: (e) => toast.error(apiError(e).message),
  });

  if (analysis.isLoading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="mt-6 h-96 rounded-2xl" />
      </div>
    );
  }
  const a = analysis.data;
  if (!a) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center">
        <p className="text-sm text-muted-foreground">That analysis doesn&apos;t exist any more.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link href="/image-analysis">Back to Analyze image</Link>
        </Button>
      </div>
    );
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(a.prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy — select the text instead.");
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <Link href="/image-analysis" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> Analyze image
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold sm:text-3xl">{a.title}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider">
              {a.kind === "video" ? <Clapperboard className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />} {a.kind}
              {a.kind === "video" && a.durationSeconds ? ` · ${a.durationSeconds}s` : ""}
            </span>
            <span>{format(new Date(a.createdAt), "d MMM yyyy, HH:mm")}</span>
            {modelName(a.model) && <span>· by {modelName(a.model)}</span>}
            {!!a.estimatedCostUsd && <span title="Estimated cost at your AI provider's list price">· ≈ {usd(a.estimatedCostUsd)}</span>}
            {a.useCount > 0 && <span>· used {a.useCount}×</span>}
          </p>
        </div>
        <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-flame" onClick={() => remove.mutate()} disabled={remove.isPending}>
          {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Delete
        </Button>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-3">
          <div className="overflow-hidden rounded-2xl border border-border bg-black/40">
            {a.sourceUrl ? (
              a.kind === "video" ? (
                <video src={a.sourceUrl} controls playsInline preload="metadata" className="max-h-[520px] w-full" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.sourceUrl} alt={a.title} className="max-h-[520px] w-full object-contain" />
              )
            ) : (
              <div className="flex h-56 items-center justify-center text-muted-foreground">
                <ScanEye className="h-7 w-7" />
              </div>
            )}
          </div>
          {a.focus && (
            <p className="rounded-xl border border-border bg-card px-3 py-2 text-xs">
              <span className="font-semibold">You asked to look at:</span> <span className="text-muted-foreground">{a.focus}</span>
            </p>
          )}
        </div>

        <div className="min-w-0 space-y-5">
          <p className="text-sm leading-relaxed">{a.summary}</p>
          <dl className="divide-y divide-border rounded-2xl border border-border bg-card">
            {a.sections.map((s, i) => (
              <div key={i} className="grid gap-1 px-4 py-3 sm:grid-cols-[9rem_1fr] sm:gap-4">
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.heading}</dt>
                <dd className="whitespace-pre-line text-sm leading-relaxed [overflow-wrap:anywhere]">{s.text}</dd>
              </div>
            ))}
          </dl>

          <section className="ring-neon rounded-2xl bg-card/80 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="eyebrow">Prompt to reuse the look</p>
              {!editing && (
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={copy} className="h-8">
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8"
                    onClick={() => {
                      setDraft(a.prompt);
                      setEditing(true);
                    }}
                  >
                    <PenLine className="h-3.5 w-3.5" /> Edit
                  </Button>
                </div>
              )}
            </div>
            {editing ? (
              <>
                <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={7} maxLength={4000} className="mt-2 text-sm" />
                <div className="mt-2 flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending || draft.trim().length < 10}>
                    {save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save
                  </Button>
                </div>
              </>
            ) : (
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{a.prompt}</p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild>
                <Link href={`/create?analysisId=${a.id}`}>
                  <WandSparkles className="h-4 w-4" /> Use in Create
                </Link>
              </Button>
              <Button variant="outline" onClick={() => toFlow.mutate()} disabled={toFlow.isPending}>
                {toFlow.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Workflow className="h-4 w-4" />} Make a flow from it
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              It says “the product” where a product goes, so it works with yours. In the Flows chat, pick it under “Saved prompts”.
            </p>
          </section>
        </div>
      </div>
      <SendToFlowDialog result={flow} onOpenChange={(open) => !open && setFlow(null)} onResult={setFlow} />
    </div>
  );
}

