import { domainOf } from "@deepscope/shared";

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
  provider: string;
  domain: string;
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0 Safari/537.36";

const clean = (s: string): string =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const j = async (url: string, ms = 9000): Promise<unknown> => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: ctl.signal });
    if (!res.ok) throw new Error(`http_${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
};

const txt = async (url: string, ms = 9000): Promise<string> => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { headers: { "user-agent": UA }, signal: ctl.signal });
    if (!res.ok) throw new Error(`http_${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
};

/* ---------------------------------------------------------------------------
 * Federated providers. All are key-less and datacenter-IP friendly.
 * DuckDuckGo's HTML endpoint is deliberately NOT used: it returns HTTP 202
 * with zero results from cloud egress IPs, which made it unusable in practice.
 * ------------------------------------------------------------------------- */

async function wikipedia(q: string, n: number): Promise<SearchHit[]> {
  const data = (await j(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&srlimit=${n}&origin=*`
  )) as { query?: { search?: { title: string; snippet: string }[] } };
  return (data.query?.search ?? []).map((r) => ({
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
    title: r.title,
    snippet: clean(r.snippet ?? ""),
    provider: "wikipedia",
    domain: "en.wikipedia.org",
  }));
}

async function duckduckgoInstant(q: string, n: number): Promise<SearchHit[]> {
  const data = (await j(
    `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`
  )) as {
    AbstractURL?: string; AbstractText?: string; Heading?: string;
    RelatedTopics?: { FirstURL?: string; Text?: string; Topics?: { FirstURL?: string; Text?: string }[] }[];
  };
  const hits: SearchHit[] = [];
  if (data.AbstractURL && data.AbstractText) {
    hits.push({
      url: data.AbstractURL,
      title: data.Heading || q,
      snippet: clean(data.AbstractText),
      provider: "duckduckgo",
      domain: domainOf(data.AbstractURL),
    });
  }
  const flat = (data.RelatedTopics ?? []).flatMap((t) => (t.Topics ? t.Topics : [t]));
  for (const t of flat) {
    if (hits.length >= n) break;
    if (!t.FirstURL || !t.Text) continue;
    hits.push({
      url: t.FirstURL,
      title: clean(t.Text).split(" - ")[0].slice(0, 120),
      snippet: clean(t.Text),
      provider: "duckduckgo",
      domain: domainOf(t.FirstURL),
    });
  }
  return hits.slice(0, n);
}

async function hackerNews(q: string, n: number): Promise<SearchHit[]> {
  const data = (await j(
    `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&hitsPerPage=${n}&tags=story`
  )) as { hits?: { title?: string; url?: string; objectID: string; story_text?: string; points?: number }[] };
  return (data.hits ?? [])
    .filter((h) => h.title)
    .map((h) => {
      const url = h.url || `https://news.ycombinator.com/item?id=${h.objectID}`;
      return {
        url,
        title: h.title as string,
        snippet: clean(h.story_text ?? `Hacker News discussion · ${h.points ?? 0} points`).slice(0, 300),
        provider: "hackernews",
        domain: domainOf(url),
      };
    });
}

async function stackExchange(q: string, n: number): Promise<SearchHit[]> {
  const data = (await j(
    `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(q)}&site=stackoverflow&pagesize=${n}&filter=default`
  )) as { items?: { title: string; link: string; score?: number; answer_count?: number }[] };
  return (data.items ?? []).map((it) => ({
    url: it.link,
    title: clean(it.title),
    snippet: `Stack Overflow · score ${it.score ?? 0} · ${it.answer_count ?? 0} answers`,
    provider: "stackoverflow",
    domain: "stackoverflow.com",
  }));
}

async function arxiv(q: string, n: number): Promise<SearchHit[]> {
  const xml = await txt(
    `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&max_results=${n}&sortBy=relevance`
  );
  const entries = xml.split("<entry>").slice(1);
  return entries.map((e) => {
    const title = clean(e.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
    const summary = clean(e.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] ?? "");
    const link = (e.match(/<id>([\s\S]*?)<\/id>/)?.[1] ?? "").trim();
    return { url: link, title, snippet: summary.slice(0, 400), provider: "arxiv", domain: "arxiv.org" };
  }).filter((h) => h.url && h.title);
}

async function crossref(q: string, n: number): Promise<SearchHit[]> {
  const data = (await j(
    `https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=${n}&select=title,URL,abstract,container-title,issued`
  )) as {
    message?: { items?: { title?: string[]; URL?: string; abstract?: string; "container-title"?: string[]; issued?: { "date-parts"?: number[][] } }[] };
  };
  return (data.message?.items ?? [])
    .filter((it) => it.title?.[0] && it.URL)
    .map((it) => {
      const year = it.issued?.["date-parts"]?.[0]?.[0];
      const journal = it["container-title"]?.[0];
      return {
        url: it.URL as string,
        title: clean(it.title?.[0] as string),
        snippet: clean(it.abstract ?? [journal, year].filter(Boolean).join(" · ")).slice(0, 400),
        provider: "crossref",
        domain: domainOf(it.URL as string),
      };
    });
}

const QUERY_STOP = new Set(
  ("what which who whom whose when where why how are is was were be been being do does did the a an and or of to in for on " +
   "by with from into about as at that this these those their its it they them there here have has had can could should " +
   "would will may might must specific primary predominant deployed used using achieved faced such as by 2026 2025")
    .split(/\s+/)
);

/**
 * Keyword providers (Wikipedia, DuckDuckGo, HN, Stack Overflow) match poorly
 * against long natural-language questions, so they receive a condensed form
 * while the academic APIs get the full question.
 */
function condense(q: string, maxTerms = 7): string {
  const terms: string[] = [];
  for (const raw of q.toLowerCase().match(/[a-z][a-z0-9'+-]{1,}/g) ?? []) {
    if (QUERY_STOP.has(raw) || raw.length < 3) continue;
    if (!terms.includes(raw)) terms.push(raw);
    if (terms.length >= maxTerms) break;
  }
  return terms.length >= 2 ? terms.join(" ") : q;
}

type Provider = (q: string, n: number) => Promise<SearchHit[]>;

const GENERAL: [string, Provider][] = [
  ["wikipedia", wikipedia],
  ["duckduckgo", duckduckgoInstant],
];
const TECH: [string, Provider][] = [
  ["hackernews", hackerNews],
  ["stackoverflow", stackExchange],
];
const ACADEMIC: [string, Provider][] = [
  ["arxiv", arxiv],
  ["crossref", crossref],
];

/**
 * Runs several free providers concurrently and merges the results.
 * Federation is the reliability strategy: any single provider may rate limit
 * or block cloud IPs, but the union of six rarely returns nothing.
 */
export async function searchWeb(
  query: string,
  limit = 6
): Promise<{ hits: SearchHit[]; providersUsed: string[]; providersFailed: string[] }> {
  const per = Math.max(2, Math.ceil(limit / 2));
  const chosen = [...GENERAL, ...TECH, ...ACADEMIC];
  const keywordQuery = query.length > 60 ? condense(query) : query;
  const isKeywordProvider = (name: string) => name !== "arxiv" && name !== "crossref";

  const settled = await Promise.allSettled(
    chosen.map(([name, fn]) => fn(isKeywordProvider(name) ? keywordQuery : query, per))
  );
  const providersUsed: string[] = [];
  const providersFailed: string[] = [];
  const buckets: SearchHit[][] = [];

  settled.forEach((r, i) => {
    const name = chosen[i][0];
    if (r.status === "fulfilled" && r.value.length) {
      providersUsed.push(name);
      buckets.push(r.value);
    } else {
      providersFailed.push(name);
    }
  });

  // Drop obvious keyword-search noise (e.g. an encyclopaedia article that
  // merely shares one common word with the query).
  const queryTerms = new Set(condense(query, 12).split(" ").filter((t) => t.length > 3));
  const relevant = (h: SearchHit): boolean => {
    if (!queryTerms.size) return true;
    const haystack = `${h.title} ${h.snippet}`.toLowerCase();
    let overlap = 0;
    for (const t of queryTerms) if (haystack.includes(t)) overlap++;
    return overlap >= 2 || (queryTerms.size < 3 && overlap >= 1);
  };
  const filtered = buckets.map((b) => {
    const keep = b.filter(relevant);
    // Never let filtering empty a provider that did return something.
    return keep.length ? keep : b.slice(0, 1);
  });

  // Interleave providers so one source cannot dominate the result set.
  const seen = new Set<string>();
  const merged: SearchHit[] = [];
  for (let i = 0; merged.length < limit; i++) {
    let added = false;
    for (const b of filtered) {
      const hit = b[i];
      if (!hit) continue;
      added = true;
      const key = hit.url.replace(/[#?].*$/, "").replace(/\/$/, "");
      if (seen.has(key) || !/^https?:\/\//.test(hit.url)) continue;
      seen.add(key);
      merged.push(hit);
      if (merged.length >= limit) break;
    }
    if (!added) break;
  }
  return { hits: merged, providersUsed, providersFailed };
}
