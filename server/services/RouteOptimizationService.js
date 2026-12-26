const {coverage} = require('./geoCoverage');
const graph = require('./GraphRoutingEngine');
exports.optimize = async (routes, { origin, destination, vehicle }) => {
  const geo = require('./GeoRiskService');
  const candidates = routes.filter(r => graph.valid(r.geometry?.coordinates)).slice(0, 3);
  return graph.rank(await Promise.all(candidates.map(async r => {
    let evidence = coverage(null);
    try {
      const { outlook, assess } = require('./intelligence/assessment');
      const [response, plan] = await Promise.all([
        geo.analyzeRoute(origin, destination, vehicle, 150, 0.2, r.geometry.coordinates),
        outlook(r.geometry.coordinates, r.duration, vehicle)
      ]);
      const m = Object.values(response.modes)[0];
      evidence = coverage(m);
      if (evidence.evidenceComplete && m.geometry_method === 'supplied' && m.events.length && !m.degraded) {
        return { ...r, ...assess(plan, m.risk_score), ...evidence, evidence: m.events, cached: response.cached,
          model: m.model_version, analyzedAt: response.analyzed_at };
      }
    } catch {
      // Distance is still meaningful, but incomparable risk cannot rank routes.
    }
    return { ...r, ...evidence, exposure: null };
  })));
};
