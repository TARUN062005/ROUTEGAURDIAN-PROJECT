// Run explicitly with node --test tests/trust.mongo.js on an isolated local replica.
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
if(process.env.DATABASE_URL!=='mongodb://127.0.0.1:27963/rgtrust')throw Error('Use isolated local replica');
process.env.SKIP_BG_REFRESH='true';
const {prisma}=require('../utils/dbConnector');
const jobs=require('../services/RiskJobService');
const {save}=require('../services/shipments');
const {reserve}=require('../services/quota');

test('replica: job restart, fencing, assessed snapshots, racing saves and shared quotas',async t=>{
 t.after(()=>prisma.$disconnect());
 const second=new jobs.constructor();
 const owner=randomBytes(12).toString('hex'), coords=[[80,16],[81,17]];
 const departureAt='2030-01-01T00:00:00.000Z';
 jobs.dispatch=()=>{};
 const {jobId}=await jobs.createJob('One','Two','road',coords,100,20,owner,{departureAt});
 const stale=await jobs.claim(prisma.riskJob,jobId);
 assert.equal(await second.claim(prisma.riskJob,jobId),null);
 await prisma.riskJob.updateMany({where:{jobId},data:{leaseUntil:new Date(0)}});
 second.runMultiLevelPipeline=async job=>{
   assert.deepEqual(job.routeCoords,coords);
   return {riskScore:21,safetyScore:79,riskEngineStatus:'COMPLETED'};
 };
 await second.processJob(jobId);
 await assert.rejects(jobs.write(prisma.riskJob,jobId,stale,{status:'failed'}));
 const job=await jobs.getJob(jobId);
 assert.equal(job.status,'completed');
 assert.equal(job.result.assessment.departureAt,departureAt);
 const body={origin:'One',destination:'Two',mode:'road',routeGeometry:{coordinates:coords},
   distance:100,eta:20,idempotencyKey:randomUUID(),riskScore:99};
 const saves=await Promise.all([save(prisma,owner,body,job),save(prisma,owner,body,job)]);
 assert.equal(saves[0].shipment.id,saves[1].shipment.id);
 assert.equal(saves[0].shipment.riskScore,21);
 assert.equal(saves[0].shipment.assessment.severity,'MODERATE');
 const key=randomUUID();
 assert.equal((await Promise.all([reserve(key,1,[1],prisma),reserve(key,1,[1],prisma)])).filter(Boolean).length,1);
});

test('replica: duplicate OAuth code and state rejected without provider calls',async t=>{
 const controller=require('../controller/authController');
 const {digest}=require('../src/core/auth/sessionToken');
 t.after(()=>prisma.$disconnect());
 const code=randomUUID();
 await prisma.$runCommandRaw({insert:'OAuthNonce',documents:[{_id:digest('code:'+code),expiresAt:{$date:new Date(Date.now()+60000).toISOString()}}]});
 let state;
 const res={cookie:(key,value)=>{state=value;},redirect:url=>new URL(url).searchParams.get('error')};
 await controller.googleAuth({headers:{}},res);
 assert.ok(state);
 const callback=()=>controller.googleCallback({query:{state,code},cookies:{oauth_state:state}},res);
 const errors=await Promise.all([callback(),callback()]);
 assert.deepEqual(errors.sort(),['Invalid OAuth state','OAuth code already used']);
});
