# Trust review

Baseline at 4bb178f on clean main. 35 Node tests, client lint and production build passed. Provider acceptance, OAuth and browser state require separate integration checks.

Commands run across both repositories: npm --prefix server test, npm --prefix client run lint, npm --prefix client run build, .venv/Scripts/python -m pytest -q.

## Verification on fix/trust

Each phase commit lists the exact files changed via git show --stat. The latest direct instruction authorized pushing these branches only. No deployment or non-local migration was performed.

| Phase and finding | Result and evidence |
|---|---|
| 0 baseline | Passed. Graphify generated local code graphs. Caller references were checked with ripgrep. No graph committed. |
| 1 search, HTTPS, limits, ports and logging | Fixed in source. GeoNames now uses secure.geonames.org. Vite and Express default to 5000 for the backend, Geo example to 8000. Ordinary bodies are limited to 256 KB. Authenticated search uses private cache control. |
| 1 OAuth | State and code digests in OAuthNonce use atomic consume/insert. Run node scripts/nonce-index.js from server as a separate maintenance step. Tested on an isolated local replica, including simultaneous callbacks with an already reserved code. Live OAuth unverified. |
| 1 history | detect-secrets scan_line over git log --all -p added lines under 4096 bytes produced noisy heuristic candidates. Focused key-pattern review found historical Google-key-shaped strings in client/public/firebase-messaging-sw.js, server/controller/aiAgentController.js and server/controller/aiRouteController.js. No current tracked Google-key pattern match. Validity unverified. No history rewrite. |
| 2 contract and rankings | Partial. services/policy.js defines risk-v1. Unknown stays unknown, 0 through 20 low, above 20 through 40 moderate, above 40 through 60 high and above 60 critical. Replaces Routy 35/65 and shipment 35/68 cutoffs. Complete negative traffic samples rank ahead of missing evidence or a reported closure. Then exposure when comparable, geographic score otherwise, duration and distance. The fastest estimate is labeled separately. Old unversioned records may lack severity. Coverage does not capture every marine source. Legacy optimizer and fallback comparisons retain separate criteria. |
| 3 identity and snapshot | New client intents use UUIDs. Server generates deterministic per-user document IDs to fence races. Server validates matching route, owner and completed job before snapshotting. Unassessed saves ignore supplied evidence. Routy computes evidence internally on confirmation. Older client requests without keys need updating. Backfill and compound index tested on empty isolated local replica only. Run node scripts/shipment-keys.js for count and review before --apply. Script accepts local URIs only. Never run db push to install a unique index before backfill. |
| 4 durability | Mongo reads, persisted inputs, jobKey index declared, token-fenced leases, heartbeat, expired lease recovery and three-claim cap. Local replica tests simulate worker loss with two service objects. OS process termination and a production database outage were not exercised. Legacy processing rows without inputs need separate review. |
| 5 accuracy | Manual departure converted from local to UTC. Forecast uses supplied instant. Long geometry reduced by radial distance with recorded tolerance. Traffic uses cumulative Haversine distance. Air and sea assumptions disclosed. Unverified across all Routy dates, provider horizons and data sources. See Geo TRUST.md. |
| 6 dependencies and quotas | Partial. Mongo counters and cooldowns for gateway model and intelligence clients. Not all external clients covered. Maritime adapter and network contract added. OSRM was already configurable with timeouts. npm audit reported 27 server, 18 client, 1 MCP findings including 2 critical each in server and client. No blanket upgrades applied. |
| 7 client | Cancellation and deadline, manual retry, owner-scoped history, pending save warnings, server confirmed save status and failed sign-out retry. The separate Road/stadium/Hanuman Junction parser case passed initially. Combined text lost Road within MG Road and now passes. Authenticated provider flows and cross-tab races remain unverified. |
| 8 structure | Partial extraction of shipment, policy, geometry, polling, preview and mode presentation. Large controllers and components remain. |
| 9 checks | 50 Node tests, 2 explicit replica tests, lint, build and selected JS checks passed. Not every change has a failing-first test. Scope of JS type checking is the new annotated modules, not every touched legacy controller or JSX file. |

Commands from repository root unless stated otherwise

- npm --prefix server test
- npm --prefix client run lint and npm --prefix client run build
- In server, node_modules/.bin/tsc -p tsconfig.trust.json and node --test tests/trust.mongo.js (isolated loopback replica required). Prisma client generation needed an alternate output directory because the running Windows process locked the engine DLL. Regenerate normally with the server stopped before rollout.
- npm --prefix server audit, npm --prefix client audit, npm --prefix mcp-server audit
- node mcp-server/scripts/smoke-test.js returned 0 online and 1 with a closed RG port. Before correction it returned 0 offline.
- MCP rg_health succeeded on the running service. Geo health and readiness succeeded after starting local Geo with isolated data. geo_analyze_route returned INSUFFICIENT_DATA. No authenticated rg_analyze_risk or rg_risk_job_status on the configured non-local application database.
- Playwright isolated API fixtures for Vijayawada to Hanuman Junction exercised search, directions, status polling, server-confirmed save, failed logout and cancellation. After clearing a route the poll count stayed at one. Narrow Routy opened without document overflow. No claim of live end-to-end provider success.
