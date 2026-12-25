/**
 * src/tools/geopolitical.js
 * -------------------------
 * MCP tools that proxy the Geopolitical News ML Model (geo-risk-engine,
 * FastAPI at app/main.py). All endpoints are unauthenticated.
 *
 * Endpoints:
 *   POST /analyze   — production multi-mode (AIR/SEA/ROAD) route risk analysis
 *   GET  /health    — liveness
 *   GET  /ready     — MongoDB readiness
 *   GET  /metrics   — ingestion/latency metrics
 */
import { z } from 'zod';
import { callBackend } from '../lib/http.js';

const BASE_URL = (process.env.GEO_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');

export function registerGeopoliticalTools(server) {
  // ── Route risk analysis ──────────────────────────────────────────────────
  server.registerTool(
    'geo_analyze_route',
    {
      title: 'Geopolitical route risk analysis',
      description:
        'Analyze geopolitical risk along a route using the geo-risk-engine ML model ' +
        '(POST /analyze). Returns AIR/SEA/ROAD risk scores, zones crossed, corroborated ' +
        'incident evidence and source URLs. This is the same engine RouteGuardian calls ' +
        'via GEO_RISK_ENGINE_URL.',
      inputSchema: {
        origin: z.string().min(2).max(160).describe('Origin location, e.g. "Mumbai, India"'),
        destination: z.string().min(2).max(160).describe('Destination location, e.g. "Dubai, UAE"'),
        radius_km: z.number().min(1).max(500).optional().describe('Buffer radius in km (default 50)'),
        min_confidence: z.number().min(0).max(1).optional().describe('Min classifier confidence (default 0.5)'),
        mode: z.enum(['air', 'sea', 'road']).optional().describe('Transport mode; omit for all modes'),
      },
    },
    async ({ origin, destination, radius_km, min_confidence, mode }) =>
      callBackend({
        method: 'POST',
        baseUrl: BASE_URL,
        path: '/analyze',
        body: {
          origin,
          destination,
          ...(radius_km !== undefined ? { radius_km } : {}),
          ...(min_confidence !== undefined ? { min_confidence } : {}),
          ...(mode ? { mode } : {}),
        },
        label: 'Geo-risk-engine /analyze',
      })
  );

  // ── Liveness ─────────────────────────────────────────────────────────────
  server.registerTool(
    'geo_health',
    {
      title: 'Geo-risk-engine health',
      description: 'Liveness check for the geopolitical geo-risk-engine API (GET /health).',
      inputSchema: {},
    },
    () => callBackend({ method: 'GET', baseUrl: BASE_URL, path: '/health', label: 'Geo-risk-engine /health' })
  );

  // ── Readiness ────────────────────────────────────────────────────────────
  server.registerTool(
    'geo_ready',
    {
      title: 'Geo-risk-engine readiness',
      description:
        'Readiness check for the geo-risk-engine: verifies MongoDB connectivity and ' +
        'startup index setup (GET /ready).',
      inputSchema: {},
    },
    () => callBackend({ method: 'GET', baseUrl: BASE_URL, path: '/ready', label: 'Geo-risk-engine /ready' })
  );

  // ── Metrics ──────────────────────────────────────────────────────────────
  server.registerTool(
    'geo_metrics',
    {
      title: 'Geo-risk-engine metrics',
      description:
        'Lightweight JSON metrics from the geo-risk-engine (GET /metrics): uptime, ' +
        'total analyses, average latency and last analysis timestamp.',
      inputSchema: {},
    },
    () => callBackend({ method: 'GET', baseUrl: BASE_URL, path: '/metrics', label: 'Geo-risk-engine /metrics' })
  );
}