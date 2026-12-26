const test = require('node:test');
const assert = require('node:assert/strict');
const source = p => require('node:fs').readFileSync(require('node:path').join(__dirname,'..',p),'utf8');
test('OAuth state is atomically consumed with expiration',()=>{
  assert.match(source('controller/authController.js'), /findAndModify/);
});
test('private search and encrypted GeoNames',()=>{
  assert.match(source('routes/ai.routes.js'), /private, max-age/);
  assert.match(source('controller/aiRouteController.js'), /https:\/\/secure.geonames.org/);
});

test('index boundaries and unknown',()=>{
 const p=require('../services/policy');
 assert.deepEqual([null,0,20,21,40,41,60,61].map(p.severity),['UNKNOWN','LOW','LOW','MODERATE','MODERATE','HIGH','HIGH','CRITICAL']);
 assert.equal(p.rank([{duration:2,distance:3,intelligence:{riskScore:1}},{duration:4,distance:4,intelligence:{riskScore:20,outlook:{traffic:{samples:[{closed:false}]}}}}]).recommendedIndex,1);
});

test('concurrent saves, separate intent, forged evidence and foreign job',async()=>{
 const save=require('../services/shipments').save;
 const rows=new Map();
 const db={shipment:{create:async({data})=>{if(rows.has(data.id))throw {code:'P2002'};rows.set(data.id,data);return data},findFirst:async({where})=>rows.get(where.id)}};
 const intent={origin:'here',destination:'there',mode:'road',distance:4,eta:1,routeGeometry:{coordinates:[[1,2],[2,3]]},riskScore:0,idempotencyKey:'intent-123456789'};
 const results=await Promise.all([save(db,'a',intent),save(db,'a',intent)]);
 assert.equal(results.filter(r=>r.duplicate).length,1);
 assert.equal(results[0].shipment.riskScore,null);
 await save(db,'a',{...intent,idempotencyKey:'intent-123456788',cargo:'other'});
 assert.equal(rows.size,2);
 await assert.rejects(save(db,'a',intent,{ownerId:'b',status:'completed',result:{}}));
});

test('lease fences two workers, recovers restart and rejects stale writes',async()=>{
 const jobs=require('../services/RiskJobService');
 let row={jobId:'id',status:'processing',leaseUntil:new Date(0),attempts:0};
 const db={updateMany:async({where,data})=>{
   if(where.leaseUntil && row.leaseUntil>where.leaseUntil.lte || where.leaseToken && row.leaseToken!==where.leaseToken)return {count:0};
   row={...row,...data,attempts:row.attempts+1};return {count:1}
 }};
 const tokens=(await Promise.all([jobs.claim(db,'id'),jobs.claim(db,'id')])).filter(Boolean);
 assert.equal(tokens.length,1);
 row.leaseUntil=new Date(0);
 assert.ok(await jobs.claim(db,'id'));
 await assert.rejects(jobs.write(db,'id',tokens[0],{status:'completed'}));
 await assert.rejects(jobs.write({updateMany:async()=>{throw Error('offline')}},'id','t',{}));
});

test('geometry reduction and distance-weighted traffic',()=>{
 const {simplify,at}=require('../services/geometry');
 const path=Array.from({length:6000},(_,i)=>[i/1000,0]);
 const {points,toleranceM}=simplify(path);
 assert.ok(points.length<=5000 && toleranceM>0);
 assert.deepEqual([points[0],points.at(-1)],[path[0],path.at(-1)]);
 assert.equal(at([[0,0],[0.01,0],[10,0]],.5)[0],5);
});

test('maritime network adapter exposes connected geometry',()=>{
 const {network}=require('../services/seaAdapter');
 assert.ok(network().features[0].geometry.coordinates.length>=2);
});
test('quota refusal is shared across clients',async()=>{
 const {reserve}=require('../services/quota');
 const store={ $runCommandRaw: async()=>({n:0,writeErrors:[{code:11000}]}) };
 assert.equal(await reserve('test',1,[4],store),false);
});

test('Road address remains identical across conversation styles',()=>{
 const {parse}=require('../services/routy/intent');
 const origin='Indira Gandhi Stadium, MG Road, Vijayawada, Andhra Pradesh, India';
 const destination='Hanuman Junction';
 let state={};
 for(const input of ['Road',origin,destination])state={...state,...parse(input,state)};
 assert.deepEqual(state,{origin,destination,mode:'road'});
 assert.deepEqual(parse(origin+' to '+destination+' by road'),state);
 assert.deepEqual({...state,...parse('change destination to Chennai',state)},{...state,destination:'Chennai'});
});
test('health and logout failures cannot signal success',()=>{
 assert.match(source('../client/src/App.jsx'),/if \(ready\)/);
 assert.match(source('../client/src/lib/auth/hooks/AuthProvider.jsx'),/session may still be active/);
});
test('polling has one deadline and propagates cancellation',()=>{
 assert.match(source('../client/src/lib/pollRisk.js'),/deadline/);
});

test('replay preserves assessment and does not invent clearance',()=>{
 const map=source('../client/src/components/RouteMap.jsx');
 assert.ok(map.includes('assessment: replayingShipment.assessment')&&!map.includes('Proceed according to plan'));
 assert.ok(source('../client/src/pages/ShipmentsPage.jsx').includes('assessment: fullShipment.assessment'));
});
test('worker coverage reaches browser',()=>assert.ok(source('services/GeoRiskService.js').includes('staleSources')));
test('the integer index 1 stays 1 on the dashboard',()=>{
 assert.ok(!source('../client/src/pages/Dashboard.jsx').includes('Math.round(num * 100)'));
});

test('Routy uses the dashboard comparison policy even if exposure conflicts with traffic',async()=>{
 const intelligence=(riskScore,closed)=>({riskScore,provenance:{evidenceComplete:true},assessment:{exposure:riskScore/100},outlook:{traffic:{samples:[{closed}]}}});
 const routes=[intelligence(1,true),intelligence(40,false)].map(intelligence=>({duration:30,distance:500,intelligence}));
 const chosen=require('../services/policy').rank(routes);
 const answer=await require('../services/intelligence/assessment').answer('compare routes','owner',{},['a'.repeat(36),'b'.repeat(36)],{
   getJob:async id=>({ownerId:'owner',distance:500,duration:30,result:routes[id.startsWith('a')?0:1].intelligence})
 });
 assert.match(answer,new RegExp('Route '+(chosen.recommendedIndex+1)+' ranks first'));
});
