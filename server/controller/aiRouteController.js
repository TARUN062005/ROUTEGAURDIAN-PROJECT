const osrmBase = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(/\/+$/, '');

const axios = require('axios');
const NodeCache = require('node-cache');
const routeCache = new NodeCache({ stdTTL: 300 }); // 5 minute caching layer
const ogImageCache = new NodeCache({ stdTTL: 86400 }); // 24 hour caching layer for scraped images

const SeaRouteProvider = require('../services/SeaRouteProvider');
const AirRouteProvider = require('../services/AirRouteProvider');
const PortResolver = require('../services/PortResolver');
const AirportResolver = require('../services/AirportResolver');

const fs = require('fs');
const path = require('path');
const cacheFilePath = path.join(process.env.RG_CACHE_DIR || path.join(require('node:os').homedir(),'.cache','routeguardian'), 'og_image_cache.json');

let persistentCache = {};
try {
  const dirPath = path.dirname(cacheFilePath);
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
  if (fs.existsSync(cacheFilePath)) {
    persistentCache = JSON.parse(fs.readFileSync(cacheFilePath, 'utf8'));
  }
} catch (err) {
  console.warn('[OG-CACHE] Failed to load persistent cache:', err.message);
}

// Populate the NodeCache memory layer at startup
for (const [url, entry] of Object.entries(persistentCache)) {
  if (entry && entry.imageUrl) {
    ogImageCache.set(url, entry.imageUrl);
  }
}

// Background scraping function
let flushing = false;
let dirty = false;
async function scheduleCacheFlush() {
  dirty = true;
  if (flushing) return;
  flushing = true;
  try {
    while (dirty) {
      dirty = false;
      await fs.promises.writeFile(cacheFilePath, JSON.stringify(persistentCache), 'utf8');
    }
  } catch {
    console.warn('Article metadata persistence unavailable');
  } finally {
    flushing = false;
  }
}

const pendingImages = new Set();
const imageQueue = [];
let workers = 0;
function enqueueImage(url) {
  if (pendingImages.has(url) || pendingImages.size >= 100) return;
  pendingImages.add(url);
  imageQueue.push(url);
  const drain = async () => {
    workers++;
    try {
      while (imageQueue.length) {
        const next = imageQueue.shift();
        try { await scrapeAndCache(next); } finally { pendingImages.delete(next); }
      }
    } finally { workers--; }
  };
  if (workers < 4) void drain();
}

async function scrapeAndCache(url) {
  try {
    const response = await require("../utils/publicArticle")(url, {
      timeout: 10000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
      }
    });
    const html = response.data;
    if (typeof html === 'string') {
      const ogRegex = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i;
      const ogRegexAlt = /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i;
      const twitterRegex = /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i;
      const twitterRegexAlt = /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i;
      
      const match = html.match(ogRegex) || html.match(ogRegexAlt) || html.match(twitterRegex) || html.match(twitterRegexAlt);
      if (match && match[1]) {
        let imageUrl = match[1].trim();
        imageUrl = imageUrl.replace(/&amp;/g, '&');
        
        ogImageCache.set(url, imageUrl);
        persistentCache[url] = { imageUrl, timestamp: Date.now() };
        
        scheduleCacheFlush();
        return imageUrl;
      }
    }
  } catch (err) {
    persistentCache[url] = { imageUrl: null, timestamp: Date.now() };
    try {
      scheduleCacheFlush();
    } catch (_) {}
  }
  return null;
}

// Server-side OpenGraph Image Extractor: non-blocking cache lookup and background refresh
function extractOgImage(url) {
  if (!url) return null;

  const entry = persistentCache[url];
  
  if (entry) {
    const isExpired = !entry.timestamp || (Date.now() - entry.timestamp > 86400000);
    if (isExpired) {
      enqueueImage(url);
    }
    return entry.imageUrl;
  }

  enqueueImage(url);
  return null;
}

const ALLOWED_THREATS = [
  'conflict',
  'sanctions',
  'maritime',
  'shipping',
  'piracy',
  'weather',
  'airspace_restriction',
  'port_closure',
  'border_disruption', 'infrastructure', 'instability', 'airspace', 'terrorism', 'disaster', 'sanction', 'protest'
];

const isThreat = (event) => {
  if (!event || !event.label) return false;
  const label = event.label.toLowerCase().trim();
  return ALLOWED_THREATS.includes(label);
};

const cleanEvent = (e) => {
  if (!e) return e;
  
  let headline = e.headline || e.title || '';
  let image_url = e.image || e.image_url || e.thumbnail || e.media || e.cover_image || e.urlToImage || e.og_image || e.social_image || e.link_image || e.preview_image || e.featured_image || null;
  
  // 1. Extract image_url if null/empty from HTML-escaped img tags or raw img tags in headline
  if (!image_url) {
    const escapedImgRegex = /&lt;img[^&]+src=&quot;([^&"]+)&quot;[^&]*&gt;/i;
    let match = headline.match(escapedImgRegex);
    if (match && match[1]) {
      image_url = match[1];
    } else {
      const rawImgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/i;
      match = headline.match(rawImgRegex);
      if (match && match[1]) {
        image_url = match[1];
      }
    }
  }
  
  // 2. Clean up headline (strip HTML and escaped tags, decode common HTML entities)
  headline = headline.replace(/&lt;[^&]+&gt;/gi, '');
  headline = headline.replace(/<[^>]+>/g, '');
  headline = headline
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#34;/g, '"')
    .replace(/&#x27;/g, "'");
  
  headline = headline.replace(/\s+/g, ' ').trim();
  
  if (headline.endsWith(' .')) {
    headline = headline.slice(0, -2);
  }
  
  return {
    ...e,
    headline,
    title: headline,
    image_url
  };
};

function isValidLocation(q) {
  if (!q) return false;
  const words = q.toLowerCase().replace(/[\(\)\[\]\+\*,-\.\/]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return false;
  
  const INVALID_LOCATION_KEYWORDS = new Set([
    'sea', 'ship', 'road', 'air', 'flight', 'airplane', 'maritime',
    'transport', 'cargo', 'rail', 'train', 'ground', 'land', 'truck',
    'express', 'standard', 'economy', 'port', 'airport', 'way', 'route'
  ]);
  
  const allInvalid = words.every(word => INVALID_LOCATION_KEYWORDS.has(word));
  if (allInvalid) return false;

  if (words.length === 1 && INVALID_LOCATION_KEYWORDS.has(words[0])) return false;

  return true;
}

// HELPER: Strict Latin Script Enforcer (Protocol v17)
function sanitizeEn(text, fallback = "Sector") {
  if (!text) return fallback;
  // Strip all non-latin characters and extra punctuation
  const latinOnly = text.replace(/[^\x00-\x7F]/g, "").replace(/[\(\)\[\]\+\*]/g, "").replace(/,/g, "").trim();
  // If we have a decent latin string, use it. Otherwise, use fallback.
  return latinOnly.length >= 2 ? latinOnly : fallback;
}

function sanitizeEnKeepCommas(text, fallback = "Sector") {
  if (!text) return fallback;
  // Strip all non-latin characters and extra punctuation (preserving commas)
  const latinOnly = text.replace(/[^\x00-\x7F]/g, "").replace(/[\(\)\[\]\+\*]/g, "").trim();
  return latinOnly.length >= 2 ? latinOnly : fallback;
}

// Fallback Chain Helper: Photon Geocoder (No Auth required)
const queryPhoton = async (q, limit) => {
  try {
    const response = await axios.get('https://photon.komoot.io/api/', {
      params: { q, limit },
      timeout: 5000
    });
    if (response.data && Array.isArray(response.data.features)) {
      return response.data.features.filter(f => f.geometry?.coordinates?.length === 2 && f.geometry.coordinates.every(Number.isFinite)).map(f => {
        const props = f.properties || {};
        const coords = f.geometry.coordinates;

        const parts = [
          props.name,
          props.city,
          props.district,
          props.state,
          props.country
        ].filter(Boolean);
        const displayName = parts.join(', ');

        return {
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
  } catch (err) {
    console.warn(`[FALLBACK PROVIDER] Photon failed for "${q}":`, err.message);
    return [];
  }
};

// Fallback Chain Helper: GeoNames Geocoder (Optional, requires username)
const queryGeoNames = async (q, limit) => {
  const username = process.env.GEONAMES_USERNAME;
  if (!username) {
    return [];
  }
  try {
    const response = await axios.get('https://secure.geonames.org/searchJSON', {
      params: { q, maxRows: limit, username },
      timeout: 5000
    });
    if (response.data && Array.isArray(response.data.geonames)) {
      return response.data.geonames.map(g => {
        const parts = [
          g.name,
          g.adminName2,
          g.adminName1,
          g.countryName
        ].filter(Boolean);
        const displayName = parts.join(', ');

        return {
          place_id: g.geonameId,
          lat: String(g.lat),
          lon: String(g.lng),
          display_name: displayName,
          class: 'boundary',
          type: g.fcodeName || 'administrative',
          importance: 0.5,
          population: g.population || 0,
          address: {
            city: g.fclName === 'city, village,...' ? g.name : undefined,
            state: g.adminName1,
            state_district: g.adminName2,
            country: g.countryName,
            country_code: g.countryCode?.toLowerCase()
          }
        };
      });
    }
    return [];
  } catch (err) {
    console.warn(`[FALLBACK PROVIDER] GeoNames failed for "${q}":`, err.message);
    return [];
  }
};

// Fallback Chain Helper: Geocoder Cache Search
const queryCacheFallback = (q) => {
  const qLower = q.toLowerCase().trim();
  const allKeys = geocoderCache.keys();
  const matchingKeys = allKeys.filter(k => k.startsWith(`geo-${qLower}`) || k.includes(`-${qLower}`));

  let combined = [];
  const seen = new Set();
  const dedupKey = r => `${Math.round(parseFloat(r.lat) * 10)},${Math.round(parseFloat(r.lon) * 10)}`;

  for (const key of matchingKeys) {
    const cachedVal = geocoderCache.get(key);
    if (Array.isArray(cachedVal)) {
      for (const place of cachedVal) {
        const k = dedupKey(place);
        if (!seen.has(k)) {
          seen.add(k);
          combined.push(place);
        }
      }
    }
  }
  return combined;
};

// Ranking System: Country preference helper (India)
const isLocationInIndia = (place) => {
  const address = place.address || {};
  if (address.country_code === 'in' || (address.country && address.country.toLowerCase() === 'india')) {
    return true;
  }
  const displayName = (place.display_name || '').toLowerCase();
  return displayName.includes(', in') || displayName.includes(', india') || displayName.includes(' india') || displayName.endsWith(' in');
};

// Helper filtering functions for mode-specific searches
const isSeaPlace = (place) => {
  if (place._isAirport) return false;
  const name = (place.name || '').toLowerCase();
  const displayName = (place.display_name || '').toLowerCase();

  // Reject airports/airfields/airbases that pass standard port substring match
  if (name.includes('airport') || displayName.includes('airport') ||
      name.includes('airfield') || displayName.includes('airfield') ||
      name.includes('airbase') || displayName.includes('airbase')) {
    return false;
  }

  if (place._isPort) return true;
  const type = (place.type || '').toLowerCase();
  const cls = (place.class || '').toLowerCase();

  const keywords = ['port', 'harbor', 'maritime', 'terminal', 'shipping terminal', 'harbour', 'dock', 'pier', 'quay'];
  return keywords.some(kw => name.includes(kw) || displayName.includes(kw)) || type === 'port' || cls === 'port';
};

const isAirPlace = (place) => {
  if (place._isPort) return false;
  const name = (place.name || '').toLowerCase();
  const displayName = (place.display_name || '').toLowerCase();

  // Reject ports
  if ((name.includes('port') && !name.includes('airport')) ||
      (displayName.includes('port') && !displayName.includes('airport'))) {
    return false;
  }

  if (place._isAirport) return true;
  const type = (place.type || '').toLowerCase();
  const cls = (place.class || '').toLowerCase();

  const keywords = ['airport', 'airfield', 'heliport', 'aerodrome', 'landing strip', 'airbase', 'aviation'];
  return keywords.some(kw => name.includes(kw) || displayName.includes(kw)) || type === 'airport' || cls === 'airport';
};

// Ranking System: Priorities ranking score calculation
const calculateRankingScore = (place, queryText, mode = 'road') => {
  const q = queryText.toLowerCase().trim();
  const address = place.address || {};

  const cityName = (address.city || address.town || address.village || address.municipality || '').toLowerCase().trim();
  const stateName = (address.state || '').toLowerCase().trim();
  const districtName = (address.state_district || address.county || '').toLowerCase().trim();
  const countryName = (address.country || '').toLowerCase().trim();
  const countryCode = (address.country_code || '').toLowerCase().trim();
  const displayName = (place.display_name || '').toLowerCase().trim();
  const placeName = (place.name || '').toLowerCase().trim();

  let score = 0;

  // 1. Exact match
  const isExactCity = cityName === q;
  const isExactState = stateName === q;
  const isExactDistrict = districtName === q;
  const isExactCountry = countryName === q || countryCode === q;
  const isExactPlaceName = placeName === q;

  if (isExactCity || isExactPlaceName) {
    score += 10000;
  } else if (isExactState) {
    score += 8000;
  } else if (isExactDistrict) {
    score += 6000;
  } else if (isExactCountry) {
    score += 4000;
  }

  // 2. Prefix match
  const isPrefixCity = cityName.startsWith(q);
  const isPrefixState = stateName.startsWith(q);
  const isPrefixDistrict = districtName.startsWith(q);
  const isPrefixPlaceName = placeName.startsWith(q);
  const isPrefixDisplayName = displayName.startsWith(q);

  if (isPrefixCity || isPrefixPlaceName) {
    score += 1000;
  } else if (isPrefixState) {
    score += 800;
  } else if (isPrefixDistrict) {
    score += 600;
  } else if (isPrefixDisplayName) {
    score += 400;
  }

  // 3. Importance (0 to 1)
  const importance = parseFloat(place.importance) || 0.5;
  score += importance * 500;

  // 4. Population
  const population = parseInt(place.population) || 0;
  if (population > 0) {
    score += Math.log10(population + 1) * 50;
  }

  // 5. Admin level & Entity Type Boosts
  const adminType = (place.type || place.class || '').toLowerCase();
  const isAirport = place._isAirport || isAirPlace(place);
  const isPort = place._isPort || isSeaPlace(place);

  if (mode === 'road') {
    if (adminType === 'city' || adminType === 'town' || place.type === 'city') {
      score += 800;
    } else if (adminType === 'district' || adminType === 'state_district' || adminType === 'county') {
      score += 400;
    } else if (adminType === 'state' || adminType === 'administrative') {
      score += 200;
    } else if (adminType === 'country') {
      score += 100;
    } else if (isAirport) {
      score += 20;
    } else if (isPort) {
      score += 10;
    }
  } else {
    // Default fallback or other modes
    if (adminType === 'city' || adminType === 'town') {
      score += 200;
    } else if (adminType === 'state' || adminType === 'administrative') {
      score += 150;
    } else if (adminType === 'country') {
      score += 100;
    }
  }

  // 6. Country preference (India preference)
  const isIndia = isLocationInIndia(place);
  if (isIndia) {
    score += 3000;
  }

  return score;
};



const comparisonCache = new NodeCache({ stdTTL: 1800 }); // Longer cache for analysis
const geocoderCache = new NodeCache({ stdTTL: 86400 }); // 24-hour geocoding cache
const portResolver = new PortResolver();
const airportResolver = new AirportResolver();
const seaRouteProvider = new SeaRouteProvider(portResolver);
const airRouteProvider = new AirRouteProvider(airportResolver);

function getDistance(p1, p2) {
  const R = 6371e3; // meters
  const φ1 = (p1[1] * Math.PI) / 180;
  const φ2 = (p2[1] * Math.PI) / 180;
  const Δφ = ((p2[1] - p1[1]) * Math.PI) / 180;
  const Δλ = ((p2[0] - p1[0]) * Math.PI) / 180;

  const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) *
    Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

function hDistKm(p1, p2) {
  const dLa = (p2[1] - p1[1]) * (Math.PI / 180);
  const dLo = (p2[0] - p1[0]) * (Math.PI / 180);
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(p1[1] * Math.PI / 180) * Math.cos(p2[1] * Math.PI / 180) * Math.sin(dLo / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Check whether any route checkpoint falls within a buffer around a risk zone
function routePassesNear(checkpoints, zone) {
  const buffer = zone.radiusKm + 700; // generous 700 km corridor buffer
  return checkpoints.some(cp => hDistKm([cp[0], cp[1]], [zone.lon, zone.lat]) < buffer);
}

/**
 * Phase 2: Adaptive waypoint sampling based on route distance.
 * Caps waypoints to prevent Open-Meteo timeout on long-haul routes.
 *
 * Distance     → Max Waypoints
 * 0–2,500 km   → 15
 * 2,500–7,000  → 25
 * 7,000+ km    → 30
 */
function getCheckpoints(coords, mode, routeDistanceKm = null) {
  if (!coords || coords.length < 2) return coords || [];

  // Calculate route length if not pre-supplied
  let L = routeDistanceKm;
  if (!L) {
    L = 0;
    for (let i = 1; i < coords.length; i++) {
      L += hDistKm(coords[i - 1], coords[i]);
    }
  }

  // Phase 2: Adaptive max-waypoint cap
  let maxWaypoints;
  if (L < 2500) {
    maxWaypoints = 15;
  } else if (L < 7000) {
    maxWaypoints = 25;
  } else {
    maxWaypoints = 30;
  }

  // Original interval-based count, then apply cap
  const intervalKm = 50;
  let count = Math.max(2, Math.round(L / intervalKm) + 1);
  const originalCount = count;
  if (count > maxWaypoints) {
    count = maxWaypoints;
  }

  const reduction = originalCount > count ? (((originalCount - count) / originalCount) * 100).toFixed(1) : '0';
  console.log(`[WAYPOINT OPTIMIZATION]\nroute_distance=${Math.round(L)}km\noriginal_waypoints=${originalCount}\nsampled_waypoints=${count}\nreduction=${reduction}%`);

  const result = [];
  const total = coords.length;
  for (let i = 0; i < count; i++) {
    const idx = Math.floor((i / (count - 1)) * (total - 1));
    result.push(coords[idx]);
  }
  return result;
}

/**
 * Phase 5: Bounded parallel batch processing utility.
 * Processes items in batches of batchSize, logging timing per batch.
 */
async function batchProcess(items, batchSize, fn, label = 'RISK QUERY') {
  const results = [];
  const totalBatches = Math.ceil(items.length / batchSize);
  console.log(`[${label}] waypoints=${items.length}, batch_size=${batchSize}, total_batches=${totalBatches}`);

  for (let b = 0; b < totalBatches; b++) {
    const batch = items.slice(b * batchSize, (b + 1) * batchSize);
    const batchStart = Date.now();
    const batchResults = await Promise.all(batch.map((value, i) => fn(value, b * batchSize + i)));
    const batchMs = Date.now() - batchStart;
    console.log(`[${label}] batch_${b + 1}: ${batch.length} queries, ${batchMs}ms`);
    results.push(...batchResults);
  }

  return results;
}

/**
 * HELPER: Convert Code to Human Readable
 */
function getWeatherCondition(code) {
  if (code >= 95) return "Storm";
  if (code >= 80) return "Heavy Rain";
  if (code >= 71 && code <= 75) return "Snow";
  if (code >= 61) return "Moderate Rain";
  if (code >= 51) return "Light Rain";
  if (code >= 1 && code <= 3) return "Partly Cloudy";
  return "Clear";
}

/**
 * Logistics Risk Intelligence Engine: Multi-Category Event Detection
 * Following Strict Step 1-8 Operational Protocols
 */
const isUniqueRoute = (route, existing) => {
  return !existing.some(ext => {
    const coords1 = route.geometry.coordinates;
    const coords2 = ext.geometry.coordinates;
    let matches = 0;
    const sampleSize = 25;
    const step = Math.max(1, Math.floor(coords1.length / sampleSize));
    let checked = 0;
    for (let i = 0; i < coords1.length; i += step) {
      checked++;
      const p = coords1[i];
      const match = coords2.some(p2 => Math.abs(p[0] - p2[0]) < 0.0005 && Math.abs(p[1] - p2[1]) < 0.0005);
      if (match) matches++;
    }
    return (matches / checked) > 0.80;
  });
};

/**
 * Fetch routes from OSRM with alternatives enabled
 */
const fetchRoutesFromProvider = async (start, end, profile = 'driving', primaryOnly=false) => {
  try {
    const osrmUrl = `${osrmBase}/route/v1/${profile}/${start[1]},${start[0]};${end[1]},${end[0]}?geometries=geojson&alternatives=${!primaryOnly}&steps=${!primaryOnly}&overview=full`;
    const response = await axios.get(osrmUrl, { timeout: 12000 });
    if (!response.data || !Array.isArray(response.data.routes)) {
      console.warn('[OSRM] Unexpected response shape — returning empty routes');
      return [];
    }
    return response.data.routes;
  } catch (err) {
    console.error('[OSRM] Fetch failed:', err.message);
    return [];
  }
};

function getMaritimeRegion(lat, lon) {
  return null;
}

function getWeatherDetails(code) {
  if (code >= 95) {
    return { condition: "Thunderstorm", visibility: "2 km", rain: "15 mm", stormRisk: "High", hazardLevel: "CRITICAL" };
  }
  if (code >= 80) {
    return { condition: "Heavy Rain", visibility: "4 km", rain: "8 mm", stormRisk: "High", hazardLevel: "CAUTION" };
  }
  if (code >= 71) {
    return { condition: "Snowy", visibility: "3 km", rain: "0 mm", stormRisk: "Medium", hazardLevel: "CAUTION" };
  }
  if (code >= 61) {
    return { condition: "Moderate Rain", visibility: "6 km", rain: "3 mm", stormRisk: "Medium", hazardLevel: "CAUTION" };
  }
  if (code >= 51) {
    return { condition: "Light Rain", visibility: "8 km", rain: "0.8 mm", stormRisk: "Low", hazardLevel: "STABLE" };
  }
  if (code >= 45) {
    return { condition: "Foggy", visibility: "1 km", rain: "0 mm", stormRisk: "Low", hazardLevel: "CAUTION" };
  }
  if (code >= 1 && code <= 3) {
    return { condition: "Partly Cloudy", visibility: "10 km", rain: "0 mm", stormRisk: "Low", hazardLevel: "STABLE" };
  }
  return { condition: "Clear", visibility: "10 km", rain: "0 mm", stormRisk: "Low", hazardLevel: "STABLE" };
}

const geocodeCache = new Map();

const isCoordinateLike = (str) => {
  if (!str) return false;
  return /^\s*[-+]?\d+(\.\d+)?\s*,\s*[-+]?\d+(\.\d+)?\s*$/.test(str) || /\b(lat|lon|latitude|longitude)\b/i.test(str);
};

const reverseGeocodePhoton = async (lat, lon, mode, index, totalCheckpoints) => {
  const isShip = mode === 'ship' || mode === 'sea';
  const isAir = mode === 'air';
  const cacheKey = `${lat.toFixed(1)},${lon.toFixed(1)}`;

  try {
    // 1. Round coordinates to 1 decimal place (~11km clustering) for caching
    if (geocodeCache.has(cacheKey)) {
      return geocodeCache.get(cacheKey);
    }

    // 2. Rate-limit defense: only query API for start, end, or sampled checkpoints
    const isStartOrEnd = index === 0 || index === totalCheckpoints - 1;
    const sampleInterval = Math.max(1, Math.ceil(totalCheckpoints / 15)); // max ~15 API queries per route
    
    if (isStartOrEnd || index % sampleInterval === 0) {
      const response = await axios.get('https://photon.komoot.io/reverse', {
        params: { lat, lon, limit: 1 },
        timeout: 2500
      });
      if (response.data && Array.isArray(response.data.features) && response.data.features.length > 0) {
        const props = response.data.features[0].properties || {};
        const name = props.name || props.city || props.district || props.state || props.country;
        const country = props.country || '';
        const parts = [name, country].filter(Boolean);
        const formatted = parts.join(', ');
        if (formatted && !isCoordinateLike(formatted) && !/\b\d+\.\d+\b/.test(formatted)) {
          geocodeCache.set(cacheKey, formatted);
          return formatted;
        }
      }
    }
  } catch (e) {
    console.warn(`[Photon Reverse Geocode] API failed for ${lat},${lon}:`, e.message);
  }

  // 3. Fallback: Query local datasets to find nearest port or airport
  if (isShip) {
    try {
      const nearest = await portResolver.findNearest(lat, lon);
      if (nearest && nearest.port) {
        const name = `Near ${nearest.port.name} Seaport`;
        geocodeCache.set(cacheKey, name);
        return name;
      }
    } catch (e) {
      console.warn(`[reverseGeocodePhoton Fallback] Port check failed: ${e.message}`);
    }
  } else {
    try {
      const nearest = await airportResolver.findNearest(lat, lon);
      if (nearest && nearest.airport) {
        const code = nearest.airport.iata || nearest.airport.icao || '';
        const name = `Near ${nearest.airport.name}${code ? ` (${code})` : ''} Airport`;
        geocodeCache.set(cacheKey, name);
        return name;
      }
    } catch (e) {
      console.warn(`[reverseGeocodePhoton Fallback] Airport check failed: ${e.message}`);
    }
  }

  return null; // post-processing will fill intermediate nodes
};

const getWeatherAlongRoute = (...args)=>require('../services/routy/gateway')
  .shared('weather',args,120000,()=>fetchWeather(...args));
const fetchWeather = async (coords, mode, distanceMeters = null) => {
  try {
    // Phase 2: Pass pre-computed distance (in km) to adaptive sampler
    const distanceKm = distanceMeters ? distanceMeters / 1000 : null;
    const checkpoints = getCheckpoints(coords, mode, distanceKm);
    if (checkpoints.length === 0) return [];

    // Batch Weather Queries to Open-Meteo in a single request!
    const lats = checkpoints.map(p => p[1]).join(',');
    const lons = checkpoints.map(p => p[0]).join(',');
    
    let weatherData = [];
    try {
      const wRes = await axios.get(`https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current_weather=true`, { timeout: 6000 });
      weatherData = Array.isArray(wRes.data) ? wRes.data : [wRes.data];
    } catch (err) {
      console.error('[Weather Batch] Open-Meteo batch query failed:', err.message);
    }

    if (!weatherData.length) return [];
    // Checkpoint names are optional. A slow geocoder must not delay the forecast.
    const names = batchProcess(checkpoints, 4, (p, i) =>
      reverseGeocodePhoton(p[1], p[0], mode, i, checkpoints.length), 'weather').catch(() => []);
    const labels = await Promise.race([names, new Promise(resolve => setTimeout(() => resolve([]), 1200))]);
    const resolvedPlaces = checkpoints.map(([lon,lat],i) =>
      labels[i] || 'Checkpoint ' + (i+1) + ' (' + lat.toFixed(2) + ', ' + lon.toFixed(2) + ')');

    // Map into final weather checkpoint structure
    const rawReports = checkpoints.map((p, i) => {
      const current = weatherData[i]?.current_weather;
      if (!current || ![current.temperature, current.windspeed, current.weathercode].every(Number.isFinite)) return null;
      const details = getWeatherDetails(current.weathercode);
      return {
        id: `W${i}`,
        place: resolvedPlaces[i],
        observedAt: current.time ? current.time + 'Z' : null,
        source: 'Open-Meteo', kind: 'current-model',
        weather: `${details.condition} • ${current.temperature}°C`,
        temp: current.temperature,
        wind: current.windspeed,
        code: current.weathercode,
        coords: [p[1], p[0]],
        condition: details.condition,
        visibility: 'Unavailable',
        rain: 'Unavailable',
        stormRisk: 'Estimated: ' + details.stormRisk,
        severity: details.hazardLevel
      };
    });

    return deduplicateWeatherReports(rawReports.filter(Boolean), mode);

  } catch (error) {
    console.error('[getWeatherAlongRoute] Global failed:', error.message);
    return [];
  }
};

const deduplicateWeatherReports = (reports, mode) => {
  if (!reports || reports.length === 0) return [];

  const collapsed = [];
  
  for (let i = 0; i < reports.length; i++) {
    const r = reports[i];
    
    // Always keep origin and destination
    if (i === 0 || i === reports.length - 1) {
      collapsed.push(r);
      continue;
    }

    const prev = collapsed[collapsed.length - 1];
    
    // Calculate distance using our hDistKm function
    const dist = hDistKm([prev.coords[1], prev.coords[0]], [r.coords[1], r.coords[0]]);
    
    const cleanName = name => (name || '').toLowerCase()
      .replace(/\b(near|seaport|airport|transit|sector|port|corridor)\b/g, '')
      .replace(/[^a-z0-9]/g, '')
      .trim();

    const nameMatch = cleanName(prev.place) === cleanName(r.place) && cleanName(r.place) !== '';
    const tooClose = dist < 25; // 25km buffer

    if (nameMatch || tooClose) {
      // Merge: keep the more severe report
      const severityScores = { STABLE: 0, LOW: 1, MODERATE: 2, HIGH: 3, CRITICAL: 4 };
      const prevSev = severityScores[prev.severity] || 0;
      const currSev = severityScores[r.severity] || 0;
      
      if (currSev > prevSev) {
        collapsed[collapsed.length - 1] = {
          ...r,
          id: prev.id // retain original id/sequence
        };
      }
    } else {
      collapsed.push(r);
    }
  }

  // Ensure last element is destination
  if (reports.length > 1 && collapsed[collapsed.length - 1] !== reports[reports.length - 1]) {
    collapsed[collapsed.length - 1] = reports[reports.length - 1];
  }

  // Downsample intermediate transit checkpoints to max 10 total points:
  // Layout: Origin, 8 Transits, Destination
  if (collapsed.length > 10) {
    const origin = collapsed[0];
    const destination = collapsed[collapsed.length - 1];
    const intermediates = collapsed.slice(1, collapsed.length - 1);
    
    const targetCount = 8;
    const sampled = [];
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.floor((i / (targetCount - 1)) * (intermediates.length - 1));
      sampled.push(intermediates[idx]);
    }
    
    const finalReports = [origin, ...sampled, destination];
    return finalReports.map((wp, idx) => ({
      ...wp,
      id: `W${idx}`
    }));
  }

  return collapsed.map((wp, idx) => ({
    ...wp,
    id: `W${idx}`
  }));
};

// ═══════════════════════════════════════════════════════════════════════════
// --- API HANDLERS ---

const getNearestRoadPoint = async (lat, lng) => {
  try {
    const url = `${osrmBase}/nearest/v1/driving/${lng},${lat}`;
    const response = await axios.get(url, { timeout: 4000 });
    if (response.data && Array.isArray(response.data.waypoints) && response.data.waypoints.length > 0) {
      const location = response.data.waypoints[0].location; // [lng, lat]
      return { lat: location[1], lng: location[0] };
    }
    return { lat, lng };
  } catch (err) {
    console.warn(`[OSRM NEAREST] Nearest query failed for ${lat},${lng}, using original coordinates:`, err.message);
    return { lat, lng };
  }
};

const computeRouteInternal = (...args) => require('../services/routy/gateway')
  .shared('directions',args,30000,()=>calculateDirections(...args));
const calculateDirections = async (startLat, startLng, endLat, endLng, rawVehicle = 'driving', sourceName, destName, primaryOnly=false) => {
  const totalStart = Date.now();
  // Normalise mode aliases — frontend sends 'ship', agent may send 'sea', 'maritime', etc.
  const MODE_ALIASES = { sea: 'ship', maritime: 'ship', land: 'truck', road: 'truck', ground: 'truck' };
  const vehicle = MODE_ALIASES[rawVehicle] || rawVehicle;
  console.log(`[ROUTING] MODE RECEIVED: "${rawVehicle}" → normalised to: "${vehicle}"`);

  const sLat = parseFloat(startLat), sLon = parseFloat(startLng);
  const eLat = parseFloat(endLat), eLon = parseFloat(endLng);

  const isShip = vehicle === 'ship';
  const isAir = vehicle === 'air';

  if (vehicle === 'rail') {
    throw new Error('Rail routing is not supported');
  }

  // ── STRICT COORDINATE ENTITY VALIDATION (HTTP 422) ──────────────────────────────
  const directDistance = hDistKm([sLon, sLat], [eLon, eLat]);
  const snapLimit = Math.min(500, Math.max(50, directDistance * 0.2));

  if (isShip) {
    const [startRes, endRes] = await Promise.all([
      portResolver.findNearest(sLat, sLon),
      portResolver.findNearest(eLat, eLon),
    ]);
    if (startRes.distanceKm > snapLimit || endRes.distanceKm > snapLimit) {
      throw {
        status: 422,
        error: 'Invalid entity type for Sea mode',
        details: `Coordinates must be within ${snapLimit.toFixed(1)}km of valid seaports. Origin distance: ${startRes.distanceKm.toFixed(1)}km, Destination distance: ${endRes.distanceKm.toFixed(1)}km. The location may be landlocked or remote.`
      };
    }
  } else if (isAir) {
    const [startRes, endRes] = await Promise.all([
      airportResolver.findNearest(sLat, sLon),
      airportResolver.findNearest(eLat, eLon),
    ]);
    if (startRes.distanceKm > snapLimit || endRes.distanceKm > snapLimit) {
      throw {
        status: 422,
        error: 'Invalid entity type for Air mode',
        details: `Coordinates must be within ${snapLimit.toFixed(1)}km of valid airports. Origin distance: ${startRes.distanceKm.toFixed(1)}km, Destination distance: ${endRes.distanceKm.toFixed(1)}km. The location may be remote.`
      };
    }
  }

  // Hard guard — sea/air must never fall through to OSRM land routing
  if (isShip || isAir) {
    console.log(`[ROUTING] ${isShip ? 'MARITIME' : 'AIR'} mode confirmed — using dedicated routing engine`);
  }

  // ── ROAD SNAPPING FOR LAND ROUTING ──────────────────────
  let snappedStart = { lat: sLat, lng: sLon };
  let snappedEnd = { lat: eLat, lng: eLon };
  if (!primaryOnly && !isShip && !isAir) {
    const [snapStart, snapEnd] = await Promise.all([
      getNearestRoadPoint(sLat, sLon),
      getNearestRoadPoint(eLat, eLon)
    ]);
    snappedStart = snapStart;
    snappedEnd = snapEnd;
  }

  // ── OPTIMIZATION: BYPASS NOMINATIM REVERSE GEOCODING IF SUPPLIED ──
  let sourceEn = sourceName || 'Origin';
  let destEn = destName || 'Destination';
  let geocodeTime = 0;

  if (!sourceName || !destName) {
    const geocodeStart = Date.now();
    try {
      const [sRes, dRes] = await Promise.all([
        axios.get(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${startLat}&lon=${startLng}&zoom=14&accept-language=en&namedetails=1`, { headers: { 'User-Agent': 'RouteGuardian/1.1' }, timeout:3000 }),
        axios.get(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${endLat}&lon=${endLng}&zoom=14&accept-language=en&namedetails=1`, { headers: { 'User-Agent': 'RouteGuardian/1.1' }, timeout:3000 }),
      ]);
      const sAddr = sRes.data?.address, dAddr = dRes.data?.address;
      sourceEn = sourceName || sanitizeEn(sRes.data?.namedetails?.['name:en'] || sAddr?.city || sAddr?.town || sAddr?.state || sAddr?.country, 'Origin');
      destEn = destName || sanitizeEn(dRes.data?.namedetails?.['name:en'] || dAddr?.city || dAddr?.town || dAddr?.state || dAddr?.country, 'Destination');
      console.log(`[GEO-ANCHOR] ${sourceEn} -> ${destEn}`);
    } catch (e) { }
    geocodeTime = Date.now() - geocodeStart;
  }

  let routeStart = Date.now();
  let processedRoutes = [];

  // ── MARITIME / AIR ROUTING ───────────────────────────────
  if (isShip || isAir) {
    console.log(`[ROUTING] Mode: ${vehicle.toUpperCase()} | ${sLat},${sLon} → ${eLat},${eLon}`);

    let providerResult;
    let originPort = null;
    let destPort = null;
    let originAirport = null;
    let destAirport = null;

    if (isShip) {
      try {
        providerResult = await seaRouteProvider.getRoutes({
          startLat: sLat,
          startLon: sLon,
          endLat: eLat,
          endLon: eLon,
        });
      } catch (err) {
        console.error('[MARITIME] Provider error:', err.message);
        throw err;
      }
      originPort = providerResult.originPort || null;
      destPort = providerResult.destPort || null;
      sourceEn = originPort ? `${originPort.name} Port` : sourceEn;
      destEn = destPort ? `${destPort.name} Port` : destEn;
      console.log(`[MARITIME] Route: ${sourceEn} → ${destEn} | ${providerResult?.routes?.length || 0} variants`);
    } else {
      providerResult = await airRouteProvider.getRoutes({
        startLat: sLat,
        startLon: sLon,
        endLat: eLat,
        endLon: eLon,
      });
      originAirport = providerResult.originAirport || null;
      destAirport = providerResult.destAirport || null;
      const originCode = originAirport?.iata || originAirport?.icao || '';
      const destCode = destAirport?.iata || destAirport?.icao || '';
      sourceEn = originAirport ? `${originAirport.name}${originCode ? ` (${originCode})` : ''}` : sourceEn;
      destEn = destAirport ? `${destAirport.name}${destCode ? ` (${destCode})` : ''}` : destEn;
      console.log(`[AIR] Route: ${sourceEn} → ${destEn} | ${providerResult?.routes?.length || 0} variants`);
    }

    if (!providerResult?.routes || providerResult.routes.length === 0) {
      throw {
        status: 404,
        error: 'No route found',
        details: `Could not construct route geometry between these coordinates in ${isShip ? 'Sea' : 'Air'} mode.`
      };
    }

    const snapKey = isShip
      ? `v23-sea-${originPort?.wpi || originPort?.name || sLat.toFixed(6)}-${destPort?.wpi || destPort?.name || eLat.toFixed(6)}`
      : `v23-air-${originAirport?.iata || originAirport?.icao || sLat.toFixed(6)}-${destAirport?.iata || destAirport?.icao || eLat.toFixed(6)}`;

    if (routeCache.has(snapKey)) {
      const cachedRoutes = routeCache.get(snapKey);
      const routeTime = Date.now() - routeStart;
      const totalTime = Date.now() - totalStart;
      console.log(`[GEOCODE TIME] duration=${geocodeTime}ms`);
      console.log(`[ROUTE TIME] duration=${routeTime}ms`);
      console.log(`[RISK TIME] duration=0ms`);
      console.log(`[INTELLIGENCE TIME] duration=0ms`);
      console.log(`[TOTAL TIME] duration=${totalTime}ms`);
      if (isShip) console.log(`[SEA TIME] duration=${totalTime}ms`);
      else console.log(`[AIR TIME] duration=${totalTime}ms`);
      return cachedRoutes;
    }

    const routeTime = Date.now() - routeStart;

    const intelStart = Date.now();
    processedRoutes = providerResult.routes.map((r, i) => {
      const intelligence = {};
      return {
        id: i,
        type: r.type,
        geometryMethod: isAir ? "estimated" : "searoute",
        geometry: { type: 'LineString', coordinates: r.coords },
        distance: Math.round(r.distKm * 1000),
        duration: Math.round(r.durationH * 3600),
        summary: r.label,
        intelligence,
        vehicle,
        originPort,
        destPort,
        originAirport,
        destAirport,
        steps: [],
      };
    });
    const intelTime = Date.now() - intelStart;

    processedRoutes = require('../services/routeOptions').fastest(processedRoutes);
    routeCache.set(snapKey, processedRoutes);

    const totalTime = Date.now() - totalStart;
    console.log(`[GEOCODE TIME] duration=${geocodeTime}ms`);
    console.log(`[ROUTE TIME] duration=${routeTime}ms`);
    console.log(`[INTELLIGENCE TIME] duration=${intelTime}ms`);
    console.log(`[TOTAL TIME] duration=${totalTime}ms`);
    if (isShip) console.log(`[SEA TIME] duration=${totalTime}ms`);
    else console.log(`[AIR TIME] duration=${totalTime}ms`);

    return processedRoutes;
  }

  // ── LAND ROUTING via OSRM ────────────────────────────────
  const cacheKey = `v24-land-${primaryOnly}-${sLat.toFixed(6)}-${sLon.toFixed(6)}-${eLat.toFixed(6)}-${eLon.toFixed(6)}-${vehicle}`;
  if (routeCache.has(cacheKey)) {
    const cachedRoutes = routeCache.get(cacheKey);
    const routeTime = Date.now() - routeStart;
    const totalTime = Date.now() - totalStart;
    console.log(`[GEOCODE TIME] duration=${geocodeTime}ms`);
    console.log(`[ROUTE TIME] duration=${routeTime}ms`);
    console.log(`[RISK TIME] duration=0ms`);
    console.log(`[INTELLIGENCE TIME] duration=0ms`);
    console.log(`[TOTAL TIME] duration=${totalTime}ms`);
    console.log(`[ROAD TIME] duration=${totalTime}ms`);
    return cachedRoutes;
  }

  const vehicleProfileMap = { 'car': 'driving', 'bike': 'cycling', 'foot': 'walking', 'bus': 'driving', 'truck': 'driving' };
  const speedScaleMap = { 'car': 1, 'bike': 3, 'foot': 8, 'bus': 1.5, 'truck': 1.3 };

  const profile = vehicleProfileMap[vehicle] || 'driving';
  const scale = speedScaleMap[vehicle] || 1;

  let paths = await fetchRoutesFromProvider([snappedStart.lat, snappedStart.lng], [snappedEnd.lat, snappedEnd.lng], profile, primaryOnly);

  if (!paths || paths.length === 0) {
    throw {
      status: 404,
      error: 'No route found',
      details: 'OSRM land routing engine could not find any drivable segments connecting these points.'
    };
  }

  paths = paths.filter((path,i,all)=>path.geometry?.coordinates?.length>1 &&
    isUniqueRoute(path,all.slice(0,i).filter(p=>p.geometry?.coordinates?.length>1)));
  // Ask OSRM for via routes only when the direct response lacks choices.
  if (!primaryOnly && paths.length < 3 && paths.length > 0) {
    const primary = paths[0];
    const distanceKm = (primary.distance || 0) / 1000;
    const midIdx = Math.floor(primary.geometry.coordinates.length / 2);
    const mid = primary.geometry.coordinates[midIdx];
    const offsetScale = distanceKm > 100 ? 0.08 : 0.02;
    for (const [latOff, lngOff] of [[offsetScale, -offsetScale], [-offsetScale, offsetScale]]) {
      if (paths.length >= 3) break;
      try {
        const vRes = await axios.get(`${osrmBase}/route/v1/${profile}/${snappedStart.lng},${snappedStart.lat};${mid[0] + lngOff},${mid[1] + latOff};${snappedEnd.lng},${snappedEnd.lat}?geometries=geojson&overview=full`, {timeout:3500});
        const candidate=vRes.data.routes?.[0];
        if (candidate?.geometry?.coordinates?.length && candidate.duration<=primary.duration*1.75 &&
            isUniqueRoute(candidate,paths)) paths.push(candidate);
      } catch (e) { }
    }
  }

  const routeTime = Date.now() - routeStart;

  const intelStart = Date.now();
  processedRoutes = paths.map((route, i) => {
    const intelligence = {};
    return {
      id: i,
      type: i === 0 ? 'Optimal' : i === 1 ? 'Balanced' : 'Alternative',
      geometryMethod: "osrm",
      geometry: route.geometry,
      distance: route.distance,
      duration: route.duration * scale,
      summary: route.legs?.[0]?.summary || 'Primary Roadway',
      intelligence,
      vehicle,
      steps: route.legs?.flatMap(leg=>leg.steps||[]).map(s => ({ instruction: s.maneuver?.instruction, distance: s.distance })) || [],
    };
  });
  const intelTime = Date.now() - intelStart;

  processedRoutes = require('../services/routeOptions').fastest(processedRoutes);
  routeCache.set(cacheKey, processedRoutes);

  const totalTime = Date.now() - totalStart;
  console.log(`[GEOCODE TIME] duration=${geocodeTime}ms`);
  console.log(`[ROUTE TIME] duration=${routeTime}ms`);
  console.log(`[INTELLIGENCE TIME] duration=${intelTime}ms`);
  console.log(`[TOTAL TIME] duration=${totalTime}ms`);
  console.log(`[ROAD TIME] duration=${totalTime}ms`);

  return processedRoutes;
};

exports.computeRouteInternal = computeRouteInternal;

exports.getDirections = async (req, res) => {
  try {
    const { startLat, startLng, endLat, endLng, vehicle: rawVehicle = 'driving', sourceName, destName } = req.query;
    if (!startLat || !startLng || !endLat || !endLng) return res.status(400).json({ error: 'Missing coords' });

    // Log [ROUTE REQUEST]


    const processedRoutes = await computeRouteInternal(startLat, startLng, endLat, endLng, rawVehicle, sourceName, destName);
    return res.json({ success: true, routes: processedRoutes });
  } catch (error) {
    console.error('Directions API error:', error.message);
    if (error.status) {
      return res.status(error.status).json({ error: error.error, details: error.details });
    }
    res.status(500).json({ error: 'Routing engine failed', details: 'Request failed' });
  }
};;

exports.searchLocation = async (req, res) => {
  const searchStart = Date.now();
  try {
    const { q, limit = 6, mode } = req.query;
    const targetMode = (mode || '').toLowerCase().trim();

    // 1. Production Input Guard (Protocol v39)
    if (!q || q.trim().length < 2 || !isValidLocation(q)) {
      console.log(`[SEARCH TIME] duration=${Date.now() - searchStart}ms`);
      return res.json([]);
    }

    const qLower = q.toLowerCase().trim();
    const cacheKey = `geo-${qLower}-${limit}-${targetMode}`;

    // 2. High-Speed Fuzzy Look-Ahead (RAM-First)
    if (geocoderCache.has(cacheKey)) {
      const cached = geocoderCache.get(cacheKey);
      console.log(`[SEARCH TIME] duration=${Date.now() - searchStart}ms`);
      console.log(`[SEARCH]\nquery=${q}\nresults=${cached.map(r => r.display_name).join(' | ')}`);
      return res.json(cached);
    }

    // 3. Fallback Chain Execution
    let rawResults = [];

    // --- Step A: Nominatim ---
    try {
      const response = await axios.get(`https://nominatim.openstreetmap.org/search`, {
        params: { format: 'json', q: q, limit: limit, addressdetails: 1, namedetails: 1, accept_language: 'en' },
        headers: { 'User-Agent': 'RouteGuardian-Orchestrator-Production/3.0' },
        timeout: 5000
      });
      rawResults = response?.data || [];
    } catch (apiErr) {
      console.warn(`[GEOSYNC SATURATION] Nominatim failed for "${q}". Bypassing to Photon fallback...`);
    }

    // --- Step B: Photon ---
    if (!Array.isArray(rawResults) || rawResults.length === 0) {
      rawResults = await queryPhoton(q, limit);
    }

    // --- Step C: GeoNames (Optional, only if username is configured) ---
    if (!Array.isArray(rawResults) || rawResults.length === 0) {
      rawResults = await queryGeoNames(q, limit);
    }

    // --- Step D: Cache ---
    if (!Array.isArray(rawResults) || rawResults.length === 0) {
      rawResults = queryCacheFallback(q);
    }

    // 4. Safe Formatting (No blind [0] indexing)
    const formatted = rawResults.map((place) => {
      try {
        const originalName = place.display_name || place.name || "Unknown Objective";
        const enName = place.namedetails?.["name:en"] || place.namedetails?.["name"] || originalName;
        // Sanitization keeping commas to support city/subtitles separation on the client
        return {
          ...place,
          lat: parseFloat(place.lat),
          lon: parseFloat(place.lon),
          display_name: sanitizeEnKeepCommas(enName, originalName.split(',')[0])
        };
      } catch (err) {
        return { ...place, display_name: "Syncing..." };
      }
    });

    // 5. Inject port + airport name matches so fuzzy queries surface correct results
    const [portMatches, airportMatches] = await Promise.all([
      portResolver.searchByName(q, 3),
      airportResolver.searchByName(q, 3),
    ]);
    const portHits = portMatches.map(p => ({
      lat: p.lat, lon: p.lon,
      display_name: `${p.name} Port${p.countryCode ? `, ${p.countryCode}` : ''}`,
      type: 'port', place_rank: 1, _isPort: true, _unlocode: p.unlocode,
    }));
    const airportHits = airportMatches.map(a => {
      const code = a.iata || a.icao || '';
      const suffix = a.country ? `, ${a.country}` : '';
      return {
        lat: a.lat, lon: a.lon,
        display_name: `${a.name}${code ? ` (${code})` : ''}${suffix}`,
        type: 'airport', place_rank: 1, _isAirport: true, _iata: a.iata, _icao: a.icao, _city: a.city,
      };
    });

    const dedupKey = r => {
      const lat = parseFloat(r.lat);
      const lon = parseFloat(r.lon || r.lng);
      return `${Math.round(lat * 1000)},${Math.round(lon * 1000)}`;
    };
    const seen = new Set();
    const combined = [...portHits, ...airportHits, ...formatted].filter(r => {
      const k = dedupKey(r);
      if (seen.has(k)) return false;
      seen.add(k); return true;
    });

    // 6. Strict Search Filtering based on Transport Mode
    let filteredCombined = combined;
    if (targetMode === 'sea') {
      filteredCombined = combined.filter(r => isSeaPlace(r));
    } else if (targetMode === 'air') {
      filteredCombined = combined.filter(r => isAirPlace(r));
    }

    // Rank the combined list using the priorities scoring algorithm
    filteredCombined.sort((a, b) => {
      const scoreA = calculateRankingScore(a, q, targetMode);
      const scoreB = calculateRankingScore(b, q, targetMode);
      return scoreB - scoreA;
    });

    const finalResults = filteredCombined.slice(0, 7);

    // Log the SEARCH event
    console.log(`[SEARCH]\nquery=${q}\nresults=${finalResults.map(r => r.display_name).join(' | ')}`);
    console.log(`[SEARCH TIME] duration=${Date.now() - searchStart}ms`);

    res.json(finalResults);

    // Commit to Predictive Memory
    if(finalResults.length) geocoderCache.set(cacheKey, finalResults);
  } catch (error) {
    console.error('[SEARCH PROXY CRASH-RECOVERY]:', { query: req.query?.q, message: error.message });
    console.log(`[SEARCH TIME] duration=${Date.now() - searchStart}ms`);
    res.status(200).json([]);
  }
};

// --- EXTENDED MISSION HANDLERS (TACTICAL COMMAND SUITE) ---

function getRiskLevel(score) {
  if (score == null) return 'UNKNOWN';
  const parsed = parseFloat(score);
  if (isNaN(parsed)) return 'UNKNOWN';
  if (parsed <= 20) return 'LOW';
  if (parsed <= 40) return 'MODERATE';
  if (parsed <= 60) return 'HIGH';
  return 'CRITICAL';
}

exports.optimizeRoute = async (req, res) => {
  try {
    const { origin = req.body.source, destination, vehicle = 'truck' } = req.body;
    if (![origin, destination].every(v => typeof v === 'string' && v.trim().length >= 2 && v.length <= 200) ||
        !['truck','road','car','driving','air','sea','ship'].includes(vehicle)) {
      return res.status(400).json({ error: 'Invalid locations or mode' });
    }
    const [from, to] = await Promise.all([origin, destination].map(async q => (await queryPhoton(q, 1))?.[0]));
    if (!from || !to) return res.status(422).json({ error: 'Location unavailable' });
    const routes = await computeRouteInternal(from.lat, from.lon, to.lat, to.lon, vehicle, origin, destination);
    const optimized = await require('../services/RouteOptimizationService').optimize(routes, { origin, destination, vehicle });
    if (!optimized.bestRoute) return res.status(503).json({ error: 'No provider routes available' });
    const decision = require('../services/RouteRecommendationScreen').evaluate(optimized);
    return res.json({ success: true, optimized, decision });
  } catch {
    return res.status(503).json({ error: 'Route optimization unavailable' });
  }
};

exports.analyzeRisk = async (req, res) => {
  const requestStart = Date.now();
  try {

    const { origin, destination, mode, routeCoords, distance, duration } = req.body;
    if (![origin, destination].every(v => typeof v === 'string' && v.trim().length >= 2 && v.length <= 200) ||
        (mode != null && !['ship','sea','air','truck','road','driving','car'].includes(mode)) ||
        (routeCoords != null && !require('../services/GraphRoutingEngine').valid(routeCoords))) {
      return res.status(400).json({ error: 'Invalid route' });
    }

    // Phase 6: Request log


    const RiskJobService = require('../services/RiskJobService');
    const jobResult = await RiskJobService.createJob(origin, destination, mode, routeCoords, distance, duration, req.user.id);
    
    // Return compatible response format for both hook polling and RouteMap direct usage
    return res.json({
      success: true,
      status: jobResult.status,
      jobId: jobResult.jobId,
      result: jobResult.result,
      intelligence: jobResult.result // backward compatibility
    });
  } catch (error) {
    const responseDuration = Date.now() - requestStart;
    console.error(`[RISK FAILURE]\nerror=${error.message}\nduration=${responseDuration}ms\nendpoint=/api/legacy/analyze/v5`);
    console.error('analyzeRisk error:', error.message);
    res.status(500).json({
      success: false,
      error: 'Risk Analysis Failed to initiate.',
      details: 'Request failed',
      _meta: {
        engineStatus: 'ERROR',
        responseDuration,
        analyzedAt: new Date().toISOString(),
        failureReason: 'Failed to initialize job'
      }
    });
  }
};

exports.getRiskJobStatus = async (req, res) => {
  try {
    const { jobId } = req.params;
    const RiskJobService = require('../services/RiskJobService');
    const job = await RiskJobService.getJob(jobId);
    if (!job?.ownerId || job.ownerId !== req.user.id) {
      return res.status(404).json({ error: 'Job not found' });
    }
    
    return res.json({
      success: true,
      status: job.status,
      result: job.result,
      intelligence: job.result, // backward compatibility
      degraded: !!job.result?.degraded,
      error: job.error ? "Risk job unavailable" : null
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve job status', details: 'Request failed' });
  }
};

exports.createShipment = async (req, res) => {
  const startTime = Date.now();
  try {

    const {
      origin, destination, mode, distance, eta, riskScore, safetyScore, routeGeometry,
      cargo, priority, date, time, weatherSummary, riskSummary, aiReport, newsAlerts,
      waypointReports
    } = req.body;
    const { prisma } = require('../utils/dbConnector');
    const crypto = require('crypto');

    // Compute route hash to prevent duplicates
    let routeHash = null;
    if (routeGeometry) {
      const coords = routeGeometry.coordinates || routeGeometry;
      if (Array.isArray(coords)) {
        const cleanCoords = coords.map(p => [
          parseFloat(p[0]).toFixed(5),
          parseFloat(p[1]).toFixed(5)
        ]);
        const serialized = JSON.stringify(cleanCoords);
        routeHash = crypto.createHash('sha256').update(serialized).digest('hex');
      }
    }

    if (routeHash) {
      const existing = await prisma.shipment.findFirst({
        where: { routeHash, userId: req.user.id }
      });
      if (existing) {
        console.log(`[createShipment] Found duplicate shipment with routeHash: ${routeHash} for user ${req.user.id}. Bypassing creation.`);
        const returnedExisting = {
          ...existing,
          risk_score: existing.riskScore,
          safety_score: existing.safetyScore,
          ai_report: existing.aiReport,
          news_alerts: existing.newsAlerts,
          waypoint_reports: existing.waypointReports
        };
        console.log('[DIAGNOSTIC - CREATE SHIPMENT RESPONSE (DUPLICATE)]', JSON.stringify(returnedExisting, null, 2));
        console.log(`[SHIPMENT SAVE TIME] duplicate=true time=${Date.now() - startTime}ms`);
        return res.json({ success: true, shipment: returnedExisting, isDuplicate: true });
      }
    }

    const shipment = await prisma.shipment.create({
      data: {
        userId: req.user.id,
        origin,
        destination,
        mode,
        distance: parseFloat(distance) || 0,
        eta: parseFloat(eta) || 0,
        riskScore: riskScore != null ? parseFloat(riskScore) : null,
        safetyScore: safetyScore != null ? parseFloat(safetyScore) : null,
        routeGeometry: routeGeometry, // stores GeoJSON natively
        routeHash,
        cargo: cargo || null,
        priority: priority || null,
        date: date || null,
        time: time || null,
        weatherSummary: weatherSummary || null,
        riskSummary: riskSummary || null,
        aiReport: typeof aiReport === 'object' ? JSON.stringify(aiReport) : (aiReport || null),
        newsAlerts: newsAlerts || null,
        waypointReports: waypointReports || null,
        status: 'active'
      }
    });

    const returnedShipment = {
      ...shipment,
      risk_score: shipment.riskScore,
      safety_score: shipment.safetyScore,
      ai_report: shipment.aiReport,
      news_alerts: shipment.newsAlerts,
      waypoint_reports: shipment.waypointReports
    };

    console.log('[DIAGNOSTIC - CREATE SHIPMENT RESPONSE]', JSON.stringify(returnedShipment, null, 2));
    console.log(`[SHIPMENT SAVE TIME] duplicate=false time=${Date.now() - startTime}ms`);
    res.json({ success: true, shipment: returnedShipment });
  } catch (error) {
    console.error('[createShipment] Error:', error.message);
    res.status(500).json({ error: "Shipment construction failed." });
  }
};

exports.getShipments = async (req, res) => {
  const startTime = Date.now();
  try {
    const { prisma } = require('../utils/dbConnector');
    const shipments = await prisma.shipment.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        userId: true,
        origin: true,
        destination: true,
        mode: true,
        distance: true,
        eta: true,
        riskScore: true,
        safetyScore: true,
        routeHash: true,
        cargo: true,
        priority: true,
        date: true,
        time: true,
        weatherSummary: true,
        riskSummary: true,
        status: true,
        createdAt: true
      }
    });
    const returnedShipments = shipments.map(s => ({
      ...s,
      risk_score: s.riskScore,
      safety_score: s.safetyScore
    }));
    console.log(`[DASHBOARD LOAD TIME] Loaded ${returnedShipments.length} shipments time=${Date.now() - startTime}ms`);
    res.json({ success: true, shipments: returnedShipments });
  } catch (error) {
    console.error('[getShipments] Error:', error.message);
    res.status(500).json({ error: "Telemetry Retrieval Failed." });
  }
};

exports.getShipment = async (req, res) => {
  if (!/^[a-f0-9]{24}$/i.test(req.params.id))
    return res.status(400).json({success:false,error:'Invalid shipment ID'});
  try {
    const { id } = req.params;
    const { prisma } = require('../utils/dbConnector');
    const shipment = await prisma.shipment.findFirst({
      where: { id, userId: req.user.id }
    });
    if (!shipment) {
      return res.status(404).json({ success: false, error: "Shipment not found." });
    }
    const returnedShipment = {
      ...shipment,
      risk_score: shipment.riskScore,
      safety_score: shipment.safetyScore,
      ai_report: shipment.aiReport,
      news_alerts: shipment.newsAlerts,
      waypoint_reports: shipment.waypointReports
    };
    res.json({ success: true, shipment: returnedShipment });
  } catch (error) {
    console.error('[getShipment] Error:', error.message);
    res.status(500).json({ error: "Telemetry Retrieval Failed." });
  }
};

exports.getAlerts = async (req, res) => {
  try {
    const geoRiskService = require('../services/GeoRiskService');
    const {events,status,worker} = await geoRiskService.feed();

    const filteredEvents = events.filter(isThreat).map((e) => {
      const cleaned = cleanEvent(e);
      if (!cleaned.image_url && cleaned.source_url) {
        try {
          const ogImg = extractOgImage(cleaned.source_url);
          if (ogImg) cleaned.image_url = ogImg;
        } catch (_) {}
      }
      return cleaned;
    });

    const alerts = filteredEvents.map((e, idx) => {
      const score = e.intensity != null ? Math.round(e.intensity * 100) : null;
      const severity = getRiskLevel(score);
      return {
        id: e.canonical_event_id || e.event_id || e.id || e.source_url || String(idx),
        sourceType: status==='cached'?'CACHED':'RECENT', ingestedAt: e.ingested_at,
        title: e.headline,
        severity: severity,
        category: e.label,
        country: e.zone || 'Location unspecified',
        published: e.published_at,
        source: e.publisher,
        source_url: e.source_url,
        image_url: e.image_url,
        lat: e.location ? e.location[0] : null,
        lon: e.location ? e.location[1] : null,
        confidence: e.confidence,
        intensity: e.intensity
      };
    });

    res.json({ success: true, alerts, count: alerts.length,status,worker });
  } catch (error) {
    console.error('[getAlerts] Error:', error.message);
    res.status(500).json({ error: "Risk Feed Offline." });
  }
};

exports.getWeather = async (req, res) => {
  try {
    const { lat, lon } = req.query;
    const wRes = await axios.get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true`);
    res.json({ success: true, weather: wRes.data.current_weather });
  } catch (error) {
    res.status(500).json({ error: "Atmospheric Telemetry Offline." });
  }
};

exports.getWeatherCorridor = async (req, res) => {
  try {
    const { routeCoords, mode } = req.body;
    if (!require("../services/GraphRoutingEngine").valid(routeCoords)) {
      return res.status(400).json({ success: false, error: 'Invalid parameters: routeCoords must be an array of coordinates' });
    }
    const weatherReports = await getWeatherAlongRoute(routeCoords, mode || 'road');
    res.json({ success: true, weather: weatherReports });
  } catch (error) {
    console.error('getWeatherCorridor error:', error.message);
    res.status(500).json({ success: false, error: 'Failed to retrieve weather corridor' });
  }
};

// ── Port Resolver — returns nearest ports + fuzzy name matching ───────────────
exports.resolvePort = async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lon = parseFloat(req.query.lon);
    const name = req.query.name || req.query.q || '';

    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      if (name && isValidLocation(name)) {
        const matches = await portResolver.searchByName(name, 5);
        return res.json({
          success: true, dataset:portResolver.dataset ?? null,
          isPort: false,
          distanceKm: null,
          nearestPort: null,
          nearestPorts: matches,
          matches,
        });
      }
      return res.json({
        success: true, dataset:portResolver.dataset ?? null,
        isPort: false,
        distanceKm: null,
        nearestPort: null,
        nearestPorts: [],
        matches: [],
      });
    }

    const result = await portResolver.resolve({ lat, lon, name });

    return res.json({
      success: true, dataset:portResolver.dataset ?? null,
      isPort: result.isPort,
      distanceKm: result.distanceKm,
      nearestPort: result.nearestPort,
      nearestPorts: result.matches && result.matches.length > 0 ? result.matches : (result.nearestPort ? [result.nearestPort] : []),
      matches: result.matches,
    });
  } catch (err) {
    console.error('resolvePort error:', err.message);
    res.status(500).json({ error: 'Port resolution failed' });
  }
};
exports.resolveAirport = async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lon = parseFloat(req.query.lon);
    const name = req.query.name || '';
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      if (name && isValidLocation(name)) {
        const matches = await airportResolver.searchByName(name, 5);
        return res.json({
          success: true, dataset:airportResolver.dataset ?? null,
          isAirport: false,
          distanceKm: null,
          nearestAirport: null,
          nearestAirports: matches,
          matches,
        });
      }
      return res.json({
        success: true, dataset:airportResolver.dataset ?? null,
        isAirport: false,
        distanceKm: null,
        nearestAirport: null,
        nearestAirports: [],
        matches: [],
      });
    }

    const result = await airportResolver.resolve({ lat, lon, name });

    return res.json({
      success: true, dataset:airportResolver.dataset ?? null,
      isAirport: result.isAirport,
      distanceKm: result.distanceKm,
      nearestAirport: result.nearestAirport,
      nearestAirports: result.matches && result.matches.length > 0 ? result.matches : (result.nearestAirport ? [result.nearestAirport] : []),
      matches: result.matches,
    });
  } catch (err) {
    console.error('resolveAirport error:', err.message);
    res.status(500).json({ error: 'Airport resolution failed' });
  }
};

const getDeterministicRecommendation = routes => {
  const complete=routes.every(r=>Number.isFinite(r.intelligence?.assessment?.exposure) && r.intelligence.assessment.exposure>=0 && r.intelligence.assessment.exposure<=1);
  const scored=routes.map((r,index)=>({
    index, duration:r.duration, distance:r.distance,
    hazard:complete?r.intelligence.assessment.exposure*100:r.intelligence.riskScore,
    closure:r.intelligence.outlook?.traffic?.samples?.some(p=>p.closed)===true
  }));
  const best=scored.sort((a,b)=>Number(a.closure)-Number(b.closure)||a.hazard-b.hazard||
    a.duration-b.duration||a.distance-b.distance)[0];
  return {source:'Risk comparison',recommendedIndex:best.index,
    label:best.index?'Alternative '+best.index:'Optimal',
    reasoning:(complete?'Combined weather and geographic exposure':'Geographic risk')+
      ' '+Math.round(best.hazard)+'/100 · '+Math.round(best.distance/1000)+' km.',
    tradeoff:(complete?'':'Weather coverage incomplete. ')+
      (scored.some(r=>r.closure)?'Nearby closure reports need verification. ':'')+
      'Routes without nearby closure reports rank first, then lower exposure and shorter time.'};
};

exports.compareRoutes = async (req, res) => {
  try {
    const { routes } = req.body;
    if (!routes || routes.length === 0) {
      return res.status(400).json({ success: false, error: 'No routes provided' });
    }

    if (!Array.isArray(routes) || routes.length > 5 || routes.some(r => !r || !Number.isFinite(r.distance))) {
      return res.status(400).json({ success: false, error: 'Invalid route comparison' });
    }
    if (routes.some(r => !Number.isFinite(r.intelligence?.riskScore) || r.intelligence.riskScore<0 || r.intelligence.riskScore>100 || !Number.isFinite(r.duration) || r.duration<=0)) {
      return res.json({ success: false, recommendation: null, reason: 'Risk evidence unavailable' });
    }
    const cacheKey = require('node:crypto').createHash('sha256')
      .update(JSON.stringify([req.user.id, routes])).digest('hex');
    const cached = comparisonCache.get(cacheKey);
    if (cached) return res.json({ success: true, recommendation: cached });

    const recommendation = getDeterministicRecommendation(routes);
    recommendation.recommendedIndex = Math.max(0, Math.min(Number(recommendation.recommendedIndex) || 0, routes.length - 1));
    comparisonCache.set(cacheKey, recommendation);
    res.json({ success: true, recommendation });
  } catch (error) {
    console.error('compareRoutes error:', error.message);
    return res.status(503).json({success:false,recommendation:null,reason:'Comparison unavailable'});
  }
};

exports.clearShipments = async (req, res) => {
  try {
    const { prisma } = require('../utils/dbConnector');
    await prisma.shipment.deleteMany({
      where: { userId: req.user.id }
    });
    res.json({ success: true });
  } catch (error) {
    console.error('[clearShipments] Error:', error.message);
    res.status(500).json({ error: "Failed to clear shipments." });
  }
};

exports.deleteShipment = async (req, res) => {
  try {
    const { id } = req.params;
    const { prisma } = require('../utils/dbConnector');
    await prisma.shipment.deleteMany({
      where: { id, userId: req.user.id }
    });
    res.json({ success: true });
  } catch (error) {
    console.error('[deleteShipment] Error:', error.message);
    res.status(500).json({ error: "Failed to delete shipment." });
  }
};

exports.getWeatherAlongRoute = getWeatherAlongRoute;

exports.getArticleContent = async (req, res) => {
  const { url, title } = req.query;
  if (!url) {
    return res.status(400).json({ error: 'Missing article URL' });
  }
  
  try {

    const htmlResponse = await require("../utils/publicArticle")(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      timeout: 5000
    });
    
    const html = htmlResponse.data;
    
    let description = '';
    const descMatch = html.match(/<meta\s+[^>]*name=["']description["']\s+content=["']([^"']+)["']/i) ||
                      html.match(/<meta\s+[^>]*content=["']([^"']+)["']\s+name=["']description["']/i) ||
                      html.match(/<meta\s+[^>]*property=["']og:description["']\s+content=["']([^"']+)["']/i);
    if (descMatch && descMatch[1]) {
      description = descMatch[1].trim();
    }
    
    const pRegex = /<p[^>]*>(.*?)<\/p>/gi;
    let paragraphs = [];
    let match;
    while ((match = pRegex.exec(html)) !== null && paragraphs.length < 8) {
      let pText = match[1]
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      pText = pText
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'");
      if (pText.length > 40 && !pText.includes('javascript:') && !pText.toLowerCase().includes('cookie')) {
        paragraphs.push(pText);
      }
    }
    
    const content = paragraphs.join('\n\n');
    
    let longestText = '';
    const candidates = [content, description].filter(Boolean);
    if (candidates.length > 0) {
      longestText = candidates.reduce((a, b) => a.length > b.length ? a : b);
    }
    
    if (longestText && longestText.length > 100) {
      return res.json({ success: true, text: longestText });
    }
    
    return res.status(422).json({ success: false, error: 'Article text unavailable' });
  } catch {
    return res.status(502).json({ success: false, error: 'Article unavailable' });
  }
};

exports.warmup = async (req, res) => {
  try {
    const GeoRiskWarmupService = require('../services/GeoRiskWarmupService');
    GeoRiskWarmupService.triggerWarmup();
    return res.json({ success: true, message: 'Warmup initiated' });
  } catch (error) {
    console.error('Warmup endpoint error:', error.message);
    res.status(500).json({ error: 'Warmup failed' });
  }
};


