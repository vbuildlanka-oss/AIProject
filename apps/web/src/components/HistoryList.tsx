import type { RunSummary } from "@deepscope/shared";

const ago = (iso: string): string => {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

interface Props {
  items: RunSummary[];
  activeId: string | null;
  onOpen: (id: string) => void;
}

export function HistoryList({ items, activeId, onOpen }: Props) {
  if (!items.length) return null;
  return (
    <div className="panel">
      <div className="panel-title">Recent runs</div>
      <ul className="history">
        {items.map((r) => (
          <li key={r.id}>
            <button className={r.id === activeId ? "hist on" : "hist"} onClick={() => onOpen(r.id)}>
              <span className={`dot ${r.status}`} />
              <span className="hist-q">{r.query}</span>
              <span className="hist-t">{ago(r.created_at)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
