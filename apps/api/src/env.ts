export interface Env {
  DATABASE_URL: string;
  JWT_SECRET: string;
  GEMINI_API_KEY: string;
  ACCESS_TTL_SECONDS: string;
  REFRESH_TTL_SECONDS: string;
  CORS_ORIGIN: string;
  MAX_STEPS: string;
  GEMINI_MODEL: string;
}

export const num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
