"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowUp, Loader2, MessageSquare } from "lucide-react";
import { apiError } from "@/api/client";
import type { ImageChatTurn } from "@/models";
import { PromptModelPicker, usePromptModel } from "@/components/prompts/PromptModelPicker";
import { useCatalog } from "@/hooks/use-catalog";
import { usd } from "@/lib/catalog";
import { cn } from "@/lib/utils";

export interface ImageChatReply {
  reply: string;
  /** AI asked before editing: answers to tap */
  options?: string[] | null;
  byAi: boolean;
}

interface ImageChatBoxProps {
  /** the chat so far under this image, oldest first */
  turns: ImageChatTurn[];
  /** send a message; resolves once the edit (if any) is done */
  onSend: (message: string, textModel?: string) => Promise<ImageChatReply>;
  /** after a reply: refresh the image and its versions */
  onReplied?: (res: ImageChatReply) => void;
  /** estimated USD cost of one edit; the catalog's edit price by default */
  cost?: number;
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
}

/**
 * The chat under one image: say what to change ("make her smile", "swap the mug for a glass"). AI looks at the image,
 * writes the exact edit and runs it — a new version. It asks first only when it really can't tell what you mean.
 */
export function ImageChatBox({ turns, onSend, onReplied, cost, size = "md", disabled, className }: ImageChatBoxProps) {
  const catalog = useCatalog();
  const editCost = cost ?? catalog.editCostUsd;
  const qc = useQueryClient();
  const writer = usePromptModel();
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const sm = size === "sm";

  const send = useMutation({
    mutationFn: (text: string) => onSend(text, writer.model?.id),
    onMutate: (text) => {
      setPending(text);
      setMessage("");
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["prompt-ai"] });
      onReplied?.(res);
      if (!res.byAi) toast.message("AI chat is unavailable right now", { description: "Your words went to the image model as written." });
    },
    onError: (e, text) => {
      setMessage(text);
      const { status, message: msg, retryAfterSeconds } = apiError(e);
      toast.error(msg, {
        description: status === 429 && retryAfterSeconds ? `Try again in ${Math.ceil(retryAfterSeconds / 60)} min.` : undefined,
      });
      qc.invalidateQueries({ queryKey: ["prompt-ai"] });
    },
    onSettled: () => setPending(null),
  });

  // Small cards show the last exchange (and any open question); the rest opens on demand.
  const last = turns[turns.length - 1];
  const asking = last?.role === "assistant" && (last.options?.length ?? 0) > 0;
  const shown = sm && !open ? turns.slice(-2) : turns;
  const hidden = turns.length - shown.length;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [turns.length, pending, open]);

  const canSend = message.trim().length >= 2 && !send.isPending && !disabled;
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (canSend) send.mutate(message.trim());
  };

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex items-center gap-1.5 self-start text-[11px] font-semibold text-muted-foreground hover:text-foreground"
        >
          <MessageSquare className="h-3 w-3" />
          {open ? "Hide chat" : `Chat · ${turns.length}`}
        </button>
      )}
      {(shown.length > 0 || pending) && (
        <div ref={listRef} className={cn("space-y-1.5 overflow-y-auto scrollbar-thin", sm ? "max-h-44" : "max-h-72")}>
          {shown.map((t, i) => (
            <div key={t.id} className={cn("flex flex-col", t.role === "user" ? "items-end" : "items-start")}>
              <div
                className={cn(
                  "max-w-[90%] rounded-2xl px-3 py-1.5 leading-snug",
                  sm ? "text-[12px]" : "text-[13px]",
                  t.role === "user" ? "bg-iris/15 text-foreground" : "bg-secondary text-foreground"
                )}
              >
                {t.text}
                {t.role === "assistant" && t.version != null && (
                  <span className="ml-1.5 rounded-full bg-background/70 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">v{t.version}</span>
                )}
              </div>
              {/* AI asked before editing: answer with a tap (or type). */}
              {t.role === "assistant" && t.options && t.options.length > 0 && i === shown.length - 1 && !pending && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {t.options.map((o) => (
                    <button
                      key={o}
                      type="button"
                      disabled={send.isPending || disabled}
                      onClick={() => send.mutate(o)}
                      className="rounded-full border border-iris/50 bg-background/80 px-2.5 py-1 text-left text-[12px] font-semibold text-foreground transition-colors hover:bg-iris/15 disabled:opacity-50"
                    >
                      {o}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {pending && (
            <>
              <div className="flex justify-end">
                <div className={cn("max-w-[90%] rounded-2xl bg-iris/15 px-3 py-1.5 leading-snug", sm ? "text-[12px]" : "text-[13px]")}>{pending}</div>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" /> Looking at the image and editing…
              </div>
            </>
          )}
        </div>
      )}

      <form onSubmit={submit} className="flex items-center gap-1.5 rounded-full border border-input bg-background py-1 pl-3 pr-1 focus-within:border-iris/60">
        <input
          maxLength={500}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={asking ? "Answer, or say it another way…" : sm ? "Change something…" : "Change something: make her smile, swap the mug for a glass…"}
          disabled={send.isPending || disabled}
          className={cn("min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground", sm ? "h-6 text-xs" : "h-7 text-sm")}
          aria-label="Ask for a change to this image"
        />
        {!sm && <PromptModelPicker ai={writer.ai} value={writer.model?.id} onChange={writer.choose} />}
        <span className="shrink-0 rounded-full bg-secondary px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground" title="Each edit is a new version · estimated cost at list price">
          ≈ {usd(editCost)}
        </span>
        <button
          type="submit"
          disabled={!canSend}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity disabled:opacity-40"
          aria-label="Send"
        >
          {send.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" />}
        </button>
      </form>
    </div>
  );
}
