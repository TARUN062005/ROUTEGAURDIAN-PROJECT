/**
 * src/lib/http.js
 * ---------------
 * Shared HTTP helper for all MCP tools. Uses Node 22 built-in fetch —
 * no extra dependencies. Never throws: every failure is converted into
 * an MCP tool error result so the server stays alive.
 */

const DEFAULT_TIMEOUT_MS = Number(process.env.HTTP_TIMEOUT_MS || 45000);

/** Standard MCP success result with pretty-printed JSON text content. */
export function ok(data) {
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  return { content: [{ type: 'text', text }] };
}

/** Standard MCP error result (isError: true) with a friendly message. */
export function fail(message, extra) {
  const text = typeof message === 'string' ? message : JSON.stringify(message, null, 2);
  const full = extra !== undefined
    ? `${text}\n\nBackend response:\n${typeof extra === 'string' ? extra : JSON.stringify(extra, null, 2)}`
    : text;
  return { content: [{ type: 'text', text: full }], isError: true };
}

/** Low-level fetch wrapper. Returns { status, ok, data } or throws. */
export async function httpJson(method, baseUrl, path, options = {}) {
  const { body, headers = {}, params, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  // Join relative to the base URL so prefixes like http://host/geo are preserved.
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = new URL(path.replace(/^\//, ''), base);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, ok: res.ok, data };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * High-level helper used by every tool handler.
 * Calls the backend and converts the outcome into an MCP tool result.
 */
export async function callBackend({ method, baseUrl, path, body, params, headers, label }) {
  const name = label || `${method} ${path}`;
  try {
    const res = await httpJson(method, baseUrl, path, { body, params, headers });
    if (!res.ok) {
      return fail(`${name} → backend responded with HTTP ${res.status}`, res.data);
    }
    return ok(res.data);
  } catch (err) {
    const reason = err.name === 'AbortError'
      ? `request timed out after ${DEFAULT_TIMEOUT_MS} ms`
      : err.message;
    const hint = /fetch failed|ECONNREFUSED|ENOTFOUND|ERR_INVALID_URL/i.test(reason)
      ? ` Is the service running at ${baseUrl}?`
      : '';
    return fail(`${name} → could not complete request: ${reason}.${hint}`);
  }
}