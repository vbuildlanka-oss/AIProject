import { useState } from "react";

interface Props {
  onSubmit: (query: string, depth: number) => void;
  busy: boolean;
}

const DEPTHS = [
  { v: 2, label: "Quick", hint: "2 threads" },
  { v: 3, label: "Standard", hint: "3 threads" },
  { v: 4, label: "Deep", hint: "4 threads" },
];

export function QueryForm({ onSubmit, busy }: Props) {
  const [query, setQuery] = useState("");
  const [depth, setDepth] = useState(3);
  const tooShort = query.trim().length > 0 && query.trim().length < 8;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 8 || busy) return;
    onSubmit(q, depth);
  };

  return (
    <form className="panel form" onSubmit={submit}>
      <label className="panel-title" htmlFor="q">Research topic</label>
      <textarea
        id="q"
        rows={4}
        placeholder="e.g. How are multi-agent LLM systems used in production in 2026?"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        maxLength={400}
        disabled={busy}
      />
      <div className="depth">
        {DEPTHS.map((d) => (
          <button
            type="button"
            key={d.v}
            className={depth === d.v ? "depth-opt on" : "depth-opt"}
            onClick={() => setDepth(d.v)}
            disabled={busy}
            title={d.hint}
          >
            {d.label}
          </button>
        ))}
      </div>
      {tooShort && <div className="hint warn-text">Add a little more detail (8+ characters).</div>}
      <button className="primary" type="submit" disabled={busy || query.trim().length < 8}>
        {busy ? "Research in progress…" : "Start deep research"}
      </button>
      <div className="hint">
        Four agents run in sequence: planner, researcher, analyst, synthesizer.
      </div>
    </form>
  );
}
