export type IconName =
  | "diamond" | "plan" | "search" | "analyze" | "write"
  | "check" | "star" | "alert" | "arrow";

const PATHS: Record<IconName, JSX.Element> = {
  diamond: <path d="M8 1.6 14.4 8 8 14.4 1.6 8z" />,
  plan: (
    <>
      <path d="M3 4h10M3 8h7M3 12h4" strokeLinecap="round" />
    </>
  ),
  search: (
    <>
      <circle cx="7.2" cy="7.2" r="4.4" />
      <path d="M10.6 10.6 13.6 13.6" strokeLinecap="round" />
    </>
  ),
  analyze: (
    <>
      <path d="M2.6 13.4V9.2M6.4 13.4V5.6M10.2 13.4V7.4M14 13.4V3.2" strokeLinecap="round" />
    </>
  ),
  write: (
    <>
      <path d="M11.4 2.6l2 2L6 12l-2.8.8L4 10z" />
      <path d="M2.6 14.2h10.8" strokeLinecap="round" />
    </>
  ),
  check: <path d="M3.2 8.6l3.2 3.2 6.4-7" strokeLinecap="round" strokeLinejoin="round" />,
  star: <path d="M8 1.8l1.9 4 4.3.6-3.1 3 .75 4.3L8 11.6l-3.85 2.1.75-4.3-3.1-3 4.3-.6z" />,
  alert: (
    <>
      <path d="M8 2.4 14.6 13.6H1.4z" />
      <path d="M8 6.4v3.2M8 11.6v.9" strokeLinecap="round" />
    </>
  ),
  arrow: <path d="M3 8h9.2M8.8 4.6 12.4 8l-3.6 3.4" strokeLinecap="round" strokeLinejoin="round" />,
};

const FILLED: IconName[] = ["diamond", "star"];

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  const filled = FILLED.includes(name);
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={filled ? 0 : 1.6}
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

export const AGENT_ICON: Record<string, IconName> = {
  orchestrator: "diamond",
  planner: "plan",
  researcher: "search",
  analyst: "analyze",
  synthesizer: "write",
};
