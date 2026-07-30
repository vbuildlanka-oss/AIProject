export type RunStatus = "queued" | "running" | "completed" | "failed";

/** Ordered phases of the research state machine. */
export type Phase = "plan" | "search" | "scrape" | "analyze" | "synthesize" | "done";

export const PHASES: Phase[] = ["plan", "search", "scrape", "analyze", "synthesize", "done"];

export const PHASE_LABEL: Record<Phase, string> = {
  plan: "Planning",
  search: "Searching",
  scrape: "Reading",
  analyze: "Analyzing",
  synthesize: "Synthesizing",
  done: "Complete",
};

export type AgentName = "orchestrator" | "planner" | "researcher" | "analyst" | "synthesizer";

export type StepStatus = "running" | "ok" | "warn" | "error";

export interface AgentStep {
  id: string;
  run_id: string;
  seq: number;
  agent: AgentName;
  phase: Phase;
  title: string;
  detail: string | null;
  status: StepStatus;
  tool_name: string | null;
  tokens_in: number | null;
  tokens_out: number | null;
  model: string | null;
  latency_ms: number | null;
  created_at: string;
}

export interface SubQuestion {
  id: string;
  run_id: string;
  idx: number;
  question: string;
  rationale: string | null;
  status: "pending" | "searched" | "read" | "analyzed";
  findings: string | null;
  source_count: number;
}

export interface Source {
  id: string;
  run_id: string;
  sub_question_id: string | null;
  url: string;
  title: string;
  snippet: string | null;
  provider: string;
  domain: string;
  content_chars: number;
  fetched: boolean;
}

export interface ResearchRun {
  id: string;
  query: string;
  depth: number;
  status: RunStatus;
  phase: Phase;
  cursor: number;
  report_md: string | null;
  error: string | null;
  llm_calls: number;
  fallback_used: boolean;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface RunDetail {
  run: ResearchRun;
  steps: AgentStep[];
  subQuestions: SubQuestion[];
  sources: Source[];
}

export interface RunSummary {
  id: string;
  query: string;
  status: RunStatus;
  phase: Phase;
  created_at: string;
}

/** MCP tool descriptor (mirrors the Model Context Protocol tool shape). */
export interface McpToolDescriptor {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const phaseIndex = (p: Phase): number => PHASES.indexOf(p);

export const progressPct = (run: Pick<ResearchRun, "phase" | "status">): number => {
  if (run.status === "completed") return 100;
  const i = phaseIndex(run.phase);
  return Math.max(4, Math.round((i / (PHASES.length - 1)) * 100));
};

export const domainOf = (url: string): string => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
};
