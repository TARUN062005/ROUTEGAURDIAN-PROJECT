const { lookup, client, hour } = require('./providers');
const { valid } = require('../GraphRoutingEngine');
const rad = Math.PI / 180;
const wrap = x => (x + 540) % 360 - 180;
function km([a,b], [c,d]) {
  const h = Math.sin((d-b)*rad/2)**2 + Math.cos(b*rad)*Math.cos(d*rad)*Math.sin((c-a)*rad/2)**2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Equal-distance segments. Duration is the provider's estimate in seconds.
function segments(path, seconds) {
  if (!valid(path) || !(Number.isFinite(seconds) && seconds > 0 && seconds <= 86400 * 120)) {
    throw new RangeError('Invalid route geometry or duration');
  }
  const lengths = path.slice(1).map((p,i) => km(path[i],p));
  const distance = lengths.reduce((a,b) => a+b, 0);
  if (!(distance > 0 && distance <= 50000)) throw new RangeError('Invalid route length');
  const count = Math.min(8, Math.max(2, Math.ceil(distance / 100)));
  let i = 0, start = 0;
  return Array.from({ length: count }, (_, j) => {
    const fraction = (j + 0.5) / count;
    const target = distance * fraction;
    while (i < lengths.length - 1 && start + lengths[i] < target) start += lengths[i++];
    const t = (target-start) / lengths[i];
    const [a,b] = path[i], [c,d] = path[i+1];
    return { lon: wrap(a + wrap(c-a)*t), lat: b + (d-b)*t, km: Math.round(target),
      offset: Math.round(seconds * fraction) };
  });
}

const marine = ['wave_height','wave_direction','wave_period','ocean_current_velocity',
  'ocean_current_direction','sea_surface_temperature'];
const wind = ['wind_speed_10m','wind_direction_10m','wind_gusts_10m','weather_code','precipitation'];
function model(points, sea) {
  const params = {
    latitude: points.map(p => p.lat.toFixed(3)).join(','),
    longitude: points.map(p => p.lon.toFixed(3)).join(','),
    hourly: (sea ? marine : wind).join(','), forecast_days: 7, timezone: 'GMT', timeformat: 'unixtime'
  };
  if (!sea) params.wind_speed_unit = 'kmh';
  const base = sea ? 'https://marine-api.open-meteo.com/v1/marine' : 'https://api.open-meteo.com/v1/forecast';
  return lookup(sea ? 'Open-Meteo Marine' : 'Open-Meteo', JSON.stringify(params), 30*60000, async () => {
    const { data } = await client.get(base, { params });
    const rows = Array.isArray(data) ? data : [data];
    if (rows.length !== points.length || rows.some(r => !Array.isArray(r?.hourly?.time) ||
        !r.hourly.time.length || !r.hourly.time.every(Number.isFinite))) return null;
    return rows;
  }, points.length);
}

function sample(row, time, fields) {
  const h = row?.hourly;
  const stamp = Math.round(time / hour) * 3600;
  const i = h?.time?.indexOf(stamp) ?? -1;
  const values = {};
  for (const field of fields) {
    const v = i < 0 ? null : h[field]?.[i];
    const direction = field.includes('direction');
    values[field] = Number.isFinite(v) && (field === 'sea_surface_temperature' ? v >= -5 && v <= 50 :
      v >= 0 && (!direction || v <= 360)) ? v : null;
  }
  return values;
}

function timeline(points, departure, atmosphere, ocean, now = Date.now()) {
  const rows = points.map((p,i) => {
    const eta = departure + p.offset * 1000;
    const at = time => ({ ...sample(atmosphere?.[i], time, wind),
      ...(ocean !== undefined ? sample(ocean?.[i], time, marine) : {}) });
    const forecast = at(eta);
    const warnings = [];
    if (forecast.wave_height >= 3) warnings.push('High waves');
    if (forecast.wind_speed_10m >= 50 || forecast.wind_gusts_10m >= 70) warnings.push('Strong wind');
    if ([95,96,99].includes(forecast.weather_code)) warnings.push('Thunderstorm');
    const covered = forecast.wind_speed_10m != null && forecast.wind_gusts_10m != null &&
      forecast.weather_code != null && (ocean === undefined || forecast.wave_height != null);
    return { ...p, eta: new Date(eta).toISOString(), forecastAt: new Date(Math.round(eta/hour)*hour).toISOString(),
      currentModel: at(now), forecast, warnings, covered };
  });
  const covered = rows.filter(r => r.covered);
  return { departure: new Date(departure).toISOString(), rows,
    coverage: covered.length / rows.length,
    exposure: covered.length ? covered.filter(r => r.warnings.length).length / covered.length : null,
    confidence: !covered.length ? 'UNAVAILABLE' : covered.length < rows.length ? 'PARTIAL' :
      covered.some(r => Date.parse(r.eta) - now > 72*hour) ? 'EXTENDED HORIZON' : 'SHORT HORIZON' };
}

async function forecast(path, seconds, mode, departure = Date.now()) {
  const points = segments(path,seconds);
  const sea = ['ship','sea'].includes(mode);
  const [air, waves] = await Promise.all([model(points,false), sea ? model(points,true) : null]);
  const now = Date.now();
  const make = t => timeline(points,t,air.data,sea ? waves.data : undefined,now);
  const plan = make(departure);
  const later = make(departure + 24*hour);
  const comparable = plan.coverage === 1 && later.coverage === 1;
  return { ...plan, kind:'MODEL_FORECAST', currentModelAt:new Date(Math.round(now/hour)*hour).toISOString(),
    arrival: new Date(departure + seconds*1000).toISOString(),
    delayScenarioHours: 24, laterExposure: comparable ? later.exposure : null,
    delayReducesExposure: comparable ? later.exposure < plan.exposure : null,
    providers:[air,waves].filter(Boolean).map(({provider,checkedAt,status,cached}) => ({provider,checkedAt,status,cached})),
    source:'https://open-meteo.com/', advisory:'Screening thresholds only. No official warning or clearance.' };
}
module.exports = { forecast, timeline, km, segments };
