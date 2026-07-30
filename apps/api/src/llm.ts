import type { Env } from "./env";
import { models } from "./env";

export interface LlmResult {
  text: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  attempts: number;
}

export class LlmUnavailable extends Error {
  constructor(public detail: string) {
    super(`llm_unavailable: ${detail}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Full jitter exponential backoff: min(cap, base * 2^n) randomised. */
const backoffMs = (attempt: number, base = 700, cap = 6000) =>
  Math.random() * Math.min(cap, base * 2 ** attempt);

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  error?: { code?: number; message?: string; status?: string };
}

/**
 * Calls Gemini with two layers of resilience:
 *  1. Model rotation - the free tier meters quota PER MODEL, so a 429 on one
 *     model id does not imply exhaustion; we advance to the next model.
 *  2. Exponential backoff with full jitter for transient 429/5xx.
 * Throws LlmUnavailable only when every model is exhausted, letting callers
 * fall back to deterministic local logic.
 */
export async function callLlm(
  env: Env,
  prompt: string,
  opts: { json?: boolean; maxOutputTokens?: number; temperature?: number; system?: string } = {}
): Promise<LlmResult> {
  if (!env.GEMINI_API_KEY) throw new LlmUnavailable("no_api_key");
  const chain = models(env);
  const perModelAttempts = 2;
  let attempts = 0;
  const failures: string[] = [];

  for (const model of chain) {
    for (let a = 0; a < perModelAttempts; a++) {
      attempts++;
      try {
        const body: Record<string, unknown> = {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: opts.temperature ?? 0.3,
            maxOutputTokens: opts.maxOutputTokens ?? 2048,
            ...(opts.json ? { responseMimeType: "application/json" } : {}),
          },
        };
        if (opts.system) body.systemInstruction = { parts: [{ text: opts.system }] };

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
          { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
        );

        if (res.status === 429 || res.status === 503 || res.status === 500) {
          failures.push(`${model}:${res.status}`);
          if (a < perModelAttempts - 1) await sleep(backoffMs(a));
          continue;
        }
        if (res.status === 404 || res.status === 400) {
          failures.push(`${model}:${res.status}`);
          break; // model unusable with this key - rotate immediately
        }
        if (!res.ok) {
          failures.push(`${model}:${res.status}`);
          if (a < perModelAttempts - 1) await sleep(backoffMs(a));
          continue;
        }

        const data = (await res.json()) as GeminiResponse;
        const text = (data.candidates?.[0]?.content?.parts ?? [])
          .map((p) => p.text ?? "")
          .join("")
          .trim();
        if (!text) {
          failures.push(`${model}:empty`);
          if (a < perModelAttempts - 1) await sleep(backoffMs(a));
          continue;
        }
        return {
          text,
          model,
          tokensIn: data.usageMetadata?.promptTokenCount ?? 0,
          tokensOut: data.usageMetadata?.candidatesTokenCount ?? 0,
          attempts,
        };
      } catch (e) {
        failures.push(`${model}:${(e as Error).message?.slice(0, 40)}`);
        if (a < perModelAttempts - 1) await sleep(backoffMs(a));
      }
    }
  }
  throw new LlmUnavailable(failures.slice(-6).join(" "));
}

/** Extracts the first JSON object/array from a model response. */
export function parseJson<T>(text: string): T | null {
  const cleaned = text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  const tryParse = (s: string): T | null => {
    try { return JSON.parse(s) as T; } catch { return null; }
  };
  return (
    tryParse(cleaned) ??
    tryParse(cleaned.match(/\[[\s\S]*\]/)?.[0] ?? "") ??
    tryParse(cleaned.match(/\{[\s\S]*\}/)?.[0] ?? "")
  );
}
