"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Bot, Check, Copy, Cpu, ExternalLink, FlaskConical, GraduationCap,
  HelpCircle, Image as ImageIcon, Layers, ShieldCheck,
} from "lucide-react";
import type { CodeScaffold, PaperExtraction, SanityDetails } from "@/types/paper";
import { EvidenceChip } from "@/components/runpaper/Evidence";

const COMPUTE_LABEL: Record<string, string> = {
  cpu_minutes: "CPU · minutes",
  single_gpu_hours: "1 GPU · hours",
  multi_gpu_days: "multi-GPU · days",
  not_computational: "not computational",
};

function TrustStrip({ extraction, sanity }: { extraction: PaperExtraction; sanity?: SanityDetails | null }) {
  const hps = extraction.hyperparameters ?? [];
  const counts = {
    stated: hps.filter((h) => h.status === "stated").length,
    inferred: hps.filter((h) => h.status === "inferred").length,
    missing: hps.filter((h) => h.status === "missing").length,
  };
  const ev = extraction.evidence_stats;
  const v = sanity?.verification;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <Card>
        <CardContent className="p-4">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Citations checked</p>
          <p className="text-2xl font-bold mt-1">{ev ? `${ev.verified}/${ev.checked}` : "—"}</p>
          <p className="text-xs text-muted-foreground mt-1">quotes found word-for-word in the PDF</p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-4">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Hyperparameters</p>
          <p className="text-2xl font-bold mt-1">{hps.length}</p>
          <p className="text-xs text-muted-foreground mt-1">
            <span className="text-green-700 dark:text-green-400">{counts.stated} stated</span> ·{" "}
            <span className="text-blue-700 dark:text-blue-400">{counts.inferred} inferred</span> ·{" "}
            <span className="text-amber-700 dark:text-amber-400">{counts.missing} missing</span>
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-4">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Code</p>
          <p className="text-2xl font-bold mt-1 flex items-center gap-2">
            {v?.status === "verified" && <><ShieldCheck className="h-5 w-5 text-green-600" />Ran</>}
            {v?.status === "failed" && "Did not pass"}
            {v?.status === "unverified" && "Not run"}
            {!v && "Building…"}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {v?.status === "verified"
              ? `Smoke test + 3 training steps passed on CPU${v.repairs_used ? ` after ${v.repairs_used} automatic fix${v.repairs_used > 1 ? "es" : ""}` : ""}`
              : v?.status === "failed"
                ? "See the Code tab for the failing check"
                : "Generated code is executed in a sandbox"}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function AgentHandoff({ scaffold }: { scaffold?: CodeScaffold | null }) {
  const [copied, setCopied] = useState(false);
  const brief = scaffold?.agent_brief_md;
  if (!brief) return null;
  const copy = async () => {
    await navigator.clipboard.writeText(brief);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Card className="border-primary/30 bg-primary/5">
      <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="flex items-start gap-3">
          <Bot className="h-5 w-5 text-primary mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-medium">Continue in your coding agent</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              AGENTS.md has the spec, every value with its evidence, the open questions, and the test commands.
              Paste it into Claude Code, Codex or Cursor, or drop it next to the downloaded code.
            </p>
          </div>
        </div>
        <Button size="sm" onClick={copy} className="shrink-0 gap-1.5">
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy AGENTS.md"}
        </Button>
      </CardContent>
    </Card>
  );
}

export function OverviewTab({
  extraction,
  scaffold,
  sanity,
}: {
  extraction: PaperExtraction;
  scaffold?: CodeScaffold | null;
  sanity?: SanityDetails | null;
}) {
  const claims = extraction.claims ?? [];
  const questions = extraction.open_questions ?? [];
  const components = extraction.components ?? [];
  const figures = (extraction.figures ?? []).filter((f) => f.summary);
  const prereqs = extraction.prerequisites ?? [];
  const glossary = extraction.glossary ?? [];

  return (
    <div className="space-y-4">
      {/* TL;DR */}
      <Card>
        <CardContent className="p-5 space-y-3">
          {extraction.tldr && <p className="text-base sm:text-lg font-medium leading-snug">{extraction.tldr}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {extraction.problem && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Problem</p>
                <p className="text-sm">{extraction.problem}</p>
              </div>
            )}
            {extraction.core_contribution && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Contribution</p>
                <p className="text-sm">{extraction.core_contribution}</p>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            {extraction.venue && <Badge variant="secondary">{extraction.venue}</Badge>}
            {extraction.compute?.hardware && (
              <span className="inline-flex items-center gap-1">
                <Cpu className="h-3.5 w-3.5" /> {extraction.compute.hardware}
                {extraction.compute.training_time ? ` · ${extraction.compute.training_time}` : ""}
                <EvidenceChip page={extraction.compute.page} quote={extraction.compute.quote} />
              </span>
            )}
            {extraction.code_release?.url && (
              <a
                href={extraction.code_release.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                Official code <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </CardContent>
      </Card>

      <TrustStrip extraction={extraction} sanity={sanity} />
      <AgentHandoff scaffold={scaffold} />

      {/* Claims */}
      {claims.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <FlaskConical className="h-4 w-4" /> What the paper claims
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {claims.map((c) => (
              <div key={c.id} className="rounded-lg border border-border p-3 space-y-1.5">
                <div className="flex items-start gap-2">
                  <span className="text-[10px] font-mono text-muted-foreground mt-0.5">{c.id}</span>
                  <p className="text-sm flex-1">{c.statement}</p>
                  <EvidenceChip page={c.page} quote={c.quote} verified={c.quote_verified} />
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-6 text-xs text-muted-foreground">
                  {c.metric && c.reported_value && (
                    <span className="rounded-md bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground whitespace-normal break-words">
                      {c.metric}: {c.reported_value}
                    </span>
                  )}
                  {c.comparison && <span>vs {c.comparison}</span>}
                  {c.setting && <span>· {c.setting}</span>}
                  {c.compute_to_verify && (
                    <Badge variant="outline" className="text-[10px]">
                      to verify: {COMPUTE_LABEL[c.compute_to_verify] ?? c.compute_to_verify}
                    </Badge>
                  )}
                </div>
                {c.toy_check && (
                  <p className="pl-6 text-xs">
                    <span className="font-medium">Cheap check: </span>
                    <span className="text-muted-foreground">{c.toy_check}</span>
                  </p>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Open questions */}
      {questions.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <HelpCircle className="h-4 w-4" /> What the paper leaves out
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {questions.map((q, i) => (
              <div key={i} className="text-sm">
                <p className="font-medium">{q.item}</p>
                <p className="text-xs text-muted-foreground">
                  {q.why_it_matters}
                  {q.suggested_default && (
                    <> · <span className="text-amber-700 dark:text-amber-400">suggested: {q.suggested_default}</span></>
                  )}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Components */}
        {components.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Layers className="h-4 w-4" /> Building blocks
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {components.map((c, i) => (
                <div key={i} className="text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-medium">{c.name}</span>
                    <EvidenceChip page={c.page} />
                  </div>
                  {c.description && <p className="text-xs text-muted-foreground mt-0.5">{c.description}</p>}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Figures */}
        {figures.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <ImageIcon className="h-4 w-4" /> Figures, read for you
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {figures.map((f, i) => (
                <div key={i} className="text-sm">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium">{f.label}</span>
                    <EvidenceChip page={f.page} />
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">{f.summary}</p>
                  {f.implementation_notes && (
                    <p className="text-xs mt-0.5"><span className="font-medium">For the code: </span>{f.implementation_notes}</p>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Learn first */}
      {(prereqs.length > 0 || glossary.length > 0) && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <GraduationCap className="h-4 w-4" /> Before you read
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {prereqs.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {prereqs.map((p, i) => (
                  <Badge key={i} variant="secondary" className="text-[11px]">{i + 1}. {p}</Badge>
                ))}
              </div>
            )}
            {glossary.length > 0 && (
              <dl className="grid gap-2 sm:grid-cols-2">
                {glossary.map((g, i) => (
                  <div key={i}>
                    <dt className="text-xs font-medium">{g.term}</dt>
                    <dd className="text-xs text-muted-foreground">{g.definition}</dd>
                  </div>
                ))}
              </dl>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
