"use client";

import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import {
  Cpu, ArrowRight, Upload, Workflow, Code2, GitCompare,
  MessageSquare, FileText, Zap, CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ── Feature card ──────────────────────────────────────────────────────────────

function FeatureCard({
  icon: Icon, title, description, accent,
}: {
  icon: React.ElementType; title: string; description: string; accent: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 flex flex-col gap-3 hover:shadow-md transition-shadow">
      <div className={cn("flex h-9 w-9 items-center justify-center rounded-lg", accent)}>
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{description}</p>
      </div>
    </div>
  );
}

// ── Step ──────────────────────────────────────────────────────────────────────

function Step({ n, title, description }: { n: number; title: string; description: string }) {
  return (
    <div className="flex gap-4">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-sm font-bold">
        {n}
      </div>
      <div className="pt-0.5">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{description}</p>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* ── Navbar ── */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary">
              <Cpu className="h-3.5 w-3.5 text-primary-foreground" />
            </div>
            <span className="text-sm font-semibold tracking-tight">RunPaper</span>
          </Link>

          <div className="flex items-center gap-3">
            {user ? (
              <Button asChild size="sm">
                <Link href="/dashboard">
                  Go to dashboard <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Link>
              </Button>
            ) : (
              <GoogleSignInButton />
            )}
          </div>
        </div>
      </header>

      {/* ── Hero ── */}
      <section className="flex flex-col items-center text-center px-6 pt-16 pb-14 max-w-4xl mx-auto w-full">
        {/* Badge */}
        <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-3 py-1 text-xs font-medium text-muted-foreground mb-6">
          <Zap className="h-3 w-3 text-primary" />
          Graded exercises built from any ML paper, checked in a real sandbox
        </div>

        <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight leading-[1.1] mb-5">
          Learn ML by
          <br />
          <span className="text-primary">implementing the papers.</span>
        </h1>

        <p className="text-base sm:text-lg text-muted-foreground max-w-xl mx-auto leading-relaxed mb-8">
          Pick a paper, from ResNet to Mamba or any arXiv link. RunPaper reads the whole PDF and turns it
          into a path of coding exercises with tests that encode the paper's own rules. Write the code,
          run the tests, get hints from a tutor that won't hand you the answer, and export the result as a
          portfolio repo.
        </p>

        <div className="flex flex-col sm:flex-row items-center gap-3">
          {user ? (
            <Button asChild size="lg" className="gap-2 text-base px-6">
              <Link href="/dashboard">
                Continue practising <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          ) : (
            <>
              <GoogleSignInButton className="py-3 px-5 text-base" />
              <Button asChild size="lg" variant="outline" className="gap-2 text-base px-6">
                <Link href="#how-it-works">
                  See how it works
                </Link>
              </Button>
            </>
          )}
        </div>

        <p className="text-xs text-muted-foreground mt-4">
          5 free credits on sign-up · No credit card · 60 second setup
        </p>
      </section>

      {/* ── How it works ── */}
      <section id="how-it-works" className="border-t border-border bg-secondary/20 py-14 px-6">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-xl font-bold tracking-tight text-center mb-2">How it works</h2>
          <p className="text-sm text-muted-foreground text-center mb-10">
            Every exercise is checked before you see it: the reference solution must pass, the starter must fail
          </p>
          <div className="grid sm:grid-cols-1 gap-5 max-w-lg mx-auto">
            <Step n={1} title="Pick a paper" description="Start from the classics library, paste an arXiv ID, or upload a PDF." />
            <Step n={2} title="AI extracts & generates" description="The whole paper is read, appendices and figures included. Every value comes with its page and exact quote. Then the code is written and executed in a sandbox, and fixed until its tests pass." />
            <Step n={3} title="Implement it yourself" description="A path of 3–6 exercises, warm-up to stretch. Your code runs against the tests in a sandbox. Hints, a tutor and a quiz with page citations help when you're stuck. Streaks keep you coming back." />
            <Step n={4} title="Show your work" description="Export a repo with your implementations, the tests, and an honest README that records which solutions you looked at." />
          </div>
        </div>
      </section>

      {/* ── Features ── */}
      <section className="py-14 px-6">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-xl font-bold tracking-tight text-center mb-2">Everything in one place</h2>
          <p className="text-sm text-muted-foreground text-center mb-10">
            Six tabs. One uploaded PDF.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <FeatureCard
              icon={Workflow}
              title="Learn — Architecture diagram"
              description="Interactive ReactFlow graph of the model's data flow. Click any node to see its math, description, and exact code snippet."
              accent="bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300"
            />
            <FeatureCard
              icon={Code2}
              title="Code — executed, not just generated"
              description="model.py, train.py, config.yaml and a smoke test with paper-specific checks, run in a sandbox before you see it. # ASSUMPTION marks what the paper leaves out."
              accent="bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"
            />
            <FeatureCard
              icon={FileText}
              title="Paper — Inline PDF"
              description="Original PDF rendered alongside your code and diagram. No more tab-switching between your browser and your editor."
              accent="bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300"
            />
            <FeatureCard
              icon={CheckCircle2}
              title="Extraction — Structured data"
              description="Title, authors, key equations (LaTeX rendered), hyperparameter table with descriptions, and clickable dataset links."
              accent="bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
            />
            <FeatureCard
              icon={GitCompare}
              title="Reproducibility — Audit"
              description="20-point checklist: ✅ specified in paper vs ❌ missing — with suggested defaults for everything underdefined."
              accent="bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300"
            />
            <FeatureCard
              icon={MessageSquare}
              title="Chat — Direct or Socratic"
              description="Ask questions grounded in the paper and code. Switch to Socratic mode and the AI guides your thinking instead of just answering."
              accent="bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300"
            />
          </div>
        </div>
      </section>

      {/* ── Differentiators ── */}
      <section className="border-t border-border bg-secondary/20 py-14 px-6">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-xl font-bold tracking-tight mb-2">Not just another paper reader</h2>
          <p className="text-sm text-muted-foreground mb-8">
            Most tools help you understand papers. RunPaper helps you <em>run</em> them.
          </p>
          <div className="grid sm:grid-cols-2 gap-3 text-left">
            {[
              ["Other tools", "Summarise, explain, search papers"],
              ["RunPaper", "Generate code you can actually execute"],
              ["Other tools", "Flat text answers to questions"],
              ["RunPaper", "Answers with code refs + flowchart nodes"],
              ["Other tools", "No reproducibility signal"],
              ["RunPaper", "20-point audit with suggested defaults"],
              ["Other tools", "Read the architecture in prose"],
              ["RunPaper", "Click through the architecture interactively"],
            ].reduce<React.ReactNode[]>((acc, [label, text], i) => {
              const isRunPaper = label === "RunPaper";
              acc.push(
                <div key={i} className={cn(
                  "rounded-lg px-4 py-3 text-sm",
                  isRunPaper
                    ? "bg-primary/10 border border-primary/20 font-medium"
                    : "bg-muted/50 text-muted-foreground line-through decoration-muted-foreground/40",
                )}>
                  <span className={cn("text-[10px] font-semibold uppercase tracking-wide mr-2", isRunPaper ? "text-primary" : "text-muted-foreground/60")}>
                    {label}
                  </span>
                  {text}
                </div>
              );
              return acc;
            }, [])}
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="py-16 px-6 text-center">
        <div className="max-w-lg mx-auto">
          <h2 className="text-2xl font-bold tracking-tight mb-3">
            Ready to run your first paper?
          </h2>
          <p className="text-sm text-muted-foreground mb-6">
            Sign in with Google and get 5 credits instantly — no credit card, no waitlist.
            Each credit unlocks a full paper analysis.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            {user ? (
              <Button asChild size="lg" className="gap-2">
                <Link href="/upload">
                  <Upload className="h-4 w-4" /> Upload a paper
                </Link>
              </Button>
            ) : (
              <GoogleSignInButton className="py-3 px-5 text-base" />
            )}
          </div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="border-t border-border py-6 px-6 text-center">
        <p className="text-xs text-muted-foreground">
          © 2026 RunPaper ·{" "}
          <a
            href="https://github.com/ved-2004/RunPaper"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-foreground transition-colors"
          >
            Open source on GitHub
          </a>
          {" · "}
          <Link href="/privacy" className="hover:text-foreground transition-colors">
            Privacy
          </Link>
          {" · "}
          <Link href="/terms" className="hover:text-foreground transition-colors">
            Terms
          </Link>
        </p>
      </footer>
    </div>
  );
}
