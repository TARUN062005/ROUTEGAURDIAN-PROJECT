const test = require('node:test');
const assert = require('node:assert/strict');
const {coverage,warning} = require('../services/geoCoverage');

test('missing coverage is unknown and an explicit cap prevents complete evidence',()=>{
  assert.deepEqual(coverage(),{truncated:null,evidenceCount:null,evidenceComplete:null});
  const mode={risk_score:.2,events:[{}]};
  assert.equal(coverage(mode).evidenceComplete,null);
  assert.equal(coverage({...mode,truncated:false}).evidenceComplete,true);
  assert.equal(coverage({...mode,truncated:true}).evidenceComplete,false);
});

test('route and Routy report capped evidence through HTTP',async t=>{
  process.env.SKIP_BG_REFRESH='true';
  const express=require('express');
  const geo=require('../services/GeoRiskService');
  const jobs=require('../services/RiskJobService');
  const assessment=require('../services/intelligence/assessment');
  const route=require('../controller/aiRouteController');
  const agent=require('../controller/aiAgentController');
  const transport=require('../services/routy/transport');
  const app=express();
  app.use(express.json(),(req,res,next)=>{req.user={id:'fixture'};next();});
  app.post('/risk/analyze',route.analyzeRisk);
  app.post('/agent/chat',transport.stream(agent.agentChat));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await require('node:events').once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const post=async(path,body)=>{
    const res=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal(res.status,200);
    return res.json();
  };
  if(process.env.LOCAL_GEO_SMOKE==='1') geo.baseUrl='http://127.0.0.1:18736';
  else t.mock.method(geo,'analyzeRoute',async()=>({modes:{road:{geometry_method:'supplied',risk_score:.2,safety_score:.8,
    events:[{label:'border_disruption',headline:'Fixture'}],truncated:true}}}));
  t.mock.method(assessment,'outlook',async()=>({weather:{rows:[],coverage:1,exposure:0}}));
  t.mock.method(route,'getWeatherAlongRoute',async()=>[{severity:'LOW'}]);
  t.mock.method(geo,'getAlertsAlongRoute',async()=>[]);
  t.mock.method(jobs,'saveJob',async()=>{});
  let job;
  t.mock.method(jobs,'createJob',async(origin,destination,mode,routeCoords,distance,duration,ownerId)=>{
    job={id:'a'.repeat(36),origin,destination,mode,routeCoords,distance,duration,ownerId,progress:{}};
    job.result=await jobs.runMultiLevelPipeline(job);
    return {jobId:job.id,status:'completed',result:job.result};
  });
  t.mock.method(jobs,'getJob',async id=>id===job.id?job:null);
  const input={origin:'Start',destination:'Finish',mode:'road',routeCoords:[[0,0],[.01,0]],duration:120,distance:1100};
  const {result,jobId}=await post('/risk/analyze',input);
  assert.equal(result.provenance.truncated,true);
  assert.equal(result.provenance.evidenceComplete,false);
  assert.equal(result.provenance.degraded,true);
  assert.ok(result.summary.includes(warning));
  const reply=await post('/agent/chat',{message:'Explain route risk',state:{mode:'road'},jobIds:[jobId]});
  assert.ok(reply.message.includes(warning));
  const ranked=await require('../services/RouteOptimizationService').optimize(
    [{geometry:{coordinates:input.routeCoords},distance:1100,duration:120}],{...input,vehicle:'road'});
  assert.equal(ranked.bestRoute.truncated,true);
  assert.equal(ranked.bestRoute.exposure,null);
  assert.equal(ranked.basis,'distance-only');
  console.log(result.provenance.evidenceCount,warning);
});

test('unknown and capped evidence cannot win a Routy comparison',async()=>{
  const {answer}=require('../services/intelligence/assessment');
  for (const provenance of [undefined,{truncated:true,evidenceComplete:false}]) {
    const jobs={getJob:async()=>({ownerId:'a',result:{provenance,outlook:{},assessment:{exposure:.2}}})};
    const text=await answer('lowest risk','a',{},['a'.repeat(36),'b'.repeat(36)],jobs);
    assert.match(text,/Insufficient comparable/);
    assert.doesNotMatch(text,/ranks first|Lowest modeled/);
  }
});
