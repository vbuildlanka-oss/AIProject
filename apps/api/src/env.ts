export interface Env {
  DATABASE_URL: string;
  GEMINI_API_KEY: string;
  INTERNAL_SECRET: string;
  CORS_ORIGIN: string;
  GEMINI_MODELS: string;
  MAX_SUB_QUESTIONS: string;
  SOURCES_PER_QUESTION: string;
  STEP_BUDGET_MS: string;
  MAX_STEPS: string;
}

export const num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

export const models = (env: Env): string[] =>
  (env.GEMINI_MODELS || "gemini-flash-lite-latest")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
