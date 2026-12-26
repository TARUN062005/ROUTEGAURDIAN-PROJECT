const test = require('node:test');
const assert = require('node:assert/strict');
const { segments,timeline } = require('../services/intelligence/forecast');
const { crossings,summarize } = require('../services/intelligence/maritime');
const { assess,answer } = require('../services/intelligence/assessment');
const { admit,lookup } = require('../services/intelligence/providers');

test('short arc and duration validation',()=>{
  const rows = segments([[179,0],[-179,0]],3600);
  assert.ok(rows.every(r=>Math.abs(r.lon)>=179 && r.offset>0 && r.offset<3600));
  assert.throws(()=>segments([[1,0],[2,0]],0));
});
test('marine outage and horizon cannot become safe scores',()=>{
  const air=[{hourly:{time:[0],wind_speed_10m:[52],wind_gusts_10m:[60],weather_code:[0]}}];
  const at=(t,w)=>timeline([{offset:0}],t,air,w,0);
  assert.equal(at(0,null).exposure,null);
  assert.equal(at(86400000,undefined).coverage,0);
  assert.equal(assess({weather:at(0,undefined)},0.1).exposure,1);
  assert.equal(assess({weather:at(0,undefined)},null).exposure,null);
});
test('Suez proximity and activity baseline',()=>{
  assert.ok(crossings([[32.44,29],[32.44,32]]).some(p=>p.name==='Suez Canal'));
  const data=Array.from({length:8},(_,i)=>({date:'2026-01-0'+(8-i),n:i?10:2}));
  assert.equal(summarize(data,'n',Date.parse('2026-01-09')).baseline,10);
  assert.equal(summarize(data.slice(1,4),'n',Date.parse('2026-01-09')).baseline,null);
});
test('provider quota and in-flight deduplication',async()=>{
  assert.equal(admit('fixture',13),false);
  let n=0;
  const call=()=>lookup('fixture','k',60000,async()=>++n);
  await Promise.all([call(),call()]);
  assert.equal((await call()).cached,true);
  assert.equal(n,1);
});
test('assistant rejects foreign jobs and scopes active shipments',async()=>{
  const reply=await answer('weather','a',{},['a'.repeat(36)],{getJob:async()=>({ownerId:'b',result:{outlook:{}}})});
  assert.match(reply,/No accessible/);
  await answer('my shipments','a',{shipment:{findMany:async q=>{
    assert.deepEqual(q.where,{userId:'a',status:'active'});return [];
  }}});
});

test('route comparisons require complete evidence and identify ties',async()=>{
  const jobs={getJob:async()=>({ownerId:'a',result:{provenance:{evidenceComplete:true},outlook:{},assessment:{exposure:0.2,activityAlerts:[]}}})};
  const ids=['a'.repeat(36),'b'.repeat(36)];
  assert.match(await answer('lowest risk','a',{},ids,jobs),/routes: 1, 2/);
  assert.match(await answer('lowest risk','a',{},ids.slice(1),jobs),/Insufficient/);
});

test('rate limit pauses further requests across keys for the same provider',async()=>{
  let hits=0;
  const failure=async()=>{hits++; throw {response:{status:429,headers:{'retry-after':'120'}}};};
  for(const id of ['first','second']) assert.equal((await lookup('quota-test',id,1000,failure)).status,'RATE_LIMITED');
  assert.equal(hits,1);
});
