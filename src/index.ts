import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerTools } from "./tools.js";

/**
 * mcp-pt — a Model Context Protocol server that gives AI assistants live tools
 * for Portuguese public data. Unofficial; not affiliated with the data providers.
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: "mcp-pt",
    version: "0.1.0",
  });
  registerTools(server);
  return server;
}

async function main(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Log to stderr (stdout is reserved for the JSON-RPC protocol).
  process.stderr.write("mcp-pt server running on stdio\n");
}

main().catch((err) => {
  process.stderr.write(`mcp-pt fatal error: ${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
