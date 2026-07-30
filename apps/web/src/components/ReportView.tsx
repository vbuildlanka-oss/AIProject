import { useMemo, useState } from "react";
import { marked } from "marked";

/** Escapes raw HTML before markdown parsing so model output cannot inject nodes. */
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function ReportView({ markdown, query }: { markdown: string; query: string }) {
  const [copied, setCopied] = useState(false);

  const html = useMemo(() => {
    if (!markdown) return "";
    marked.setOptions({ gfm: true, breaks: false });
    return marked.parse(escapeHtml(markdown)) as string;
  }, [markdown]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable */
    }
  };

  const download = () => {
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${query.slice(0, 48).replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "deepscope-report"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!markdown) return <div className="panel"><div className="empty">The report has not been synthesised yet.</div></div>;

  return (
    <div className="panel report-panel">
      <div className="report-actions">
        <button className="ghost" onClick={copy}>{copied ? "Copied ✓" : "Copy Markdown"}</button>
        <button className="ghost" onClick={download}>Download .md</button>
      </div>
      <article className="report" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
