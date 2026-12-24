/**
 * lib/apiBase.js
 * --------------
 * Single source of truth for the backend base URL used by every API call.
 *
 * Development: the API is paired with the SAME hostname the app was opened
 * on (localhost:5173 → localhost:5000, 127.0.0.1:5173 → 127.0.0.1:5000).
 * Cookies are host-scoped and SameSite rules are site-based, so keeping the
 * page and the API on one host makes sessions, CSRF and CORS origins
 * consistent no matter which hostname a developer uses. The server's
 * CLIENT_URL allowlist must contain every dev origin (see server/.env).
 *
 * Production: the explicitly configured VITE_BACKEND_URL is used.
 */
const configured = (import.meta.env.VITE_BACKEND_URL || '').trim().replace(/\/+$/, '');

function resolveDevBase() {
  if (typeof window === 'undefined') return 'http://localhost:5000';
  const hostname = window.location.hostname || 'localhost';
  const port = import.meta.env.VITE_DEV_API_PORT || '5000';
  return `http://${hostname}:${port}`;
}

export const API_BASE = import.meta.env.DEV ? resolveDevBase() : configured;

export default API_BASE;