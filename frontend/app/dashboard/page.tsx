"use client";

import AppLayout from "@/components/layout/AppLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listPapers, rerunPaper } from "@/lib/paperApi";
import { ArrowRight, FileText, RefreshCw, Upload } from "lucide-react";
import Link from "next/link";
import type { PaperSummary } from "@/types/paper";
import { PaperListSkeleton } from "@/components/runpaper/PaperCardSkeleton";
import { SanityBadge } from "@/components/runpaper/SanityBadge";
import { PracticeDashboard } from "@/components/runpaper/practice/PracticeDashboard";

function statusBadge(status: PaperSummary["status"]) {
  if (status === "complete") return <Badge className="bg-green-500/10 text-green-600 border-green-500/20 dark:text-green-400">Complete</Badge>;
  if (status === "partial") return <Badge className="bg-amber-500/10 text-amber-700 border-amber-500/20 dark:text-amber-300">Partial</Badge>;
  if (status === "processing") return <Badge variant="secondary">Processing…</Badge>;
  return <Badge variant="destructive">Failed</Badge>;
}

function PaperCard({
  paper,
  onRerun,
  isRerunning,
}: {
  paper: PaperSummary;
  onRerun: (paperId: string) => void;
  isRerunning: boolean;
}) {
  const canOpen = paper.status !== "processing";
  const canRerun = paper.status === "partial" || paper.status === "failed";

  return (
    <Card className="hover:shadow-md transition-shadow">
      <CardContent className="p-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <FileText className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">{paper.title || "Untitled paper"}</p>
              <p className="text-xs text-muted-foreground">
                {paper.authors?.slice(0, 2).join(", ")}
                {paper.authors && paper.authors.length > 2 ? " et al." : ""}
                {" · "}
                {new Date(paper.uploaded_at).toLocaleDateString()}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {statusBadge(paper.status)}
            {paper.status === "complete" && paper.sanity_status && (
              <SanityBadge status={paper.sanity_status} variant="compact" />
            )}
            {canRerun && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => onRerun(paper.paper_id)}
                disabled={isRerunning}
              >
                <RefreshCw className={`h-3 w-3 ${isRerunning ? "animate-spin" : ""}`} />
                Rerun
              </Button>
            )}
            {canOpen && (
              <Button size="sm" variant="outline" asChild>
                <Link href={`/papers/${paper.paper_id}`}>
                  View <ArrowRight className="ml-1.5 h-3 w-3" />
                </Link>
              </Button>
            )}
            {/* Delete intentionally hidden during early access */}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const queryClient = useQueryClient();
  const { data: papers = [], isLoading } = useQuery({
    queryKey: ["papers"],
    queryFn: listPapers,
    refetchInterval: (query) =>
      query.state.data?.some((paper) => paper.status === "processing") ? 3000 : false,
  });
  const rerunMutation = useMutation({
    mutationFn: rerunPaper,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["papers"] });
    },
  });

  return (
    <AppLayout>
      <div className="p-3 sm:p-6 max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-5 sm:mb-6">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Practice</h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">Learn ML by implementing the papers yourself</p>
          </div>
          <Button asChild size="sm">
            <Link href="/upload">
              <Upload className="mr-1.5 h-3.5 w-3.5" />
              <span className="hidden sm:inline">Upload Paper</span>
              <span className="sm:hidden">Upload</span>
            </Link>
          </Button>
        </div>

        <div className="mb-8">
          <PracticeDashboard />
        </div>

        <h2 className="mb-3 text-sm font-semibold">My papers</h2>
        {isLoading ? (
          <PaperListSkeleton />
        ) : papers.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-16 text-center">
              <FileText className="h-10 w-10 mx-auto text-muted-foreground/40 mb-4" />
              <h3 className="text-sm font-medium mb-1">No papers yet</h3>
              <p className="text-xs text-muted-foreground mb-4">Upload an ML research paper to get started.</p>
              <Button size="sm" asChild>
                <Link href="/upload">Upload your first paper</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {papers.map((paper) => (
              <PaperCard
                key={paper.paper_id}
                paper={paper}
                onRerun={(paperId) => rerunMutation.mutate(paperId)}
                isRerunning={rerunMutation.variables === paper.paper_id && rerunMutation.isPending}
              />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
