# RouteGuardian ⇄ Geopolitical MCP Server

A standalone **Model Context Protocol (MCP)** server (stdio transport, Node.js +
`@modelcontextprotocol/sdk`) that connects the two local projects as MCP tools:

| Backend | Project | Default URL |
|---|---|---|
| `rg_*` tools | RouteGuardian Express API (`server/`) | `http://localhost:5000` |
| `geo_*` tools | Geopolitical News ML Model — geo-risk-engine (`geo-risk-engine/`) | `http://localhost:8000` |

## Tools

**RouteGuardian** (public): `rg_health`, `rg_warmup`
**RouteGuardian** (require `RG_JWT_TOKEN`): `rg_optimize_route`, `rg_analyze_risk`,
`rg_risk_job_status`, `rg_get_alerts`, `rg_get_directions`, `rg_resolve_port`,
`rg_resolve_airport`, `rg_agent_chat`

**Geopolitical engine** (no auth): `geo_analyze_route` (POST `/analyze`),
`geo_health`, `geo_ready`, `geo_metrics`

## Environment variables

| Var | Default | Purpose |
|---|---|---|
| `RG_BASE_URL` | `http://localhost:5000` | RouteGuardian Express server |
| `GEO_BASE_URL` | `http://localhost:8000` | geo-risk-engine FastAPI |
| `RG_JWT_TOKEN` | *(empty)* | Access token for protected `/api/ai/*` tools (Bearer header) |
| `RG_CSRF_TOKEN` | *(empty)* | XSRF token required by the server's CSRF middleware for POSTs (sent as `X-XSRF-TOKEN` header + `XSRF-TOKEN` cookie). `/api/ai/warmup` is CSRF-exempt. |
| `HTTP_TIMEOUT_MS` | `45000` | Per-request timeout |

Empty values are treated as "not set" — protected tools return a friendly
configuration message instead of failing cryptically.

## VS Code integration

Register the server in `.vscode/mcp.json`:

```json
{
  "servers": {
    "routeguardian-geo": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/mcp-server/index.js"],
      "env": {
        "RG_BASE_URL": "http://localhost:5000",
        "GEO_BASE_URL": "http://localhost:8000",
        "RG_JWT_TOKEN": "",
        "RG_CSRF_TOKEN": ""
      }
    }
  }
}
```

To enable the protected RouteGuardian tools, paste a valid access token into
`RG_JWT_TOKEN` (and the matching `XSRF-TOKEN` cookie value into
`RG_CSRF_TOKEN`), then restart the MCP server from VS Code
(**Chat: Manage MCP Servers → routeguardian-geo → Start**).

> To point at the deployed engines instead of local ones, set e.g.
> `RG_BASE_URL=https://<your-routeguardian-app>` and
> `GEO_BASE_URL=https://geo-risk-engine-ml-model.onrender.com`.

## Run / verify

```powershell
cd mcp-server
npm install
npm run smoke   # MCP handshake + tools/list + best-effort health probes
npm start       # run the server on stdio (normally launched by VS Code)
```

## Notes & limitations

- The MCP server never modifies either project; it only proxies HTTP calls.
- `rg_analyze_risk` is asynchronous on the server side (job-based): call
  `rg_risk_job_status` with the returned `jobId` to poll for the full result.
- All backend failures (offline service, timeouts, HTTP errors) are returned as
  friendly MCP tool errors — the MCP server itself stays alive.