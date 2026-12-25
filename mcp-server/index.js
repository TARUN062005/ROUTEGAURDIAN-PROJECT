/**
 * index.js
 * --------
 * RouteGuardian ⇄ Geopolitical MCP Server
 *
 * Standalone Model Context Protocol (stdio) server that exposes the two
 * local services as MCP tools:
 *
 *   1. RouteGuardian Express API        (default: http://localhost:5000)
 *   2. Geopolitical geo-risk-engine     (default: http://localhost:8000)
 *
 * Environment variables (set them in .vscode/mcp.json → servers → env):
 *   RG_BASE_URL     RouteGuardian base URL            (default http://localhost:5000)
 *   RG_JWT_TOKEN    Access token for protected tools  (optional — required by 🔒 tools)
 *   RG_CSRF_TOKEN   XSRF token for POST tools         (optional — must match the
 *                   server's XSRF-TOKEN cookie; /api/ai/warmup is CSRF-exempt)
 *   GEO_BASE_URL    geo-risk-engine base URL          (default http://localhost:8000)
 *   HTTP_TIMEOUT_MS Per-request timeout in ms         (default 45000)
 *
 * IMPORTANT: stdio transport — stdout is reserved for JSON-RPC.
 * All diagnostics go to stderr via console.error.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerRouteGuardianTools } from './src/tools/routeguardian.js';
import { registerGeopoliticalTools } from './src/tools/geopolitical.js';

const server = new McpServer({
  name: 'routeguardian-geo',
  version: '1.0.0',
});

registerRouteGuardianTools(server);
registerGeopoliticalTools(server);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error('[mcp] RouteGuardian ⇄ Geo MCP server running on stdio');