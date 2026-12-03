"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  Copy,
  CornerDownRight,
  Flame,
  FolderInput,
  FolderMinus,
  GitBranch,
  Loader2,
  Save,
  ScrollText,
  Sparkles,
  Type,
  WandSparkles,
} from "lucide-react";
import type { Ad } from "@/models";
import { AdsApi } from "@/api/ads.api";
import { AdCopyApi, variantText } from "@/api/adcopy.api";
import { apiError } from "@/api/client";
import { useCatalog } from "@/hooks/use-catalog";
import { findModel, hasHighQuality, modelUnitCost, usd } from "@/lib/catalog";
import { placementLabel } from "@/lib/taxonomy";
import { CreativePreview } from "@/components/creative/CreativePreview";
import { ImageChatBox } from "@/components/creative/ImageChatBox";
import { PlatformChip } from "@/components/shared/PlatformChip";
import { DownloadButton } from "@/components/shared/DownloadButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { ANALYZE_ENABLED } from "@/lib/features";
import { cn } from "@/lib/utils";
import { FolderDot, FolderMenuItems, NewFolderDialog, VersionTagPicker, useFolders, useMoveAd } from "@/components/folders/FolderParts";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { versionNumber } from "@/lib/folders";

function Section({ title, icon: Icon, children, action }: { title: string; icon: React.ElementType; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="eyebrow flex items-center gap-1.5">
          <Icon className="h-3 w-3" /> {title}
        </p>
        {action}
      </div>
      {children}
    </section>
  );
}

function CopyText({ text, label = "Copy" }: { text: string; label?: string }) {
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
      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
    >
      {done ? <Check className="h-3.5 w-3.5 text-mint" /> : <Copy className="h-3.5 w-3.5" />} {done ? "Copied" : label}
    </button>
  );
}

/** A small linked ad: thumbnail + its prompt. */
function AdLink({ ad }: { ad: Ad }) {
  return (
    <Link href={`/ads/${ad.id}`} className="flex items-center gap-2.5 rounded-xl border border-border p-2 transition-colors hover:border-iris/50">
      <span className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-secondary">
        {ad.mediaUrl ? (
          ad.creativeType === "video" ? (
            <video src={`${ad.mediaUrl}#t=0.1`} muted preload="metadata" className="h-full w-full object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={ad.mediaUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
          )
        ) : null}
      </span>
      <span className="min-w-0">
        <span className="line-clamp-2 text-xs leading-snug">{ad.prompt || ad.name}</span>
        <span className="mt-0.5 block text-[10px] text-muted-foreground">{formatDistanceToNow(new Date(ad.createdAt), { addSuffix: true })}</span>
      </span>
    </Link>
  );
}

export default function AdPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const qc = useQueryClient();
  const catalog = useCatalog();

  const adQuery = useQuery({ queryKey: ["ad", id], queryFn: () => AdsApi.get(id) });
  const ad = adQuery.data;
  const folders = useFolders();
  const allAds = useQuery({ queryKey: ["ads"], queryFn: () => AdsApi.list() });
  const copies = useQuery({ queryKey: ["ad-copies", id], queryFn: () => AdCopyApi.list(id) });
  const platforms = useQuery({ queryKey: ["copy-platforms"], queryFn: () => AdCopyApi.platforms(), staleTime: Infinity });
  const move = useMoveAd();
  const [newFolder, setNewFolder] = useState(false);
  const folder = ad?.folderId ? folders.data?.find((f) => f.id === ad.folderId) : undefined;
  const nextVersion =
    Math.max(0, ...(allAds.data ?? []).filter((a) => a.folderId && a.folderId === ad?.folderId).map((a) => versionNumber(a.versionTag) ?? 0)) + 1;
  const parent = ad?.parentAdId ? allAds.data?.find((a) => a.id === ad.parentAdId) : undefined;
  const children = useMemo(() => (allAds.data ?? []).filter((a) => a.parentAdId === id), [allAds.data, id]);

  const [name, setName] = useState("");
  const [hook, setHook] = useState("");
  const [primaryText, setPrimaryText] = useState("");
  const [cta, setCta] = useState("");
  const [ready, setReady] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (!ad) return;
    setName(ad.name);
    setHook(ad.hook);
    setPrimaryText(ad.primaryText);
    setCta(ad.callToAction);
    setReady(ad.status === "ready");
    setDraft(ad.prompt ?? "");
    setDirty(false);
  }, [ad]);

  const mark = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  const save = useMutation({
    mutationFn: () => AdsApi.update(id, { name, hook, primaryText, callToAction: cta, status: ready ? "ready" : "draft" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ads"] });
      qc.invalidateQueries({ queryKey: ["ad", id] });
      setDirty(false);
      toast.success("Changes saved");
    },
    onError: () => toast.error("Couldn't save. Is the API running?"),
  });

  // The chat under the image: an edit makes a NEW ad (made from this one), which opens next. This ad stays as it is.
  const sendChat = async (message: string, textModel?: string) => {
    const res = await AdsApi.chat(id, { message, textModel });
    qc.invalidateQueries({ queryKey: ["ads"] });
    if (res.changed) {
      toast.success("New ad made from this one");
      router.push(`/ads/${res.ad.id}`);
    } else qc.invalidateQueries({ queryKey: ["ad", id] });
    return res;
  };

  // A new ad with the changed prompt: same settings; this ad stays as it is.
  const model = ad ? findModel(catalog.models, ad.creativeType === "video" ? "video" : "image", ad.modelPicked) : null;
  const seconds = ad?.durationSeconds ?? ad?.video?.durationSeconds ?? null;
  const cost = model ? modelUnitCost(model, hasHighQuality(model) ? ad?.quality : "standard", seconds) : 0;
  const generate = useMutation({
    mutationFn: () => AdsApi.generate(id, { prompt: draft.trim() }),
    onSuccess: (g) => {
      qc.invalidateQueries({ queryKey: ["generations"] });
      router.push(`/generations/${g.id}`);
    },
    onError: (e) => toast.error(apiError(e).message),
  });

  if (adQuery.isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (adQuery.isError || !ad) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20 text-center">
        <h1 className="font-display text-xl font-bold">Ad not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">It may have been deleted, or the API isn't running.</p>
        <Button asChild className="mt-6" variant="outline">
          <Link href="/ads">Back to My Ads</Link>
        </Button>
      </div>
    );
  }

  const changed = draft.trim() !== (ad.prompt ?? "").trim();
  // The model that actually made it, when it's one on the menu and not the one picked (Auto → Nano Banana 2.1).
  const usedEntry = ad.model ? catalog.models[ad.creativeType === "video" ? "video" : "image"].find((m) => m.id === ad.model) : undefined;
  const usedModel = usedEntry && usedEntry.id !== model?.id ? usedEntry.name : null;

  return (
    <div className="flex min-h-[calc(100vh-4rem)] flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-background px-4 py-3 sm:px-6">
        <Button asChild variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" aria-label="Back to My Ads">
          <Link href="/ads"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <Input
          value={name}
          onChange={(e) => mark(setName)(e.target.value)}
          className="h-8 w-full border-transparent bg-transparent font-semibold hover:border-border focus:border-input sm:w-56"
          aria-label="Ad name"
        />
        <PlatformChip platform={ad.platform} placementLabel={placementLabel(ad.platform, ad.placement)} />
        <Badge variant="outline" className="border-border font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
          {ad.creativeType} · {ad.aspectRatio}
        </Badge>
        <VersionTagPicker ad={ad} nextVersion={nextVersion} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
              {folder ? <FolderDot color={folder.color} /> : <FolderInput className="h-3.5 w-3.5" />}
              <span className="max-w-[10rem] truncate">{folder ? folder.name : "Save to folder"}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <FolderMenuItems
              folders={folders.data ?? []}
              currentId={ad.folderId}
              onPick={(f) => f.id !== ad.folderId && move.mutate({ ad, folderId: f.id, folderName: f.name })}
              onNew={() => setNewFolder(true)}
            />
            {folder && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.push(`/folders/${folder.id}`)}>
                  <FolderInput className="mr-2 h-4 w-4" /> Open {folder.name}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => move.mutate({ ad, folderId: null })}>
                  <FolderMinus className="mr-2 h-4 w-4" /> Remove from folder
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <NewFolderDialog open={newFolder} onOpenChange={setNewFolder} onCreated={(f) => move.mutate({ ad, folderId: f.id, folderName: f.name })} />
        <div className="ml-auto flex flex-wrap items-center gap-2 sm:gap-3">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Switch checked={ready} onCheckedChange={mark(setReady)} aria-label="Ready status" />
            {ready ? "Ready" : "Draft"}
          </label>
          {ANALYZE_ENABLED && (
            <Button variant="outline" size="sm" className="border-flame/40 text-flame hover:bg-flame-soft hover:text-flame" onClick={() => router.push(`/analyze?adId=${ad.id}&platform=${ad.platform}`)}>
              <Flame className="mr-1.5 h-3.5 w-3.5" /> Analyze
            </Button>
          )}
          <DownloadButton variant="button" url={ad.mediaUrl} video={ad.creativeType === "video"} name={ad.versionTag ? `${ad.name} ${ad.versionTag}` : ad.name} />
          <Button size="sm" onClick={() => save.mutate()} disabled={!dirty || save.isPending}>
            {save.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />}
            Save
          </Button>
        </div>
      </div>

      <div className="grid min-w-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* The ad */}
        <div className="flex min-w-0 justify-center bg-canvas p-4 sm:p-10">
          <div className="w-full max-w-md">
            <CreativePreview
              creativeType={ad.creativeType}
              ratio={ad.aspectRatio}
              imageSeed={ad.imageSeed}
              palette={ad.palette}
              hook={hook}
              callToAction={cta}
              video={ad.video}
              slides={ad.slides}
              brandName={ad.name}
              size="lg"
              mediaUrl={ad.mediaUrl}
            />
            {ad.creativeType !== "video" && (
              <div className="mt-6 space-y-3">
                <ImageChatBox turns={ad.chat ?? []} onSend={sendChat} />
                <p className="text-[11px] text-muted-foreground">An edit makes a new ad, made from this one. This ad stays as it is.</p>
              </div>
            )}
          </div>
        </div>

        {/* How it was made, the copy, the text on it */}
        <aside className="space-y-4 border-t border-border bg-card/30 p-4 sm:p-5 lg:border-l lg:border-t-0">
          <Section title="How it was made" icon={ScrollText} action={ad.prompt ? <CopyText text={ad.prompt} /> : undefined}>
            <p className="whitespace-pre-line text-sm leading-relaxed [overflow-wrap:anywhere]">
              {ad.prompt || <span className="text-muted-foreground">No prompt was recorded for this ad.</span>}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
              {model && <><dt className="text-muted-foreground">Model picked</dt><dd className="truncate text-right">{model.name}</dd></>}
              {usedModel && <><dt className="text-muted-foreground">Made by</dt><dd className="truncate text-right">{usedModel}</dd></>}
              <dt className="text-muted-foreground">Quality</dt>
              <dd className="text-right">{ad.quality === "high" ? (ad.creativeType === "video" ? "1080p" : "High") : ad.creativeType === "video" ? "720p" : "Standard"}</dd>
              <dt className="text-muted-foreground">Format</dt>
              <dd className="text-right font-mono">{ad.aspectRatio}{seconds ? ` · ${seconds}s` : ""}</dd>
              <dt className="text-muted-foreground">Made</dt>
              <dd className="text-right">{format(new Date(ad.createdAt), "d MMM yyyy, HH:mm")}</dd>
            </dl>
            {(parent || children.length > 0) && (
              <div className="mt-4 space-y-2 border-t border-border pt-3">
                {parent && (
                  <div>
                    <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                      <GitBranch className="h-3 w-3" /> Made from
                    </p>
                    <AdLink ad={parent} />
                  </div>
                )}
                {children.length > 0 && (
                  <div>
                    <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                      <CornerDownRight className="h-3 w-3" /> Made from this ({children.length})
                    </p>
                    <div className="space-y-1.5">
                      {children.slice(0, 6).map((c) => (
                        <AdLink key={c.id} ad={c} />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Section>

          <Section title="New ad from this prompt" icon={WandSparkles}>
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={5} maxLength={4000} className="text-sm" aria-label="Prompt for a new ad" />
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-[11px] text-muted-foreground">Same settings. This ad stays as it is.</p>
              <Button size="sm" onClick={() => generate.mutate()} disabled={generate.isPending || draft.trim().length < 4}>
                {generate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {changed ? "Generate new ad" : "Generate again"}
                <span className="rounded-full bg-primary-foreground/15 px-1.5 py-0.5 font-mono text-[10px]" title="Estimated cost at your AI provider's list price">≈ {usd(cost)}</span>
              </Button>
            </div>
          </Section>

          <Section
            title="Ad copy"
            icon={Type}
            action={
              <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                <Link href={`/copy?adId=${ad.id}`}>Write copy</Link>
              </Button>
            }
          >
            {copies.isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : (copies.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">No copy written for this ad yet. Captions, ad text and hashtags you write for it show up here.</p>
            ) : (
              <ul className="space-y-2">
                {copies.data!.map((c) => {
                  const p = platforms.data?.find((x) => x.id === c.platform);
                  const v = c.variants[0];
                  const lead = v ? v.fields[p?.fields[0]?.key ?? ""] ?? Object.values(v.fields)[0] : "";
                  return (
                    <li key={c.id} className="rounded-xl bg-secondary/40 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold">
                          {p?.name ?? c.platform} <span className="font-normal text-muted-foreground">· {p?.kind} · {c.variants.length} version{c.variants.length === 1 ? "" : "s"}</span>
                        </span>
                        {v && <CopyText text={variantText(p, v)} />}
                      </div>
                      <p className="mt-1 line-clamp-3 text-xs leading-relaxed [overflow-wrap:anywhere]">{lead}</p>
                      {v && v.hashtags.length > 0 && <p className="mt-1 truncate text-[11px] text-iris">{v.hashtags.join(" ")}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section title="Text on the ad" icon={Type}>
            <div className="space-y-3">
              <div>
                <Label htmlFor="hook" className="text-xs">Headline</Label>
                <Textarea id="hook" className="mt-1.5 min-h-14 text-sm" value={hook} onChange={(e) => mark(setHook)(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="primary" className="text-xs">Primary text</Label>
                <Textarea id="primary" className="mt-1.5 min-h-16 text-sm" value={primaryText} onChange={(e) => mark(setPrimaryText)(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="cta" className="text-xs">Button</Label>
                <Input id="cta" className="mt-1.5" value={cta} onChange={(e) => mark(setCta)(e.target.value)} />
              </div>
              <p className={cn("text-[11px] text-muted-foreground", dirty && "text-honey")}>
                {dirty ? "Unsaved changes — press Save." : "These sit next to the image; changing them doesn't change the image."}
              </p>
            </div>
          </Section>
        </aside>
      </div>
    </div>
  );
}
