"use client";

import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2, CircleDashed, CircleDot, Download, GraduationCap, HelpCircle, Loader2,
  RefreshCw, ShieldCheck, Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { exportPortfolio, getPractice, startPractice } from "@/lib/practiceApi";
import type { Exercise } from "@/types/practice";
import { ExerciseView } from "./ExerciseView";
import { QuizView } from "./QuizView";
import { SharePanel } from "./SharePanel";
import { AutoTour } from "@/components/onboarding/Tour";
import { cn } from "@/lib/utils";

const BUILD_STEPS = [
  "Choosing the parts of the paper worth implementing",
  "Writing starter code, tests and hints for each step",
  "Running every reference solution against its tests",
  "Checking that the starter code fails, so there is something to do",
  "Checking every quote against the PDF",
];

export function PracticeTab({ paperId, paperComplete }: { paperId: string; paperComplete: boolean }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const { data, isLoading, error, dataUpdatedAt } = useQuery({
    queryKey: ["practice", paperId],
    queryFn: () => getPractice(paperId),
    enabled: paperComplete,
    refetchInterval: (q) => (q.state.data?.status === "generating" ? 4000 : false),
  });

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["practice", paperId] });
    queryClient.invalidateQueries({ queryKey: ["practice-me"] });
  }, [queryClient, paperId]);

  const start = async () => {
    setStarting(true);
    setStartError(null);
    try {
      await startPractice(paperId);
      refresh();
    } catch (e) {
      setStartError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const doExport = async () => {
    setExporting(true);
    try {
      const { blob, filename } = await exportPortfolio(paperId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  if (!paperComplete) {
    return <Notice icon={<Loader2 className="h-6 w-6 animate-spin text-primary" />} title="Practice unlocks when the analysis finishes" body="Exercises are built from the verified implementation, so they wait for the code to pass its sandbox run." />;
  }
  if (isLoading) return <Notice icon={<Loader2 className="h-6 w-6 animate-spin text-primary" />} title="Loading practice…" />;
  if (error || !data) return <Notice icon={<HelpCircle className="h-6 w-6 text-destructive" />} title="Could not load practice" body={(error as Error)?.message} />;

  if (data.status === "not_started" || data.status === "failed") {
    return (
      <Card>
        <CardContent className="mx-auto max-w-2xl py-12 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
            <GraduationCap className="h-6 w-6 text-primary" />
          </div>
          <h3 className="text-lg font-semibold">Implement this paper yourself</h3>
          <p className="text-sm text-muted-foreground">
            Get 4 to 6 short exercises that take you from the first building block to the full method.
            You write the code; tests that encode the paper&apos;s own rules grade it in a sandbox.
            Hints, an AI tutor and the reference solution are there when you are stuck.
          </p>
          <div className="mx-auto grid max-w-lg gap-2 text-left text-xs text-muted-foreground sm:grid-cols-3">
            <Feature icon={<ShieldCheck className="h-4 w-4 text-green-600" />} text="Every exercise is checked: the reference passes, the starter fails" />
            <Feature icon={<Target className="h-4 w-4 text-violet-600" />} text="Each step cites the page and sentence it implements" />
            <Feature icon={<Download className="h-4 w-4 text-sky-600" />} text="Export your work as a portfolio repo with passing tests" />
          </div>
          {data.status === "failed" && (
            <p className="text-sm text-amber-700 dark:text-amber-400">{data.reason || "The last attempt did not produce exercises that pass our checks."}</p>
          )}
          {!data.can_build && data.reason && <p className="text-sm text-muted-foreground">{data.reason}</p>}
          {startError && <p className="text-sm text-destructive">{startError}</p>}
          <Button onClick={start} disabled={starting || data.can_build === false} className="gap-1.5">
            {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : data.status === "failed" ? <RefreshCw className="h-4 w-4" /> : <GraduationCap className="h-4 w-4" />}
            {data.status === "failed" ? "Try again" : "Build my practice track"}
          </Button>
          <p className="text-[11px] text-muted-foreground">Takes 2 to 4 minutes, once per paper. Everyone studying this paper shares the track.</p>
        </CardContent>
      </Card>
    );
  }

  if (data.status === "generating") {
    // dataUpdatedAt advances with each 4 s poll, so the steps move without a timer.
    const elapsed = data.started_at ? (dataUpdatedAt - new Date(data.started_at).getTime()) / 1000 : 0;
    const step = Math.min(BUILD_STEPS.length - 1, Math.floor(elapsed / 35));
    return (
      <Card>
        <CardContent className="mx-auto max-w-lg py-12 space-y-4">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <h3 className="font-semibold">Building your practice track</h3>
          </div>
          <ol className="space-y-2">
            {BUILD_STEPS.map((s, i) => (
              <li key={s} className={cn("flex items-center gap-2 text-sm", i > step && "text-muted-foreground")}>
                {i < step ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : i === step ? <CircleDot className="h-4 w-4 animate-pulse text-primary" /> : <CircleDashed className="h-4 w-4" />}
                {s}
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">You can keep reading the Brief meanwhile; this page updates by itself.</p>
        </CardContent>
      </Card>
    );
  }

  const exercises = data.exercises ?? [];
  const firstOpen = exercises.find((e) => e.progress.status !== "passed")?.id ?? exercises[0]?.id;
  const current = selected ?? firstOpen ?? "quiz";
  const idx = exercises.findIndex((e) => e.id === current);
  const passed = data.summary?.passed ?? 0;
  const total = data.summary?.total ?? exercises.length;

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <AutoTour id="practice" />
      {/* Sidebar: path */}
      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <div className="space-y-2" data-tour="practice-path">
          <p className="text-sm font-semibold leading-snug">{data.track?.title || "Practice track"}</p>
          {data.track?.summary && <p className="text-xs text-muted-foreground">{data.track.summary}</p>}
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{passed}/{total} done</span>
              <span>~{data.summary?.minutes ?? 0} min total</span>
            </div>
            <Progress value={total ? (passed / total) * 100 : 0} className="h-1.5" />
          </div>
        </div>
        <nav className="space-y-1">
          {exercises.map((ex, i) => (
            <PathItem key={ex.id} ex={ex} index={i} active={ex.id === current} onClick={() => setSelected(ex.id)} />
          ))}
          {(data.quiz?.length ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => setSelected("quiz")}
              className={cn("flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm", current === "quiz" ? "bg-muted font-medium" : "hover:bg-muted/50")}
            >
              {data.quiz_progress?.status === "passed" ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <HelpCircle className="h-4 w-4 text-muted-foreground" />}
              Understanding quiz
              {data.quiz_progress && <span className="ml-auto text-xs text-muted-foreground">{data.quiz_progress.best_passed}/{data.quiz_progress.total}</span>}
            </button>
          )}
        </nav>
        {data.track?.skills && data.track.skills.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">You will practise</p>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {data.track.skills.map((s) => <li key={s}>• {s}</li>)}
            </ul>
          </div>
        )}
        <div className="space-y-2" data-tour="practice-share">
        <Button variant="outline" size="sm" className="w-full gap-1.5" onClick={doExport} disabled={exporting}>
          {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          Export as portfolio repo
        </Button>
        <SharePanel paperId={paperId} canShare={(data.exercises ?? []).some((e) => e.progress.status === "passed")} />
        </div>
      </aside>

      {/* Main */}
      <Card>
        <CardContent className="p-4 sm:p-6">
          {current === "quiz" ? (
            <QuizView paperId={paperId} questions={data.quiz ?? []} best={data.quiz_progress} onDone={refresh} />
          ) : idx >= 0 ? (
            <ExerciseView
              paperId={paperId}
              exercise={exercises[idx]}
              index={idx}
              onProgress={refresh}
              hasNext={idx < exercises.length - 1 || (data.quiz?.length ?? 0) > 0}
              onNext={() => setSelected(exercises[idx + 1]?.id ?? "quiz")}
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function PathItem({ ex, index, active, onClick }: { ex: Exercise; index: number; active: boolean; onClick: () => void }) {
  const p = ex.progress;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm", active ? "bg-muted font-medium" : "hover:bg-muted/50")}
    >
      {p.status === "passed" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
        : p.status === "started" ? <CircleDot className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
        : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1">
        <span className="block leading-snug">{index + 1}. {ex.title}</span>
        {p.status === "started" && p.total > 0 && (
          <span className="text-[11px] font-normal text-muted-foreground">{p.best_passed}/{p.total} tests · {p.attempts} {p.attempts === 1 ? "run" : "runs"}</span>
        )}
      </span>
    </button>
  );
}

function Feature({ icon, text }: { icon: React.ReactNode; text: string }) {
  return <div className="flex items-start gap-2 rounded-md border border-border p-2">{icon}<span>{text}</span></div>;
}

function Notice({ icon, title, body }: { icon: React.ReactNode; title: string; body?: string }) {
  return (
    <Card>
      <CardContent className="py-14 text-center space-y-2">
        <div className="flex justify-center">{icon}</div>
        <p className="text-sm font-medium">{title}</p>
        {body && <p className="mx-auto max-w-md text-xs text-muted-foreground">{body}</p>}
      </CardContent>
    </Card>
  );
}
