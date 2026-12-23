# RouteGuardian verification notes

Run Prisma client generation after installing dependencies in server. Risk jobs now use an optional MongoDB ObjectId owner. Older ownerless jobs are intentionally inaccessible. No database migration or backfill is included.

Configure CLIENT_URL with explicit frontend origins and set a private JWT_SECRET. The admin seed is opt-in via SEED_ADMIN_ON_START. SUPER_ADMIN_IDS is a comma-separated list of existing administrator IDs for role and permission changes. With an empty list these changes are denied. Existing sessions rotate to stored token digests. OAuth callbacks require the browser that initiated the login.

The Geo Engine must support geometry on the legacy v5 single-mode endpoint. Coordinates use GeoJSON longitude then latitude. A supplied path describes the assessed geometry only. Air paths remain estimates. Optimizer rankings use provider paths and fall back to distance when risk is incomparable. No autonomous shipment changes are performed.

Email transport, BYOK and live traffic are unavailable. Firebase push requires Firebase Admin credentials and independently enrolled device tokens. Provider acceptance does not prove delivery. Local auth, MCP configuration, uploaded profile images and runtime logs must stay private.

Use npm test and npx prisma validate in server. Use npm run lint and npm run build in client. Configure GEO_RISK_ENGINE_URL explicitly and use isolated MongoDB instances for integration tests.

## Forecast and maritime checks

Open-Meteo receives rounded route samples. Use the free service for eligible noncommercial use only and retain attribution. Review https://open-meteo.com/en/terms before deployment. A seven-day request can leave long trips partially covered. Surface forecasts do not describe flight-level conditions. The 24-hour departure comparison assumes unchanged duration and speed. The combined index takes the higher of geographic risk and the share of samples crossing screening thresholds. It is uncalibrated. Incomplete comparisons rank by distance.

IMF PortWatch supplies delayed aggregate counts. Nearby ports within 200 km and approximate chokepoint matches do not establish a vessel call, closure or delay. BarentsWatch requires server-only BARENTSWATCH_CLIENT_ID and BARENTSWATCH_CLIENT_SECRET. An explicit MMSI lookup sends that identifier to the historical service. Provider cache and limits are per process. Health describes last checks only. These screens are unsuitable for navigation.

## Credential incident

Treat historically committed JWT_SECRET as exposed. With deployment owner approval, generate at least 32 random bytes in the secret manager. Replace the signing key across all instances together, revoke existing refresh sessions, restart all verifiers, and confirm old tokens fail and fresh login succeeds. Keep values out of logs, Git and client bundles. Review historical provider keys with their owners and restrict or replace affected credentials. History cleanup requires separate coordination.
