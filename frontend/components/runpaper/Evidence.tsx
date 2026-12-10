"use client";

import { createContext, useContext } from "react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { CheckCircle2, FileSearch, HelpCircle } from "lucide-react";
import type { EvidenceStatus } from "@/types/paper";
import { cn } from "@/lib/utils";

// ── Page navigation: evidence chips jump to the cited page in the Paper tab ──

const PaperNavContext = createContext<((page: number) => void) | null>(null);

export const PaperNavProvider = PaperNavContext.Provider;

export function useOpenPage() {
  return useContext(PaperNavContext);
}

// ── Status pill ───────────────────────────────────────────────────────────────

const STATUS_STYLE: Record<EvidenceStatus, { label: string; className: string; hint: string }> = {
  stated: {
    label: "stated",
    className: "bg-green-500/10 text-green-700 border-green-500/20 dark:text-green-400",
    hint: "The paper gives this value explicitly.",
  },
  inferred: {
    label: "inferred",
    className: "bg-blue-500/10 text-blue-700 border-blue-500/20 dark:text-blue-400",
    hint: "Not stated, but implied by the paper or a standard setup it cites. Check before relying on it.",
  },
  missing: {
    label: "missing",
    className: "bg-amber-500/10 text-amber-700 border-amber-500/20 dark:text-amber-400",
    hint: "Needed to reproduce, but the paper does not give it. A suggested default is used.",
  },
};

export function StatusPill({ status }: { status?: EvidenceStatus | null }) {
  if (!status) return null;
  const s = STATUS_STYLE[status];
  return (
    <span
      title={s.hint}
      className={cn("inline-flex items-center rounded-full border px-1.5 py-0 text-[10px] font-medium", s.className)}
    >
      {s.label}
    </span>
  );
}

// ── Evidence chip: "p.14 ✓" with the exact quote on hover ───────────────────

export function EvidenceChip({
  page,
  quote,
  verified,
  className,
}: {
  page?: number | null;
  quote?: string | null;
  verified?: boolean | null;
  className?: string;
}) {
  const openPage = useOpenPage();
  if (!page && !quote) return null;

  const chip = (
    <button
      type="button"
      onClick={() => page && openPage?.(page)}
      disabled={!page || !openPage}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground",
        page && openPage ? "hover:bg-muted hover:text-foreground cursor-pointer" : "cursor-default",
        className,
      )}
    >
      <FileSearch className="h-3 w-3" />
      {page ? `p.${page}` : "quote"}
      {verified === true && <CheckCircle2 className="h-3 w-3 text-green-600" aria-label="quote found in PDF" />}
      {verified === false && <HelpCircle className="h-3 w-3 text-amber-600" aria-label="quote not found in PDF text" />}
    </button>
  );

  if (!quote) return chip;

  return (
    <HoverCard openDelay={150}>
      <HoverCardTrigger asChild>{chip}</HoverCardTrigger>
      <HoverCardContent className="w-80 text-xs space-y-2">
        <p className="italic leading-relaxed">“{quote}”</p>
        <p className="text-[10px] text-muted-foreground">
          {verified === true && "✓ Found word-for-word in the PDF text."}
          {verified === false && "Could not find this exact text in the PDF's text layer (it may be in a table, figure, or equation). Check the page."}
          {verified == null && "Not checked against the PDF text."}
          {page ? " Click to open the page." : ""}
        </p>
      </HoverCardContent>
    </HoverCard>
  );
}
