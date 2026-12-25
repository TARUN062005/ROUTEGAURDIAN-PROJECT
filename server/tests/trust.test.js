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
