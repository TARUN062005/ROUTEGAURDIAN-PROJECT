const axios = require('axios');
const { fastest } = require('./routeOptions');

const validPoint = ([lon, lat]) => Number.isFinite(lon) && Math.abs(lon) <= 180 &&
  Number.isFinite(lat) && Math.abs(lat) <= 90;

async function tomtom(points, vehicle, primaryOnly) {
  const locations = points.map(([lon, lat]) => lat + ',' + lon).join(':');
  const { data } = await axios.get('https://api.tomtom.com/routing/1/calculateRoute/' + locations + '/json', {
    params: {
      key: process.env.TOMTOM_API_KEY, travelMode: vehicle === 'truck' ? 'truck' : 'car',
      traffic: false, maxAlternatives: primaryOnly ? 0 : 2,
      instructionsType: primaryOnly ? undefined : 'text'
    },
    timeout: 8000
  });
  return data.routes.map(({ summary, legs, guidance }) => {
    const instructions = guidance?.instructions || [];
    return {
      geometryMethod: 'tomtom',
      geometry: { type: 'LineString', coordinates: legs.flatMap(leg =>
        leg.points.map(p => [p.longitude, p.latitude])) },
      distance: summary.lengthInMeters, duration: summary.travelTimeInSeconds,
      summary: [...new Set(instructions.map(i => i.street).filter(Boolean))].slice(0, 3).join(', '),
      steps: instructions.map((i, index) => ({
        instruction: i.message || i.street,
        distance: (instructions[index + 1]?.routeOffsetInMeters ?? summary.lengthInMeters) - i.routeOffsetInMeters
      }))
    };
  });
}

async function osrm(points, vehicle, primaryOnly) {
  const base = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(/\/+$/, '');
  const profile = { bike: 'cycling', foot: 'walking' }[vehicle] || 'driving';
  const scale = { bike: 3, foot: 8, bus: 1.5, truck: 1.3 }[vehicle] || 1;
  const { data } = await axios.get(base + '/route/v1/' + profile + '/' + points.join(';'), {
    params: { geometries: 'geojson', alternatives: primaryOnly ? false : 3, steps: !primaryOnly, overview: 'full' },
    timeout: 6500
  });
  if (['NoRoute', 'NoSegment'].includes(data.code)) return [];
  return data.routes.map(route => ({
    geometryMethod: 'osrm', geometry: route.geometry, distance: route.distance,
    duration: route.duration * scale, summary: route.legs?.[0]?.summary,
    steps: (route.legs || []).flatMap(leg => leg.steps || []).map(s => ({
      instruction: s.maneuver?.instruction || s.name, distance: s.distance
    }))
  }));
}

async function roadRoutes(points, vehicle, primaryOnly) {
  if (!points.every(validPoint)) throw { status: 422, error: 'Invalid road coordinates' };
  const providers = [osrm];
  if (process.env.TOMTOM_API_KEY && ['truck', 'car', 'driving'].includes(vehicle)) providers.unshift(tomtom);
  let noRoute = false;
  for (const provider of providers) {
    try {
      const routes = await provider(points, vehicle, primaryOnly);
      if (!routes.length) noRoute = true;
      const choices = fastest(routes.filter(route => route.geometry?.coordinates?.every(validPoint))
        .map(route => ({ ...route, vehicle, intelligence: {} })));
      if (choices.length) return choices;
    } catch (err) {
      // Never log HTTP client errors containing API keys or addresses.
      const reason = err.response?.data?.detailedError?.code || err.response?.data?.code;
      if (['NoRoute', 'NoSegment', 'NO_ROUTE_FOUND'].includes(reason)) noRoute = true;
    }
    // A rejected truck route must not be replaced with passenger-car directions.
    if (noRoute) throw { status: 404, error: 'No connecting road route found' };
  }
  throw { status: 503, error: 'Road routing temporarily unavailable' };
}

module.exports = { roadRoutes };
