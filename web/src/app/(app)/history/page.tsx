"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import {
  AlertTriangle,
  Clapperboard,
  History as HistoryIcon,
  Image as ImageIcon,
  Loader2,
  ScanEye,
  ScrollText,
  Search,
  Type,
  Workflow,
} from "lucide-react";
import { GenerationsApi } from "@/api/generations.api";
import { FlowsApi } from "@/api/flows.api";
import { PromptsApi } from "@/api/prompts.api";
import { AnalysesApi } from "@/api/analyses.api";
import { AdCopyApi } from "@/api/adcopy.api";
import { useCatalog } from "@/hooks/use-catalog";
import { findModel, usd } from "@/lib/catalog";
import { EmptyState } from "@/components/shared/EmptyState";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Kind = "image" | "video" | "flow" | "prompt" | "analysis" | "copy";
type Tab = "all" | Kind;

interface Row {
  key: string;
  kind: Kind;
  href?: string;
  title: string;
  detail?: string | null;
  /** first result, for the thumbnail */
  thumb?: string | null;
  thumbVideo?: boolean;
  model?: string | null;
  /** estimated provider cost in USD */
  costUsd?: number | null;
  status?: "done" | "running" | "failed" | null;
  statusNote?: string | null;
  count?: number;
  at: string;
}

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: "all", label: "All", icon: HistoryIcon },
  { id: "image", label: "Images", icon: ImageIcon },
  { id: "video", label: "Videos", icon: Clapperboard },
  { id: "flow", label: "Flows", icon: Workflow },
  { id: "prompt", label: "Prompts", icon: ScrollText },
  { id: "analysis", label: "Analyses", icon: ScanEye },
  { id: "copy", label: "Copy", icon: Type },
];

const KIND_STYLE: Record<Kind, { label: string; icon: React.ElementType; tone: string }> = {
  image: { label: "Image", icon: ImageIcon, tone: "bg-iris/15 text-iris" },
  video: { label: "Video", icon: Clapperboard, tone: "bg-flame/15 text-flame" },
  flow: { label: "Flow", icon: Workflow, tone: "bg-primary/15 text-primary" },
  prompt: { label: "Prompt", icon: ScrollText, tone: "bg-secondary text-foreground" },
  analysis: { label: "Analysis", icon: ScanEye, tone: "bg-honey/15 text-honey" },
  copy: { label: "Copy", icon: Type, tone: "bg-mint/15 text-mint" },
};

const PAGE = 25;

function Thumb({ src, video, kind }: { src?: string | null; video?: boolean; kind: Kind }) {
  const [broken, setBroken] = useState(false);
  const style = KIND_STYLE[kind];
  const Icon = style.icon;
  if (!src) {
    return (
      <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-lg", style.tone)}>
        <Icon className="h-4 w-4" />
      </span>
    );
  }
  return (
    <span className="relative block h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-secondary">
      {video ? (
        <video src={`${src}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
      ) : broken ? (
        <Icon className="m-auto h-full w-4 text-muted-foreground" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setBroken(true)} />
      )}
    </span>
  );
}

function StatusPill({ status, note }: { status?: Row["status"]; note?: string | null }) {
  if (!status) return null;
  const map = {
    done: "border-mint/40 text-mint",
    running: "border-honey/40 text-honey",
    failed: "border-flame/40 text-flame",
  } as const;
  const label = { done: "Done", running: "Running", failed: "Failed" }[status];
  return (
    <span title={note ?? undefined} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold", map[status])}>
      {status === "running" && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
      {status === "failed" && <AlertTriangle className="h-2.5 w-2.5" />}
      {label}
    </span>
  );
}

export default function HistoryPage() {
  const catalog = useCatalog();
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);

  const generations = useQuery({
    queryKey: ["generations"],
    queryFn: () => GenerationsApi.list(),
    refetchInterval: (query) => (query.state.data?.some((g) => g.status === "processing") ? 4000 : false),
  });
  const flows = useQuery({ queryKey: ["flows"], queryFn: () => FlowsApi.list() });
  const prompts = useQuery({ queryKey: ["prompts"], queryFn: () => PromptsApi.list() });
  const analyses = useQuery({ queryKey: ["media-analyses"], queryFn: () => AnalysesApi.list() });
  const copies = useQuery({ queryKey: ["ad-copies"], queryFn: () => AdCopyApi.list() });
  const platforms = useQuery({ queryKey: ["copy-platforms"], queryFn: () => AdCopyApi.platforms(), staleTime: Infinity });

  const rows = useMemo(() => {
    const out: Row[] = [];
    const modelName = (mode: "image" | "video", id?: string | null) => (id ? findModel(catalog.models, mode, id).name : null);

    for (const g of generations.data ?? []) {
      const first = [...g.concepts].sort((a, b) => (b.version ?? 1) - (a.version ?? 1)).find((c) => c.mediaUrl);
      const video = g.creativeType === "video";
      out.push({
        key: g.id,
        kind: video ? "video" : "image",
        href: g.concepts.length === 1 && g.concepts[0].adId ? `/ads/${g.concepts[0].adId}` : `/generations/${g.id}`,
        title: g.brief.productName || (video ? "Video" : "Image"),
        detail: g.brief.productDescription,
        thumb: first?.mediaUrl,
        thumbVideo: video,
        model: modelName(video ? "video" : "image", g.model),
        costUsd: g.estimatedCostUsd ?? null,
        status: g.status === "processing" ? "running" : g.status === "failed" ? "failed" : "done",
        statusNote: g.error,
        count: g.concepts.length,
        at: g.createdAt,
      });
    }

    for (const f of flows.data ?? []) {
      const cards = f.nodes.filter((n) => n.type === "output").length;
      for (const run of [f.lastRun, f.lastBatch].filter(Boolean)) {
        const r = run!;
        const batch = "items" in r;
        const url = batch ? null : r.steps.flatMap((s) => s.resultUrls).find(Boolean);
        out.push({
          key: `${f.id}:${r.id}`,
          kind: "flow",
          href: `/flows/${f.id}`,
          title: f.name,
          detail: batch ? `Ran on ${r.items.length} photo${r.items.length === 1 ? "" : "s"}` : `Ran ${cards} card${cards === 1 ? "" : "s"}`,
          thumb: url,
          costUsd: r.estimatedCostUsd ?? null,
          status: r.status === "running" ? "running" : r.status === "failed" ? "failed" : "done",
          statusNote: "error" in r ? r.error : null,
          at: r.startedAt,
        });
      }
      if (!f.lastRun && !f.lastBatch)
        out.push({ key: f.id, kind: "flow", href: `/flows/${f.id}`, title: f.name, detail: `Created · ${cards} card${cards === 1 ? "" : "s"}, not run yet`, at: f.createdAt });
    }

    for (const p of prompts.data ?? [])
      out.push({
        key: p.id,
        kind: "prompt",
        href: `/create?promptId=${p.id}`,
        title: p.title,
        detail: p.text,
        model: p.targetModel ? modelName(p.kind, p.targetModel) : null,
        count: p.useCount || undefined,
        at: p.createdAt,
      });

    for (const a of analyses.data ?? [])
      out.push({
        key: a.id,
        kind: "analysis",
        href: `/image-analysis/${a.id}`,
        title: a.title,
        detail: a.summary,
        thumb: a.sourceUrl,
        thumbVideo: a.kind === "video",
        costUsd: a.estimatedCostUsd ?? null,
        status: "done",
        at: a.createdAt,
      });

    for (const c of copies.data ?? []) {
      const p = (platforms.data ?? []).find((x) => x.id === c.platform);
      const first = c.variants[0];
      out.push({
        key: c.id,
        kind: "copy",
        href: "/copy",
        title: `${p?.name ?? c.platform} ${p?.kind.toLowerCase() ?? "copy"}`,
        detail: first ? first.fields[p?.fields[0]?.key ?? ""] ?? Object.values(first.fields)[0] : null,
        thumb: c.sourceUrl,
        thumbVideo: c.kind === "video",
        model: c.model ? c.model.replace(/^claude-(\w)(\w*)-(\d+)-(\d+)$/, (_, a: string, b: string, x: string, y: string) => `Claude ${a.toUpperCase()}${b} ${x}.${y}`) : null,
        costUsd: c.estimatedCostUsd ?? null,
        status: "done",
        count: c.variants.length,
        at: c.createdAt,
      });
    }

    return out.sort((a, b) => +new Date(b.at) - +new Date(a.at));
  }, [generations.data, flows.data, prompts.data, analyses.data, copies.data, platforms.data, catalog.models]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: 0, image: 0, video: 0, flow: 0, prompt: 0, analysis: 0, copy: 0 };
    for (const r of rows) {
      c[r.kind]++;
      c.all++;
    }
    return c;
  }, [rows]);

  const needle = q.trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      (tab === "all" || r.kind === tab) &&
      (!needle || r.title.toLowerCase().includes(needle) || (r.detail ?? "").toLowerCase().includes(needle) || (r.model ?? "").toLowerCase().includes(needle))
  );
  const loading = generations.isLoading || flows.isLoading || prompts.isLoading || analyses.isLoading || copies.isLoading;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <p className="eyebrow mb-2">Activity</p>
      <h1 className="font-display text-3xl font-bold">History</h1>
      <p className="mt-2 text-sm text-muted-foreground">Everything made in this workspace, newest first: images, videos, flow runs, prompts, analyses and ad copy.</p>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <div className="flex max-w-full gap-1 overflow-x-auto rounded-full bg-secondary/60 p-1 scrollbar-thin">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setShown(PAGE);
                }}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                  tab === t.id ? "bg-background text-foreground shadow" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
                <span className="font-mono text-[10px] text-muted-foreground">{counts[t.id]}</span>
              </button>
            );
          })}
        </div>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setShown(PAGE);
            }}
            placeholder="Search prompts, names, models"
            className="h-9 pl-8 text-sm"
            aria-label="Search history"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={HistoryIcon}
          title={needle ? "Nothing matches that search" : "Nothing here yet"}
          description={needle ? "Try other words, or another tab." : "What you make shows up here as you work."}
          actionLabel={needle ? undefined : "Create your first ad"}
          actionHref={needle ? undefined : "/create"}
        />
      ) : (
        <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-card">
          <div className="hidden grid-cols-[3rem_minmax(0,1fr)_7rem_9rem_5rem_6rem_7rem] items-center gap-4 border-b border-border px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground md:grid">
            <span />
            <span>What</span>
            <span>Type</span>
            <span>Model</span>
            <span className="text-right" title="Estimated cost at your AI providers' list prices">Cost</span>
            <span>Status</span>
            <span className="text-right">When</span>
          </div>
          <ul className="divide-y divide-border">
            {filtered.slice(0, shown).map((r) => {
              const style = KIND_STYLE[r.kind];
              const KindIcon = style.icon;
              const body = (
                <div className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 md:grid-cols-[3rem_minmax(0,1fr)_7rem_9rem_5rem_6rem_7rem] md:gap-4">
                  <Thumb src={r.thumb} video={r.thumbVideo} kind={r.kind} />
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                      <span className="truncate">{r.title}</span>
                      {r.count && r.count > 1 ? <span className="shrink-0 font-mono text-[10px] text-muted-foreground">×{r.count}</span> : null}
                    </p>
                    {r.detail && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{r.detail}</p>}
                    {/* phones: the details that sit in columns on wide screens */}
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground md:hidden">
                      <span className={cn("inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold", style.tone)}>
                        <KindIcon className="h-3 w-3" /> {style.label}
                      </span>
                      {r.model && <span>{r.model}</span>}
                      <StatusPill status={r.status} note={r.statusNote} />
                    </p>
                  </div>
                  <span className={cn("hidden w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold md:inline-flex", style.tone)}>
                    <KindIcon className="h-3 w-3" /> {style.label}
                  </span>
                  <span className="hidden truncate text-xs text-muted-foreground md:block">{r.model ?? "—"}</span>
                  <span className="hidden text-right font-mono text-xs text-foreground md:block">
                    {r.costUsd ? `≈ ${usd(r.costUsd)}` : "—"}
                  </span>
                  <span className="hidden md:block">
                    <StatusPill status={r.status} note={r.statusNote} />
                  </span>
                  <span className="text-right text-[11px] text-muted-foreground" title={format(new Date(r.at), "d MMM yyyy, HH:mm")}>
                    {formatDistanceToNow(new Date(r.at), { addSuffix: true })}
                    <span className="block font-mono text-foreground md:hidden">{r.costUsd ? `≈ ${usd(r.costUsd)}` : ""}</span>
                  </span>
                </div>
              );
              return (
                <li key={r.key}>
                  {r.href ? (
                    <Link href={r.href} className="block transition-colors hover:bg-secondary/40">
                      {body}
                    </Link>
                  ) : (
                    body
                  )}
                </li>
              );
            })}
          </ul>
          {filtered.length > shown && (
            <button
              type="button"
              onClick={() => setShown((s) => s + PAGE)}
              className="w-full border-t border-border py-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-secondary/40 hover:text-foreground"
            >
              Show more · {filtered.length - shown} left
            </button>
          )}
        </div>
      )}
    </div>
  );
}


