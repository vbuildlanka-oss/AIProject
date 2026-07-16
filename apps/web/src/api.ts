import type { AuthTokens, RunView, StepLog, WorkflowGraph } from "@seswo/shared";

const BASE = import.meta.env.VITE_API_BASE ?? "";
const KEY = "seswo.tokens";

let tokens: AuthTokens | null = JSON.parse(localStorage.getItem(KEY) ?? "null");

const persist = (t: AuthTokens | null) => {
  tokens = t;
  if (t) localStorage.setItem(KEY, JSON.stringify(t));
  else localStorage.removeItem(KEY);
};

export const isAuthed = () => !!tokens;
export const accessToken = () => tokens?.access ?? "";

async function refresh(): Promise<boolean> {
  if (!tokens?.refresh) return false;
  const res = await fetch(`${BASE}/auth/refresh`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refresh: tokens.refresh }),
  });
  if (!res.ok) { persist(null); return false; }
  persist(await res.json());
  return true;
}

async function req<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  if (tokens?.access) headers.set("authorization", `Bearer ${tokens.access}`);
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  if (res.status === 401 && retry && (await refresh())) return req<T>(path, init, false);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const api = {
  async register(email: string, password: string) { return req<{ userId: string }>("/auth/register", { method: "POST", body: JSON.stringify({ email, password }) }); },
  async login(email: string, password: string) { persist(await req<AuthTokens>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) })); },
  async logout() { if (tokens?.refresh) await req("/auth/logout", { method: "POST", body: JSON.stringify({ refresh: tokens.refresh }) }).catch(() => {}); persist(null); },
  listWorkflows: () => req<{ items: { id: string; name: string; latest_version: number }[] }>("/workflows"),
  createWorkflow: (name: string, graph: WorkflowGraph) => req<{ id: string; version: number }>("/workflows", { method: "POST", body: JSON.stringify({ name, graph }) }),
  getWorkflow: (id: string) => req<{ id: string; name: string; version: number; graph: WorkflowGraph }>(`/workflows/${id}`),
  updateWorkflow: (id: string, name: string, graph: WorkflowGraph) => req<{ id: string; version: number }>(`/workflows/${id}`, { method: "PUT", body: JSON.stringify({ name, graph }) }),
  deleteWorkflow: (id: string) => req<void>(`/workflows/${id}`, { method: "DELETE" }),
  trigger: (id: string, payload: unknown, idempotencyKey?: string) => req<{ runId: string }>(`/workflows/${id}/trigger`, { method: "POST", body: JSON.stringify({ payload, idempotencyKey }) }),
  listRuns: (id: string) => req<{ items: (RunView & { status: string })[] }>(`/workflows/${id}/runs`),
  getRun: (id: string) => req<{ run: RunView; steps: StepLog[] }>(`/runs/${id}`),
  telemetryUrl: (runId: string) => `${BASE}/runs/${runId}/telemetry?access_token=${encodeURIComponent(accessToken())}`,
};
