exports.valid = points => Array.isArray(points) && points.length >= 2 && points.length <= 5000 &&
  points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
    Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90);

// Each complete provider route is a parallel edge. Splitting or splicing
// polylines would lose turn restrictions and mode-specific constraints.
exports.rank = routes => {
  const candidates = routes.filter(r => exports.valid(r.geometry?.coordinates) &&
    Number.isFinite(r.distance) && r.distance > 0);
  const comparable = candidates.length > 0 && candidates.every(r =>
    Number.isFinite(r.exposure) && r.exposure >= 0 && r.exposure <= 1);
  const ranked = candidates.map(r => ({ ...r,
    cost: r.distance * (comparable ? 1 + r.exposure : 1)
  })).sort((a, b) => a.cost - b.cost);
  return { bestRoute: ranked[0] ?? null, alternatives: ranked.slice(1),
    basis: comparable ? 'distance-times-one-plus-risk' : 'distance-only', degraded: !comparable };
};
