const test=require('node:test');
const assert=require('node:assert/strict');
process.env.SKIP_BG_REFRESH='true';
const axios=require('axios');
const geo=require('../services/GeoRiskService');
const traffic=require('../services/ai/TrafficAgent');

test('seeded and unsourced items never enter the feed',async t=>{
  const valid={published_at:new Date().toISOString(),headline:'Test',source_url:'https://example.org/a'};
  t.mock.method(axios,'get',async()=>({data:[{...valid,seeded:true},{...valid,source:'seed'},{...valid,source_url:null},valid]}));
  assert.deepEqual(await geo.recentEvents(),[valid]);
});

test('preview never creates events on an empty feed',async t=>{
  t.mock.method(geo,'feed',async()=>({events:[],status:'empty',worker:{status:'recent'}}));
  const res={set(){return this},json(d){return d}};
  const result=await require('../controller/authController').getIntelligencePreview({},res);
  assert.deepEqual(result.incidents,[]);
  assert.equal(result.status,'empty');
});

test('traffic distinguishes unavailable, partial data and confirmed closure samples',async t=>{
  const path=[[0,0],[1,1],[2,2],[3,3],[4,4]];
  const {client}=require('../services/intelligence/providers');
  delete process.env.TOMTOM_API_KEY;
  assert.equal((await traffic.sample(path,'truck')).score,null);
  process.env.TOMTOM_API_KEY='test';
  t.mock.method(client,'get',async(url,{params})=>({data:Math.abs(parseFloat(params.point)-2)<0.05?{}:{
    flowSegmentData:{currentSpeed:0,freeFlowSpeed:30,roadClosure:true}}}));
  const result=await traffic.sample(path,'truck');
  assert.equal(result.status,'PARTIAL');
  assert.match(traffic.describe(result),/closure reported/);
  assert.equal(await traffic.sample(path,'ship'),null);
});

test('comparison uses full weather exposure and flags reported closures',async()=>{
  const api=require('../controller/aiRouteController');
  const route=(riskScore,exposure,closed=false)=>({duration:100,distance:1000,intelligence:{
    riskScore,assessment:{exposure},outlook:{traffic:{samples:[{closed}]}}}});
  const choose=async routes=>{
    let result;
    await api.compareRoutes({body:{routes},user:{id:'qa'}},{json:d=>{result=d;}});
    return result.recommendation?.recommendedIndex;
  };
  assert.equal(await choose([route(10,.9),route(25,.3)]),1);
  assert.equal(await choose([route(10,.1,true),route(25,.3)]),1);
  assert.equal(await choose([route(10,null),route(25,.3)]),0);
  assert.equal(await choose([route(null,null),route(25,.3)]),undefined);
});

test('malformed airport refresh is rejected before writing',()=>{
  assert.throws(()=>require('../services/referenceData').replace('unused',Buffer.from('not a csv'),'latitude_deg'));
});

test('UAE port names and coordinates come from the reference CSV',async()=>{
  const Port=require('../services/PortResolver');
  const ports=new Port();
  ports.downloadUrl='http://127.0.0.1:1/';
  for(const [query,id] of [['Dubai','AE DXB'],['Jebel Ali','AE JEA']]){
    const hits=await ports.searchByName(query,10);
    const record=hits.find(r=>r.unlocode===id);
    assert.ok(record,query);
    assert.ok(Number.isFinite(record.lat) && Number.isFinite(record.lon));
  }
  assert.ok(ports.dataset.version);
});
