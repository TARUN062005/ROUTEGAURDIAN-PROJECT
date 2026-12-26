const {warning} = require('../geoCoverage');
const { forecast, segments } = require('./forecast');
const { maritime } = require('./maritime');

async function outlook(path, seconds, mode, departure) {
  try { segments(path, seconds); } catch { return null; }
  const [weather, marine, traffic] = await Promise.all([
    forecast(path, seconds, mode, departure).catch(() => null),
    ['ship','sea'].includes(mode) ? maritime(path).catch(() => null) : null,
    require('../ai/TrafficAgent').sample(path,mode).catch(()=>null)
  ]);
  return { weather, marine, traffic };
}

function assess(plan, geo) {
  const weather = plan?.weather;
  const alerts = [...(plan?.marine?.regions || []), ...(plan?.marine?.ports || [])]
    .filter(p => p.activity?.data?.alert).map(p => p.name);
  const comparable = Number.isFinite(geo) && geo >= 0 && geo <= 1 &&
    weather?.coverage === 1 && Number.isFinite(weather.exposure);
  return { exposure: comparable ? Math.max(geo, weather.exposure) : null,
    activityAlerts: alerts, method:'Higher of geographic risk and weather warning fraction. Activity is context only.' };
}

function evidence(events) {
  return events?.slice(0,3).map(e=>[e.headline,e.provider,e.published_at,
    e.verification_status || 'unverified', e.source_url].filter(Boolean).join(' · ')).join('\n') ||
    'No matching evidence available. Safety unknown.';
}

async function answer(message, userId, prisma, ids, jobs) {
  if (!userId || typeof message !== 'string') return null;
  if (/my (active )?shipments|which shipment/i.test(message)) {
    const rows = await prisma.shipment.findMany({ where:{userId,status:'active'}, take:20,
      orderBy:{createdAt:'desc'},
      select:{origin:true,destination:true,riskScore:true,mode:true,createdAt:true,routeGeometry:true} });
    if (!rows.length) return 'No active shipments found.';
    rows.sort((a,b)=>(b.riskScore ?? -1)-(a.riskScore ?? -1));
    if (/geopolitical|incident|news/i.test(message)) {
      const geo = require('../GeoRiskService');
      const answers = await Promise.all(rows.slice(0,3).map(async r=>{
        const name = r.origin+' → '+r.destination;
        const path = r.routeGeometry?.coordinates;
        if (!require('../GraphRoutingEngine').valid(path)) return name+': geometry unavailable';
        try {
          const result = await geo.analyzeRoute(r.origin,r.destination,r.mode,150,0.2,path);
          const mode = Object.values(result.modes)[0];
          if (mode.geometry_method === 'supplied') return name+' · Geo Engine '+
            (result.analyzed_at || 'time unknown')+(result.cached?' (cached)':'')+'\n'+(mode.truncated ? warning+'\n' : '')+evidence(mode.events);
        } catch { /* expose unavailable status without provider details */ }
        return name+': incident evidence unavailable';
      }));
      return 'Up to three highest saved scores among 20 newest active shipments:\n'+answers.join('\n');
    }
    return 'Saved geographic scores (20 newest active shipments at most, not refreshed):\n' +
      rows.map(r=>r.origin+' → '+r.destination+' · '+(r.riskScore ?? 'unknown')+' · saved '+r.createdAt.toISOString()).join('\n');
  }
  if (!/traffic|congestion|explain|summarize|risk|incidents?|news|waves?|forecast|weather|red sea|chokepoint|delay|safer route|lowest.*risk|compare.*(?:sea|road|air|route)|port activity|wind speed/i.test(message)) return null;
  const reports = [], scores = [];
  const accessible = [...new Set(Array.isArray(ids)?ids.slice(0,3):[])];
  for (const id of accessible) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) continue;
    const job = await jobs.getJob(id);
    if (job?.ownerId !== userId || !job.result?.outlook) continue;
    const { weather:w, marine:m } = job.result.outlook;
    if (/traffic|congestion/i.test(message)) {
      reports.push(job.origin+' → '+job.destination+' · '+require('../ai/TrafficAgent').describe(job.result.outlook.traffic));
      continue;
    }
    const warnings = w?.rows.filter(r=>r.warnings.length).map(r=>r.eta+' '+r.warnings.join(', '));
    const value = job.result.assessment?.exposure;
    const n = reports.length+1;
    scores.push({n,value,distance:job.distance,duration:job.duration,intelligence:job.result});
    const geo = job.result.provenance;
    const red = /red sea/i.test(message);
    const relevant = red ? geo?.events?.filter(e=>/red sea|bab el.mandeb|suez/i.test(e.headline)) : geo?.events;
    reports.push('Route '+n+' · '+job.origin+' → '+job.destination+' · '+job.mode+ (geo?.truncated ? '\n'+warning : '')+
      '\nOpen-Meteo · '+(w?.confidence || 'unavailable')+' · departure '+(w?.departure || 'unknown')+
      '\nWarning share: '+(w?.exposure == null ? 'unknown' : Math.round(w.exposure*100)+'%')+
      ' · coverage '+Math.round((w?.coverage || 0)*100)+'% · +24h: '+
      (w?.laterExposure == null ? 'unknown' : Math.round(w.laterExposure*100)+'%')+
      '\n'+(warnings?.join('\n') || 'No confirmed weather warnings in available samples.')+
      '\nCombined exposure: '+(job.result.assessment?.exposure ?? 'unknown')+
      '\nCorridor matches: '+(m?.regions.map(p=>p.name).join(', ') || 'none confirmed')+
      '\nIMF PortWatch activity declines: '+(job.result.assessment?.activityAlerts?.join(', ') || 'none confirmed')+
      '. No verified delay duration.\nGeo Engine · '+(job.result.analyzedAt || 'time unknown')+
      (geo?.cached?' (cached)':'')+(red?' · Red Sea route headlines only':'')+'\n'+evidence(relevant));
  }
  if (/lowest|safer|compare/i.test(message)) {
    if (scores.some(s=>s.intelligence.provenance?.evidenceComplete !== true)) reports.unshift('Insufficient comparable incident coverage.');
    else if(scores.length>1 && scores.every(s=>Number.isFinite(s.intelligence.riskScore) && Number.isFinite(s.duration))){
      const best=require('../policy').rank(scores);
      reports.unshift('Route '+(best.recommendedIndex+1)+' ranks first by '+best.criterion+'. '+best.tradeoff);
    } else if(scores.length>1 && scores.every(s=>Number.isFinite(s.value))){
      const min=Math.min(...scores.map(s=>s.value));
      reports.unshift('Lowest modeled exposure among supplied routes: '+scores.filter(s=>s.value===min).map(s=>s.n).join(', '));
    } else reports.unshift('Insufficient comparable evidence. Only accessible analyzed routes are shown.');
  }
  return reports.join('\n\n') || 'No accessible route forecast. Analyze a route first.';
}
module.exports = { outlook, assess, answer };
