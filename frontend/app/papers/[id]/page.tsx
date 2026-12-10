"use client";

import { useState, useEffect } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getPaper, getPdfUrl, downloadZip, rerunPaper } from "@/lib/paperApi";
import type { PaperSummary } from "@/types/paper";
import AppLayout from "@/components/layout/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Loader2, AlertCircle, FileText, Code2, GitCompare,
  Workflow, FileIcon, MessageSquare, Download, RefreshCw, Sparkles, GraduationCap,
} from "lucide-react";
import { PracticeTab } from "@/components/runpaper/practice/PracticeTab";
import { OverviewTab } from "@/components/runpaper/OverviewTab";
import { PaperNavProvider } from "@/components/runpaper/Evidence";
import { ExtractionTab } from "@/components/runpaper/ExtractionTab";
import { CodeTab } from "@/components/runpaper/CodeTab";
import { ReproducibilityTab } from "@/components/runpaper/ReproducibilityTab";
import { SanityBadge } from "@/components/runpaper/SanityBadge";
import { FlowchartTab } from "@/components/runpaper/FlowchartTab";
import { ChatTab } from "@/components/runpaper/ChatTab";
import { PaperPageSkeleton } from "@/components/runpaper/PaperPageSkeleton";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { AutoTour } from "@/components/onboarding/Tour";

// ── Still-processing placeholder for a single tab ────────────────────────────

function TabProcessing({ label }: { label: string }) {
  return (
    <Card>
      <CardContent className="py-12 text-center">
        <Loader2 className="h-7 w-7 mx-auto animate-spin text-primary mb-3" />
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground mt-1">This will appear in a few seconds…</p>
      </CardContent>
    </Card>
  );
}

// ── PDF Viewer ────────────────────────────────────────────────────────────────

function PdfViewer({ paperId, page }: { paperId: string; page?: number | null }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["pdf-url", paperId],
    queryFn: () => getPdfUrl(paperId),
    staleTime: 50 * 60 * 1000, // 50 min (signed URL lasts 1h)
  });

  if (isLoading) return (
    <div className="flex items-center justify-center h-[75vh]">
      <Loader2 className="h-5 w-5 animate-spin text-primary" />
    </div>
  );

  if (error || !data) return (
    <div className="flex flex-col items-center justify-center h-[75vh] gap-2 text-sm text-muted-foreground">
      <FileIcon className="h-8 w-8" />
      <p>PDF not available.</p>
      <p className="text-xs">Upload via arXiv ID or ensure Supabase storage is configured.</p>
    </div>
  );

  return (
    <iframe
      key={page ?? 0}
      src={page ? `${data.url}#page=${page}` : data.url}
      className="w-full rounded-xl border border-border"
      style={{ height: "80vh" }}
      title="Research Paper PDF"
    />
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function PaperPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<string | null>(searchParams.get("tab"));
  const [pdfPage, setPdfPage] = useState<number | null>(null);
  const openPage = (page: number) => {
    setPdfPage(page);
    setTab("paper");
  };
  const [downloading, setDownloading] = useState(false);
  const [rerunning, setRerunning] = useState(false);
  const [rerunError, setRerunError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const { refreshCredits } = useAuth();

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const blob = await downloadZip(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `runpaper_${id}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  };

  const handleRerun = async () => {
    setRerunning(true);
    setRerunError(null);
    try {
      await rerunPaper(id);
      await queryClient.invalidateQueries({ queryKey: ["paper", id] });
      await queryClient.invalidateQueries({ queryKey: ["papers"] });
    } catch (err) {
      setRerunError(err instanceof Error ? err.message : "Failed to rerun paper");
    } finally {
      setRerunning(false);
    }
  };

  // Peek at the list cache so we know if this paper was already analyzed
  // before the full GET /api/papers/{id} call completes.
  const cachedSummary = (
    queryClient.getQueryData<PaperSummary[]>(["papers"]) ?? []
  ).find((p) => p.paper_id === id);
  const knownComplete = cachedSummary?.status === "complete";

  const { data: paper, isLoading, error } = useQuery({
    queryKey: ["paper", id],
    queryFn: () => getPaper(id),
    refetchInterval: (query) =>
      query.state.data?.status === "processing" ? 3000 : false,
    enabled: !!id,
  });

  // Refresh the credit count in TopNav once on mount — the backend already
  // deducted the credit at submission time, so we just need to sync the UI.
  useEffect(() => {
    refreshCredits();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (isLoading) {
    return (
      <AppLayout>
        {knownComplete ? (
          /* Paper already analyzed — brief fetch from DB, no need for generic skeleton */
          <div className="p-3 sm:p-6 max-w-[1400px] mx-auto">
            <Card>
              <CardContent className="py-16 text-center">
                <Loader2 className="h-10 w-10 mx-auto animate-spin text-primary mb-4" />
                <h3 className="text-sm font-medium">Loading from database…</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  This paper was already analyzed. Fetching your results.
                </p>
              </CardContent>
            </Card>
          </div>
        ) : (
          <PaperPageSkeleton />
        )}
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="p-3 sm:p-6 max-w-[1400px] mx-auto">
        {error ? (
          <Card>
            <CardContent className="py-16 text-center">
              <AlertCircle className="h-10 w-10 mx-auto text-destructive mb-4" />
              <p className="text-sm font-medium">Failed to load paper</p>
            </CardContent>
          </Card>
        ) : paper?.status === "processing" && !paper.extraction ? (
          <Card>
            <CardContent className="py-16 text-center">
              <Loader2 className="h-10 w-10 mx-auto animate-spin text-primary mb-4" />
              <h3 className="text-sm font-medium">Reading paper…</h3>
              <p className="text-xs text-muted-foreground mt-1">
                Extracting structure and metadata. Usually done in ~40 seconds.
              </p>
            </CardContent>
          </Card>
        ) : paper?.status === "failed" ? (
          <Card>
            <CardContent className="py-16 text-center">
              <AlertCircle className="h-10 w-10 mx-auto text-destructive mb-4" />
              <h3 className="text-sm font-medium">Analysis failed</h3>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                {paper.error_message?.includes("timed out")
                  ? "The pipeline took too long and was stopped. This can happen with very large or complex PDFs. Please try uploading again."
                  : (paper.error_message || "An error occurred during analysis.")}
              </p>
              {rerunError && (
                <p className="text-xs text-destructive mt-3 max-w-sm mx-auto">{rerunError}</p>
              )}
              <Button
                size="sm"
                variant="outline"
                className="mt-4 gap-1.5"
                onClick={handleRerun}
                disabled={rerunning}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rerunning ? "animate-spin" : ""}`} />
                Rerun
              </Button>
            </CardContent>
          </Card>
        ) : paper?.extraction ? (
          <PaperNavProvider value={openPage}>
            {/* Paper header */}
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-bold tracking-tight line-clamp-2 sm:truncate">
                  {paper.extraction?.title || "Paper Results"}
                </h1>
                <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 line-clamp-2">
                  {paper.extraction?.authors?.slice(0, 3).join(", ")}
                  {(paper.extraction?.authors?.length ?? 0) > 3 ? " et al." : ""}
                  {paper.extraction?.year ? ` · ${paper.extraction.year}` : ""}
                </p>
                {paper.sanity_status && paper.sanity_status !== "pending" && (
                  <div className="mt-2">
                    <SanityBadge
                      status={paper.sanity_status}
                      details={paper.sanity_details}
                      variant="detailed"
                    />
                  </div>
                )}
              </div>
              {paper.status === "complete" && paper.code_scaffold && (
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0 gap-1.5"
                  onClick={handleDownload}
                  disabled={downloading}
                >
                  {downloading
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <Download className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">Download code</span>
                </Button>
              )}
            </div>

            {paper.status === "processing" && (
              <Card className="mb-4 border-primary/30 bg-primary/5">
                <CardContent className="py-3 flex items-center gap-3">
                  <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
                  <div>
                    <p className="text-sm font-medium">
                      {paper.code_scaffold ? "Drawing the architecture diagram…" : "Paper read. Writing the implementation and running it in a sandbox…"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      The brief, claims and hyperparameters below are ready now. Code usually takes 1–4 minutes because it is executed and fixed until its tests pass.
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}

            {paper.status === "partial" && (
              <Card className="mb-4 border-amber-500/30 bg-amber-500/5">
                <CardContent className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">Partial results available</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Some generated artifacts are missing. Rerun repairs the shared analysis without using another credit.
                    </p>
                    {rerunError && <p className="text-xs text-destructive mt-1">{rerunError}</p>}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 gap-1.5"
                    onClick={handleRerun}
                    disabled={rerunning}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${rerunning ? "animate-spin" : ""}`} />
                    Rerun
                  </Button>
                </CardContent>
              </Card>
            )}

            <AutoTour id="paper" />
            <Tabs
              value={tab ?? (paper.extraction.schema_version === 2 ? "brief" : "learn")}
              onValueChange={setTab}
            >
              {/* Tabs scroll horizontally on mobile */}
              <div className="overflow-x-auto pb-1 -mx-3 sm:mx-0 px-3 sm:px-0">
                <TabsList className="mb-4 w-max sm:w-auto">
                  {paper.extraction.schema_version === 2 && (
                    <TabsTrigger data-tour="tab-brief" value="brief" className="gap-1.5">
                      <Sparkles className="h-3.5 w-3.5" />
                      Brief
                    </TabsTrigger>
                  )}
                  <TabsTrigger data-tour="tab-practice" value="practice" className="gap-1.5">
                    <GraduationCap className="h-3.5 w-3.5" />
                    Practice
                  </TabsTrigger>
                  <TabsTrigger data-tour="tab-learn" value="learn" className="gap-1.5">
                    <Workflow className="h-3.5 w-3.5" />
                    Diagram
                  </TabsTrigger>
                  <TabsTrigger data-tour="tab-code" value="code" className="gap-1.5">
                    <Code2 className="h-3.5 w-3.5" />
                    Code
                  </TabsTrigger>
                  <TabsTrigger data-tour="tab-reproducibility" value="reproducibility" className="gap-1.5">
                    <GitCompare className="h-3.5 w-3.5" />
                    Reproduce
                  </TabsTrigger>
                  <TabsTrigger data-tour="tab-paper" value="paper" className="gap-1.5">
                    <FileIcon className="h-3.5 w-3.5" />
                    Paper
                  </TabsTrigger>
                  <TabsTrigger data-tour="tab-extraction" value="extraction" className="gap-1.5">
                    <FileText className="h-3.5 w-3.5" />
                    Extraction
                  </TabsTrigger>
                  <TabsTrigger data-tour="tab-chat" value="chat" className="gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5" />
                    Chat
                  </TabsTrigger>
                </TabsList>
              </div>

              {/* ── Brief tab — evidence-linked overview (v2) ── */}
              <TabsContent value="brief">
                <OverviewTab
                  extraction={paper.extraction}
                  scaffold={paper.code_scaffold}
                  sanity={paper.sanity_details}
                />
              </TabsContent>

              {/* ── Practice tab — implement the paper yourself ── */}
              <TabsContent value="practice">
                <ErrorBoundary>
                  <PracticeTab paperId={id} paperComplete={paper.status === "complete"} />
                </ErrorBoundary>
              </TabsContent>

              {/* ── Learn tab — architecture flowchart ── */}
              <TabsContent value="learn">
                {paper.status === "processing" && !paper.flowchart ? (
                  <TabProcessing label="Building architecture diagram…" />
                ) : paper.flowchart ? (
                  <ErrorBoundary>
                    <FlowchartTab
                      flowchart={paper.flowchart}
                      scaffold={paper.code_scaffold ?? { model_py: "", train_py: "", config_yaml: "", requirements_txt: "" }}
                      paperId={id}
                      extraction={paper.extraction}
                    />
                  </ErrorBoundary>
                ) : (
                  <Card>
                    <CardContent className="py-12 text-center text-sm text-muted-foreground">
                      No architecture diagram available for this paper.
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              {/* ── Code tab ── */}
              <TabsContent value="code">
                {paper.status === "processing" && !paper.code_scaffold ? (
                  <TabProcessing label="Writing code and running it in a sandbox…" />
                ) : paper.code_scaffold ? (
                  <CodeTab
                    scaffold={paper.code_scaffold}
                    paperId={id}
                    flowchart={paper.flowchart}
                    hasNotebook={!!paper.notebook_json}
                    extraction={paper.extraction}
                  />
                ) : (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <Code2 className="h-8 w-8 mx-auto text-muted-foreground/40 mb-3" />
                      <p className="text-sm font-medium">No code scaffold generated</p>
                      <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto">
                        The pipeline could not generate code for this paper. The extraction may still be available in the Extraction tab.
                      </p>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              {/* ── Paper PDF tab ── */}
              <TabsContent value="paper">
                <PdfViewer paperId={id} page={pdfPage} />
              </TabsContent>

              {/* ── Extraction tab ── */}
              <TabsContent value="extraction">
                {paper.extraction ? (
                  <ExtractionTab
                    extraction={paper.extraction}
                    paperId={id}
                    flowchart={paper.flowchart}
                  />
                ) : (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <FileText className="h-8 w-8 mx-auto text-muted-foreground/40 mb-3" />
                      <p className="text-sm font-medium">No extraction data</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Paper metadata could not be extracted.
                      </p>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              {/* ── Reproducibility tab ── */}
              <TabsContent value="reproducibility">
                {paper.status === "processing" && !paper.reproducibility ? (
                  <TabProcessing label="Analyzing reproducibility…" />
                ) : paper.reproducibility ? (
                  <ReproducibilityTab items={paper.reproducibility} />
                ) : (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <GitCompare className="h-8 w-8 mx-auto text-muted-foreground/40 mb-3" />
                      <p className="text-sm font-medium">No reproducibility checklist</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Could not analyze reproducibility for this paper.
                      </p>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              {/* ── Chat tab ── */}
              <TabsContent value="chat">
                <ErrorBoundary>
                  <ChatTab paperId={id} status={paper.status} />
                </ErrorBoundary>
              </TabsContent>
            </Tabs>
          </PaperNavProvider>
        ) : null}
      </div>
    </AppLayout>
  );
}
