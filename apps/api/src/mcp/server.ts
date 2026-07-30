import { invokeTool, toolDescriptors } from "./registry";

/**
 * Minimal Model Context Protocol server over JSON-RPC 2.0 (HTTP transport).
 * Implements the handshake and tool surface so any MCP client can drive the
 * same tools the internal agents use.
 */

const PROTOCOL_VERSION = "2024-11-05";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const ok = (id: JsonRpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: JsonRpcRequest["id"], code: number, message: string, data?: unknown) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message, ...(data === undefined ? {} : { data }) },
});

export async function handleMcp(payload: unknown): Promise<{ body: unknown; notification: boolean }> {
  const req = (payload ?? {}) as JsonRpcRequest;
  const { id, method, params } = req;
  const isNotification = id === undefined || id === null;

  switch (method) {
    case "initialize":
      return {
        body: ok(id, {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "deepscope-mcp", version: "1.0.0", vendor: "VBUILD(TM)" },
        }),
        notification: false,
      };

    case "notifications/initialized":
    case "initialized":
      return { body: null, notification: true };

    case "ping":
      return { body: ok(id, {}), notification: false };

    case "tools/list":
      return { body: ok(id, { tools: toolDescriptors() }), notification: false };

    case "tools/call": {
      const name = String((params as { name?: unknown })?.name ?? "");
      const args = ((params as { arguments?: Record<string, unknown> })?.arguments ?? {}) as Record<string, unknown>;
      if (!name) return { body: fail(id, -32602, "Missing tool name"), notification: false };
      try {
        const result = await invokeTool(name, args);
        // MCP content blocks: a text summary plus the structured payload.
        return {
          body: ok(id, {
            content: [
              { type: "text", text: result.summary },
              { type: "text", text: JSON.stringify(result.data) },
            ],
            isError: false,
          }),
          notification: false,
        };
      } catch (e) {
        return {
          body: ok(id, { content: [{ type: "text", text: `Tool error: ${(e as Error).message}` }], isError: true }),
          notification: false,
        };
      }
    }

    default:
      if (isNotification) return { body: null, notification: true };
      return { body: fail(id, -32601, `Method not found: ${method ?? "(none)"}`), notification: false };
  }
}
