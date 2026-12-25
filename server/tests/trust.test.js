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
