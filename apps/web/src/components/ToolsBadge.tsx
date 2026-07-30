import { useEffect, useState } from "react";
import { api, type McpTool } from "../api";

export function ToolsBadge() {
  const [tools, setTools] = useState<McpTool[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    api.mcpTools().then((r) => setTools(r.tools)).catch(() => undefined);
  }, []);

  if (!tools.length) return null;

  return (
    <div className="tools-badge" onMouseLeave={() => setOpen(false)}>
      <button className="ghost-link" onMouseEnter={() => setOpen(true)} onClick={() => setOpen((v) => !v)}>
        MCP · {tools.length} tools
      </button>
      {open && (
        <div className="tools-pop">
          <div className="tools-pop-title">Model Context Protocol server</div>
          {tools.map((t) => (
            <div key={t.name} className="tool-row">
              <code>{t.name}</code>
              <p>{t.description}</p>
            </div>
          ))}
          <div className="tools-pop-foot">JSON-RPC 2.0 at <code>/mcp</code></div>
        </div>
      )}
    </div>
  );
}
