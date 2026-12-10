"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Loader2, RotateCcw, XCircle } from "lucide-react";
import AppLayout from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { answerReview, getReview } from "@/lib/practiceApi";
import type { ReviewItem, ReviewResult } from "@/types/practice";
import { cn } from "@/lib/utils";

const BOX_LABEL = ["new or missed", "learning", "learning", "familiar", "solid", "mastered"];

function dayLabel(iso: string | null, today: string): string {
  if (!iso) return "";
  const days = Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
}

export default function ReviewPage() {
  const queryClient = useQueryClient();
  // The session is fixed when the page loads; answering does not reshuffle it.
  const { data, isLoading, error } = useQuery({ queryKey: ["review"], queryFn: getReview, staleTime: Infinity, gcTime: 0, retry: false });
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [score, setScore] = useState({ right: 0, done: 0 });

  const items = data?.items ?? [];
  const item: ReviewItem | undefined = items[index];
  const finished = !!data && index >= items.length;

  const answer = async (choice: number) => {
    if (!item || result || busy) return;
    setChosen(choice);
    setBusy(true);
    setFailed(null);
    try {
      const r = await answerReview(item.paper_id, item.question_id, choice);
      setResult(r);
      setScore((s) => ({ right: s.right + (r.correct ? 1 : 0), done: s.done + 1 }));
    } catch (e) {
      setChosen(null);
      setFailed((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const next = () => {
    setIndex((i) => i + 1);
    setChosen(null);
    setResult(null);
    if (index + 1 >= items.length) {
      queryClient.invalidateQueries({ queryKey: ["practice-me"] });
      queryClient.invalidateQueries({ queryKey: ["review-summary"] });
    }
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-8">
        <div className="flex items-baseline justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Daily review</h1>
            <p className="text-sm text-muted-foreground">Questions from papers you implemented come back just before you would forget them.</p>
          </div>
          {items.length > 0 && !finished && <span className="text-sm tabular-nums text-muted-foreground">{index + 1}/{items.length}</span>}
        </div>
        {items.length > 0 && <Progress value={(Math.min(index, items.length) / items.length) * 100} className="h-1.5" />}

        {isLoading && <Card><CardContent className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-primary" /></CardContent></Card>}
        {error && <Card><CardContent className="py-8 text-center text-sm text-destructive">{(error as Error).message}</CardContent></Card>}

        {data && items.length === 0 && (
          <Card>
            <CardContent className="space-y-3 py-10 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-green-600" />
              {data.deck_size === 0 ? (
                <>
                  <p className="font-medium">Your review deck is empty</p>
                  <p className="text-sm text-muted-foreground">Take the understanding quiz on any paper you are practising. Its questions join your deck, and the ones you miss come back tomorrow.</p>
                </>
              ) : (
                <>
                  <p className="font-medium">Nothing due today</p>
                  <p className="text-sm text-muted-foreground">
                    {data.deck_size} questions in your deck.
                    {data.next_due_on && <> Next review {dayLabel(data.next_due_on, data.today)}.</>}
                  </p>
                </>
              )}
              <Button asChild variant="outline" size="sm"><Link href="/dashboard">Back to practice</Link></Button>
            </CardContent>
          </Card>
        )}

        {item && (
          <Card>
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span className="truncate">{item.paper_title}</span>
                <span className="shrink-0 rounded-full border border-border px-2 py-0.5">{BOX_LABEL[item.box] ?? "learning"}</span>
              </div>
              <p className="font-medium leading-relaxed">{item.question}</p>
              <div className="space-y-2">
                {item.options.map((opt, oi) => {
                  const isAnswer = result && oi === result.answer;
                  const isWrongPick = result && oi === chosen && !result.correct;
                  return (
                    <button
                      key={oi}
                      type="button"
                      disabled={!!result || busy}
                      onClick={() => answer(oi)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors",
                        !result && "border-border hover:bg-muted/50",
                        isAnswer && "border-green-500/50 bg-green-500/10",
                        isWrongPick && "border-red-500/50 bg-red-500/10",
                        result && !isAnswer && !isWrongPick && "border-border opacity-60",
                      )}
                    >
                      <span className="w-4 shrink-0 text-xs text-muted-foreground">{String.fromCharCode(65 + oi)}</span>
                      <span className="flex-1">{opt}</span>
                      {busy && chosen === oi && <Loader2 className="h-4 w-4 animate-spin" />}
                      {isAnswer && <CheckCircle2 className="h-4 w-4 text-green-600" />}
                      {isWrongPick && <XCircle className="h-4 w-4 text-red-600" />}
                    </button>
                  );
                })}
              </div>
              {failed && <p className="text-sm text-destructive">{failed}</p>}
              {result && (
                <div className="space-y-3">
                  {result.explanation && <p className="text-sm text-muted-foreground">{result.explanation}</p>}
                  {result.quote && (
                    <p className="text-xs italic text-muted-foreground">
                      {result.page ? `p.${result.page} · ` : ""}&ldquo;{result.quote}&rdquo;
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-muted-foreground">
                      {result.counted && result.due_on
                        ? result.correct ? `Next time: ${dayLabel(result.due_on, data!.today)}` : "You will see this again tomorrow"
                        : ""}
                    </span>
                    <Button size="sm" onClick={next} className="gap-1.5">
                      {index + 1 >= items.length ? "Finish" : "Next"} <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {finished && items.length > 0 && (
          <Card>
            <CardContent className="space-y-3 py-10 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-green-600" />
              <p className="font-medium">Done for today: {score.right} of {score.done} right</p>
              <p className="text-sm text-muted-foreground">Your streak counts today. Missed questions come back tomorrow; the rest move further out.</p>
              <div className="flex justify-center gap-2">
                <Button asChild size="sm"><Link href="/dashboard">Back to practice</Link></Button>
                {score.right < score.done && (
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={() => { setIndex(0); setScore({ right: 0, done: 0 }); }}>
                    <RotateCcw className="h-4 w-4" /> Go through again
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </AppLayout>
  );
}
