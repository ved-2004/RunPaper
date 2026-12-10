import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Circle, Eye, FlaskConical, Lightbulb } from "lucide-react";
import { fetchShareCard, shareHeadline, SITE_URL } from "@/lib/shareCard";
import type { ShareCard } from "@/types/practice";

// Public, server-rendered page so LinkedIn and other crawlers see the title,
// description and preview image in <head>.

type Props = { params: Promise<{ token: string }> };

function summary(card: ShareCard): string {
  const parts = [`${card.passed} of ${card.total} exercises passing`];
  if (card.passed) parts.push(`${card.independent} without viewing the solution`);
  if (card.quiz) parts.push(`quiz ${card.quiz.best}/${card.quiz.total}`);
  return `${card.display_name}: ${parts.join(", ")}. Tests encode the paper's own rules and run in a sandbox.`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const card = await fetchShareCard(token);
  if (!card) return { title: "RunPaper", robots: { index: false } };
  const title = `${card.display_name} · ${shareHeadline(card)}`;
  return {
    metadataBase: new URL(SITE_URL),
    title,
    description: summary(card),
    robots: { index: false },
    openGraph: { title, description: summary(card), type: "article", siteName: "RunPaper" },
    twitter: { card: "summary_large_image", title, description: summary(card) },
  };
}

function formatDay(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export default async function SharePage({ params }: Props) {
  const { token } = await params;
  const card = await fetchShareCard(token);
  if (!card) notFound();

  const authors = card.paper.authors.join(", ") + (card.paper.more_authors ? ` and ${card.paper.more_authors} more` : "");
  const finished = formatDay(card.last_passed_at);

  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-sm font-semibold">RunPaper</Link>
          <Link href="/" className="text-xs text-muted-foreground hover:text-foreground">Learn ML by implementing the papers →</Link>
        </div>
      </header>

      <section className="mx-auto max-w-3xl space-y-6 px-6 py-10">
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">{card.display_name}</p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{shareHeadline(card)}</h1>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{card.paper.title}</span>
            {authors && <> · {authors}</>}
            {card.paper.arxiv_id && (
              <> · <a className="underline underline-offset-2" href={`https://arxiv.org/abs/${card.paper.arxiv_id}`} rel="noopener noreferrer" target="_blank">arXiv {card.paper.arxiv_id}</a></>
            )}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <Stat value={`${card.passed}/${card.total}`} label="exercises passing" />
          <Stat value={`${card.independent}`} label="without the solution" />
          <Stat value={card.quiz ? `${card.quiz.best}/${card.quiz.total}` : "–"} label="understanding quiz" />
        </div>

        <div className="rounded-xl border border-border">
          {card.exercises.map((ex, i) => (
            <div key={i} className="flex items-start gap-3 border-b border-border p-4 last:border-b-0">
              {ex.passed ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green-600" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{i + 1}. {ex.title}</p>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {ex.difficulty && <span className="capitalize">{ex.difficulty}</span>}
                  {ex.tests && <span className="inline-flex items-center gap-1"><FlaskConical className="h-3 w-3" />tests {ex.tests}</span>}
                  {ex.used_hints && <span className="inline-flex items-center gap-1"><Lightbulb className="h-3 w-3" />used hints</span>}
                  {ex.solution_viewed && <span className="inline-flex items-center gap-1"><Eye className="h-3 w-3" />viewed the solution</span>}
                </div>
              </div>
            </div>
          ))}
        </div>

        {card.skills.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {card.skills.map((s) => (
              <span key={s} className="rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground">{s}</span>
            ))}
          </div>
        )}

        <p className="text-xs leading-relaxed text-muted-foreground">
          Each exercise on RunPaper is checked before it is published: the reference solution passes every test and the
          blank starter fails. A learner&apos;s code is graded by running those tests in a sandbox. This card shows
          honestly where hints or the reference solution were used.
          {finished && <> Last exercise passed {finished}.</>}
        </p>

        <Link href="/" className="inline-flex items-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
          Implement a paper yourself
        </Link>
      </section>
    </main>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-xl border border-border p-4">
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}
