import { API_BASE_URL } from "./config";
import { RateLimitError } from "./paperApi";
import type {
  PracticeMe, PracticeTrack, QuizResult, ReviewDeck, ReviewResult, RunResponse, ShareLink,
} from "@/types/practice";

function headers(json = false): Record<string, string> {
  const token = typeof window !== "undefined" ? localStorage.getItem("access_token") : null;
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, init);
  if (res.status === 429) {
    const body = await res.json().catch(() => ({}));
    if (body?.detail && !String(body.detail).startsWith("Too many")) throw new Error(body.detail);
    throw new RateLimitError(parseInt(res.headers.get("Retry-After") ?? "60", 10) || 60);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.detail || `Request failed (${res.status})`);
  }
  return res.json();
}

const base = (paperId: string) => `/api/papers/${encodeURIComponent(paperId)}/practice`;

export const getPractice = (paperId: string) =>
  call<PracticeTrack>(base(paperId), { headers: headers() });

export const startPractice = (paperId: string) =>
  call<{ status: string }>(base(paperId), { method: "POST", headers: headers() });

export const runExercise = (paperId: string, exerciseId: string, code: string) =>
  call<RunResponse>(`${base(paperId)}/${encodeURIComponent(exerciseId)}/run`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ code }),
  });

export const askTutor = (paperId: string, exerciseId: string, code: string) =>
  call<{ feedback: string; hints_used: number }>(`${base(paperId)}/${encodeURIComponent(exerciseId)}/hint`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ code }),
  });

export const revealSolution = (paperId: string, exerciseId: string) =>
  call<{ solution_py: string; tests_py: string; takeaway?: string }>(
    `${base(paperId)}/${encodeURIComponent(exerciseId)}/solution`, { method: "POST", headers: headers() },
  );

export const submitQuiz = (paperId: string, answers: Record<string, number>) =>
  call<{ correct: number; total: number; results: QuizResult[] }>(`${base(paperId)}/quiz`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ answers }),
  });

export async function exportPortfolio(paperId: string): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(`${API_BASE_URL}${base(paperId)}/export`, { headers: headers() });
  if (!res.ok) throw new Error("Export failed");
  const cd = res.headers.get("Content-Disposition") ?? "";
  const filename = /filename="([^"]+)"/.exec(cd)?.[1] ?? "runpaper-practice.zip";
  return { blob: await res.blob(), filename };
}

export const getMyPractice = () => call<PracticeMe>("/api/practice/me", { headers: headers() });

// ── Daily review ─────────────────────────────────────────────────────────────

export const getReview = () => call<ReviewDeck>("/api/practice/review", { headers: headers() });

export const answerReview = (paperId: string, questionId: string, choice: number) =>
  call<ReviewResult>("/api/practice/review", {
    method: "POST", headers: headers(true),
    body: JSON.stringify({ paper_id: paperId, question_id: questionId, choice }),
  });

// ── Share links ──────────────────────────────────────────────────────────────

export const getShare = (paperId: string) =>
  call<{ share: ShareLink | null }>(`${base(paperId)}/share`, { headers: headers() });

export const createShare = (paperId: string, displayName: string) =>
  call<{ share: ShareLink }>(`${base(paperId)}/share`, {
    method: "POST", headers: headers(true), body: JSON.stringify({ display_name: displayName }),
  });

export const revokeShare = (paperId: string) =>
  call<{ revoked: boolean }>(`${base(paperId)}/share`, { method: "DELETE", headers: headers() });

// Drafts live in the browser so nothing is lost between runs or reloads.
const draftKey = (paperId: string, exerciseId: string) => `runpaper:draft:${paperId}:${exerciseId}`;
export const loadDraft = (paperId: string, exerciseId: string) =>
  typeof window === "undefined" ? null : localStorage.getItem(draftKey(paperId, exerciseId));
export const saveDraft = (paperId: string, exerciseId: string, code: string) => {
  try { localStorage.setItem(draftKey(paperId, exerciseId), code); } catch { /* storage full: ignore */ }
};
export const clearDraft = (paperId: string, exerciseId: string) =>
  localStorage.removeItem(draftKey(paperId, exerciseId));
