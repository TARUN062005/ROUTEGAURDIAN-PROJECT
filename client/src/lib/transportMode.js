/**
 * lib/transportMode.js
 * --------------------
 * Shared transport-mode normalization for the whole client.
 *
 * The app mixes two vocabularies:
 *   - analysis/archive vocabulary: 'sea' | 'road' | 'air'
 *   - vehicle vocabulary:          'ship' | 'truck' | 'air'
 *
 * normalizeTransportMode() maps any known identifier to the canonical
 * engine vocabulary ('sea' | 'road' | 'air') and returns null for anything
 * unknown. Callers must NEVER default an unknown mode to air — a missing or
 * unrecognized mode has to stay visibly unknown.
 */

const SEA_MODES = ['sea', 'ship', 'maritime', 'vessel', 'boat', 'ocean', 'marine'];
const ROAD_MODES = ['road', 'truck', 'driving', 'car', 'land', 'highway'];
const AIR_MODES = ['air', 'plane', 'flight', 'aviation', 'aircraft'];

/** Canonical mode: 'sea' | 'road' | 'air' | null (unknown). */
export function normalizeTransportMode(raw) {
  const m = String(raw ?? '').trim().toLowerCase();
  if (!m) return null;
  if (SEA_MODES.includes(m)) return 'sea';
  if (ROAD_MODES.includes(m)) return 'road';
  if (AIR_MODES.includes(m)) return 'air';
  return null;
}

/** Human label for a (possibly unknown) mode. */
export function modeLabel(mode) {
  const n = normalizeTransportMode(mode);
  if (n === 'sea') return 'Maritime';
  if (n === 'road') return 'Road';
  if (n === 'air') return 'Air';
  return 'Unknown';
}

/** Route-summary label, e.g. "Sea Route" / "Saved Route · Mode Unavailable". */
export function modeSummaryLabel(mode) {
  const n = normalizeTransportMode(mode);
  if (n === 'sea') return 'Sea Route';
  if (n === 'road') return 'Road Route';
  if (n === 'air') return 'Air Route';
  return 'Saved Route · Mode Unavailable';
}

/** Canonical mode -> routing-engine vehicle vocabulary ('ship' | 'truck' | 'air' | null). */
export function modeToVehicle(mode) {
  const n = normalizeTransportMode(mode);
  if (n === 'sea') return 'ship';
  if (n === 'road') return 'truck';
  if (n === 'air') return 'air';
  return null;
}

/** Canonical mode -> freight UI vocabulary used by RouteMap/Dashboard ('ship' | 'truck' | 'air' | null). */
export function modeToFreight(mode) {
  return modeToVehicle(mode);
}