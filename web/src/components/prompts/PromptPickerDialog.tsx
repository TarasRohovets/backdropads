"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Check, Clapperboard, Image as ImageIcon, Layers, Loader2, ScanEye, ScrollText, Search } from "lucide-react";
import { PromptsApi } from "@/api/prompts.api";
import { AnalysesApi } from "@/api/analyses.api";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Tab = "prompts" | "sets" | "analyses";

export type PromptPick = { groupId: string } | { promptIds: string[]; analysisIds: string[] };

interface Row {
  id: string;
  kind: "image" | "video";
  title: string;
  text: string;
  note: string;
  thumb?: string | null;
  video?: boolean;
}

/**
 * Pick from what's saved: single prompts, prompt sets and image analyses.
 * mode "flow": tick several (or one set) and make a flow from them, one card each.
 * mode "insert": tap one to put its text where you were typing.
 */
export function PromptPickerDialog({
  open,
  onOpenChange,
  mode,
  onPick,
  onInsert,
  busy = false,
  maxPicks = 10,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "flow" | "insert";
  onPick?: (pick: PromptPick) => void;
  onInsert?: (text: string, title: string) => void;
  busy?: boolean;
  maxPicks?: number;
}) {
  const [tab, setTab] = useState<Tab>("prompts");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const prompts = useQuery({ queryKey: ["prompts"], queryFn: () => PromptsApi.list(), enabled: open });
  const sets = useQuery({ queryKey: ["prompt-groups"], queryFn: () => PromptsApi.groups(), enabled: open });
  const analyses = useQuery({ queryKey: ["media-analyses"], queryFn: () => AnalysesApi.list(), enabled: open });

  const groupName = useMemo(() => new Map((sets.data ?? []).map((g) => [g.id, g.name])), [sets.data]);
  const rows: Record<Tab, Row[]> = useMemo(
    () => ({
      prompts: (prompts.data ?? []).map((p) => ({
        id: p.id,
        kind: p.kind,
        title: p.title,
        text: p.text,
        note: [p.groupId && groupName.get(p.groupId) ? `in “${groupName.get(p.groupId)}”` : null, p.useCount > 0 ? `used ${p.useCount}×` : `saved ${formatDistanceToNow(new Date(p.createdAt), { addSuffix: true })}`]
          .filter(Boolean)
          .join(" · "),
      })),
      sets: (sets.data ?? []).map((g) => ({
        id: g.id,
        kind: g.kind,
        title: g.name,
        text: g.prompts.map((p) => p.title).join(" · "),
        note: `${g.prompts.length} prompt${g.prompts.length === 1 ? "" : "s"} · ${g.ratio}`,
      })),
      analyses: (analyses.data ?? []).map((a) => ({
        id: a.id,
        kind: a.kind,
        title: a.title,
        text: a.prompt,
        note: `analyzed ${formatDistanceToNow(new Date(a.createdAt), { addSuffix: true })}`,
        thumb: a.sourceUrl,
        video: a.kind === "video",
      })),
    }),
    [prompts.data, sets.data, analyses.data, groupName]
  );

  const loading = { prompts: prompts.isLoading, sets: sets.isLoading, analyses: analyses.isLoading }[tab];
  const needle = q.trim().toLowerCase();
  const list = rows[tab].filter((r) => !needle || r.title.toLowerCase().includes(needle) || r.text.toLowerCase().includes(needle));
  const pickedPrompts = picked.filter((id) => !id.startsWith("ana_"));
  const pickedAnalyses = picked.filter((id) => id.startsWith("ana_"));

  const toggle = (r: Row) => {
    if (mode === "insert") {
      onInsert?.(r.text, r.title);
      return;
    }
    if (tab === "sets") {
      onPick?.({ groupId: r.id });
      return;
    }
    setPicked((ps) => (ps.includes(r.id) ? ps.filter((x) => x !== r.id) : ps.length >= maxPicks ? ps : [...ps, r.id]));
  };

  const close = (o: boolean) => {
    if (!o) {
      setPicked([]);
      setQ("");
    }
    onOpenChange(o);
  };

  const TABS: { id: Tab; label: string; icon: React.ElementType; count: number }[] = [
    { id: "prompts", label: "Prompts", icon: ScrollText, count: rows.prompts.length },
    ...(mode === "flow" ? [{ id: "sets" as Tab, label: "Prompt sets", icon: Layers, count: rows.sets.length }] : []),
    { id: "analyses", label: "Image analyses", icon: ScanEye, count: rows.analyses.length },
  ];

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b border-border p-5 pb-4">
          <DialogTitle className="font-display">{mode === "flow" ? "Use saved prompts" : "Insert a saved prompt"}</DialogTitle>
          <DialogDescription>
            {mode === "flow"
              ? `Tick up to ${maxPicks}: each becomes one card in the flow. Or pick a whole prompt set.`
              : "Tap one to put its text in the chat."}
          </DialogDescription>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="flex rounded-full bg-secondary/60 p-1">
              {TABS.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                      tab === t.id ? "bg-background text-foreground shadow" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" /> {t.label}
                    <span className="font-mono text-[10px] text-muted-foreground">{t.count}</span>
                  </button>
                );
              })}
            </div>
            <div className="relative ml-auto w-full sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="h-9 pl-8 text-sm" aria-label="Search saved prompts" />
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-[14rem] flex-1 overflow-y-auto p-3">
          {loading ? (
            <div className="flex justify-center py-14">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : list.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-muted-foreground">
              {needle ? (
                "Nothing matches that search."
              ) : tab === "analyses" ? (
                <>
                  No analyses yet. <Link href="/image-analysis" className="font-semibold text-foreground underline underline-offset-2">Analyze an image</Link> and it shows up here.
                </>
              ) : tab === "sets" ? (
                <>
                  No prompt sets yet. Write one on the <Link href="/prompts" className="font-semibold text-foreground underline underline-offset-2">Prompts page</Link>: “3 photos: x, y, z”.
                </>
              ) : (
                <>
                  No saved prompts yet. Save some on the <Link href="/prompts" className="font-semibold text-foreground underline underline-offset-2">Prompts page</Link>.
                </>
              )}
            </div>
          ) : (
            <ul className="space-y-1.5">
              {list.map((r) => {
                const on = picked.includes(r.id);
                const Icon = r.kind === "video" ? Clapperboard : ImageIcon;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => toggle(r)}
                      disabled={busy}
                      aria-pressed={mode === "flow" && tab !== "sets" ? on : undefined}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-60",
                        on ? "border-iris bg-iris/10" : "border-border hover:border-muted-foreground/40 hover:bg-secondary/40"
                      )}
                    >
                      {mode === "flow" && tab !== "sets" && (
                        <span
                          className={cn(
                            "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                            on ? "border-iris bg-iris text-white" : "border-muted-foreground/50"
                          )}
                        >
                          {on && <Check className="h-3 w-3" />}
                        </span>
                      )}
                      {r.thumb ? (
                        r.video ? (
                          <video src={`${r.thumb}#t=0.1`} muted preload="metadata" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={r.thumb} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                        )
                      ) : null}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate text-sm font-semibold">{r.title}</span>
                        </span>
                        <span className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{r.text}</span>
                        <span className="mt-1 block text-[10px] text-muted-foreground/80">{r.note}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {mode === "flow" && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-4">
            <p className="text-xs text-muted-foreground">
              {picked.length === 0
                ? "Nothing ticked yet."
                : `${pickedPrompts.length ? `${pickedPrompts.length} prompt${pickedPrompts.length === 1 ? "" : "s"}` : ""}${pickedPrompts.length && pickedAnalyses.length ? " + " : ""}${pickedAnalyses.length ? `${pickedAnalyses.length} analys${pickedAnalyses.length === 1 ? "is" : "es"}` : ""} ticked`}
            </p>
            <Button onClick={() => onPick?.({ promptIds: pickedPrompts, analysisIds: pickedAnalyses })} disabled={picked.length === 0 || busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Make a flow with {picked.length || ""} {picked.length === 1 ? "card" : "cards"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
