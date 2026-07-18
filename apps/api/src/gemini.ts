import type { Env } from "./env";

export interface Classification {
  label: string;
  fields: Record<string, unknown>;
  sentiment: number;
}

const SCHEMA = {
  type: "object",
  properties: {
    label: { type: "string" },
    fields: { type: "object" },
    sentiment: { type: "number" },
  },
  required: ["label", "sentiment"],
};

function parseResult(raw: string): Classification {
  let parsed: Partial<Classification>;
  try { parsed = JSON.parse(raw); } catch {
    const cleaned = raw.replace(/^\s*```json?\s*|\s*```\s*$/g, "").trim();
    try { parsed = JSON.parse(cleaned); } catch {
      const match = cleaned.match(/\{[\s\S]*?\}/);
      if (!match) throw new Error("gemini_malformed");
      try { parsed = JSON.parse(match[0]); } catch { throw new Error("gemini_malformed"); }
    }
  }
  if (typeof parsed.sentiment !== "number" || typeof parsed.label !== "string") throw new Error("gemini_schema");
  return { label: parsed.label, fields: parsed.fields ?? {}, sentiment: Math.max(-1, Math.min(1, parsed.sentiment)) };
}

async function callGemini(url: string, prompt: string): Promise<string> {
  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0.2 },
  });
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
  if (res.status === 429) {
    const wait = Math.min(Number(res.headers.get("retry-after") || 10), 20);
    await new Promise((r) => setTimeout(r, wait * 1000));
    const retry = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
    if (!retry.ok) throw new Error(`gemini_http_${retry.status}`);
    const d = (await retry.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    return d.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  }
  if (!res.ok) throw new Error(`gemini_http_${res.status}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

export async function classify(env: Env, text: string, instruction?: string): Promise<Classification> {
  if (!env.GEMINI_API_KEY) throw new Error("gemini_not_configured");
  const model = env.GEMINI_MODEL || "gemini-3.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`;
  const prompt = `${instruction ?? "Classify the input. Extract salient semantic fields. Return a sentiment score in [-1,1] where -1 is very negative and 1 is very positive."}\n\nINPUT:\n${text}`;
  const raw = await callGemini(url, prompt);
  if (!raw) throw new Error("gemini_empty");
  return parseResult(raw);
}
