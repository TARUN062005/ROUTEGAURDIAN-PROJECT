# RouteGuardian verification notes

Run Prisma client generation after installing dependencies in server. Risk jobs now use an optional MongoDB ObjectId owner. Older ownerless jobs are intentionally inaccessible. No database migration or backfill is included.

Configure CLIENT_URL with explicit frontend origins and set a private JWT_SECRET. The admin seed is opt-in via SEED_ADMIN_ON_START. SUPER_ADMIN_IDS is a comma-separated list of existing administrator IDs for role and permission changes. With an empty list these changes are denied. Existing sessions rotate to stored token digests. OAuth callbacks require the browser that initiated the login.

The Geo Engine must support geometry on the legacy v5 single-mode endpoint. Coordinates use GeoJSON longitude then latitude. A supplied path describes the assessed geometry only. Air paths remain estimates. Optimizer rankings use provider paths and fall back to distance when risk is incomparable. No autonomous shipment changes are performed.

Email transport and BYOK availability must be checked in the deployed environment. Firebase push requires Firebase Admin credentials and independently enrolled device tokens. Provider acceptance does not prove delivery. Local auth, MCP configuration, uploaded profile images and runtime logs must stay private.

Use npm test and npx prisma validate in server. Use npm run lint and npm run build in client. Configure GEO_RISK_ENGINE_URL explicitly and use isolated MongoDB instances for integration tests.

## Forecast and maritime checks

Open-Meteo receives rounded route samples. Use the free service for eligible noncommercial use only and retain attribution. Review https://open-meteo.com/en/terms before deployment. A seven-day request can leave long trips partially covered. Surface forecasts do not describe flight-level conditions. The 24-hour departure comparison assumes unchanged duration and speed. The combined index takes the higher of geographic risk and the share of samples crossing screening thresholds. It is uncalibrated. Incomplete comparisons rank by distance.

IMF PortWatch supplies delayed aggregate counts. Nearby ports within 200 km and approximate chokepoint matches do not establish a vessel call, closure or delay. BarentsWatch requires server-only BARENTSWATCH_CLIENT_ID and BARENTSWATCH_CLIENT_SECRET. An explicit MMSI lookup sends that identifier to the historical service. Provider cache and limits are per process. Health describes last checks only. These screens are unsuitable for navigation.

## Credential incident

Treat historically committed JWT_SECRET as exposed. With deployment owner approval, generate at least 32 random bytes in the secret manager. Replace the signing key across all instances together, revoke existing refresh sessions, restart all verifiers, and confirm old tokens fail and fresh login succeeds. Keep values out of logs, Git and client bundles. Review historical provider keys with their owners and restrict or replace affected credentials. History cleanup requires separate coordination.


## Incident feed and worker

Run the Geo Engine API and ingestion worker as separate services. The engine's Compose configuration includes a worker restart policy and a heartbeat check. Use the same MongoDB database and collection for both services. Choose either the continuous worker or the hourly GitHub workflow for each database. The hourly workflow records its own 3600-second heartbeat interval. The API can remain ready even when ingestion stops.

- Check the engine's /ready, /worker-status and /recent-incidents endpoints. A recent cycle with zero new documents can mean duplicates. The last successful write and the last completed cycle are distinct timestamps.
- The public preview displays up to three sourced reports from the last 72 hours. A failed request can use previously retrieved reports for up to 15 minutes. An empty result says nothing about safety.
- The worker health command is python -m scripts.check_worker. It exits unsuccessfully when there is no heartbeat or it is overdue. Monitor worker errors separately. A Docker health check alone does not restart a hung process.
- Keep ALLOW_SYNTHETIC_EVENTS unset in every deployed environment. The seed tool accepts only explicit development or test mode with a dedicated loopback test database.

## Routing and evidence

Set OSRM_BASE_URL to a dedicated OSRM service origin before public rollout. It must provide the route and nearest endpoints for the regions and vehicle profiles in use. Without that setting the app uses the public demonstration service. Check the configured coverage with real origin and destination pairs.

Set TOMTOM_API_KEY only on the server to enable optional nearby road speed and closure sampling. Samples can describe adjacent roads. They do not determine a route-wide delay. Without the key the app reports unavailable traffic. Vessel history requires BARENTSWATCH_CLIENT_ID and BARENTSWATCH_CLIENT_SECRET. PortWatch counts are historical activity, not closure status.

The blue route has the fastest estimated time. The risk comparison separately prioritizes avoiding reported nearby closures, then lower combined exposure, then shorter time. Weather is included only when coverage is complete for every route. A missing geographic score prevents a recommendation.

Port and airport responses include a dataset fingerprint and local file modification time. Neither is the publisher's release date. The resolvers recheck file age hourly on use. They attempt a refresh after 30 days for ports or 14 days for airports. Preserve the last valid file on download errors.

## Routy

ROUTY_PROVIDER=local uses rule-based requests and read-only lookups. Optional gemini and ollama modes can select a read-only action or evidence indices. Model text never issues a shipment mutation. With Gemini enabled, relevant questions or assessment excerpts can be sent to the provider. Set GEMINI_API_KEY or OLLAMA_MODEL on the server as appropriate. Restart after replacing a rejected credential.

Authenticated local developers can view /api/ai/agent/diagnostics. Configured credentials still need live provider checks. Traffic, vessel history and generative answers cannot be verified by checking environment variable presence alone.
