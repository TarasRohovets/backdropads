"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, ArrowRight, CheckCircle2, Clapperboard, Copy, Image as ImageIcon, Loader2, MoreHorizontal, Plus, Search, Trash2, Workflow, Download, Upload } from "lucide-react";
import { downloadFlow, type FlowDoc, type FlowFile, type FlowTemplate, type OutputStepData } from "@/lib/flows";
import { useCatalog } from "@/hooks/use-catalog";
import { findModel, usd } from "@/lib/catalog";
import { FlowsApi } from "@/api/flows.api";
import { apiError } from "@/api/client";
import { cn } from "@/lib/utils";
import { TEMPLATES_ENABLED } from "@/lib/features";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FlowComposerBox } from "@/components/flows/FlowComposerBox";

/** A left-to-right sketch of the flow's cards, for flows that haven't made anything yet. */
function FlowSketch({ flow }: { flow: FlowDoc }) {
  const steps = [...flow.nodes].sort((a, b) => a.position.x - b.position.x);
  let n = 0;
  return (
    <div className="flex h-full w-full items-center justify-center gap-1 overflow-hidden bg-[radial-gradient(hsl(var(--foreground)/0.09)_1px,transparent_1px)] bg-[length:14px_14px] px-4">
      {steps.slice(0, 5).map((s, i) => {
        const isOut = s.type === "output";
        const video = isOut && (s.data as { mode?: string }).mode === "video";
        if (!isOut) n++;
        return (
          <div key={s.id} className="flex items-center gap-1">
            {i > 0 && <span className="h-px w-3 bg-iris/60" />}
            <span
              className={cn(
                "flex h-9 min-w-9 items-center justify-center rounded-xl px-2 font-mono text-[11px] font-bold shadow-sm",
                isOut ? "bg-primary text-primary-foreground" : "border border-iris/40 bg-card text-iris"
              )}
            >
              {isOut ? video ? <Clapperboard className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" /> : String(n).padStart(2, "0")}
            </span>
          </div>
        );
      })}
      {steps.length > 5 && <span className="ml-1 font-mono text-[10px] text-muted-foreground">+{steps.length - 5}</span>}
    </div>
  );
}

/** Up to 4 results of the last run as a mosaic; falls back to the sketch. */
function FlowPreview({ flow }: { flow: FlowDoc }) {
  const urls = (flow.lastRun?.steps ?? []).flatMap((s) => s.resultUrls).filter((u): u is string => !!u).slice(0, 4);
  if (urls.length === 0) return <FlowSketch flow={flow} />;
  const isVideo = (u: string) => /\.(mp4|webm|mov)(\?|$)/i.test(u);
  return (
    <div className={cn("grid h-full w-full gap-0.5", urls.length === 1 ? "grid-cols-1" : "grid-cols-2", urls.length > 2 && "grid-rows-2")}>
      {urls.map((u, i) => (
        <div key={i} className={cn("relative overflow-hidden bg-secondary", urls.length === 3 && i === 0 && "row-span-2")}>
          {isVideo(u) ? (
            <video src={`${u}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={u} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
          )}
        </div>
      ))}
    </div>
  );
}

function FlowCard({ flow: f, onExport, onCopy, onDelete }: { flow: FlowDoc; onExport: () => void; onCopy: () => void; onDelete: () => void }) {
  const catalog = useCatalog();
  const steps = f.nodes.filter((n) => n.type === "prompt").length;
  const outputs = f.nodes.filter((n) => n.type === "output").map((n) => n.data as OutputStepData);
  const first = outputs[0];
  const mode = first?.mode ?? "image";
  const made = outputs.reduce((sum, o) => sum + (o.count || 1), 0);
  const run = f.lastRun;
  const results = (run?.steps ?? []).flatMap((s) => s.resultUrls).filter(Boolean).length;
  const status = run?.status;
  return (
    <li className="group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-all hover:-translate-y-0.5 hover:border-iris/50 hover:shadow-[0_20px_50px_-30px_hsl(var(--iris)/0.7)]">
      <Link href={`/flows/${f.id}`} className="absolute inset-0 z-[1]" aria-label={`Open ${f.name}`} />
      <div className="relative aspect-[16/9] border-b border-border">
        <FlowPreview flow={f} />
        <span
          className={cn(
            "absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold backdrop-blur",
            status === "running" ? "bg-primary/90 text-primary-foreground"
              : status === "completed" ? "bg-black/60 text-mint"
                : status === "failed" ? "bg-black/60 text-flame"
                  : "bg-black/50 text-white/80"
          )}
        >
          {status === "running" ? <><Loader2 className="h-3 w-3 animate-spin" /> Running</>
            : status === "completed" ? <><CheckCircle2 className="h-3 w-3" /> {results} made</>
              : status === "failed" ? <><AlertTriangle className="h-3 w-3" /> Last run failed</>
                : "Not run yet"}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-1 font-display text-base font-bold group-hover:text-foreground">{f.name}</h3>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="relative z-[2] -mr-2 -mt-1 h-8 w-8 shrink-0 text-muted-foreground" aria-label="Flow actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={onExport}>
                <Download className="mr-2 h-4 w-4" /> Export
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onCopy}>
                <Copy className="mr-2 h-4 w-4" /> Copy flow
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={onDelete}>
                <Trash2 className="mr-2 h-4 w-4" /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 font-medium">
            {mode === "video" ? <Clapperboard className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />}
            {made} {mode === "video" ? (made === 1 ? "video" : "videos") : made === 1 ? "image" : "images"}
            {first?.ratio ? ` · ${first.ratio}` : ""}
          </span>
          {steps > 0 && <span className="rounded-full bg-secondary px-2 py-0.5 font-medium">{steps} {steps === 1 ? "step" : "steps"}</span>}
          {first && <span className="max-w-[10rem] truncate rounded-full bg-secondary px-2 py-0.5 font-medium">{findModel(catalog.models, mode, first.model).name}</span>}
        </div>
        <div className="mt-auto flex items-center justify-between gap-2 pt-4 text-[11px] text-muted-foreground">
          <span>Edited {formatDistanceToNow(new Date(f.updatedAt), { addSuffix: true })}</span>
          <span className="flex items-center gap-2">
            {run?.estimatedCostUsd ? <span className="font-mono" title="Estimated cost at your AI providers' list prices">≈ {usd(run.estimatedCostUsd)} last run</span> : null}
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
          </span>
        </div>
      </div>
    </li>
  );
}

export default function FlowsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const flows = useQuery({ queryKey: ["flows"], queryFn: () => FlowsApi.list() });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("blank");
  const [search, setSearch] = useState("");
  const visible = [...(flows.data ?? [])]
    .sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt))
    .filter((f) => !search.trim() || f.name.toLowerCase().includes(search.trim().toLowerCase()));
  const templates = useQuery({ queryKey: ["flow-templates"], queryFn: () => FlowsApi.templates(), enabled: open && TEMPLATES_ENABLED, staleTime: Infinity });

  const create = useMutation({
    mutationFn: () => FlowsApi.create(name.trim(), templateId),
    onSuccess: (flow) => {
      qc.invalidateQueries({ queryKey: ["flows"] });
      setOpen(false); // close right away; the board opens next
      router.push(`/flows/${flow.id}`);
    },
    onError: (err) => toast.error(apiError(err).message),
  });

  const copy = useMutation({
    mutationFn: (id: string) => FlowsApi.duplicate(id),
    onSuccess: (flow) => {
      qc.invalidateQueries({ queryKey: ["flows"] });
      toast.success(`Copied as "${flow.name}"`, { action: { label: "Open", onClick: () => router.push(`/flows/${flow.id}`) } });
    },
    onError: (err) => toast.error(apiError(err).message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => FlowsApi.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["flows"] });
      toast.success("Flow deleted");
    },
    onError: (err) => toast.error(apiError(err).message),
  });

  // Import a flow file (made by Export, here or in another install).
  const fileInput = useRef<HTMLInputElement>(null);
  const importFlow = useMutation({
    mutationFn: async (file: File) => {
      let parsed: FlowFile;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        throw new Error("This file is not a BackdropAds flow.");
      }
      return FlowsApi.importFile(parsed);
    },
    onSuccess: (flow) => {
      qc.invalidateQueries({ queryKey: ["flows"] });
      toast.success(`Imported "${flow.name}"`);
      router.push(`/flows/${flow.id}`);
    },
    onError: (err) => toast.error(err instanceof Error && !("response" in err) ? err.message : apiError(err).message),
  });

  // Quick start: /flows?template=product-hero makes that flow and opens it with the photo picker ready.
  const started = useRef(false);
  useEffect(() => {
    const template = TEMPLATES_ENABLED ? new URLSearchParams(window.location.search).get("template") : null;
    if (!template || started.current) return;
    started.current = true;
    FlowsApi.create("", template)
      .then((flow) => {
        qc.invalidateQueries({ queryKey: ["flows"] });
        router.replace(`/flows/${flow.id}?photos=1`);
      })
      .catch((err) => {
        toast.error(apiError(err).message);
        router.replace("/flows");
      });
  }, [qc, router]);

  const openNew = () => {
    setName("");
    setTemplateId("blank");
    setOpen(true);
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">Create</p>
          <h1 className="font-display text-3xl font-bold">
            <span className="text-neon">Flows</span>
          </h1>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            Make many ads at once. Describe them to AI below, or chain prompts by hand — rebrand, stage, refine — and run on one photo or up to 10 at a time.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) importFlow.mutate(file);
              e.target.value = "";
            }}
          />
          <Button variant="outline" onClick={() => fileInput.current?.click()} disabled={importFlow.isPending}>
            {importFlow.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Import
          </Button>
          <Button onClick={openNew}>
            <Plus className="h-4 w-4" /> New flow
          </Button>
        </div>
      </div>

      {/* Create with AI: one message → a flow with one output per image, ready to run */}
      <FlowComposerBox />

      {(flows.data?.length ?? 0) > 0 && <p className="eyebrow mt-10">Your flows</p>}

      {flows.isLoading ? (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-64 rounded-2xl" />
          ))}
        </div>
      ) : flows.isError ? (
        <p className="mt-8 rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">Couldn't load your flows. Is the API running?</p>
      ) : (flows.data?.length ?? 0) === 0 ? (
        <div className="mt-10 flex flex-col items-center rounded-2xl border border-dashed border-border px-6 py-16 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-iris/15 text-iris">
            <Workflow className="h-6 w-6" />
          </span>
          <h2 className="mt-4 font-display text-xl font-bold">Build your first flow</h2>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">
            Each card is a prompt with its own files. Connect them with arrows — every step builds on the last — and finish with an output.
          </p>
          <Button className="mt-6" onClick={openNew}>
            <Plus className="h-4 w-4" /> New flow
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {visible.length === flows.data!.length ? `${flows.data!.length} flow${flows.data!.length === 1 ? "" : "s"}` : `${visible.length} of ${flows.data!.length}`} · newest edits first
            </p>
            {flows.data!.length > 3 && (
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search flows" className="h-9 pl-8 text-sm" aria-label="Search flows" />
              </div>
            )}
          </div>
          <ul className="mt-3 grid gap-4 pb-10 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((f) => (
              <FlowCard key={f.id} flow={f} onExport={() => downloadFlow(f)} onCopy={() => copy.mutate(f.id)} onDelete={() => remove.mutate(f.id)} />
            ))}
            {visible.length === 0 && <li className="col-span-full py-10 text-center text-sm text-muted-foreground">No flow matches that search.</li>}
          </ul>
        </>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-display">New flow</DialogTitle>
            <DialogDescription>
              {TEMPLATES_ENABLED ? "Start from a ready-made flow or a blank one. You can change every step afterwards." : "A blank flow: add your steps on the board."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <div className={cn("grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2", !TEMPLATES_ENABLED && "hidden")}>
              {(templates.data ?? []).map((t: FlowTemplate) => {
                const on = t.id === templateId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setTemplateId(t.id)}
                    className={cn(
                      "rounded-xl border p-3 text-left transition",
                      on ? "border-primary bg-primary/5" : "border-border hover:border-muted-foreground/40"
                    )}
                  >
                    <p className="flex items-center gap-1.5 text-sm font-semibold">
                      {t.mode === "video" ? <Clapperboard className="h-3.5 w-3.5 text-iris" /> : <ImageIcon className="h-3.5 w-3.5 text-iris" />}
                      {t.name}
                    </p>
                    <p className="mt-1 text-xs leading-snug text-muted-foreground">{t.description}</p>
                    {t.id !== "blank" && (
                      <p className="mt-2 truncate font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                        {t.steps.join(" → ")} → {t.mode} {t.ratio}
                      </p>
                    )}
                  </button>
                );
              })}
              {templates.isLoading && <p className="col-span-full py-6 text-center text-xs text-muted-foreground">Loading starter flows…</p>}
            </div>
            <div>
              <Label htmlFor="flowName">Name</Label>
              <Input id="flowName" className="mt-1.5" placeholder="e.g. Summer serum launch" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <Button type="submit" className="w-full" size="lg" disabled={create.isPending}>
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Create flow <ArrowRight className="h-4 w-4" />
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
