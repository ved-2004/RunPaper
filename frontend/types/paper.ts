// ── Evidence (v2 engine) ──────────────────────────────────────────────────────

export type EvidenceStatus = "stated" | "inferred" | "missing";

export interface Evidence {
  page?: number | null;
  quote?: string | null;
  /** true = quote found in the PDF text layer; false = not found; null/undefined = nothing to check */
  quote_verified?: boolean | null;
}

export interface Hyperparameter extends Evidence {
  name: string;
  value: string;
  source: string;
  description?: string;
  status?: EvidenceStatus;
  suggested_default?: string | null;
  note?: string | null;
}

export interface Claim extends Evidence {
  id: string;
  statement: string;
  metric?: string | null;
  reported_value?: string | null;
  comparison?: string | null;
  setting?: string | null;
  source?: string | null;
  compute_to_verify?: "cpu_minutes" | "single_gpu_hours" | "multi_gpu_days" | "not_computational" | string | null;
  toy_check?: string | null;
}

export interface OpenQuestion {
  item: string;
  why_it_matters?: string | null;
  suggested_default?: string | null;
  page?: number | null;
}

export interface PaperComponent {
  name: string;
  description?: string | null;
  page?: number | null;
  equations?: string[];
}

export interface FigureNote {
  label: string;
  page?: number | null;
  summary?: string | null;
  implementation_notes?: string | null;
}

export interface DetailedEquation {
  label?: string | null;
  latex: string;
  meaning?: string | null;
  page?: number | null;
}

export interface PipelineInfo {
  version: number;
  models?: Record<string, string>;
  timings?: Record<string, number>;
  usage?: { calls: number; by_model: Record<string, { calls: number; input_tokens: number; output_tokens: number; failures: number }> };
}

export interface Dataset {
  name: string;
  split: string;
  size: string;
}

export interface PaperMethod {
  architecture: string | null;
  loss_function: string | null;
  training_procedure: string | null;
  key_equations: string[];
}

export interface PaperExtraction {
  title: string | null;
  authors: string[];
  year: number | null;
  core_contribution: string | null;
  method: PaperMethod | null;
  hyperparameters: Hyperparameter[];
  datasets: Dataset[];
  architecture_components: string[];
  ambiguities: string[];
  // v2 engine (schema_version 2); absent on older analyses
  schema_version?: number;
  tldr?: string | null;
  problem?: string | null;
  venue?: string | null;
  claims?: Claim[];
  open_questions?: OpenQuestion[];
  components?: PaperComponent[];
  figures?: FigureNote[];
  key_equations_detailed?: DetailedEquation[];
  prerequisites?: string[];
  glossary?: { term: string; definition: string }[];
  code_release?: { mentioned?: boolean; url?: string | null; quote?: string | null };
  compute?: { hardware?: string | null; training_time?: string | null; page?: number | null; quote?: string | null };
  evidence_stats?: { checked: number; verified: number };
  pipeline?: PipelineInfo;
}

export interface CodeScaffold {
  model_py: string;
  train_py: string;
  config_yaml: string;
  requirements_txt: string;
  data_py?: string;
  test_smoke_py?: string;
  readme_md?: string;
  agent_brief_md?: string;
}

export interface ReproducibilityItem extends Evidence {
  label: string;
  category: string;
  provided: boolean;
  value: string | null;
  suggested_default: string | null;
}

// ── Flowchart / Learn tab ─────────────────────────────────────────────────────

export interface FlowchartNode {
  id: string;
  label: string;
  type: "input" | "process" | "output" | "data";
  description: string;
  math: string | null;
  details: string;
  code_ref: string;
  code_file: "model.py" | "train.py";
  layer: number;
}

export interface FlowchartEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface CodeAnnotation {
  name: string;
  signature: string;
  explanation: string;
  component_id: string | null;
}

export interface FileAnnotations {
  overview: string;
  functions: CodeAnnotation[];
}

export interface FlowchartData {
  nodes: FlowchartNode[];
  edges: FlowchartEdge[];
  annotations: Record<string, FileAnnotations>;
}

// ── Sanity badge ──────────────────────────────────────────────────────────────

export type SanityStatus = "passed" | "warning" | "failed" | "skipped" | "pending";
export type PaperStatus = "processing" | "complete" | "partial" | "failed";

export interface SandboxRun {
  command: string;
  exit_code: number | null;
  timed_out: boolean;
  duration_s: number;
  stdout_tail: string;
  stderr_tail: string;
}

export interface Verification {
  status: "verified" | "failed" | "unverified";
  checks: string[];
  attempts: { attempt: number; status: string; reason?: string | null; runs: SandboxRun[]; repair_error?: string }[];
  repairs_used: number;
  environment: string;
  models?: Record<string, string>;
}

export interface SanityDetails {
  status: SanityStatus;
  checks: {
    syntax_model_py?: boolean;
    syntax_train_py?: boolean;
    config_valid?: boolean;
    llm_review?: boolean;
    smoke_test?: boolean;
    smoke_train?: boolean;
  };
  issues: string[];
  /** v2: the executed sandbox record */
  verification?: Verification;
}

// ── Paper records ─────────────────────────────────────────────────────────────

export interface PaperRecord {
  paper_id: string;
  arxiv_id: string | null;
  title: string | null;
  authors: string[] | null;
  uploaded_at: string;
  status: PaperStatus;
  extraction: PaperExtraction | null;
  code_scaffold: CodeScaffold | null;
  reproducibility: ReproducibilityItem[] | null;
  flowchart: FlowchartData | null;
  notebook_json: object | null;
  sanity_status: SanityStatus | null;
  sanity_details: SanityDetails | null;
  error_message: string | null;
}

export interface PaperSummary {
  paper_id: string;
  title: string | null;
  authors: string[] | null;
  uploaded_at: string;
  status: PaperStatus;
  sanity_status?: SanityStatus | null;
}
