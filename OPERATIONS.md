# RouteGuardian verification notes

Run Prisma client generation after installing dependencies in server. Risk jobs now use an optional MongoDB ObjectId owner. Older ownerless jobs are intentionally inaccessible. No database migration or backfill is included.

Configure CLIENT_URL with explicit frontend origins and set a private JWT_SECRET. The admin seed is opt-in via SEED_ADMIN_ON_START. SUPER_ADMIN_IDS is a comma-separated list of existing administrator IDs for role and permission changes. With an empty list these changes are denied. Existing sessions rotate to stored token digests. OAuth callbacks require the browser that initiated the login.

The Geo Engine must support geometry on the legacy v5 single-mode endpoint. Coordinates use GeoJSON longitude then latitude. A supplied path describes the assessed geometry only. Air paths remain estimates. Optimizer rankings use provider paths and fall back to distance when risk is incomparable. No autonomous shipment changes are performed.

Email transport, BYOK and live traffic are unavailable. Firebase push requires Firebase Admin credentials and independently enrolled device tokens. Provider acceptance does not prove delivery. Local auth, MCP configuration, uploaded profile images and runtime logs must stay private.

Use npm test and npx prisma validate in server. Use npm run lint and npm run build in client. Configure GEO_RISK_ENGINE_URL explicitly and use isolated MongoDB instances for integration tests.
