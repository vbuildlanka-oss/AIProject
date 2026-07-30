import { useEffect, useRef } from "react";
import type { AgentStep } from "@deepscope/shared";
import { AGENT_ICON, Icon } from "./Icon";

const ms = (n: number | null) => (n == null ? null : n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${n}ms`);

export function AgentLog({ steps, live }: { steps: AgentStep[]; live: boolean }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Scroll the log container only - scrollIntoView would move the whole page.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [steps.length]);

  return (
    <div className="panel log-panel">
      <div className="panel-title row">
        <span>Agent execution log</span>
        {live && <span className="live"><i /> live</span>}
      </div>

      <div className="log" ref={scrollRef}>
        {steps.length === 0 && <div className="empty">Waiting for the orchestrator…</div>}

        {steps.map((s) => (
          <div key={s.id} className={`log-item ${s.status}`}>
            <div className="log-rail">
              <span className={`log-icon ${s.agent}`}>
                <Icon name={AGENT_ICON[s.agent] ?? "diamond"} size={14} />
              </span>
            </div>
            <div className="log-body">
              <div className="log-head">
                <span className={`agent-tag ${s.agent}`}>{s.agent}</span>
                <span className="log-title">{s.title}</span>
              </div>
              {s.detail && <pre className="log-detail">{s.detail}</pre>}
              <div className="log-foot">
                {s.tool_name && <span className="mono tool">tool: {s.tool_name}</span>}
                {s.model && <span className="mono">{s.model}</span>}
                {s.tokens_in != null && s.tokens_in > 0 && (
                  <span className="mono">{s.tokens_in}→{s.tokens_out ?? 0} tok</span>
                )}
                {ms(s.latency_ms) && <span className="mono">{ms(s.latency_ms)}</span>}
              </div>
            </div>
          </div>
        ))}

        {live && steps.length > 0 && (
          <div className="log-item running">
            <div className="log-rail"><span className="log-icon pulse"><Icon name="diamond" size={13} /></span></div>
            <div className="log-body"><div className="log-head"><span className="log-title dim">working…</span></div></div>
          </div>
        )}
      </div>
    </div>
  );
}
