const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { searchAddresses, findRoadPlaces } = require('../services/roadPlaces');
const { roadRoutes } = require('../services/roadRouting');
const points = [[10, 20], [11, 22]];
const previousKey = process.env.TOMTOM_API_KEY;
test.beforeEach(() => { process.env.TOMTOM_API_KEY = 'test'; });
test.afterEach(() => {
  if (previousKey === undefined) delete process.env.TOMTOM_API_KEY;
  else process.env.TOMTOM_API_KEY = previousKey;
});

test('Routy keeps both selected addresses on outage and retries the same coordinates', async t => {
  const { agentChat } = require('../controller/aiAgentController');
  const routes = require('../controller/aiRouteController');
  const compute = t.mock.method(routes, 'computeRouteInternal', async () => { throw { status: 503 }; });
  const save = t.mock.method(require('../services/shipments'), 'save', async () => ({}));
  let state = {
    mode: 'road', origin: 'A Street', destination: 'B Street',
    confirmedSource: { display_name: 'A Street', lat: 20, lon: 10 },
    confirmedDest: { display_name: 'B Street', lat: 22, lon: 11 }
  };
  for (let i = 0; i < 2; i++) {
    await agentChat({ body: { message: 'confirm', state } }, {
      locals: { progress() {} },
      json(result) {
        assert.match(result.message, /retry/);
        state = result.state;
      }
    });
    assert.equal(state.mode, 'road');
    assert.equal(state.currentStep, 'confirm');
    assert.deepEqual(compute.mock.calls[i].arguments.slice(0, 5), [20, 10, 22, 11, 'truck']);
  }
  assert.equal(save.mock.callCount(), 0);
});

test('truck routing requests real alternatives, preserves duration and converts coordinates', async t => {
  t.mock.method(axios, 'get', async () => ({ data: { routes: [{
    summary: { lengthInMeters: 1000, travelTimeInSeconds: 135 },
    legs: [{ points: points.map(([longitude, latitude]) => ({ longitude, latitude })) }]
  }] } }));
  const [route] = await roadRoutes(points, 'truck', false);
  const [url, options] = axios.get.mock.calls[0].arguments;
  assert.match(url, /20,10:22,11/);
  assert.equal(options.params.travelMode, 'truck');
  assert.equal(options.params.maxAlternatives, 2);
  assert.equal(route.duration, 135);
  assert.deepEqual(route.geometry.coordinates, points);
});

test('outage falls back to OSRM without nearest or artificial via points', async t => {
  t.mock.method(axios, 'get', async url => {
    if (url.includes('tomtom')) throw Error('timeout');
    return { data: { routes: [{ geometry: { coordinates: points }, distance: 1000, duration: 100 }] } };
  });
  const [route] = await roadRoutes(points, 'truck', false);
  assert.equal(route.geometryMethod, 'osrm');
  assert.equal(axios.get.mock.callCount(), 2);
  assert.match(axios.get.mock.calls[1].arguments[0], /driving\/10,20;11,22$/);
  assert.equal(axios.get.mock.calls[1].arguments[1].params.alternatives, 3);
});

test('autocomplete accepts local scripts and house numbers without querying Nominatim', async t => {
  const q = '१२ मार्ग';
  t.mock.method(axios, 'get', async url => {
    if (url.includes('tomtom')) throw Error('offline');
    const feature = { properties: { housenumber: '१२', street: 'मार्ग' },
      geometry: { coordinates: points[0] } };
    return { data: { features: [feature, feature] } };
  });
  const places = await findRoadPlaces(q, 5, true);
  assert.deepEqual(places.map(p => p.display_name), [q]);
  assert.equal(places[0].lon, points[0][0]);
  assert.ok(axios.get.mock.calls.every(c => !c.arguments[0].includes('nominatim')));
  axios.get.mock.mockImplementation(async () => { throw Error('offline'); });
  assert.deepEqual(await findRoadPlaces(q + 'x', 5, true), []);
});

test('rank up to three distinct provider routes without padding missing choices', async t => {
  delete process.env.TOMTOM_API_KEY;
  const routes = [6, 4, 3, 3, 5].map(duration => ({
    duration, distance: duration * 100,
    geometry: { type: 'LineString', coordinates: [points[0], [duration, duration], points[1]] }
  }));
  t.mock.method(axios, 'get', async () => ({ data: { routes } }));
  const result = await roadRoutes(points, 'car', false);
  assert.deepEqual(result.map(r => r.duration), [3, 4, 5]);
  assert.deepEqual(result.map(r => r.optimal), [true, false, false]);
  routes.splice(1);
  assert.equal((await roadRoutes(points, 'car', false)).length, 1);
});

test('distinguish an outage from an explicit rejection of a truck route', async t => {
  t.mock.method(axios, 'get', async () => { throw Error('offline'); });
  await assert.rejects(roadRoutes(points, 'truck'), { status: 503 });
  axios.get.mock.mockImplementation(async () => ({ data: { routes: [] } }));
  await assert.rejects(roadRoutes(points, 'truck'), { status: 404 });
  assert.equal(axios.get.mock.callCount(), 3);
});

test('address results retain street and district, exclude invalid coordinates', async t => {
  t.mock.method(axios, 'get', async () => ({ data: { results: [
    { position: { lat: 20, lon: 10 }, address: { freeformAddress: 'Example Road, District A' } },
    { position: { lat: 200, lon: 10 }, address: { freeformAddress: 'Invalid' } }
  ] } }));
  const places = await searchAddresses('Example Road', 5);
  assert.deepEqual(places.map(p => p.display_name), ['Example Road, District A']);
});
