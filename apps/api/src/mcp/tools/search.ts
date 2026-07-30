import { domainOf } from "@deepscope/shared";

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
  provider: string;
  domain: string;
  score?: number;
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0 Safari/537.36";

/**
 * The reader proxy sits behind a bot challenge that fires on full browser
 * User-Agents (a real Chrome UA from a datacenter IP looks like automation and
 * gets a 403 "Just a moment..." interstitial). An honest client identifier
 * passes cleanly.
 */
const BOT_UA = "DeepScope/1.0 (+https://deepscope.pages.dev)";

const clean = (s: string): string =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&hellip;/g, "…")
    // Numeric entities: Bing snippets are full of &#0183; &#32; and friends.
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&")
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

const txt = async (url: string, ms = 9000, accept = "text/html", ua = UA): Promise<string> => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { headers: { "user-agent": ua, accept }, signal: ctl.signal });
    if (!res.ok) throw new Error(`http_${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
};

/* ============================ query understanding ========================= */

const QUERY_STOP = new Set(
  ("what which who whom whose when where why how are is was were be been being do does did done the a an and or of to in " +
   "for on by with from into about as at that this these those they them their its it there here have has had can could " +
   "should would will may might must shall also such more most other others between during before after above below over " +
   "under again further then once any both each few own same than too very just not no nor only up down out off again " +
   "specific primary predominant deployed used using achieved faced main key major current latest overall general common " +
   "please tell give show find explain describe compare list best good top need want know about info information details")
    .split(/\s+/)
);

/** Very common words carry little discriminative power when ranking hits. */
const LOW_VALUE = new Set(
  ("data system systems model models use uses new time year years work works make made type types part parts thing things " +
   "way ways people world life state form kind sort level value values result results case cases point points fact facts " +
   "number numbers group groups place places area areas problem problems question questions answer answers idea ideas")
    .split(/\s+/)
);

export interface QueryTerm {
  term: string;
  weight: number;
}

/**
 * Tokenises a query into weighted terms.
 *
 * Short and alphanumeric tokens are deliberately preserved and boosted: for a
 * query like "honda fit gp4 rs", the model code "gp4" and trim level "rs" are
 * the most discriminative signals, yet a naive `length > 3` filter discards both.
 */
export function queryTerms(query: string): QueryTerm[] {
  const raw = query.toLowerCase().match(/[a-z0-9][a-z0-9'+.-]*/g) ?? [];
  const out: QueryTerm[] = [];
  const seen = new Set<string>();

  for (const tok of raw) {
    const t = tok.replace(/^[-.']+|[-.']+$/g, "");
    if (!t || t.length < 2 || QUERY_STOP.has(t) || seen.has(t)) continue;
    if (/^\d+$/.test(t) && t.length < 4) continue; // bare small numbers are noise
    seen.add(t);

    const hasDigit = /\d/.test(t);
    const hasAlpha = /[a-z]/.test(t);
    let weight = 1;
    if (hasDigit && hasAlpha) weight = 3;          // model codes: gp4, yzr-m1, a350
    else if (t.length <= 3) weight = 2;            // short trim/spec codes: rs, gt, tdi
    else if (LOW_VALUE.has(t)) weight = 0.4;
    else if (t.length >= 7) weight = 1.4;
    out.push({ term: t, weight });
  }
  return out;
}

/**
 * The core entity of a query: the brand/model span up to and including the last
 * distinctive code, e.g. "honda fit gp4 rs common problems" -> "honda fit gp4 rs".
 * Used to retry a search that was too specific to match anything.
 */
function entityQuery(query: string): string | null {
  const terms = queryTerms(query);
  const lastCode = terms.reduce((acc, t, i) => (t.weight >= 3 ? i : acc), -1);
  if (lastCode < 0) return null;
  // Window around the code rather than from the start, so leading filler such as
  // "engine specification of ..." does not dilute the entity.
  const span = terms.slice(Math.max(0, lastCode - 2), lastCode + 1);
  // Include trailing short codes that qualify the model (e.g. a trim level).
  for (let i = lastCode + 1; i < terms.length && terms[i].weight >= 2; i++) span.push(terms[i]);
  return span.length >= 2 ? span.map((t) => t.term).join(" ") : null;
}

/**
 * Condensed keyword string for providers that match keywords rather than prose.
 *
 * Which terms survive is decided by weight, but they are emitted in the original
 * order. Reordering by weight destroys the phrase context an engine relies on:
 * "gp4 fit rs honda" was read as the racing game "Grand Prix 4", whereas
 * "honda fit gp4 rs" is unambiguously a car.
 */
function condense(query: string, maxTerms = 8): string {
  const ordered = queryTerms(query);
  const keep = new Set(
    ordered
      .slice()
      .sort((a, b) => b.weight - a.weight)
      .slice(0, maxTerms)
      .map((t) => t.term)
  );
  const terms = ordered.filter((t) => keep.has(t.term)).map((t) => t.term);
  return terms.length >= 2 ? terms.join(" ") : query;
}

const ACADEMIC_HINTS =
  /\b(research|study|studies|paper|papers|literature|academic|journal|peer[- ]review|theory|theoretical|algorithm|algorithms|methodology|empirical|dataset|benchmark|state of the art|survey|hypothesis|clinical|trial|neural|quantum|genomic|molecular|thesis|citation|arxiv|doi)\b/i;

const TECH_HINTS =
  /\b(code|coding|api|apis|sdk|library|libraries|framework|frameworks|programming|developer|software|typescript|javascript|python|rust|golang|java|react|node|docker|kubernetes|database|sql|postgres|redis|kafka|git|linux|compiler|runtime|deploy|deployment|devops|latency|throughput|architecture|microservice|serverless|llm|token|embedding|vector)\b/i;

const CONSUMER_HINTS =
  /\b(price|prices|cost|buy|sale|sell|review|reviews|reliability|mileage|fuel|engine|transmission|spec|specs|specification|specifications|model|trim|variant|owner|maintenance|repair|parts|warranty|insurance|car|cars|vehicle|bike|motorcycle|phone|laptop|camera|recipe|hotel|flight|weather|movie|game)\b/i;

export interface Intent {
  academic: boolean;
  tech: boolean;
  general: boolean;
}

/**
 * Routes a query to appropriate provider families.
 *
 * Academic APIs (arXiv, Crossref) always return *something* for any string, so
 * querying them unconditionally injects nonsense - "honda fit gp4 rs" matched an
 * astronomy paper on "RS Ophiuchi". They are therefore opt-in by signal.
 */
export function detectIntent(query: string): Intent {
  const academic = ACADEMIC_HINTS.test(query);
  const tech = TECH_HINTS.test(query);
  const consumer = CONSUMER_HINTS.test(query);
  const hasModelCode = queryTerms(query).some((t) => t.weight >= 3);

  // A concrete product/model lookup should never reach the academic corpora.
  if ((consumer || hasModelCode) && !academic) return { academic: false, tech, general: true };
  return { academic, tech, general: true };
}

/* ================================ scoring ================================= */

export interface HitMatch {
  score: number;
  /** Number of distinct query terms found anywhere in the hit. */
  distinct: number;
  /** True when a high-value code (weight >= 3) was matched. */
  codeMatched: boolean;
}

/**
 * Relevance of a hit to a query.
 *
 * Coverage saturates: a document does not need to contain every word of a long
 * question to be relevant, so matching ~55% of the query's term weight already
 * scores 1.0. A plain matched/total ratio penalised long sub-questions so
 * heavily that genuinely good sources fell below any useful threshold.
 */
export function matchHit(hit: SearchHit, terms: QueryTerm[], phrase: string): HitMatch {
  if (!terms.length) return { score: 1, distinct: 1, codeMatched: false };
  const title = hit.title.toLowerCase();
  const snippet = (hit.snippet ?? "").toLowerCase();
  const urlText = hit.url.toLowerCase().replace(/[^a-z0-9]+/g, " ");

  let matched = 0;
  let total = 0;
  let distinct = 0;
  let codeMatched = false;

  for (const { term, weight } of terms) {
    total += weight;
    const inTitle = title.includes(term) || urlText.includes(term);
    const inSnippet = snippet.includes(term);
    if (!inTitle && !inSnippet) continue;
    distinct++;
    if (weight >= 3) codeMatched = true;
    matched += inTitle ? weight : weight * 0.6;
  }

  let score = total ? Math.min(1, matched / (0.55 * total)) : 0;
  if (phrase.length > 8 && (title.includes(phrase) || snippet.includes(phrase))) score = Math.min(1, score + 0.15);
  return { score, distinct, codeMatched };
}

/**
 * Eligibility gate, applied before ranking.
 *
 * Two rules, both learned from real failures:
 *  1. If the query names a specific artefact (a code such as `gp4`), a hit that
 *     never mentions it is off topic. Search engines localise and broaden
 *     aggressively - "honda fit gp4 rs ... reliability" came back as Honda
 *     dealership pages near the datacentre - and only this rule removes them.
 *  2. Otherwise a single generic shared word is not evidence: require two
 *     distinct terms, or one reasonably specific term.
 */
function eligible(hit: SearchHit, m: HitMatch, terms: QueryTerm[]): boolean {
  const codes = terms.filter((t) => t.weight >= 3);
  if (codes.length) {
    const haystack = `${hit.title} ${hit.snippet} ${hit.url}`.toLowerCase();
    return codes.some((c) => haystack.includes(c.term));
  }
  if (terms.length <= 2) return m.distinct >= 1;
  // Two distinct terms minimum. A single shared word - even a specific-looking
  // one - produced articles on the Gulf of Mexico for a React question.
  return m.distinct >= 2;
}

/* =============================== providers ================================ */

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

/**
 * General web search against Bing's HTML SERP.
 *
 * Provider selection here was driven by measurement from the Worker's own egress
 * IP, which behaves very differently from a laptop:
 *   DuckDuckGo HTML -> 202 with no results (cloud IPs blocked)
 *   r.jina.ai proxy -> 429 (shared Worker IPs exhaust the free pool)
 *   Mojeek -> 403, OpenAlex/SearX -> 429
 *   Bing HTML -> 200 in ~140ms, no key required
 */
/**
 * Preferred general provider: Bing's RSS output.
 *
 * Compared with scraping the HTML SERP this returns direct destination URLs
 * (no tracking redirect to decode), a ~5 KB payload instead of ~120 KB, and a
 * stable schema that will not break when Bing reshuffles CSS class names.
 */
async function bingRss(q: string, n: number): Promise<SearchHit[]> {
  const xml = await txt(
    // mkt pins the market so results do not drift with the datacentre location.
    `https://www.bing.com/search?q=${encodeURIComponent(q)}&format=rss&count=${Math.max(10, n)}&mkt=en-US`,
    11000,
    "application/rss+xml, application/xml, text/xml",
    BOT_UA
  );
  const field = (block: string, tag: string): string => {
    const raw = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1] ?? "";
    return clean(raw.replace(/<!\[CDATA\[|\]\]>/g, ""));
  };

  const hits: SearchHit[] = [];
  for (const block of xml.split("<item>").slice(1)) {
    if (hits.length >= n) break;
    const url = field(block, "link");
    const title = field(block, "title");
    if (!/^https?:\/\//i.test(url) || !title) continue;
    if (/^https?:\/\/(www\.)?(bing|microsoft)\.com/i.test(url)) continue;
    if (hits.some((h) => h.url === url)) continue;
    hits.push({
      url,
      title,
      snippet: field(block, "description").slice(0, 400),
      provider: "web",
      domain: domainOf(url),
    });
  }
  return hits;
}

/**
 * Bing routes every organic HTML result through a tracking redirect
 * (`bing.com/ck/a?...&u=a1<base64url>`). The destination is recoverable by
 * stripping the `a1` marker and base64url-decoding the `u` parameter.
 */
function decodeBingUrl(href: string): string | null {
  const raw = href.replace(/&amp;/g, "&");
  const enc = raw.match(/[?&]u=a1([A-Za-z0-9_\-+/=]+)/)?.[1];
  if (enc) {
    const b64 = enc.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    try {
      const decoded = atob(padded);
      if (/^https?:\/\//i.test(decoded)) return decoded;
    } catch {
      /* not base64 - fall through */
    }
    return null;
  }
  // Some results link directly.
  return /^https?:\/\//i.test(raw) && !/^https?:\/\/(www\.)?bing\.com/i.test(raw) ? raw : null;
}

async function bingWeb(q: string, n: number): Promise<SearchHit[]> {
  const html = await txt(
    `https://www.bing.com/search?q=${encodeURIComponent(q)}&count=${Math.max(10, n)}&setlang=en`,
    12000,
    "text/html",
    BOT_UA
  );
  const hits: SearchHit[] = [];
  const blocks = html.split(/<li class="b_algo"/).slice(1);

  for (const block of blocks) {
    if (hits.length >= n) break;
    const anchor = block.match(/<h2[^>]*>[\s\S]{0,400}?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!anchor) continue;
    const url = decodeBingUrl(anchor[1]);
    const title = clean(anchor[2]);
    if (!url || !title) continue;
    // Skip Bing's own verticals (images/video/maps) that share the result list.
    if (/^https?:\/\/(www\.)?(bing|microsoft)\.com/i.test(url)) continue;
    if (hits.some((h) => h.url === url)) continue;

    const snippet = clean(
      (block.match(/<p[^>]*class="[^"]*b_(?:lineclamp\d|algoSlug|paractl)[^"]*"[^>]*>([\s\S]*?)<\/p>/) ??
        block.match(/<p[^>]*>([\s\S]*?)<\/p>/))?.[1] ?? ""
    ).slice(0, 400);

    hits.push({ url, title, snippet, provider: "web", domain: domainOf(url) });
  }
  return hits;
}

/**
 * Fallback general search: DuckDuckGo HTML via the free r.jina.ai reader proxy.
 * Frequently rate limited from shared Worker IPs, so it only runs if Bing fails.
 */
async function readerProxyWeb(q: string, n: number): Promise<SearchHit[]> {
  const md = await txt(
    `https://r.jina.ai/https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
    16000,
    "text/plain",
    BOT_UA
  );
  const hits: SearchHit[] = [];
  const re = /^##\s+\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gm;
  let m: RegExpExecArray | null;

  while ((m = re.exec(md)) && hits.length < n) {
    const title = clean(m[1]);
    let url = m[2];
    // Unwrap DuckDuckGo's redirect wrapper to recover the destination URL.
    const uddg = url.match(/[?&]uddg=([^&]+)/);
    if (uddg) {
      try { url = decodeURIComponent(uddg[1]); } catch { continue; }
    }
    if (!/^https?:\/\//.test(url)) continue;
    if (/duckduckgo\.com/i.test(url)) continue;
    if (hits.some((h) => h.url === url)) continue;

    // The proxy renders the snippet as the paragraph following the heading.
    const after = md.slice(m.index + m[0].length, m.index + m[0].length + 900);
    const snippet = clean(
      (after.split(/\n##\s/)[0] ?? "")
        .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 30)
        .slice(0, 2)
        .join(" ")
    ).slice(0, 400);

    hits.push({ url, title, snippet, provider: "web", domain: domainOf(url) });
  }
  return hits;
}

/**
 * General web search with an internal fallback chain, since no single free
 * engine is reliably reachable from Cloudflare's shared egress IPs.
 */
async function generalWeb(q: string, n: number): Promise<SearchHit[]> {
  const attempts: [string, (q: string, n: number) => Promise<SearchHit[]>][] = [
    ["bing-rss", bingRss],
    ["bing-html", bingWeb],
    ["reader-proxy", readerProxyWeb],
  ];
  const errors: string[] = [];
  for (const [, fn] of attempts) {
    try {
      const hits = await fn(q, n);
      if (hits.length) return hits;
      errors.push("empty");
    } catch (e) {
      errors.push((e as Error).message?.slice(0, 24) ?? "err");
    }
  }
  throw new Error(errors.join("/"));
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
  return entries
    .map((e) => {
      const title = clean(e.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
      const summary = clean(e.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] ?? "");
      const link = (e.match(/<id>([\s\S]*?)<\/id>/)?.[1] ?? "").trim();
      return { url: link, title, snippet: summary.slice(0, 400), provider: "arxiv", domain: "arxiv.org" };
    })
    .filter((h) => h.url && h.title);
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

type Provider = (q: string, n: number) => Promise<SearchHit[]>;

/** `prose` providers understand full questions; the rest want keywords. */
interface ProviderSpec {
  name: string;
  fn: Provider;
  family: "general" | "tech" | "academic";
  prose?: boolean;
}

const PROVIDERS: ProviderSpec[] = [
  { name: "web", fn: generalWeb, family: "general" },
  { name: "wikipedia", fn: wikipedia, family: "general" },
  { name: "duckduckgo", fn: duckduckgoInstant, family: "general" },
  { name: "hackernews", fn: hackerNews, family: "tech" },
  { name: "stackoverflow", fn: stackExchange, family: "tech" },
  { name: "arxiv", fn: arxiv, family: "academic", prose: true },
  { name: "crossref", fn: crossref, family: "academic", prose: true },
];

/** Confident match: these fill the result set first. */
const GOOD_SCORE = 0.5;
/** Noise floor: below this a hit is almost certainly about something else. */
const NOISE_FLOOR = 0.22;

/**
 * Federated search with intent routing and relevance ranking.
 *
 * Reliability comes from breadth (several independent free providers), while
 * precision comes from routing (only ask corpora that suit the question) and
 * scoring (weighted term overlap, with model codes weighted highest).
 */
export async function searchWeb(
  query: string,
  limit = 6
): Promise<{
  hits: SearchHit[];
  providersUsed: string[];
  providersFailed: string[];
  providerErrors: Record<string, string>;
  intent: Intent;
}> {
  const intent = detectIntent(query);
  const active = PROVIDERS.filter((p) => intent[p.family]);
  // Over-fetch: relevance filtering discards a lot, so ask each provider for
  // more than we need or the result set collapses after scoring.
  const per = Math.max(8, limit + 4);

  const terms = queryTerms(query);
  const phrase = condense(query, 4).toLowerCase();
  // Condense early: engines answer focused keyword sets far better than prose,
  // and putting the distinctive codes first keeps them from being dropped.
  const keywordQuery = query.length > 40 ? condense(query) : query;

  const settled = await Promise.allSettled(
    active.map((p) => p.fn(p.prose ? query : keywordQuery, per))
  );

  const providersUsed: string[] = [];
  const providersFailed: string[] = [];
  const providerErrors: Record<string, string> = {};
  const scored: SearchHit[] = [];
  const seen = new Set<string>();

  settled.forEach((r, i) => {
    const spec = active[i];
    if (r.status === "rejected") {
      providersFailed.push(spec.name);
      providerErrors[spec.name] = String((r.reason as Error)?.message ?? r.reason).slice(0, 120);
      return;
    }
    if (!r.value.length) {
      providersFailed.push(spec.name);
      providerErrors[spec.name] = "no_results";
      return;
    }
    let kept = 0;
    let best = 0;
    for (const hit of r.value) {
      if (!/^https?:\/\//.test(hit.url)) continue;
      const key = hit.url.replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
      if (seen.has(key)) continue;
      const m = matchHit(hit, terms, phrase);
      best = Math.max(best, m.score);
      if (m.score < NOISE_FLOOR || !eligible(hit, m, terms)) continue;
      seen.add(key);
      scored.push({ ...hit, score: m.score });
      kept++;
    }
    if (kept) providersUsed.push(spec.name);
    else {
      providersFailed.push(spec.name);
      providerErrors[spec.name] = `${r.value.length}_hits_off_topic (best ${best.toFixed(2)})`;
    }
  });

  /*
   * Recovery pass. A query like "honda fit gp4 rs fuel consumption" is often too
   * specific for any single page, and the code requirement then filters out the
   * broad results the engine offers instead. Retrying on the core entity returns
   * pages that really are about the right thing, which beats returning nothing.
   */
  if (!scored.length) {
    const entity = entityQuery(query);
    if (entity && entity !== keywordQuery && intent.general) {
      try {
        const recovery = await generalWeb(entity, per);
        for (const hit of recovery) {
          const key = hit.url.replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
          if (seen.has(key)) continue;
          const m = matchHit(hit, terms, phrase);
          if (!eligible(hit, m, terms)) continue;
          seen.add(key);
          scored.push({ ...hit, score: m.score });
        }
        if (scored.length) {
          providersUsed.push("web:entity");
          delete providerErrors.web;
        }
      } catch (e) {
        providerErrors["web:entity"] = String((e as Error).message).slice(0, 80);
      }
    }
  }

  /*
   * Selection is relevance-ranked rather than threshold-gated. A hard gate
   * returned nothing for perfectly reasonable queries, and for research
   * purposes weak evidence still beats no evidence - so confident matches are
   * taken first and weaker ones only backfill the remaining slots.
   */
  scored.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const cap = Math.max(2, Math.ceil(limit / 2));
  const perProvider = new Map<string, number>();
  const hits: SearchHit[] = [];

  const take = (pool: SearchHit[], respectCap: boolean) => {
    for (const h of pool) {
      if (hits.length >= limit) return;
      if (hits.includes(h)) continue;
      if (respectCap) {
        const used = perProvider.get(h.provider) ?? 0;
        if (used >= cap) continue;
        perProvider.set(h.provider, used + 1);
      }
      hits.push(h);
    }
  };

  take(scored.filter((h) => (h.score ?? 0) >= GOOD_SCORE), true);
  if (hits.length < limit) take(scored, true);   // weaker hits, still provider-capped
  if (hits.length < limit) take(scored, false);  // last resort: ignore the cap

  return { hits, providersUsed, providersFailed, providerErrors, intent };
}
