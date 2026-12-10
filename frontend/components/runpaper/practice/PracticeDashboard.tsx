"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Brain, Flame, GraduationCap, Loader2, Trophy } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { getMyPractice, getReview } from "@/lib/practiceApi";
import { importFromArxiv, InsufficientCreditsError } from "@/lib/paperApi";
import { CLASSICS } from "@/lib/classics";
import { AutoTour } from "@/components/onboarding/Tour";
import { cn } from "@/lib/utils";

const WEEKS = 16;

type Day = { day: string; runs: number; passes: number; reviews?: number };

function Heatmap({ activity, today }: { activity: Day[]; today?: string }) {
  const byDay = new Map(activity.map((a) => [a.day, a]));
  // The server's "today" anchors the grid (no clock reads during render).
  const end = new Date((today ?? activity[activity.length - 1]?.day ?? "2026-01-01") + "T00:00:00Z");
  const cells: Day[] = [];
  for (let i = WEEKS * 7 - 1; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(end.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    cells.push(byDay.get(key) ?? { day: key, runs: 0, passes: 0 });
  }
  const level = (c: Day) =>
    c.passes >= 3 ? 4 : c.passes >= 1 ? 3 : c.runs >= 5 ? 2 : c.runs > 0 || (c.reviews ?? 0) > 0 ? 1 : 0;
  const colors = ["bg-muted", "bg-green-500/25", "bg-green-500/45", "bg-green-500/70", "bg-green-600"];
  return (
    <div className="grid w-max auto-cols-max grid-flow-col grid-rows-7 gap-[3px]" aria-label="Practice activity, last 16 weeks">
      {cells.map((c) => (
        <div key={c.day} title={`${c.day}: ${c.runs} runs, ${c.passes} exercises passed${c.reviews ? `, ${c.reviews} reviews` : ""}`} className={cn("h-2.5 w-2.5 rounded-[2px]", colors[level(c)])} />
      ))}
    </div>
  );
}

export function PracticeDashboard() {
  const { data } = useQuery({ queryKey: ["practice-me"], queryFn: getMyPractice, retry: false });
  const { data: review } = useQuery({ queryKey: ["review-summary"], queryFn: getReview, retry: false });
  const router = useRouter();
  const [importing, setImporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async (arxiv: string) => {
    setImporting(arxiv);
    setError(null);
    try {
      const { paper_id } = await importFromArxiv(`https://arxiv.org/abs/${arxiv}`);
      router.push(`/papers/${paper_id}?tab=practice`);
    } catch (e) {
      setError(e instanceof InsufficientCreditsError ? "You are out of credits. Practice on a paper you already have, or request more in Settings." : (e as Error).message);
      setImporting(null);
    }
  };

  const continuing = data?.papers.find((p) => p.passed < p.total);

  return (
    <div className="space-y-4">
      <AutoTour id="dashboard" />
      <Card data-tour="progress">
        <CardContent className="grid gap-5 p-4 sm:grid-cols-[auto_1fr] sm:p-5">
          <div className="flex gap-6 sm:flex-col sm:gap-3">
            <Stat icon={<Flame className={cn("h-4 w-4", data?.active_today ? "text-orange-500" : "text-muted-foreground")} />} value={data?.streak ?? 0} label="day streak" />
            <Stat icon={<Trophy className="h-4 w-4 text-amber-500" />} value={data?.exercises_passed ?? 0} label="exercises passed" />
          </div>
          <div className="min-w-0 space-y-3">
            <div className="overflow-x-auto"><Heatmap activity={data?.activity ?? []} today={data?.today} /></div>
            {review && review.deck_size > 0 && <ReviewRow due={review.items.length} reviewedToday={review.reviewed_today} />}
            {continuing ? (
              <Link href={`/papers/${continuing.paper_id}?tab=practice`} className="flex items-center gap-3 rounded-lg border border-border p-3 hover:bg-muted/50">
                <GraduationCap className="h-5 w-5 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">Continue: {continuing.title}</p>
                  <div className="mt-1 flex items-center gap-2">
                    <Progress value={(continuing.passed / Math.max(1, continuing.total)) * 100} className="h-1.5 max-w-40" />
                    <span className="text-xs text-muted-foreground">{continuing.passed}/{continuing.total}</span>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
              </Link>
            ) : (
              <p className="text-sm text-muted-foreground">
                {data?.exercises_passed ? "Every track you started is done. Pick the next paper below." : "Implement one paper step by step. Tests grade your code; hints help when you are stuck."}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <div data-tour="classics">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">Implement a classic</h2>
          <span className="text-xs text-muted-foreground">roughly in learning order</span>
        </div>
        {error && <p className="mb-2 text-xs text-destructive">{error}</p>}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {CLASSICS.map((c) => (
            <button
              key={c.arxiv}
              type="button"
              onClick={() => start(c.arxiv)}
              disabled={!!importing}
              className="group flex items-start gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-muted/50 disabled:opacity-60"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-snug">{c.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{c.why}</p>
                <p className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground/80">{c.topic}</p>
              </div>
              {importing === c.arxiv ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Adding a paper uses one credit unless it is already in your list.</p>
      </div>
    </div>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  return (
    <div>
      <div className="flex items-center gap-1.5">{icon}<span className="text-2xl font-bold tabular-nums">{value}</span></div>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function ReviewRow({ due, reviewedToday }: { due: number; reviewedToday: number }) {
  if (due === 0) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-border p-3 text-sm text-muted-foreground">
        <Brain className="h-5 w-5 shrink-0 text-violet-500" />
        {reviewedToday > 0 ? `Daily review done: ${reviewedToday} questions today.` : "No review questions due today."}
      </div>
    );
  }
  return (
    <Link href="/review" className="flex items-center gap-3 rounded-lg border border-violet-500/30 bg-violet-500/5 p-3 hover:bg-violet-500/10">
      <Brain className="h-5 w-5 shrink-0 text-violet-500" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">Daily review: {due} {due === 1 ? "question" : "questions"} due</p>
        <p className="text-xs text-muted-foreground">About {Math.max(1, Math.round(due * 0.5))} min. Keeps your streak.</p>
      </div>
      <ArrowRight className="h-4 w-4 text-muted-foreground" />
    </Link>
  );
}
