import { useCallback, useEffect, useRef, useState } from "react";
import type { RunDetail, RunSummary } from "@deepscope/shared";
import { api } from "./api";
import { QueryForm } from "./components/QueryForm";
import { PipelineBar } from "./components/PipelineBar";
import { AgentLog } from "./components/AgentLog";
import { ThreadPanel } from "./components/ThreadPanel";
import { SourcePanel } from "./components/SourcePanel";
import { ReportView } from "./components/ReportView";
import { HistoryList } from "./components/HistoryList";
import { ToolsBadge } from "./components/ToolsBadge";
import { Landing } from "./components/Landing";
import { Icon } from "./components/Icon";

const POLL_MS = 1400;

export default function App() {
  const [runId, setRunId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [history, setHistory] = useState<RunSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [tab, setTab] = useState<"activity" | "report">("activity");
  const timer = useRef<number | null>(null);

  const refreshHistory = useCallback(() => {
    api.listRuns().then((r) => setHistory(r.items)).catch(() => undefined);
  }, []);

  useEffect(() => { refreshHistory(); }, [refreshHistory]);

  // Poll the active run until it reaches a terminal state.
  useEffect(() => {
    if (!runId) return;
    let cancelled = false;

    const tick = async () => {
      try {
        const d = await api.getRun(runId);
        if (cancelled) return;
        setDetail(d);
        setError(null);
        const finished = d.run.status === "completed" || d.run.status === "failed";
        if (finished) {
          refreshHistory();
          if (d.run.status === "completed") setTab("report");
          return;
        }
        timer.current = window.setTimeout(tick, POLL_MS);
      } catch (e) {
        if (cancelled) return;
        setError((e as Error).message);
        timer.current = window.setTimeout(tick, 2500);
      }
    };

    tick();
    return () => {
      cancelled = true;
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [runId, refreshHistory]);

  const start = async (query: string, depth: number) => {
    setStarting(true);
    setError(null);
    setDetail(null);
    setTab("activity");
    try {
      const { runId: id } = await api.startResearch(query, depth);
      setRunId(id);
      refreshHistory();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const open = (id: string) => {
    setDetail(null);
    setError(null);
    setRunId(id);
    setTab("activity");
  };

  const reset = () => {
    if (timer.current) window.clearTimeout(timer.current);
    setRunId(null);
    setDetail(null);
    setError(null);
  };

  const run = detail?.run;
  const hasReport = !!run?.report_md;

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={reset} title="New research">
          <span className="brand-mark"><Icon name="diamond" size={16} /></span>
          <span className="brand-name">DeepScope</span>
          <span className="brand-sub">Multi-Agent Research</span>
        </button>
        <div className="spacer" />
        <ToolsBadge />
        <a className="ghost-link" href="https://github.com/vbuildlanka-oss/AIProject" target="_blank" rel="noreferrer">
          Source
        </a>
      </header>

      <main className="main">
        <aside className="sidebar">
          <QueryForm onSubmit={start} busy={starting || (!!run && run.status === "running")} />
          <HistoryList items={history} activeId={runId} onOpen={open} />
        </aside>

        <section className="content">
          {error && <div className="alert">{error}</div>}

          {!runId && !error && <Landing onPick={(q) => start(q, 3)} />}

          {runId && !detail && <div className="loading">Initialising research run…</div>}

          {run && detail && (
            <>
              <div className="run-head">
                <div className="run-query">
                  <h1>{run.query}</h1>
                  <div className="run-meta">
                    <span className={`chip status ${run.status}`}>{run.status}</span>
                    <span className="chip subtle">
                      {detail.subQuestions.length} {detail.subQuestions.length === 1 ? "thread" : "threads"}
                    </span>
                    <span className="chip subtle">
                      {detail.sources.length} {detail.sources.length === 1 ? "source" : "sources"}
                    </span>
                    <span className="chip subtle">
                      {run.llm_calls} LLM {run.llm_calls === 1 ? "call" : "calls"}
                    </span>
                    {run.fallback_used && (
                      <span className="chip warn" title="One or more agents used the deterministic fallback because the free-tier LLM quota was exhausted.">
                        fallback engaged
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <PipelineBar run={run} />

              <div className="tabs">
                <button className={tab === "activity" ? "tab on" : "tab"} onClick={() => setTab("activity")}>
                  Agent Activity <span className="tab-count">{detail.steps.length}</span>
                </button>
                <button
                  className={tab === "report" ? "tab on" : "tab"}
                  onClick={() => setTab("report")}
                  disabled={!hasReport}
                >
                  Report {hasReport ? "" : "· pending"}
                </button>
              </div>

              {tab === "activity" ? (
                <div className="grid">
                  <AgentLog steps={detail.steps} live={run.status === "running" || run.status === "queued"} />
                  <div className="col">
                    <ThreadPanel threads={detail.subQuestions} />
                    <SourcePanel sources={detail.sources} />
                  </div>
                </div>
              ) : (
                <ReportView markdown={run.report_md ?? ""} query={run.query} />
              )}

              {run.status === "failed" && run.error && (
                <div className="alert">Run failed: {run.error}</div>
              )}
            </>
          )}
        </section>
      </main>

      <footer className="footer">
        <span>
          DeepScope · MCP tool orchestration on Cloudflare Workers + Neon Postgres · $0 infrastructure
        </span>
        <span className="tm">VBUILD™</span>
      </footer>
    </div>
  );
}
