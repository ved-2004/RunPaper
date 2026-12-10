"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Linkedin, Loader2, Share2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { createShare, getShare, revokeShare } from "@/lib/practiceApi";

/**
 * Opt-in public progress link for one paper. The learner chooses the name on
 * the card; the card never shows code or email, and the link can be revoked.
 */
export function SharePanel({ paperId, canShare }: { paperId: string; canShare: boolean }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["share", paperId], queryFn: () => getShare(paperId), retry: false });
  const share = data?.share ?? null;

  const [open, setOpen] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const shownName = name ?? share?.display_name ?? user?.name?.split(" ")[0] ?? "";
  const url = share && typeof window !== "undefined" ? `${window.location.origin}/s/${share.token}` : "";

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await createShare(paperId, shownName.trim());
      queryClient.setQueryData(["share", paperId], { share: r.share });
      setName(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    try {
      await revokeShare(paperId);
      queryClient.setQueryData(["share", paperId], { share: null });
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (!open) {
    return (
      <Button variant="outline" size="sm" className="w-full gap-1.5" onClick={() => setOpen(true)} disabled={!canShare && !share}
        title={canShare || share ? undefined : "Pass an exercise to share your progress"}>
        <Share2 className="h-3.5 w-3.5" /> {share ? "Your progress link" : "Share progress"}
      </Button>
    );
  }

  return (
    <div className="space-y-2.5 rounded-lg border border-border p-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold">Share your progress</p>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-muted-foreground hover:text-foreground">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        A public page and preview image with the paper, exercises passed, and where you used hints or the solution. Never your code or email.
      </p>
      <label className="block space-y-1">
        <span className="text-[11px] text-muted-foreground">Name on the card</span>
        <Input value={shownName} maxLength={60} onChange={(e) => setName(e.target.value)} className="h-8 text-sm" />
      </label>
      {error && <p className="text-[11px] text-destructive">{error}</p>}

      {!share ? (
        <Button size="sm" className="w-full gap-1.5" onClick={save} disabled={busy || !shownName.trim()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Share2 className="h-3.5 w-3.5" />} Create public link
        </Button>
      ) : (
        <div className="space-y-2">
          {name !== null && name.trim() !== share.display_name && (
            <Button size="sm" variant="secondary" className="w-full" onClick={save} disabled={busy || !shownName.trim()}>Update name</Button>
          )}
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" className="flex-1 gap-1.5" onClick={copy}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy link"}
            </Button>
            <Button asChild size="sm" variant="outline" className="gap-1.5" title="Open the public page">
              <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3.5 w-3.5" /></a>
            </Button>
          </div>
          <Button asChild size="sm" className="w-full gap-1.5 bg-[#0a66c2] text-white hover:bg-[#0a66c2]/90">
            <a href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer">
              <Linkedin className="h-3.5 w-3.5" /> Share on LinkedIn
            </a>
          </Button>
          <a href={`/s/${share.token}/opengraph-image`} target="_blank" rel="noopener noreferrer" className="block text-center text-[11px] text-muted-foreground underline underline-offset-2">
            Open the card image
          </a>
          <button type="button" onClick={revoke} disabled={busy} className="block w-full text-center text-[11px] text-muted-foreground hover:text-destructive">
            Turn off this link
          </button>
        </div>
      )}
    </div>
  );
}
