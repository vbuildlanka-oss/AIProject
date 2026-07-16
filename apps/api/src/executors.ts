import { getFieldValue, type NodeResult, type NodeType, type WorkflowNode } from "@seswo/shared";
import type { Env } from "./env";
import { classify } from "./gemini";

export interface ExecContext {
  env: Env;
  node: WorkflowNode;
  input: unknown;
}

export type Executor = (ctx: ExecContext) => Promise<NodeResult>;

const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);

const executors: Record<NodeType, Executor> = {
  start: async ({ input }) => ({ output: input }),
  terminal: async ({ input }) => ({ output: input }),

  delay: async ({ node, input }) => {
    const ms = Math.min(Number(node.config.ms ?? 0) || 0, 25_000);
    if (ms > 0) await new Promise((r) => setTimeout(r, ms));
    return { output: input };
  },

  transform: async ({ node, input }) => {
    const pick = node.config.pick as string | undefined;
    const set = node.config.set as Record<string, unknown> | undefined;
    let output: unknown = pick ? getFieldValue(input, pick) : input;
    if (set) output = { ...(typeof output === "object" && output ? output : {}), ...set };
    return { output };
  },

  branch: async ({ input }) => ({ output: input }),

  http: async ({ node, input }) => {
    const url = str(node.config.url);
    if (!url) throw new Error("http_missing_url");
    const method = str(node.config.method, "GET").toUpperCase();
    const hasBody = method !== "GET" && method !== "HEAD";
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json", ...(node.config.headers as Record<string, string> | undefined) },
      body: hasBody ? JSON.stringify(node.config.body ?? input) : undefined,
    });
    const ct = res.headers.get("content-type") ?? "";
    const body = ct.includes("application/json") ? await res.json() : await res.text();
    if (!res.ok) throw new Error(`http_status_${res.status}`);
    return { output: { status: res.status, body } };
  },

  ai_classify: async ({ env, node, input }) => {
    const src = str(node.config.source, "text");
    const text = src ? String(getFieldValue(input, src) ?? input) : String(input);
    const result = await classify(env, text, str(node.config.instruction) || undefined);
    return { output: result, labels: { label: result.label, ...result.fields }, sentiment: result.sentiment };
  },

  geolocate: async ({ node, input }) => {
    let lat = Number(node.config.lat), lng = Number(node.config.lng);
    const source = str(node.config.source);
    if (source) {
      const v = getFieldValue(input, source);
      if (v && typeof v === "object") { lat = Number((v as Record<string, unknown>).lat); lng = Number((v as Record<string, unknown>).lng); }
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error("geolocate_invalid_coords");
    const geo = { lat, lng };
    return { output: { ...(typeof input === "object" && input ? input : {}), geo }, geo };
  },
};

export const getExecutor = (type: NodeType): Executor => executors[type] ?? (async ({ input }) => ({ output: input }));
