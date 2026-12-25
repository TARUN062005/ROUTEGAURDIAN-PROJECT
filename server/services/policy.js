// @ts-check
const {z}=require('zod');
const VERSION='risk-v1';
const hash = /** @param {unknown} value */ value => require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');
/** @param {number|null} value */
function severity(value) {
  return value == null || !Number.isFinite(value) ? 'UNKNOWN' :
    value<=20?'LOW':value<=40?'MODERATE':value<=60?'HIGH':'CRITICAL';
}
const status=z.enum(['ok','partial','unavailable','stale','not_applicable']);
const schema=z.object({
 assessmentId:z.string(),routeId:z.string(),mode:z.string(),departureAt:z.string().datetime().nullable(),
 assessedAt:z.string().datetime(),riskIndex:z.number().min(0).max(100).nullable(),
 severity:z.enum(['UNKNOWN','LOW','MODERATE','HIGH','CRITICAL']),
 coverage:z.record(status),observedAt:z.record(z.string().nullable()),
 dominantFactor:z.string().nullable(),policyVersion:z.literal(VERSION)
});
/** @param {any} job @param {any} intel */
function snapshot(job,intel) {
 const score=intel.riskScore??null;
 const {traffic,weather}=intel.outlook||{};
 const mode=normalize(job.mode);
 const geo=score==null?'unavailable':intel.provenance?.degraded?'partial':'ok';
 const coverage={geography:geo, weather:weather?.coverage===1?'ok':weather?.coverage?'partial':'unavailable',
    traffic:mode!=='road'?'not_applicable':traffic?.status==='AVAILABLE'?'ok':traffic?.samples?.length?'partial':'unavailable'};
 return {...intel.assessment,toleranceM:job.toleranceM||0,...schema.parse({assessmentId:job.id,routeId:job.originalHash||hash(job.routeCoords||null),
   mode,departureAt:job.departureAt??null,assessedAt:new Date().toISOString(),riskIndex:score,severity:severity(score),
   coverage,observedAt:{geography:intel.analyzedAt??null,traffic:traffic?.checkedAt??null,weather:weather?.providers?.[0]?.checkedAt??null},
   dominantFactor:score==null?null:weather?.coverage===1&&weather.exposure*100>score?'weather':'geography',policyVersion:VERSION})};
}
/** @param {string} mode */
function normalize(mode){return ['sea','ship'].includes(mode)?'sea':mode==='air'?'air':'road';}
/** @param {any} intel */
function closureRank(intel){
 const t=intel.outlook?.traffic;
 if(t?.samples?.some(p=>p.closed===true))return 2;
 return t?.status!=='PARTIAL' && t?.samples?.length && t.samples.every(p=>p.closed===false)?0:2;
}
exports.hash=hash;
exports.normalize=normalize;
exports.severity=severity;
exports.snapshot=snapshot;
exports.VERSION=VERSION;
/** @param {any[]} routes */
exports.rank = routes => {
  const complete=routes.every(r=>Number.isFinite(r.intelligence?.assessment?.exposure) && r.intelligence.assessment.exposure>=0 && r.intelligence.assessment.exposure<=1);
  const scored=routes.map((r,index)=>({
    index, duration:r.duration, distance:r.distance,
    hazard:complete?r.intelligence.assessment.exposure*100:r.intelligence.riskScore,
    closure:closureRank(r.intelligence)
  }));
  const best=scored.sort((a,b)=>Number(a.closure)-Number(b.closure)||a.hazard-b.hazard||
    a.duration-b.duration||a.distance-b.distance)[0];
  return {source:'Risk comparison',criterion:complete?'closure, combined exposure, time, distance':'closure, geography, time, distance',policyVersion:VERSION,recommendedIndex:best.index,
    label:best.index?'Alternative '+best.index:'Fastest estimate',
    reasoning:(complete?'Combined weather and geographic exposure':'Geographic risk')+
      ' '+Math.round(best.hazard)+'/100 · '+Math.round(best.distance/1000)+' km.',
    tradeoff:(complete?'':'Weather coverage incomplete. ')+
      (routes.some(r=>r.intelligence.outlook?.traffic?.samples?.some(p=>p.closed===true))?'Nearby closure reports need verification. ':'')+
      'Complete samples with no closures rank before unknown traffic, then lower exposure and shorter time.'};
};
