"use client";

import { useState, type MouseEvent } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { downloadMedia } from "@/lib/download";
import { cn } from "@/lib/utils";

/**
 * Download one generated image or video as a file. `variant`: "icon" (a small round button, for cards and overlays),
 * "button" (an outlined button with the word Download). Clicks don't reach links or cards around it.
 */
export function DownloadButton({
  url,
  name,
  video,
  variant = "icon",
  className,
}: {
  url?: string | null;
  name?: string;
  video?: boolean;
  variant?: "icon" | "button" | "overlay";
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  if (!url) return null;
  const label = `Download ${video ? "video" : "image"}`;

  const onClick = async (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      await downloadMedia(url, name);
    } catch {
      toast.error("Couldn't download the file. Try again.");
    } finally {
      setTimeout(() => setBusy(false), 600);
    }
  };

  const Icon = busy ? Loader2 : Download;
  if (variant === "button") {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary hover:text-primary",
          className
        )}
      >
        <Icon className={cn("h-3.5 w-3.5", busy && "animate-spin")} /> Download
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        variant === "overlay"
          ? "flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur transition-colors hover:bg-primary hover:text-primary-foreground"
          : "flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
        className
      )}
    >
      <Icon className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
    </button>
  );
}
