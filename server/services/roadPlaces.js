const axios = require('axios');
const { shared } = require('./routy/gateway');

const validPoint = ([lon, lat]) => Number.isFinite(lon) && Math.abs(lon) <= 180 &&
  Number.isFinite(lat) && Math.abs(lat) <= 90;

async function searchAddresses(query, limit) {
  const key = process.env.TOMTOM_API_KEY;
  if (!key) return [];
  try {
    const { data } = await axios.get(
      'https://api.tomtom.com/search/2/search/' + encodeURIComponent(query) + '.json',
      { params: { key, limit }, timeout: 3000 }
    );
    return data.results.map(({ position, address, poi, type }) => ({
      lat: position?.lat, lon: position?.lon, type,
      display_name: [poi?.name, address?.freeformAddress, address?.country].filter(Boolean).join(', ')
    })).filter(p => p.display_name && validPoint([p.lon, p.lat]));
  } catch {
    return [];
  }
}

const queryPhoton = async (q, limit) => {
  try {
    const response = await axios.get('https://photon.komoot.io/api/', {
      params: { q, limit },
      timeout: 3400
    });
    if (response.data && Array.isArray(response.data.features)) {
      return response.data.features.filter(f => f.geometry?.coordinates?.length === 2 && f.geometry.coordinates.every(Number.isFinite)).map(f => {
        const props = f.properties || {};
        const coords = f.geometry.coordinates;

        const parts = [
          props.name,
          [props.housenumber, props.street].filter(Boolean).join(' '),
          props.city,
          props.district,
          props.county,
          props.state,
          props.postcode,
          props.country
        ].filter(Boolean);
        const displayName = parts.join(', ');

        return {
          name: props.name,
          place_id: props.osm_id || require('node:crypto').createHash('sha256').update(JSON.stringify([props.name,coords])).digest('hex').slice(0,20),
          osm_type: props.osm_type === 'N' ? 'node' : props.osm_type === 'W' ? 'way' : 'relation',
          osm_id: props.osm_id,
          lat: String(coords[1]),
          lon: String(coords[0]),
          display_name: displayName,
          class: props.osm_key,
          type: props.osm_value || props.type || 'administrative',
          importance: props.importance || 0.5,
          address: {
            city: props.city || (props.osm_value === 'city' ? props.name : undefined),
            state: props.state,
            state_district: props.district,
            country: props.country,
            country_code: props.countrycode?.toLowerCase(),
            postcode: props.postcode
          }
        };
      });
    }
    return [];
  } catch {
    return [];
  }
};

// Reserve the public Nominatim endpoint for submitted searches, never keystrokes.
let nextLookup = 0;
async function submittedPlaces(q, limit) {
  const now = Date.now();
  const wait = Math.max(0, nextLookup - now);
  if (wait > 1100) return [];
  nextLookup = now + wait + 1050;
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  try {
    const { data } = await axios.get('https://nominatim.openstreetmap.org/search', {
      params: { q, limit, format: 'json', addressdetails: 1, 'accept-language': 'en' },
      headers: { 'User-Agent': 'RouteGuardian/1.1' }, timeout: 3500
    });
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function findRoadPlaces(input, limit = 6, autocomplete = false) {
  const q = typeof input === 'string' ? input.trim().replace(/\s+/g, ' ') : '';
  if (q.length < 2 || q.length > 300 || !/[\p{L}\p{N}]/u.test(q)) return [];
  const key = q.toLowerCase();
  return shared('road-places', [key, limit, autocomplete], 300000, async () => {
    const count = Math.max(5, limit);
    const providers = await Promise.all([
      autocomplete ? [] : submittedPlaces(q, count),
      queryPhoton(q, count), searchAddresses(q, count)
    ]);
    const seen = new Set();
    const results = [];
    for (const place of providers.flat()) {
      const label = typeof place?.display_name === 'string' && place.display_name.trim();
      if (!label || label.length > 300 || !String(place.lat ?? '').trim() || !String(place.lon ?? '').trim()) continue;
      const lat = Number(place.lat), lon = Number(place.lon);
      const id = lat.toFixed(5) + ',' + lon.toFixed(5);
      if (!validPoint([lon, lat]) || seen.has(id)) continue;
      seen.add(id);
      results.push({ lat, lon, display_name: label, type: place.type, address: place.address });
    }
    // Preserve provider order for ties, especially same-name towns in different districts.
    const rank = p => {
      const label = p.display_name.toLowerCase();
      if (label === key || label.startsWith(key + ',')) return 0;
      return label.startsWith(key) ? 1 : 2;
    };
    return results.sort((a, b) => rank(a) - rank(b)).slice(0, limit);
  });
}

module.exports = { findRoadPlaces, queryPhoton, searchAddresses };
