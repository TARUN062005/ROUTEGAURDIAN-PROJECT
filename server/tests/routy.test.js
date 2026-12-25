const test=require('node:test');
const assert=require('node:assert/strict');
const axios=require('axios');
const {parse}=require('../services/routy/intent');
const {shared,explain,snapshot}=require('../services/routy/gateway');
const {answer}=require('../services/intelligence/assessment');

test('cargo, mode, date, priority and endpoints in one message',()=>{
  assert.deepEqual(parse('Ship 10 tons of steel from Mumbai to Dubai by sea tomorrow at 09:00 urgent',{},new Date('2026-01-31T12:00Z')),
    {cargo:'10 tons of steel',origin:'Mumbai',destination:'Dubai',mode:'sea',date:'2026-02-01',time:'09:00',priority:'urgent'});
});
test('single cities, corrections and mode changes preserve other fields',()=>{
  assert.deepEqual(parse('New York',{mode:'road'}),{origin:'New York'});
  assert.deepEqual(parse('Actually, change destination to Los Angeles'),{destination:'Los Angeles'});
  assert.deepEqual(parse('switch to air'),{mode:'air'});
  assert.deepEqual(parse('Mumbai to Pune by road'),{origin:'Mumbai',destination:'Pune',mode:'road'});
  assert.deepEqual(parse('hello world'),{});
});
test('cache coalesces concurrent requests and isolates mutable responses',async()=>{
  let calls=0;
  const load=()=>shared('test',[1],500,async()=>({n:++calls}));
  const [a,b]=await Promise.all([load(),load()]);
  a.n=100;
  assert.equal(b.n,1);
  assert.equal((await load()).n,1);
  assert.equal(calls,1);
});
test('rejected requests are never cached',async()=>{
  await assert.rejects(shared('fail',[],100,async()=>{throw Error('offline')}));
  assert.equal(await shared('fail',[],100,async()=>42),42);
});
test('other users reports are excluded',async()=>{
  const text=await answer('explain risk','me',{},['a'.repeat(36)],{getJob:async()=>({ownerId:'other',result:{outlook:{}}})});
  assert.match(text,/No accessible/);
});
test('provider cache, per-user budget and 429 cooldown use no live quota',async t=>{
  process.env.ROUTY_PROVIDER='gemini';
  process.env.GEMINI_API_KEY='test';
  const post=t.mock.method(axios,'post',async()=>({data:{candidates:[{content:{parts:[{text:'[2]'}]}}]}}));
  const report='Route 1\nweather\nrisk';
  for(let n=0;n<6;n++) await explain('a','why '+Math.max(n-1,0),report);
  assert.equal(post.mock.callCount(),4);
  post.mock.mockImplementation(async()=>{throw {response:{status:429}}});
  assert.equal(await explain('b','why',report),report);
  assert.equal(await explain('c','why',report),report);
  assert.equal(post.mock.callCount(),5);
  assert.ok(snapshot().find(row=>row.name==='gemini').cooldownSeconds>0);
});
test('Ollama cannot insert unsupported claims',async t=>{
  process.env.ROUTY_PROVIDER='ollama';
  process.env.OLLAMA_MODEL='test';
  t.mock.method(axios,'post',async()=>({data:{response:'["invented"]'}}));
  assert.equal(await explain('b','why','a\nb\nc'),'a\nb\nc');
});

test('invalid credential disables repeat requests until restart',async t=>{
  process.env.ROUTY_PROVIDER='ollama';
  process.env.OLLAMA_MODEL='test';
  const gPath=require.resolve('../services/routy/gateway');
  delete require.cache[gPath];
  const g=require(gPath);
  const post=t.mock.method(axios,'post',async()=>{throw {response:{status:401}}});
  const report='a\nb\nc';
  assert.equal(await g.explain('a','why',report),report);
  assert.equal(g.snapshot()[0].credentialRejected,true);
  assert.equal(await g.explain('b','why',report),report);
  assert.equal(post.mock.callCount(),1);
});

test('month date and express priority are captured separately',()=>{
  assert.deepEqual(parse('Mumbai to Dubai by sea on June 15 express',{},new Date('2026-12-01T12:00Z')),
    {origin:'Mumbai',destination:'Dubai',mode:'sea',date:'2027-06-15',priority:'express'});
});

test('street names and postcodes fill the requested slot without changing mode',()=>{
  const stadium='indira gandhi stadium, MG Road, Vijayawada Urban, Krishna Lanka, Vijayawada, Vijayawada Urban, NTR, Andhra Pradesh, 520001, India';
  assert.deepEqual(parse(stadium,{mode:'road'}),{origin:stadium});
  assert.deepEqual(parse(stadium,{mode:'road',origin:'Hanuman Junction'}),{destination:stadium});
  assert.deepEqual(parse('MG Road',{mode:'road'}),{origin:'MG Road'});
  assert.deepEqual(parse('by road',{mode:'sea'}),{mode:'road'});
});

test('AI tool selection accepts only read-only actions and rejects out-of-range output',async t=>{
  delete require.cache[require.resolve('../services/routy/gateway')];
  const gateway=require('../services/routy/gateway');
  process.env.ROUTY_PROVIDER='ollama';
  process.env.OLLAMA_MODEL='test';
  const mock=t.mock.method(axios,'post',async()=>({data:{response:'[3]'}}));
  assert.equal(await gateway.classify('u','Will it rain?'),'weather');
  mock.mock.mockImplementation(async()=>({data:{response:'[99]'}}));
  assert.equal(await gateway.classify('u','do something'),null);
});
