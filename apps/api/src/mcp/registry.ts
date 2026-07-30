import type { McpToolDescriptor } from "@deepscope/shared";
import { searchWeb } from "./tools/search";
import { scrapeContent } from "./tools/scrape";

export interface ToolCallResult {
  /** Structured payload consumed by the agents. */
  data: unknown;
  /** Human/model readable summary, mirrors MCP's text content block. */
  summary: string;
}

export interface ToolDefinition extends McpToolDescriptor {
  handler: (args: Record<string, unknown>) => Promise<ToolCallResult>;
}

const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
const int = (v: unknown, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : d;
};

/**
 * The MCP tool registry. These JSON Schemas are the single source of truth:
 * the MCP `tools/list` endpoint and the Gemini function declarations are both
 * generated from them, so the contract can never drift between transports.
 */
export const TOOLS: ToolDefinition[] = [
  {
    name: "search_web",
    description:
      "Search the public web across free providers (general web, Wikipedia, DuckDuckGo, Hacker News, Stack Overflow, arXiv, Crossref). " +
      "Providers are selected by query intent and results are relevance-ranked and de-duplicated.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "The search query." },
        limit: { type: "integer", description: "Maximum results to return (1-10).", minimum: 1, maximum: 10, default: 6 },
      },
      required: ["query"],
      additionalProperties: false,
    },
    handler: async (args) => {
      const query = str(args.query).trim();
      if (!query) throw new Error("query is required");
      const limit = Math.min(10, Math.max(1, int(args.limit, 6)));
      const { hits, providersUsed, providersFailed, providerErrors, intent } = await searchWeb(query, limit);
      const families = [intent.general && "general", intent.tech && "tech", intent.academic && "academic"]
        .filter(Boolean)
        .join("+");
      return {
        data: { hits, providersUsed, providersFailed, providerErrors, intent },
        summary:
          `${hits.length} result(s) for "${query}" · routed to ${families} · ` +
          `via ${providersUsed.join(", ") || "no provider"}` +
          (providersFailed.length ? ` (no usable results: ${providersFailed.join(", ")})` : ""),
      };
    },
  },
  {
    name: "scrape_content",
    description:
      "Fetch a URL and extract its readable text. Tries a purpose-built API, then a direct fetch, then a free reader proxy for bot-guarded pages.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Absolute http(s) URL to read." },
        max_chars: { type: "integer", description: "Truncate extracted text to this length.", minimum: 500, maximum: 20000, default: 6000 },
      },
      required: ["url"],
      additionalProperties: false,
    },
    handler: async (args) => {
      const url = str(args.url).trim();
      if (!/^https?:\/\//i.test(url)) throw new Error("url must be absolute http(s)");
      const maxChars = Math.min(20000, Math.max(500, int(args.max_chars, 6000)));
      const r = await scrapeContent(url, maxChars);
      return { data: r, summary: `Extracted ${r.chars} chars from ${r.url} via ${r.strategy}` };
    },
  },
];

export const toolByName = (name: string): ToolDefinition | undefined => TOOLS.find((t) => t.name === name);

/** MCP-shaped descriptors (no handlers) for `tools/list`. */
export const toolDescriptors = (): McpToolDescriptor[] =>
  TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));

/** Gemini function-calling declarations derived from the same schemas. */
export const geminiFunctionDeclarations = () =>
  TOOLS.map(({ name, description, inputSchema }) => {
    const schema = inputSchema as { properties?: Record<string, unknown>; required?: string[] };
    return {
      name,
      description,
      parameters: { type: "object", properties: schema.properties ?? {}, required: schema.required ?? [] },
    };
  });

export async function invokeTool(name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
  const tool = toolByName(name);
  if (!tool) throw new Error(`unknown_tool: ${name}`);
  return tool.handler(args ?? {});
}
