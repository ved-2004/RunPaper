"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EvidenceChip } from "@/components/runpaper/Evidence";
import { submitQuiz } from "@/lib/practiceApi";
import type { QuizQuestion, QuizResult } from "@/types/practice";
import { cn } from "@/lib/utils";

export function QuizView({
  paperId,
  questions,
  best,
  onDone,
}: {
  paperId: string;
  questions: QuizQuestion[];
  best?: { best_passed: number; total: number } | null;
  onDone: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [results, setResults] = useState<Record<string, QuizResult> | null>(null);
  const [score, setScore] = useState<{ correct: number; total: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setSubmitting(true);
    try {
      const res = await submitQuiz(paperId, answers);
      setResults(Object.fromEntries(res.results.map((r) => [r.id, r])));
      setScore({ correct: res.correct, total: res.total });
      onDone();
    } finally {
      setSubmitting(false);
    }
  };

  const retry = () => { setAnswers({}); setResults(null); setScore(null); };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Check your understanding</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Why the paper does what it does. Each answer links to the page that settles it.
          {best && best.total > 0 ? ` Best so far: ${best.best_passed}/${best.total}.` : ""}
        </p>
      </div>
      {questions.map((q, qi) => {
        const r = results?.[q.id];
        return (
          <div key={q.id} className="space-y-2 rounded-lg border border-border p-4">
            <p className="text-sm font-medium">{qi + 1}. {q.question}</p>
            <div className="grid gap-1.5">
              {q.options.map((opt, oi) => {
                const chosen = answers[q.id] === oi;
                const isAnswer = r && r.answer === oi;
                const wrongChoice = r && chosen && !r.correct;
                return (
                  <button
                    key={oi}
                    type="button"
                    disabled={!!results}
                    onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: oi }))}
                    className={cn(
                      "flex items-start gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors",
                      !results && (chosen ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"),
                      isAnswer && "border-green-500/50 bg-green-500/10",
                      wrongChoice && "border-red-500/50 bg-red-500/10",
                      results && !isAnswer && !wrongChoice && "border-border opacity-70",
                    )}
                  >
                    <span className="mt-px font-mono text-xs text-muted-foreground">{String.fromCharCode(65 + oi)}</span>
                    <span className="flex-1">{opt}</span>
                    {isAnswer && <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" />}
                    {wrongChoice && <XCircle className="h-4 w-4 shrink-0 text-red-500" />}
                  </button>
                );
              })}
            </div>
            {r && (
              <div className="space-y-1.5 pt-1 text-sm">
                {r.explanation && <p className="text-muted-foreground">{r.explanation}</p>}
                {(r.page || r.quote) && (
                  <div className="flex items-start gap-2 text-xs">
                    <EvidenceChip page={r.page} quote={r.quote} verified={r.quote_verified} />
                    {r.quote && <span className="italic text-muted-foreground">“{r.quote}”</span>}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      <div className="flex items-center gap-3">
        {!results ? (
          <Button onClick={submit} disabled={submitting || Object.keys(answers).length < questions.length}>
            {submitting && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Check answers
          </Button>
        ) : (
          <>
            <p className="text-sm font-medium">{score?.correct}/{score?.total} correct</p>
            <Button variant="outline" size="sm" onClick={retry}>Try again</Button>
          </>
        )}
      </div>
    </div>
  );
}
