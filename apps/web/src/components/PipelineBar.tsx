import { PHASES, PHASE_LABEL, phaseIndex, progressPct, type ResearchRun } from "@deepscope/shared";
import { Icon } from "./Icon";

export function PipelineBar({ run }: { run: ResearchRun }) {
  const active = phaseIndex(run.phase);
  const pct = progressPct(run);
  const failed = run.status === "failed";

  return (
    <div className="pipeline">
      <div className="pipe-track">
        <div className={`pipe-fill ${failed ? "failed" : ""}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="pipe-steps">
        {PHASES.filter((p) => p !== "done").map((p, i) => {
          const state = failed && i === active ? "failed" : i < active ? "done" : i === active ? "active" : "todo";
          return (
            <div key={p} className={`pipe-step ${state}`}>
              <span className="pipe-dot">
                {state === "done" ? <Icon name="check" size={12} />
                  : state === "failed" ? <Icon name="alert" size={12} />
                  : i + 1}
              </span>
              <span className="pipe-label">{PHASE_LABEL[p]}</span>
            </div>
          );
        })}
        <div className={`pipe-step ${run.status === "completed" ? "done" : "todo"}`}>
          <span className="pipe-dot">
            <Icon name={run.status === "completed" ? "check" : "star"} size={12} />
          </span>
          <span className="pipe-label">Report</span>
        </div>
      </div>
    </div>
  );
}
