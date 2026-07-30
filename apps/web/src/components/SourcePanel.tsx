import type { Source } from "@deepscope/shared";

const PROVIDER_LABEL: Record<string, string> = {
  wikipedia: "Wikipedia",
  duckduckgo: "DuckDuckGo",
  hackernews: "Hacker News",
  stackoverflow: "Stack Overflow",
  arxiv: "arXiv",
  crossref: "Crossref",
};

export function SourcePanel({ sources }: { sources: Source[] }) {
  const providers = [...new Set(sources.map((s) => s.provider))];

  return (
    <div className="panel">
      <div className="panel-title row">
        <span>Sources</span>
        <span className="count">{sources.length}</span>
      </div>

      {providers.length > 0 && (
        <div className="provider-row">
          {providers.map((p) => (
            <span key={p} className="provider">{PROVIDER_LABEL[p] ?? p}</span>
          ))}
        </div>
      )}

      {sources.length === 0 && <div className="empty">No sources gathered yet.</div>}

      <ul className="sources">
        {sources.map((s, i) => (
          <li key={s.id} className={s.fetched ? "src read" : "src"}>
            <span className="src-n">{i + 1}</span>
            <div className="src-main">
              <a href={s.url} target="_blank" rel="noreferrer" className="src-title">
                {s.title || s.domain}
              </a>
              <div className="src-meta">
                <span className="src-domain">{s.domain}</span>
                {s.fetched && s.content_chars > 0 && (
                  <span className="mono dim">{s.content_chars.toLocaleString()} chars read</span>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
