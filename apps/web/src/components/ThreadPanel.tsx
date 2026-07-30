import { useState } from "react";
import type { SubQuestion } from "@deepscope/shared";

const STATUS_LABEL: Record<SubQuestion["status"], string> = {
  pending: "queued",
  searched: "searching",
  read: "reading",
  analyzed: "analyzed",
};

export function ThreadPanel({ threads }: { threads: SubQuestion[] }) {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="panel">
      <div className="panel-title">Research threads</div>
      {threads.length === 0 && <div className="empty">The planner is decomposing your query…</div>}
      <div className="threads">
        {threads.map((t, i) => {
          const isOpen = open === t.id;
          const findings = (t.findings ?? "").split("\n").filter(Boolean);
          return (
            <div key={t.id} className={`thread ${t.status}`}>
              <button className="thread-head" onClick={() => setOpen(isOpen ? null : t.id)}>
                <span className="thread-n">{i + 1}</span>
                <span className="thread-q">{t.question}</span>
                <span className={`thread-status ${t.status}`}>{STATUS_LABEL[t.status]}</span>
              </button>
              {isOpen && (
                <div className="thread-body">
                  {t.rationale && <p className="thread-why">{t.rationale}</p>}
                  {findings.length > 0 ? (
                    <ul className="findings">
                      {findings.map((f, k) => <li key={k}>{f.replace(/^[-•*]\s*/, "")}</li>)}
                    </ul>
                  ) : (
                    <p className="dim">No findings extracted yet.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
