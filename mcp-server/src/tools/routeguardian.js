/**
 * src/tools/routeguardian.js
 * --------------------------
 * MCP tools that proxy the RouteGuardian Express API (server/index.js).
 *
 * Public endpoints (no auth):   /health, /api/ai/warmup
 * Protected endpoints (JWT):    everything else under /api/ai/*
 *   → requires RG_JWT_TOKEN (Bearer) and, for POSTs, RG_CSRF_TOKEN
 *     (sent as both X-XSRF-TOKEN header and XSRF-TOKEN cookie, matching
 *     server/middleware/csrfmiddleware.js expectations).
 */
import { z } from 'zod';
import { callBackend, fail } from '../lib/http.js';

const BASE_URL = (process.env.RG_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '');
const JWT_TOKEN = (process.env.RG_JWT_TOKEN || '').trim();
const CSRF_TOKEN = (process.env.RG_CSRF_TOKEN || '').trim();

/** Build auth headers for protected endpoints. */
function authHeaders() {
  const headers = {};
  if (JWT_TOKEN) headers.Authorization = `Bearer ${JWT_TOKEN}`;
  if (CSRF_TOKEN) {
    headers['X-XSRF-TOKEN'] = CSRF_TOKEN;
    headers.Cookie = `XSRF-TOKEN=${encodeURIComponent(CSRF_TOKEN)}`;
  }
  return headers;
}

/** Friendly error when a protected tool is called without a token. */
function requireToken() {
  if (!JWT_TOKEN) {
    return fail(
      'RouteGuardian JWT is not configured. Set RG_JWT_TOKEN in .vscode/mcp.json ' +
      '(servers → routeguardian-geo → env) with a valid access token for this project, ' +
      'then restart the MCP server. Public tools (rg_health, rg_warmup) work without it.'
    );
  }
  return null;
}

export function registerRouteGuardianTools(server) {
  // ── Public: health ────────────────────────────────────────────────────────
  server.registerTool(
    'rg_health',
    {
      title: 'RouteGuardian health',
      description:
        'Check the health of the RouteGuardian Express server (GET /health). ' +
        'Returns status, uptime, memory and active services.',
      inputSchema: {},
    },
    () => callBackend({ method: 'GET', baseUrl: BASE_URL, path: '/health', label: 'RouteGuardian /health' })
  );

  // ── Public: warmup (CSRF-exempt on the server) ───────────────────────────
  server.registerTool(
    'rg_warmup',
    {
      title: 'RouteGuardian warmup',
      description:
        'Trigger the RouteGuardian geo-risk warmup ping chain (POST /api/ai/warmup). ' +
        'Wakes up a cold/deployed geo-risk engine. No auth required.',
      inputSchema: {},
    },
    () => callBackend({ method: 'POST', baseUrl: BASE_URL, path: '/api/ai/warmup', label: 'RouteGuardian /api/ai/warmup' })
  );

  // ── Protected: route optimization ────────────────────────────────────────
  server.registerTool(
    'rg_optimize_route',
    {
      title: 'RouteGuardian optimize route',
      description:
        'Compute an optimized route between two locations using the RouteGuardian ' +
        'routing engine (POST /api/ai/route/optimize). Requires RG_JWT_TOKEN.',
      inputSchema: {
        origin: z.string().min(2).describe('Origin location, e.g. "Mumbai, India" or an airport/seaport code'),
        destination: z.string().min(2).describe('Destination location, e.g. "Dubai, UAE"'),
        vehicle: z
          .enum(['truck', 'car', 'driving', 'air', 'sea', 'ship'])
          .optional()
          .describe('Vehicle/mode for the route (server default: truck)'),
      },
    },
    async ({ origin, destination, vehicle }) => {
      const blocked = requireToken();
      if (blocked) return blocked;
      return callBackend({
        method: 'POST',
        baseUrl: BASE_URL,
        path: '/api/ai/route/optimize',
        body: { origin, destination, ...(vehicle ? { vehicle } : {}) },
        headers: authHeaders(),
        label: 'RouteGuardian /api/ai/route/optimize',
      });
    }
  );

  // ── Protected: risk analysis ─────────────────────────────────────────────
  server.registerTool(
    'rg_analyze_risk',
    {
      title: 'RouteGuardian risk analysis',
      description:
        'Start a geopolitical/weather risk analysis job for a route via RouteGuardian ' +
        '(POST /api/ai/risk/analyze). Returns a jobId plus any result available so far; ' +
        'poll rg_risk_job_status for completion. Requires RG_JWT_TOKEN.',
      inputSchema: {
        origin: z.string().min(2).describe('Origin location'),
        destination: z.string().min(2).describe('Destination location'),
        mode: z.enum(['air', 'sea', 'road']).optional().describe('Transport mode (optional; server infers if omitted)'),
      },
    },
    async ({ origin, destination, mode }) => {
      const blocked = requireToken();
      if (blocked) return blocked;
      return callBackend({
        method: 'POST',
        baseUrl: BASE_URL,
        path: '/api/ai/risk/analyze',
        body: { origin, destination, ...(mode ? { mode } : {}) },
        headers: authHeaders(),
        label: 'RouteGuardian /api/ai/risk/analyze',
      });
    }
  );

  // ── Protected: risk job status ───────────────────────────────────────────
  server.registerTool(
    'rg_risk_job_status',
    {
      title: 'RouteGuardian risk job status',
      description:
        'Poll the status/result of a risk analysis job started with rg_analyze_risk ' +
        '(GET /api/ai/risk/status/:jobId). Requires RG_JWT_TOKEN.',
      inputSchema: {
        jobId: z.string().min(1).describe('Job ID returned by rg_analyze_risk'),
      },
    },
    async ({ jobId }) => {
      const blocked = requireToken();
      if (blocked) return blocked;
      return callBackend({
        method: 'GET',
        baseUrl: BASE_URL,
        path: `/api/ai/risk/status/${encodeURIComponent(jobId)}`,
        headers: authHeaders(),
        label: `RouteGuardian /api/ai/risk/status/${jobId}`,
      });
    }
  );

  // ── Protected: live alerts ───────────────────────────────────────────────
  server.registerTool(
    'rg_get_alerts',
    {
      title: 'RouteGuardian live alerts',
      description:
        'Fetch current geopolitical threat alerts surfaced by RouteGuardian ' +
        '(GET /api/ai/alerts), aggregated from the geo-risk engine. Requires RG_JWT_TOKEN.',
      inputSchema: {},
    },
    () => {
      const blocked = requireToken();
      if (blocked) return blocked;
      return callBackend({
        method: 'GET',
        baseUrl: BASE_URL,
        path: '/api/ai/alerts',
        headers: authHeaders(),
        label: 'RouteGuardian /api/ai/alerts',
      });
    }
  );

  // ── Protected: directions ────────────────────────────────────────────────
  server.registerTool(
    'rg_get_directions',
    {
      title: 'RouteGuardian directions',
      description:
        'Get turn-by-turn style directions between two coordinate points via RouteGuardian ' +
        '(GET /api/ai/directions). Requires RG_JWT_TOKEN.',
      inputSchema: {
        startLat: z.number().describe('Start latitude'),
        startLng: z.number().describe('Start longitude'),
        endLat: z.number().describe('End latitude'),
        endLng: z.number().describe('End longitude'),
        vehicle: z.string().optional().describe('Vehicle type (server default: driving)'),
        sourceName: z.string().optional().describe('Human-readable start name'),
        destName: z.string().optional().describe('Human-readable end name'),
      },
    },
    async ({ startLat, startLng, endLat, endLng, vehicle, sourceName, destName }) => {
      const blocked = requireToken();
      if (blocked) return blocked;
      return callBackend({
        method: 'GET',
        baseUrl: BASE_URL,
        path: '/api/ai/directions',
        params: { startLat, startLng, endLat, endLng, vehicle, sourceName, destName },
        headers: authHeaders(),
        label: 'RouteGuardian /api/ai/directions',
      });
    }
  );

  // ── Protected: port / airport resolution ─────────────────────────────────
  server.registerTool(
    'rg_resolve_port',
    {
      title: 'RouteGuardian resolve seaport',
      description:
        'Resolve the nearest seaport for a coordinate or name using RouteGuardian ' +
        '(GET /api/ai/resolve-port). Requires RG_JWT_TOKEN.',
      inputSchema: {
        lat: z.number().optional().describe('Latitude (provide with lon, or use name only)'),
        lon: z.number().optional().describe('Longitude'),
        name: z.string().optional().describe('Location name to match against port datasets'),
      },
    },
    async ({ lat, lon, name }) => {
      const blocked = requireToken();
      if (blocked) return blocked;
      return callBackend({
        method: 'GET',
        baseUrl: BASE_URL,
        path: '/api/ai/resolve-port',
        params: { lat, lon, name },
        headers: authHeaders(),
        label: 'RouteGuardian /api/ai/resolve-port',
      });
    }
  );

  server.registerTool(
    'rg_resolve_airport',
    {
      title: 'RouteGuardian resolve airport',
      description:
        'Resolve the nearest airport for a coordinate or name using RouteGuardian ' +
        '(GET /api/ai/resolve-airport). Requires RG_JWT_TOKEN.',
      inputSchema: {
        lat: z.number().optional().describe('Latitude (provide with lon, or use name only)'),
        lon: z.number().optional().describe('Longitude'),
        name: z.string().optional().describe('Location name to match against airport datasets'),
      },
    },
    async ({ lat, lon, name }) => {
      const blocked = requireToken();
      if (blocked) return blocked;
      return callBackend({
        method: 'GET',
        baseUrl: BASE_URL,
        path: '/api/ai/resolve-airport',
        params: { lat, lon, name },
        headers: authHeaders(),
        label: 'RouteGuardian /api/ai/resolve-airport',
      });
    }
  );

  // ── Protected: agent chat ────────────────────────────────────────────────
  server.registerTool(
    'rg_agent_chat',
    {
      title: 'RouteGuardian AI agent chat',
      description:
        'Send a message to the RouteGuardian logistics AI agent ' +
        '(POST /api/ai/agent/chat). The agent can plan routes and reference live ' +
        'geo-risk incidents. Requires RG_JWT_TOKEN.',
      inputSchema: {
        message: z.string().min(1).describe('User message to the agent'),
        history: z
          .array(z.object({ role: z.string(), content: z.string() }))
          .optional()
          .describe('Prior conversation turns (optional)'),
      },
    },
    async ({ message, history }) => {
      const blocked = requireToken();
      if (blocked) return blocked;
      return callBackend({
        method: 'POST',
        baseUrl: BASE_URL,
        path: '/api/ai/agent/chat',
        body: { message, ...(history ? { history } : {}) },
        headers: authHeaders(),
        label: 'RouteGuardian /api/ai/agent/chat',
      });
    }
  );
}