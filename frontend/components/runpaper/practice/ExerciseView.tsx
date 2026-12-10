"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2, ChevronRight, CircleDashed, Clock, Eye, Lightbulb, Loader2, Play,
  RotateCcw, Sparkles, TriangleAlert, XCircle, Bot, PartyPopper,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TexMath } from "@/components/ui/katex-math";
import { EvidenceChip } from "@/components/runpaper/Evidence";
import { CodeEditor } from "./CodeEditor";
import { MiniMarkdown } from "./MiniMarkdown";
import {
  askTutor, clearDraft, loadDraft, revealSolution, runExercise, saveDraft,
} from "@/lib/practiceApi";
import { RateLimitError } from "@/lib/paperApi";
import type { Exercise, GradeResult } from "@/types/practice";
import { cn } from "@/lib/utils";

const DIFFICULTY: Record<Exercise["difficulty"], string> = {
  warmup: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
  core: "bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/20",
  stretch: "bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/20",
};

export function ExerciseView({
  paperId,
  exercise,
  index,
  onProgress,
  onNext,
  hasNext,
}: {
  paperId: string;
  exercise: Exercise;
  index: number;
  onProgress: () => void;
  onNext?: () => void;
  hasNext: boolean;
}) {
  const initial = loadDraft(paperId, exercise.id) ?? exercise.progress.code ?? exercise.starter_py;
  const [code, setCode] = useState(initial);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<GradeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hintsShown, setHintsShown] = useState(0);
  const [tutor, setTutor] = useState<string | null>(null);
  const [tutorLoading, setTutorLoading] = useState(false);
  const [solution, setSolution] = useState<string | null>(exercise.solution_py ?? null);
  const [takeaway, setTakeaway] = useState<string | null>(exercise.takeaway ?? null);
  const [confirmReveal, setConfirmReveal] = useState(false);
  const [justPassed, setJustPassed] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const passed = exercise.progress.status === "passed" || result?.status === "passed";

  // Reset local state when switching exercises.
  useEffect(() => {
    setCode(loadDraft(paperId, exercise.id) ?? exercise.progress.code ?? exercise.starter_py);
    setResult(null);
    setError(null);
    setHintsShown(0);
    setTutor(null);
    setSolution(exercise.solution_py ?? null);
    setTakeaway(exercise.takeaway ?? null);
    setConfirmReveal(false);
    setJustPassed(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercise.id]);

  const onChange = (value: string) => {
    setCode(value);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveDraft(paperId, exercise.id, value), 400);
  };

  const run = useCallback(async () => {
    if (running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await runExercise(paperId, exercise.id, code);
      setResult(res.result);
      if (res.solution_py) setSolution(res.solution_py);
      if (res.takeaway) setTakeaway(res.takeaway);
      if (res.progress?.first_pass) setJustPassed(true);
      onProgress();
    } catch (e) {
      setError(e instanceof RateLimitError ? "Slow down a little: too many runs in the last minute." : (e as Error).message);
    } finally {
      setRunning(false);
    }
  }, [running, paperId, exercise.id, code, onProgress]);

  const askForHint = async () => {
    setTutorLoading(true);
    setTutor(null);
    try {
      const res = await askTutor(paperId, exercise.id, code);
      setTutor(res.feedback);
      onProgress();
    } catch (e) {
      setTutor((e as Error).message);
    } finally {
      setTutorLoading(false);
    }
  };

  const reveal = async () => {
    if (!confirmReveal) { setConfirmReveal(true); return; }
    const res = await revealSolution(paperId, exercise.id);
    setSolution(res.solution_py);
    if (res.takeaway) setTakeaway(res.takeaway);
    setConfirmReveal(false);
    onProgress();
  };

  const reset = () => {
    setCode(exercise.starter_py);
    clearDraft(paperId, exercise.id);
    setResult(null);
  };

  const statusFor = (name: string) => result?.results.find((r) => r.name === name);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="font-mono">Exercise {index + 1}</span>
          <span className={cn("rounded-full border px-2 py-0.5 font-medium capitalize", DIFFICULTY[exercise.difficulty])}>
            {exercise.difficulty}
          </span>
          {exercise.est_minutes ? (
            <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" />~{exercise.est_minutes} min</span>
          ) : null}
          {exercise.component && <span>· {exercise.component}</span>}
          {passed && (
            <Badge className="gap-1 bg-green-600 hover:bg-green-600"><CheckCircle2 className="h-3 w-3" />Passed</Badge>
          )}
        </div>
        <h2 className="mt-1.5 text-xl font-semibold tracking-tight">{exercise.title}</h2>
        {exercise.concept && <p className="mt-1 text-sm text-muted-foreground">{exercise.concept}</p>}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Left: task */}
        <div className="space-y-4 min-w-0" data-tour="practice-task">
          {exercise.brief_md && <MiniMarkdown text={exercise.brief_md} />}

          {exercise.equation_latex && (
            <div className="overflow-x-auto rounded-lg border border-border bg-muted/30 px-4 py-3 text-center">
              <TexMath tex={exercise.equation_latex} display />
            </div>
          )}

          {exercise.evidence.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">From the paper</p>
              {exercise.evidence.map((ev, i) => (
                <div key={i} className="flex items-start gap-2 text-xs">
                  <EvidenceChip page={ev.page} quote={ev.quote} verified={ev.quote_verified} />
                  {ev.quote && <span className="italic text-muted-foreground leading-relaxed">“{ev.quote}”</span>}
                </div>
              ))}
            </div>
          )}

          {/* Requirements = tests */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Your code must {result ? `· ${result.passed}/${result.total} passing` : ""}
            </p>
            <ul className="space-y-1">
              {exercise.tests.map((t) => {
                const r = statusFor(t.name);
                return (
                  <li key={t.name} className="flex items-start gap-2 text-sm">
                    {!r ? <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      : r.status === "passed" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
                      : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />}
                    <span className={cn(r?.status === "passed" && "text-muted-foreground")}>{t.description}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Hints */}
          {!passed && (exercise.hints.length > 0 || exercise.pitfalls.length > 0) && (
            <div className="space-y-2 rounded-lg border border-dashed border-border p-3" data-tour="practice-help">
              {exercise.hints.slice(0, hintsShown).map((h, i) => (
                <p key={i} className="text-sm"><span className="font-medium">Hint {i + 1}.</span> {h}</p>
              ))}
              <div className="flex flex-wrap gap-2">
                {hintsShown < exercise.hints.length && (
                  <Button size="sm" variant="ghost" className="h-7 gap-1.5 text-xs" onClick={() => setHintsShown(hintsShown + 1)}>
                    <Lightbulb className="h-3.5 w-3.5" /> {hintsShown === 0 ? "Show a hint" : "Next hint"}
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="h-7 gap-1.5 text-xs" onClick={askForHint} disabled={tutorLoading}>
                  {tutorLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
                  Ask the tutor about my code
                </Button>
              </div>
              {tutor && (
                <div className="rounded-md bg-muted/60 p-3"><MiniMarkdown text={tutor} /></div>
              )}
            </div>
          )}
        </div>

        {/* Right: editor + results */}
        <div className="space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono text-xs text-muted-foreground">impl.py</p>
            <div className="flex gap-1.5">
              <Button size="sm" variant="ghost" className="h-8 gap-1.5 text-xs" onClick={reset} title="Reset to the starter code">
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </Button>
              <Button size="sm" className="h-8 gap-1.5" onClick={run} disabled={running}>
                {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Run tests <kbd className="ml-1 hidden rounded bg-primary-foreground/20 px-1 text-[10px] sm:inline">⌘↵</kbd>
              </Button>
            </div>
          </div>
          <div data-tour="practice-editor">
            <CodeEditor key={exercise.id} value={code} onChange={onChange} onRun={run} focusText="TODO(you)" />
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
          {result && <ResultPanel result={result} />}

          {(justPassed || (passed && takeaway)) && (
            <div className="rounded-lg border border-green-500/30 bg-green-500/5 p-4 space-y-2">
              <p className="flex items-center gap-2 text-sm font-semibold text-green-700 dark:text-green-400">
                {justPassed ? <PartyPopper className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
                {justPassed ? "All tests pass. Nice work." : "What to take away"}
              </p>
              {takeaway && <p className="text-sm">{takeaway}</p>}
              {hasNext && onNext && (
                <Button size="sm" className="gap-1" onClick={onNext}>Next exercise <ChevronRight className="h-4 w-4" /></Button>
              )}
            </div>
          )}

          {solution ? (
            <details className="rounded-lg border border-border" open={!passed}>
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Reference solution</summary>
              <div className="p-2"><CodeEditor value={solution} readOnly height="auto" /></div>
            </details>
          ) : (
            <div className="flex items-center justify-end gap-2">
              {confirmReveal && <span className="text-xs text-muted-foreground">This is recorded on your progress. Sure?</span>}
              <Button size="sm" variant="ghost" className="h-7 gap-1.5 text-xs text-muted-foreground" onClick={reveal}>
                <Eye className="h-3.5 w-3.5" /> {confirmReveal ? "Yes, show it" : "Show reference solution"}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ResultPanel({ result }: { result: GradeResult }) {
  if (result.status === "unavailable" || result.status === "blocked") {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>{result.status === "blocked" ? `Not run: ${result.reason}` : result.reason || "The grader is unavailable right now."}</span>
      </div>
    );
  }
  const failing = result.results.filter((r) => r.status !== "passed");
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <div className="flex items-center justify-between text-sm">
        <span className={cn("font-medium", result.status === "passed" ? "text-green-600" : "text-red-600")}>
          {result.error ? "Your code did not run" : `${result.passed}/${result.total} tests passed`}
        </span>
        {result.run?.duration_s != null && <span className="text-xs text-muted-foreground">{result.run.duration_s}s</span>}
      </div>
      {result.error && (
        <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-red-500/5 p-2 font-mono text-[12px] text-red-700 dark:text-red-300">
          {result.error}{result.where ? `\n  at ${result.where}` : ""}
        </pre>
      )}
      {failing.map((r) => (
        <div key={r.name} className="rounded bg-muted/50 p-2 text-[13px]">
          <p className="font-medium">{r.description || r.name}</p>
          <p className="mt-0.5 whitespace-pre-wrap font-mono text-[12px] text-red-700 dark:text-red-300">
            {r.message}{r.where ? `  (${r.where})` : ""}
          </p>
        </div>
      ))}
      {result.run?.stdout_tail?.trim() && (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">Your print output</summary>
          <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted p-2 font-mono text-[12px]">{result.run.stdout_tail}</pre>
        </details>
      )}
    </div>
  );
}
