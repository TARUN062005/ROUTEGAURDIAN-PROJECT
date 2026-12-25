// @ts-check
const {z}=require('zod');
const policy=require('./policy');
const text=z.string().trim().min(1).max(500);
const intent=z.object({
  origin:text,destination:text,mode:z.enum(['road','air','sea']),distance:z.number().nonnegative(),
  eta:z.number().nonnegative(),idempotencyKey:z.string().min(12).max(128),
  cargo:text.nullish(),priority:text.nullish(),date:text.nullish(),time:text.nullish(),
  routeGeometry:z.object({coordinates:z.array(z.tuple([z.number().min(-180).max(180),z.number().min(-90).max(90)])).min(2)})
});
/** @param {any} db @param {string} userId @param {unknown} input @param {any} [job] */
async function save(db,userId,input,job) {
  const data=intent.parse(input);
  const id=policy.hash([userId,data.idempotencyKey]).slice(0,24);
  const routeHash=policy.hash(data.routeGeometry.coordinates);
  const result=job?.result;
  if(job && (job.ownerId!==userId || job.status!=='completed' ||
     result?.assessment?.routeId!==routeHash || result.assessment.mode!==data.mode ||
     data.origin!==job.origin || data.destination!==job.destination)) {
    throw Object.assign(Error('Assessment mismatch'),{status:409});
  }
  const assessment=result?.assessment;
  const score=assessment?.riskIndex??null;
  const snapshot={...data,id,userId,routeHash,routeGeometry:{type:'LineString',...data.routeGeometry},
    assessment,assessmentStatus:score==null?'unassessed':'assessed',
    distance:job?.distance??data.distance,eta:job?.duration??data.eta,
    riskScore:score,safetyScore:score==null?null:result.safetyScore??null,
    weatherSummary:result?.aiReport?.weatherImpact??null,riskSummary:assessment?.severity??null,
    aiReport:result?.aiReport?JSON.stringify(result.aiReport):null,
    newsAlerts:result?.events,waypointReports:result?.waypointReports};
  try {return {shipment:await db.shipment.create({data:snapshot}),duplicate:false};}
  catch(error){
    if(error.code!=='P2002')throw error;
    const shipment=await db.shipment.findFirst({where:{id,userId,idempotencyKey:data.idempotencyKey}});
    if(!shipment || ['routeHash','cargo','priority','date','time','origin','destination','mode'].some(k=>
      (snapshot[k]??null)!==(shipment[k]??null)))throw Object.assign(Error('Intent conflict'),{status:409});
    return {shipment,duplicate:true};
  }
}
module.exports={save};
