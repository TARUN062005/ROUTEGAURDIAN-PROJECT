const axios = require('axios');
const cache = new Map();
const pending = new Map();
const calls = new Map();
const health = {};
const cooldown = new Map();
const hour = 3600000;

function admit(provider, units, now = Date.now()) {
  const key = provider.startsWith('Open-Meteo') ? 'weather' : provider;
  const limits = key === 'weather' ? [300, 2400, 4800] : [12, 150, 800];
  const log = (calls.get(key) || []).filter(x => now - x.time < 24 * hour);
  if ([60000, hour, 24 * hour].some((window, i) =>
    log.reduce((n, x) => n + (now - x.time < window ? x.units : 0), units) > limits[i])) return false;
  log.push({ time: now, units });
  calls.set(key, log);
  return true;
}

async function lookup(provider, key, ttl, fn, units = 1) {
  const {record}=require('../routy/gateway');
  const id = provider + ':' + key;
  const prior = cache.get(id);
  if (prior?.expires > Date.now()) { record(provider,'hits');return { ...prior.value, cached: true }; }
  if (pending.has(id)) {record(provider,'joined'); return pending.get(id);}
  const group=provider.startsWith('Open-Meteo')?'weather':provider;
  const quota=require('../quota');
  const load = async () => {
    let status = 'UNAVAILABLE';
    for (let attempt = 0; attempt < 2; attempt++) {
      if (cooldown.get(provider) > Date.now() || !admit(provider, units) ||
        !await quota.reserve(group,units,group==='weather'?[300,2400,4800]:[12,150,800])) { record(provider,'limited');status = 'RATE_LIMITED'; break; }
      try {
        const started=Date.now();
        record(provider,'calls');
        let data;
        try { data=await fn(); }
        finally { record(provider,'samples',Date.now()-started); }
        if (data == null) break;
        const checkedAt = new Date().toISOString();
        health[provider] = { status: 'AVAILABLE', checkedAt };
        return { provider, data, checkedAt, cached: false, status: 'AVAILABLE' };
      } catch (err) {
        record(provider,'failures');
        const code = err.response?.status || err.code;
        if (code === 429) {
          status = 'RATE_LIMITED';
          const retry = err.response?.headers?.['retry-after'];
          const until = Number.isFinite(Number(retry)) ? Date.now()+Number(retry)*1000 : Date.parse(retry);
          cooldown.set(provider, Math.max(Date.now()+60000, until || 0));
          await quota.cooldown(group,cooldown.get(provider));
        }
        if (attempt || ![502, 503, 504, 'ECONNRESET'].includes(code)) break;
        await new Promise(resolve => setTimeout(resolve, 400 * 2 ** attempt));
      }
    }
    const checkedAt = new Date().toISOString();
    health[provider] = { status, checkedAt };
    return { provider, data: null, checkedAt, cached: false, status };
  };
  const request = load().then(value => {
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(id, { value, expires: Date.now() + (value.data ? ttl : 60000) });
    return value;
  }).finally(() => pending.delete(id));
  pending.set(id, request);
  return request;
}

const client = axios.create({ timeout: 7000, maxRedirects: 0, maxContentLength: 4000000 });
module.exports = { client, lookup, admit, health, hour };
