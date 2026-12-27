import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

/**
 * Keep the named tools callable without advertising them in `tools/list`.
 *
 * The SDK has no "callable but unlisted" flag (`disable()` also rejects calls),
 * so this filters the list response instead. It must run BEFORE the first
 * `registerTool()`, which is when McpServer installs its `tools/list` handler.
 * `npm run test:surface` fails if an SDK change ever bypasses the filter.
 */
export function hideFromToolList(server: McpServer, names: ReadonlySet<string>): void {
  type Handler = (...args: unknown[]) => unknown;
  const lowLevel = server.server;
  const setHandler = lowLevel.setRequestHandler.bind(lowLevel) as (schema: unknown, handler: Handler) => void;

  lowLevel.setRequestHandler = ((schema: unknown, handler: Handler) => {
    if (schema !== ListToolsRequestSchema) return setHandler(schema, handler);
    return setHandler(schema, async (...args) => {
      const result = (await handler(...args)) as { tools: { name: string }[] };
      return { ...result, tools: result.tools.filter((tool) => !names.has(tool.name)) };
    });
  }) as typeof lowLevel.setRequestHandler;
}
