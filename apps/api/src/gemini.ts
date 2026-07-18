import type { Env } from "./env";

export interface Classification {
  label: string;
  fields: Record<string, unknown>;
  sentiment: number;
  via?: "gemini" | "fallback";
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
    await new Promise((r) => setTimeout(r, 2500));
    const retry = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
    if (!retry.ok) throw new Error(`gemini_http_${retry.status}`);
    const d = (await retry.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    return d.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  }
  if (!res.ok) throw new Error(`gemini_http_${res.status}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

export async function classifyGemini(env: Env, text: string, instruction?: string): Promise<Classification> {
  if (!env.GEMINI_API_KEY) throw new Error("gemini_not_configured");
  const model = env.GEMINI_MODEL || "gemini-flash-lite-latest";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`;
  const prompt = `${instruction ?? "Classify the input. Extract salient semantic fields. Return a sentiment score in [-1,1] where -1 is very negative and 1 is very positive."}\n\nINPUT:\n${text}`;
  const raw = await callGemini(url, prompt);
  if (!raw) throw new Error("gemini_empty");
  return { ...parseResult(raw), via: "gemini" };
}

const POS = new Set(["love","loved","great","excellent","amazing","awesome","good","happy","wonderful","fantastic","best","perfect","enjoy","enjoyed","like","liked","nice","brilliant","superb","delighted","satisfied","recommend","recommended","pleased","thrilled","glad","impressive","incredible","outstanding","favorite","fabulous","gorgeous","beautiful","fast","reliable","helpful","worth"]);
const NEG = new Set(["hate","hated","terrible","awful","bad","worst","horrible","poor","disappointing","disappointed","angry","sad","broken","useless","waste","refund","defective","slow","buggy","annoying","frustrated","frustrating","unhappy","dislike","disliked","garbage","trash","scam","overpriced","cheap","fail","failed","crap","sucks","ugly","boring","painful","regret"]);
const NEGATORS = new Set(["not","no","never","dont","don't","doesnt","doesn't","isnt","isn't","wasnt","wasn't","cant","can't","wont","won't","cannot","hardly","barely","without"]);
const INTENSIFIERS = new Set(["very","really","absolutely","extremely","so","totally","incredibly","super","highly"]);

export function heuristicClassify(text: string): Classification {
  const tokens = text.toLowerCase().match(/[a-z']+/g) ?? [];
  let score = 0, hits = 0;
  const posHits: string[] = [], negHits: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    let polarity = POS.has(t) ? 1 : NEG.has(t) ? -1 : 0;
    if (!polarity) continue;
    let weight = 1;
    const prev = tokens[i - 1], prev2 = tokens[i - 2];
    if (INTENSIFIERS.has(prev) || INTENSIFIERS.has(prev2)) weight = 1.5;
    if (NEGATORS.has(prev) || NEGATORS.has(prev2)) polarity *= -1;
    score += polarity * weight;
    hits += weight;
    (polarity > 0 ? posHits : negHits).push(t);
  }
  const sentiment = hits ? Math.max(-1, Math.min(1, score / hits)) : 0;
  const label = sentiment >= 0.2 ? "positive_feedback" : sentiment <= -0.2 ? "negative_feedback" : "neutral";
  return {
    label,
    sentiment: Number(sentiment.toFixed(2)),
    fields: { keywords: [...new Set([...posHits, ...negHits])].slice(0, 8), positiveHits: posHits.length, negativeHits: negHits.length },
    via: "fallback",
  };
}

export async function classify(env: Env, text: string, instruction?: string): Promise<Classification> {
  try {
    return await classifyGemini(env, text, instruction);
  } catch {
    return heuristicClassify(text);
  }
}
