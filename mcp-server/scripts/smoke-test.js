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

  // Best-effort live probes — failures are reported but do not fail the test.
  for (const name of ['rg_health', 'geo_health']) {
    try {
      const res = await client.callTool({ name, arguments: {} });
      const text = (res.content || []).map((c) => c.text).join('\n');
      console.log(`\n📡 ${name} → ${res.isError ? 'backend unreachable (expected if offline)' : 'OK'}`);
      console.log(`   ${text.split('\n').slice(0, 3).join(' | ').slice(0, 200)}`);
    } catch (err) {
      console.log(`\n📡 ${name} → probe error: ${err.message}`);
    }
  }

  console.log('\n✅ Smoke test passed.');
  process.exitCode = 0;
} catch (err) {
  console.error('❌ Smoke test failed:', err);
  process.exitCode = 1;
} finally {
  await client.close().catch(() => {});
}