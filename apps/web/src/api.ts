import type { RunDetail, RunSummary } from "@deepscope/shared";

const BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const api = {
  startResearch: (query: string, depth: number) =>
    req<{ runId: string }>("/api/research", { method: "POST", body: JSON.stringify({ query, depth }) }),
  getRun: (id: string) => req<RunDetail>(`/api/research/${id}`),
  listRuns: () => req<{ items: RunSummary[] }>("/api/research"),
  advance: (id: string) => req<{ done: boolean }>(`/api/research/${id}/advance`, { method: "POST" }),
  mcpTools: () => req<{ tools: McpTool[] }>("/mcp"),
};
