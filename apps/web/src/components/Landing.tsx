const EXAMPLES = [
  "How are multi-agent LLM systems used in production in 2026?",
  "What is the Model Context Protocol and why does it matter?",
  "Compare vector databases for retrieval-augmented generation",
  "What are the security risks of autonomous AI agents?",
];

import { Icon, type IconName } from "./Icon";

const AGENTS: { icon: IconName; name: string; text: string }[] = [
  { icon: "plan", name: "Planner", text: "Decomposes your topic into focused, non-overlapping research threads." },
  { icon: "search", name: "Researcher", text: "Calls MCP tools to search six providers and read the best sources." },
  { icon: "analyze", name: "Analyst", text: "Extracts decision-relevant findings from raw source text per thread." },
  { icon: "write", name: "Synthesizer", text: "Writes a cited, structured Markdown report grounded in the evidence." },
];

export function Landing({ onPick }: { onPick: (q: string) => void }) {
  return (
    <div className="landing">
      <div className="hero">
        <h1>
          Deep research, <span className="grad">orchestrated by agents</span>
        </h1>
        <p>
          DeepScope decomposes a question, searches and reads the open web through Model Context Protocol
          tools, then synthesises a cited report. Four specialised agents, full execution transparency,
          running entirely on free-tier edge infrastructure.
        </p>
      </div>

      <div className="agent-grid">
        {AGENTS.map((a) => (
          <div key={a.name} className="agent-card">
            <span className="agent-ico"><Icon name={a.icon} size={20} /></span>
            <h3>{a.name}</h3>
            <p>{a.text}</p>
          </div>
        ))}
      </div>

      <div className="examples">
        <div className="examples-title">Try an example</div>
        <div className="example-list">
          {EXAMPLES.map((e) => (
            <button key={e} className="example" onClick={() => onPick(e)}>{e}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
