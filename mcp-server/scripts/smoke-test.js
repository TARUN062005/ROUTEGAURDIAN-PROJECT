/**
 * scripts/smoke-test.js
 * ---------------------
 * Launches the MCP server over stdio (as an MCP client would), performs the
 * MCP handshake, lists all registered tools, and optionally probes the public
 * tools (rg_health / geo_health) against locally running backends.
 *
 * Run:  npm run smoke
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const transport = new StdioClientTransport({
  command: process.execPath, // this Node binary — avoids PATH issues on Windows
  args: [path.join(root, 'index.js')],
  cwd: root,
  // Only forward endpoint overrides to the public health probes.
  env: Object.fromEntries(['RG_BASE_URL','GEO_BASE_URL']
    .filter(key => process.env[key]).map(key => [key, process.env[key]])),
});

const client = new Client({ name: 'routeguardian-mcp-smoke', version: '1.0.0' });

try {
  await client.connect(transport);
  console.log('✅ MCP handshake complete (initialize → tools/list)');

  const { tools } = await client.listTools();
  console.log(`✅ ${tools.length} tools registered:\n`);
  for (const t of tools) {
    console.log(`  • ${t.name.padEnd(22)} ${t.title || ''}`);
  }

  let failed = false;
  for (const name of ['rg_health','geo_health']) {
    try {
      const response = await client.callTool({name,arguments:{}});
      if (response.isError || !response.content?.length) throw Error('Probe failed');
      console.log(name+' OK');
    } catch {
      failed=true;
      console.error(name+' failed');
    }
  }
  process.exitCode=failed?1:0;
} catch (err) {
  console.error('❌ Smoke test failed:', err);
  process.exitCode = 1;
} finally {
  await client.close().catch(() => {});
}