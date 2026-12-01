const assert = require('node:assert/strict');
const test = require('node:test');
const sdk = require('../dist/cjs/index.js');

test('CommonJS export loads the public API', () => {
  assert.equal(typeof sdk.CryptPaysClient, 'function');
  assert.equal(typeof sdk.CallbackVerifier, 'function');
  assert.equal(sdk.CallbackLifecycle.Pending, 'pending');
  assert.equal(sdk.CallbackLifecycle.Confirmed, 'sent');
  assert.equal(typeof sdk.RetryPolicy.safeReads, 'function');
});
