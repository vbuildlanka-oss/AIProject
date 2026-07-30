/**
 * Deterministic, dependency-free NLP fallbacks.
 * These run entirely on the edge with no API calls, guaranteeing the pipeline
 * always produces a usable result when every LLM provider is rate limited.
 */

const STOP = new Set(
  ("a about above after again against all am an and any are as at be because been before being below between both but by " +
   "can cannot could did do does doing down during each few for from further had has have having he her here hers herself " +
   "him himself his how i if in into is it its itself me more most my myself no nor not of off on once only or other ought " +
   "our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these " +
   "they this those through to too under until up very was we were what when where which while who whom why with would you " +
   "your yours yourself yourselves will just also may many use used using new one two three however therefore thus")
    .split(/\s+/)
);

export const tokenize = (t: string): string[] =>
  (t.toLowerCase().match(/[a-z][a-z'-]{1,}/g) ?? []).filter((w) => w.length > 2 && !STOP.has(w));

/** Splits prose into sentences, filtering boilerplate fragments. */
export function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 60 && s.length < 400 && /[a-z]/.test(s) && (s.match(/ /g) ?? []).length >= 7);
}

export function keywords(text: string, limit = 12): string[] {
  const freq = new Map<string, number>();
  for (const w of tokenize(text)) freq.set(w, (freq.get(w) ?? 0) + 1);
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([w]) => w);
}

/**
 * Extractive summarisation: scores sentences by query-term overlap plus
 * corpus term frequency, then returns the top sentences in original order.
 */
export function extractiveSummary(text: string, query: string, maxSentences = 5): string[] {
  const sents = sentences(text);
  if (!sents.length) return [];
  const qTerms = new Set(tokenize(query));
  const freq = new Map<string, number>();
  for (const w of tokenize(text)) freq.set(w, (freq.get(w) ?? 0) + 1);
  const maxF = Math.max(1, ...freq.values());

  const scored = sents.map((s, i) => {
    const toks = tokenize(s);
    if (!toks.length) return { s, i, score: 0 };
    let overlap = 0, weight = 0;
    for (const t of toks) {
      if (qTerms.has(t)) overlap += 1;
      weight += (freq.get(t) ?? 0) / maxF;
    }
    const positionBoost = 1 - Math.min(0.35, i / Math.max(12, sents.length));
    const score = (overlap * 2.2 + weight / toks.length) * positionBoost;
    return { s, i, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSentences)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s);
}

/** Rule-based query decomposition used when the planner LLM is unavailable. */
export function heuristicPlan(query: string, max: number): { question: string; rationale: string }[] {
  const q = query.trim().replace(/\?+$/, "");
  const topic = q.length > 90 ? q.slice(0, 90) + "..." : q;
  const templates: { question: string; rationale: string }[] = [
    { question: `What is ${topic} and how does it work?`, rationale: "Establish definitions and core mechanics." },
    { question: `What is the current state of the art for ${topic} in 2026?`, rationale: "Capture recent developments." },
    { question: `What are the main challenges, risks or criticisms of ${topic}?`, rationale: "Surface counter-evidence and limits." },
    { question: `What are real-world applications and case studies of ${topic}?`, rationale: "Ground the analysis in practice." },
    { question: `How does ${topic} compare to its main alternatives?`, rationale: "Provide comparative context." },
  ];
  return templates.slice(0, Math.max(2, Math.min(max, templates.length)));
}

/** Assembles a cited markdown report without any LLM involvement. */
export function heuristicReport(
  query: string,
  subs: { question: string; findings: string | null }[],
  sources: { title: string; url: string; domain: string }[]
): string {
  const kw = keywords(subs.map((s) => s.findings ?? "").join(" "), 10);
  const lines: string[] = [];
  lines.push(`# Research Report: ${query}`);
  lines.push("");
  lines.push(
    `> Compiled by DeepScope's deterministic synthesis engine after aggregating ${sources.length} source(s) across ${subs.length} research thread(s). ` +
      `Language-model synthesis was unavailable (free-tier quota), so this report uses extractive analysis.`
  );
  lines.push("");
  if (kw.length) {
    lines.push("## Key Themes");
    lines.push("");
    lines.push(kw.map((k) => `\`${k}\``).join(" · "));
    lines.push("");
  }
  lines.push("## Findings by Research Thread");
  lines.push("");
  subs.forEach((s, i) => {
    lines.push(`### ${i + 1}. ${s.question}`);
    lines.push("");
    const body = (s.findings ?? "").trim();
    if (body) {
      body.split(/\n+/).filter(Boolean).forEach((b) => lines.push(`- ${b.replace(/^[-*]\s*/, "")}`));
    } else {
      lines.push("- No retrievable evidence was gathered for this thread.");
    }
    lines.push("");
  });
  if (sources.length) {
    lines.push("## Sources");
    lines.push("");
    sources.forEach((s, i) => lines.push(`${i + 1}. [${s.title || s.domain}](${s.url}) — ${s.domain}`));
    lines.push("");
  }
  lines.push("---");
  lines.push("");
  lines.push("*Generated by DeepScope · VBUILD™*");
  return lines.join("\n");
}
