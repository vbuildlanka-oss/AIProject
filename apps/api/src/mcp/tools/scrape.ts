const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0 Safari/537.36";

export interface ScrapeResult {
  url: string;
  title: string;
  text: string;
  chars: number;
  strategy: "wikipedia-api" | "direct" | "reader-proxy";
}

const fetchWithTimeout = async (url: string, ms: number, headers: Record<string, string> = {}) => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { headers: { "user-agent": UA, ...headers }, signal: ctl.signal, redirect: "follow" });
  } finally {
    clearTimeout(t);
  }
};

const entities = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));

/** Strips scripts/styles/nav chrome, then reduces HTML to readable prose. */
export function htmlToText(html: string): { title: string; text: string } {
  const title = entities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim()).slice(0, 300);

  // Prefer the main content region when the page exposes one.
  const main =
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1] ??
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1] ??
    html.match(/<div[^>]+(?:id|class)="[^"]*(?:content|post|entry|article|markdown)[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ??
    html;

  const text = entities(
    main
      .replace(/<(script|style|noscript|svg|template|iframe|form)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(nav|header|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<\/(p|div|li|h[1-6]|tr|section|blockquote)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 1)
    .join("\n")
    .trim();

  return { title, text };
}

/** Wikipedia exposes a clean plaintext extract endpoint - far better than scraping HTML. */
async function viaWikipediaApi(url: string, maxChars: number): Promise<ScrapeResult | null> {
  const m = url.match(/https?:\/\/([a-z]{2,3})\.wikipedia\.org\/wiki\/(.+)$/i);
  if (!m) return null;
  const [, lang, rawTitle] = m;
  const title = decodeURIComponent(rawTitle.split("#")[0]);
  const api =
    `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1` +
    `&format=json&origin=*&titles=${encodeURIComponent(title)}`;
  const res = await fetchWithTimeout(api, 11000, { accept: "application/json" });
  if (!res.ok) return null;
  const data = (await res.json()) as { query?: { pages?: Record<string, { title?: string; extract?: string }> } };
  const page = Object.values(data.query?.pages ?? {})[0];
  const extract = (page?.extract ?? "").trim();
  if (extract.length < 200) return null;
  const text = extract.slice(0, maxChars);
  return { url, title: page?.title ?? title.replace(/_/g, " "), text, chars: text.length, strategy: "wikipedia-api" };
}

async function viaDirect(url: string, maxChars: number): Promise<ScrapeResult | null> {
  const res = await fetchWithTimeout(url, 12000, { accept: "text/html,application/xhtml+xml" });
  if (!res.ok) return null;
  const ctype = res.headers.get("content-type") ?? "";
  if (!/text\/html|text\/plain|application\/xhtml/i.test(ctype)) return null;
  const html = (await res.text()).slice(0, 900_000);
  const { title, text } = htmlToText(html);
  if (text.length < 400) return null;
  const out = text.slice(0, maxChars);
  return { url, title, text: out, chars: out.length, strategy: "direct" };
}

/**
 * r.jina.ai is a free reader proxy that renders any page to clean markdown.
 * It must be called with a non-browser User-Agent: a full Chrome UA from a
 * datacenter IP trips the proxy's bot challenge and returns a 403 interstitial.
 */
async function viaReaderProxy(url: string, maxChars: number): Promise<ScrapeResult | null> {
  const res = await fetchWithTimeout(`https://r.jina.ai/${url}`, 16000, {
    accept: "text/plain",
    "user-agent": "DeepScope/1.0 (+https://deepscope.pages.dev)",
  });
  if (!res.ok) return null;
  const raw = (await res.text()).slice(0, 300_000);
  const title = raw.match(/^Title:\s*(.+)$/m)?.[1]?.trim() ?? "";
  const body = raw
    .replace(/^Title:.*$/m, "")
    .replace(/^URL Source:.*$/m, "")
    .replace(/^Published Time:.*$/m, "")
    .replace(/^Markdown Content:\s*/m, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (body.length < 300) return null;
  const text = body.slice(0, maxChars);
  return { url, title, text, chars: text.length, strategy: "reader-proxy" };
}

/**
 * Cascading extraction: purpose-built API first, then a direct fetch, then a
 * free reader proxy for JS-heavy or bot-guarded pages.
 */
export async function scrapeContent(url: string, maxChars = 6000): Promise<ScrapeResult> {
  const attempts: (() => Promise<ScrapeResult | null>)[] = [
    () => viaWikipediaApi(url, maxChars),
    () => viaDirect(url, maxChars),
    () => viaReaderProxy(url, maxChars),
  ];
  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const r = await attempt();
      if (r) return r;
    } catch (e) {
      errors.push((e as Error).message?.slice(0, 40) ?? "err");
    }
  }
  throw new Error(`scrape_failed${errors.length ? `: ${errors.join(",")}` : ""}`);
}
