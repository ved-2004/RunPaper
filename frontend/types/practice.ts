// Practice tracks: "implement the paper yourself" (backend routers/practice.py)

export interface PracticeEvidence {
  page?: number | null;
  quote?: string | null;
  quote_verified?: boolean | null;
}

export interface TestRequirement {
  name: string;
  description: string;
}

export interface ExerciseProgress {
  status: "not_started" | "started" | "passed";
  attempts: number;
  best_passed: number;
  total: number;
  hints_used: number;
  solution_viewed: boolean;
  code?: string | null;
  first_passed_at?: string | null;
}

export interface Exercise {
  id: string;
  title: string;
  component?: string;
  concept?: string;
  difficulty: "warmup" | "core" | "stretch";
  est_minutes?: number;
  brief_md?: string;
  equation_latex?: string;
  evidence: PracticeEvidence[];
  starter_py: string;
  tests: TestRequirement[];
  hints: string[];
  pitfalls: string[];
  takeaway?: string | null;
  solution_py?: string | null;
  tests_py?: string | null;
  progress: ExerciseProgress;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface QuizResult {
  id: string;
  chosen?: number | null;
  answer: number;
  correct: boolean;
  explanation?: string;
  page?: number | null;
  quote?: string | null;
  quote_verified?: boolean | null;
}

export interface PracticeTrack {
  status: "not_started" | "generating" | "ready" | "failed";
  can_build?: boolean;
  reason?: string | null;
  started_at?: string;
  track?: { title?: string; summary?: string; skills?: string[]; prerequisites?: string[] };
  exercises?: Exercise[];
  quiz?: QuizQuestion[];
  quiz_progress?: ExerciseProgress | null;
  summary?: { passed: number; total: number; minutes: number };
}

export interface TestResult {
  name: string;
  description?: string;
  status: "passed" | "failed" | "error";
  message?: string;
  where?: string;
  duration_s?: number;
}

export interface GradeResult {
  status: "passed" | "failed" | "error" | "blocked" | "unavailable";
  passed: number;
  total: number;
  results: TestResult[];
  error?: string;
  reason?: string;
  where?: string;
  run?: { stdout_tail?: string; stderr_tail?: string; timed_out?: boolean; duration_s?: number };
}

export interface RunResponse {
  result: GradeResult;
  progress?: { status: string; attempts: number; best: number; first_pass: boolean };
  takeaway?: string | null;
  solution_py?: string | null;
  tests_py?: string | null;
}

export interface PracticeMe {
  today: string;
  streak: number;
  active_today: boolean;
  exercises_passed: number;
  runs: number;
  activity: { day: string; runs: number; passes: number }[];
  papers: { paper_id: string; title?: string; passed: number; total: number; updated_at?: string }[];
}
