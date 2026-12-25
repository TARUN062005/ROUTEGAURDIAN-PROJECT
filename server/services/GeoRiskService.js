const axios = require('axios');
const NodeCache = require('node-cache');

// ─── CACHES ──────────────────────────────────────────────────────────────────
// Phase 4: Increased TTL to 10 minutes; mode is now part of the cache key
const routeRiskCache = new NodeCache({ stdTTL: 600, maxKeys: 512 }); // 10 minutes
// 1 hour cache for global aggregated live incidents
const globalAlertsCache = new NodeCache({ stdTTL: 1200 });

// Preserve the provider label, including local script, district and house number.
function sanitizeLocation(loc) {
  return typeof loc === 'string' ? loc.trim().replace(/\s+/g, ' ') : '';
}

class GeoRiskService {
  constructor() {
    this.baseUrl = process.env.GEO_RISK_ENGINE_URL || 'https://geo-risk-engine-ml-model.onrender.com';


    this.alertCache = globalAlertsCache;
    this.routeRiskCache = routeRiskCache;

    // Warm up the cache and keep it fresh in the background
    if (process.env.SKIP_BG_REFRESH !== 'true') {
      this.refreshLiveIncidentsInBackground().catch(err => {
        console.warn('[GeoRiskService] Initial live incidents refresh failed:', err.message);
      });

      // Run the background update loop every 10 minutes
      setInterval(() => {
        this.refreshLiveIncidentsInBackground().catch(err => {
          console.warn('[GeoRiskService] Periodic background refresh failed:', err.message);
        });
      }, 600000);
    }
  }

  /**
   * Phase 1+3+4: Fetch advanced multi-mode risk analysis for a route.
   * - Cache TTL is 10 min, key includes mode (Phase 4)
   * - Logs [MODE ANALYSIS] (Phase 3)
   * - Logs [CACHE CHECK] (Phase 4)
   */
  analyzeRoute(...args) {
    return require('./routy/gateway').shared('geo',args,0,()=>this.fetchAnalysis(...args));
  }

  async fetchAnalysis(origin, destination, mode = null, radiusKm = 150, minConfidence = 0.2, geometry = null) {
    const sanitizedOrigin = sanitizeLocation(origin);
    const sanitizedDest   = sanitizeLocation(destination);

    const engineMode = mode ? ({ ship: 'sea', sea: 'sea', air: 'air', truck: 'road', car: 'road', driving: 'road', road: 'road' }[mode] || mode) : 'all';
    const useSingleMode = engineMode !== 'all';
    const modeReduction = useSingleMode ? '67% (3 modes → 1 mode)' : 'none (all modes)';
    console.log(`[MODE ANALYSIS]\nrequested=${mode || 'all'}\nanalyzed=${engineMode}\nmode_reduction=${modeReduction}\nendpoint=${useSingleMode ? 'v5/single' : 'v5'}`);

    // Mode-scoped cache key
    const cacheKey = require('node:crypto').createHash('sha256').update(JSON.stringify([
      this.baseUrl, sanitizedOrigin, sanitizedDest, engineMode, radiusKm, minConfidence, geometry
    ])).digest('hex');
    const cacheHit = routeRiskCache.has(cacheKey);
    console.log(`[CACHE CHECK] ${cacheKey} → ${cacheHit ? 'HIT' : 'MISS'}`);

    if (cacheHit) {

      return { ...routeRiskCache.get(cacheKey), cached: true };
    }

    // Single-mode: fewer retries, shorter timeout (fits Render 30s limit)
    // Multi-mode: more retries, longer timeout (route comparison workflow)
    const retries = 2;
    const requestTimeout = useSingleMode ? 18000 : 30000;
    let delay = require("node:crypto").randomInt(300, 900);

    // Choose endpoint
    const endpoint = useSingleMode
      ? `${this.baseUrl}/api/legacy/analyze/v5/single`
      : `${this.baseUrl}/api/legacy/analyze/v5`;

    const payload = {
      origin: sanitizedOrigin,
      destination: sanitizedDest,
      radius_km: radiusKm,
      min_confidence: minConfidence,
    };
    if (useSingleMode) {
      payload.mode = engineMode;
      if (geometry) payload.geometry = geometry;
    }

    const requestStart = Date.now();


    if(this.pausedUntil>Date.now()) throw Error('Geo provider cooling down');
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {

        const response = await axios.post(endpoint, payload, {
          timeout: requestTimeout,
        });

        const modes = response.data?.modes;
        const selected = useSingleMode ? [modes?.[engineMode]] : Object.values(modes || {});
        if (!selected.length || selected.some(r => !r || !Array.isArray(r.events) ||
          (!r.events.length && (r.risk_score != null || r.safety_score != null)) ||
          r.events.some(e => !e || e.seeded || e.provider === 'seed' || e.source === 'seed') ||
          [r.risk_score, r.safety_score].some(v => v != null && !(Number.isFinite(v) && v >= 0 && v <= 1)))) {
          throw Object.assign(new Error('Invalid risk response'), { code: 'INVALID_RISK' });
        }
        if (response.data) {
          const mlDuration = Date.now() - requestStart;
          const recMode = response.data.recommended_mode;
          const recModeData = response.data.modes?.[recMode] || response.data.modes?.[engineMode] || {};
          const timings = response.data.timings || {};

          console.log(`[ML RESPONSE]\nstatus=200\nduration=${mlDuration}ms\nrisk_score=${recModeData.risk_score ?? 'N/A'}\nsafety_score=${recModeData.safety_score ?? 'N/A'}\nrecommended_mode=${recMode}\nalerts=${recModeData.alerts ?? 0}`);
          if (timings.total_ms) {
            console.log(`[ML DURATION]\ngeocoding=${timings.geocoding_ms || 0}ms\nrouting=${timings.route_generation_ms || 0}ms\ndbQuery=${timings.db_query_ms || 0}ms\nzones=${timings.zone_intersection_ms || 0}ms\ntotal=${timings.total_ms}ms`);
          }

          response.data.cached = false;
          response.data.receivedAt = new Date().toISOString();
          if (selected.every(r => Number.isFinite(r.risk_score)) && routeRiskCache.getStats().keys < 512) {
            routeRiskCache.set(cacheKey, response.data);
          }
          return response.data;
        }
      } catch (err) {
        const mlDuration = Date.now() - requestStart;
        console.warn(`[GeoRiskService] Attempt ${attempt} failed (${mlDuration}ms): ${err.message}`);

        // Handle 400 and 422 errors immediately (input/geocoding errors)
        if (err.response && [400, 422].includes(err.response.status)) {
          const detail = err.response.data?.detail || err.response.data?.error || 'Geocoding or validation failed on risk engine';
          console.error(`[GeoRiskService] Input validation/geocoding error (Status ${err.response.status}): ${JSON.stringify(detail)}`);
          throw err;
        }

        if (err.response?.status===429) {
          this.pausedUntil=Date.now()+Math.max(60,Number(err.response.headers?.['retry-after'])||0)*1000;
          throw err;
        }
        const isRetryable = err.code !== 'INVALID_RISK' && (!err.response || [429, 502, 503, 504].includes(err.response.status));
        if (isRetryable && attempt < retries) {
          console.log(`[ML REQUEST RETRY]\nattempt=${attempt + 1}/${retries}\ndelay=${delay}ms\nreason=${err.code || err.response?.status || 'network_error'}`);
          await new Promise(resolve => setTimeout(resolve, delay));
          delay += 2000;
        } else {
          console.error(`[GeoRiskService] Permanent failure querying ${useSingleMode ? 'v5/single' : 'v5'}: ${err.message}`);
          throw err;
        }
      }
    }

    throw new Error('GEO_RISK_ENGINE connection timed out or is unavailable.');
  }

  /**
   * Refreshes aggregated incidents in the background.
   */
  async recentEvents() {
    return require('./routy/gateway').shared('incidents',[this.baseUrl],120000,async()=>{
      const {data}=await axios.get(this.baseUrl+'/recent-incidents',{timeout:2800});
      if(!Array.isArray(data)) throw Error('Unexpected incident response');
      return data.filter(e=>e && !e.seeded && ![e.provider,e.source,e.classification_method].includes('seed')
        && e.headline && /^https?:\/\//i.test(e.source_url) && Number.isFinite(Date.parse(e.published_at)));
    });
  }

  async refreshLiveIncidentsInBackground() {
    const events=await this.recentEvents();
    globalAlertsCache.set('global-alerts',events,900);
    return events;
  }

  async feed() {
    const [events,worker]=await Promise.all([
      this.refreshLiveIncidentsInBackground().catch(()=>null),
      require('./routy/gateway').shared('worker',[this.baseUrl],30000,async()=>{
        const {data}=await axios.get(this.baseUrl+'/worker-status',{timeout:2000});
        return {status:data?.status || 'unknown',completed:data?.completed || null,staleSources:data?.staleSources||[],sources:data?.sources||{},lastSuccess:data?.lastSuccess||{},lastWrite:data?.lastWrite || null};
      }).catch(()=>({status:'unknown'}))
    ]);
    const cached=globalAlertsCache.get('global-alerts');
    return {events:events??cached??[],worker,status:events===null?(cached?.length?'cached':'unavailable'):events.length?'available':'empty'};
  }

  async getLiveIncidents() {
    return (await this.feed()).events;
  }

  async getAlertsAlongRoute(routeCoords) {
    // Recent incident reports, with a bounded cache
    try {
      const liveAlerts = await this.getLiveIncidents();
      const filtered = this.filterAlertsByRoute(liveAlerts, routeCoords);
      if (filtered.length > 0) {
        return filtered.map(a => ({ ...a, sourceType: 'CACHED' }));
      }
    } catch (e) {
      console.log('[ALERTS] Live incidents unavailable, falling back to cache');
    }
    
    // Priority 2: Cached incidents
    const cachedAlerts = this.alertCache.get('global-alerts');
    if (cachedAlerts && cachedAlerts.length > 0) {
      const filtered = this.filterAlertsByRoute(cachedAlerts, routeCoords);
      if (filtered.length > 0) {
        return filtered.map(a => ({ ...a, sourceType: 'CACHED' }));
      }
    }
    
    return [];
  }
  
  filterAlertsByRoute(alerts, routeCoords, radiusKm = 300) {
    if (!routeCoords || routeCoords.length === 0) return [];
    
    const matched = [];
    for (const alert of alerts) {
      const alertCoords = alert.location || alert.coordinates;
      if (!alertCoords) continue;
      
      for (const point of routeCoords) {
        const distance = this.calculateDistance(
          point[0], point[1],
          alertCoords[0], alertCoords[1]
        );
        if (distance <= radiusKm) {
          const cloned = { ...alert, distanceToRoute: Math.round(distance) };
          matched.push(cloned);
          break;
        }
      }
    }
    return matched;
  }

  calculateDistance(lon1, lat1, lat2, lon2) {
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
}

const instance = new GeoRiskService();
instance.sanitizeLocation = sanitizeLocation; // expose for testing
module.exports = instance;
