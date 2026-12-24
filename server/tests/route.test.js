const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.SKIP_BG_REFRESH = 'true';
const graph = require('../services/GraphRoutingEngine');
const scoring = require('../services/RiskScoringEngine');
const track = require('../src/core/services/emailTracking');
const article = require('../utils/publicArticle');
const coords = [[10,20],[11,21]];
const route = (distance, exposure) => ({ distance, exposure, geometry: { coordinates: coords } });

test('disabled and queued email cannot count as sent', () => {
  assert.equal(track({ skipped: true }).status, 'skipped');
  assert.equal(track({ queued: true }).status, 'queued');
  assert.equal(track({ success: true }).status, 'failed');
  assert.equal(track({ success: true, messageId: 'test' }).status, 'sent');
});

test('only comparable route risk can influence ranking', () => {
  assert.equal(graph.rank([route(10, 1), route(12, 0)]).bestRoute.distance, 12);
  assert.equal(graph.rank([route(10, 1), route(12, null)]).basis, 'distance-only');
  assert.equal(graph.valid([[0,0],[180,91]]), false);
});

test('missing, stale or seeded data cannot establish safety', () => {
  const r = scoring.analyzeRisk({ risk: 0, reports: [{ observedAt: '2000-01-01', severity: 'CLEAR' }],
    events: [{ seeded: true, event_id: 'test' }] });
  assert.equal(r.finalScore, null);
  assert.equal(r.factors.traffic.status, 'UNAVAILABLE');
  const now = new Date().toISOString();
  const live = scoring.analyzeRisk({ risk: 90, reports: [{ observedAt: now, severity: 'CAUTION' }],
    events: [{ event_id: 'real', published_at: now }] });
  assert.equal(live.finalScore, 0.9);
});

test('article policy rejects unsafe inputs before networking', async () => {
  for (const url of ['file:///test','http://localhost','https://127.0.0.1/']) await assert.rejects(article(url));
});

test('risk response cache varies on confidence, radius, mode and route', async t => {
  const geo = require('../services/GeoRiskService');
  const post = t.mock.method(require('axios'), 'post', async (_, body) => ({
    data: { modes: { [body.mode]: { risk_score: 0.4, safety_score: 0.6, events: [{ event_id: 'a' }] } } }
  }));
  const run = (...args) => geo.analyzeRoute('Mumbai', 'Dubai', ...args);
  await run('road', 50, 0.2, coords);
  assert.equal((await run('road', 50, 0.2, coords)).cached, true);
  await run('road', 51, 0.2, coords);
  await run('road', 50, 0.3, coords);
  await run('road', 50, 0.2, coords.slice().reverse());
  await run('air', 50, 0.2, coords);
  assert.equal(post.mock.callCount(), 5);
  assert.deepEqual(post.mock.calls[0].arguments[1].geometry, coords);
  post.mock.mockImplementation(async () => ({ data: { modes: { road: {
    risk_score: 0, safety_score: 1, events: []
  } } } }));
  await assert.rejects(run('road', 52, 0.2, coords), /Invalid risk response/);
});

test('refresh tokens are distinct and stored by digest', () => {
  const Auth = require('../src/core/auth/AuthManager');
  const { digest, matches } = require('../src/core/auth/sessionToken');
  const auth = new Auth();
  const first = auth.generateToken({ id: 'user' }, 'refresh');
  const second = auth.generateToken({ id: 'user' }, 'refresh');
  assert.notEqual(first, second);
  assert.ok(matches(digest(first), first));
  assert.ok(!matches(digest(first), second));
});

test('upload signature must agree with requested format', () => {
  const { imageMatches } = require('../middleware/upload');
  const image = { originalname: 'test.png', mimetype: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') };
  assert.ok(imageMatches(image));
  assert.ok(!imageMatches({ ...image, originalname: 'test.jpg' }));
});

test('partial multicast tracks only accepted users', async () => {
  const updates = [];
  await require('../utils/push/fcm').recordPushResults({
    deliveryTracking: { updateMany: async data => updates.push(data) }
  }, 'notice', [{ userId: 'one', token: 'a' }, { userId: 'two', token: 'b' }], { successfulTokens: ['b'] });
  assert.deepEqual(updates[1].where.userId.in, ['two']);
  assert.equal(updates[0].data.sentAt, null);
});

test('job status rejects foreign and ownerless jobs', async t => {
  const path = require.resolve('../services/RiskJobService');
  const request = require('../controller/aiRouteController').getRiskJobStatus;
  const job = { status: 'completed', result: { degraded: true } };
  require.cache[path] = { exports: { getJob: async () => job } };
  t.after(() => { delete require.cache[path]; });
  const response = { status(code) { this.code = code; return this; }, json(body) { return [this.code, body]; } };
  for (const owner of [null, 'another', 'self']) {
    job.ownerId = owner;
    response.code = 200;
    const [code, body] = await request({ user: { id: 'self' }, params: { jobId: 'sample' } }, response);
    assert.equal(code, owner === 'self' ? 200 : 404);
    assert.equal(!!body.result, owner === 'self');
  }
});

test('route choices are unique, ordered by ETA then distance and capped at three',()=>{
  const {fastest}=require('../services/routeOptions');
  const option=(n,duration,distance)=>({duration,distance,geometry:{coordinates:[[0,0],[1,n],[2,2]]}});
  const first=option(1,20,100);
  const result=fastest([option(2,20,110),option(3,30,200),first,first,option(4,40,150)]);
  assert.deepEqual(result.map(r=>[r.id,r.optimal,r.distance]),[[0,true,100],[1,false,110],[2,false,200]]);
  assert.equal(fastest([first,first]).length,1);
  assert.deepEqual(fastest([]),[]);
});

test('marine alternatives follow network paths between the same endpoints',async()=>{
  const Sea=require('../services/SeaRouteProvider');
  const provider=new Sea({findNearest:async(lat,lon)=>({port:{lat,lon}})});
  const {routes}=await provider.getRoutes({startLat:31.2,startLon:121.5,endLat:51.95,endLon:4.1});
  assert.equal(routes.length,3);
  assert.equal(new Set(routes.map(r=>JSON.stringify(r.coords))).size,3);
  for(const route of routes){
    assert.deepEqual(route.coords[0],routes[0].coords[0]);
    assert.deepEqual(route.coords.at(-1),routes[0].coords.at(-1));
    assert.ok(route.distKm>=routes[0].distKm);
  }
});
