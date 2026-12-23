const levels = { CRITICAL: 1, CAUTION: 0.5, NORMAL: 0, STABLE: 0, CLEAR: 0 };
exports.analyze = (reports = [], now = Date.now()) => {
  const fresh = reports.filter(r => {
    const age = now - Date.parse(r.observedAt);
    return age >= 0 && age <= 2 * 3600000 && Object.hasOwn(levels, r.severity);
  });
  return {
    status: fresh.length ? 'CURRENT_MODEL' : 'UNAVAILABLE',
    score: fresh.length ? Math.max(...fresh.map(r => levels[r.severity])) : null,
    samples: fresh.length, missingOrStale: reports.length - fresh.length
  };
};
