import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import {
  CallbackPayloadError,
  CallbackPublicKey,
  CallbackVerificationError,
  CallbackVerifier,
} from '../dist/esm/index.js';
import { BODY, HOST, METHOD, PUBLIC_KEY, REQUEST_TARGET, TIMESTAMP, goldenRequest } from './fixtures.mjs';

function verifier(now = Number(TIMESTAMP), window = 300) {
  return new CallbackVerifier(new CallbackPublicKey(PUBLIC_KEY), {
    freshnessWindowSeconds: window,
    clock: () => now,
  });
}

test('backend-derived RSA-SHA256 golden vector verifies before typed parsing', () => {
  const verified = verifier().verify(goldenRequest());
  assert.equal(
    verified.canonicalRequest.toString(),
    `v1\n${TIMESTAMP}\nPOST\nmerchant.example\n${REQUEST_TARGET}\n${BODY}`,
  );
  const payload = verified.jsonPayload();
  assert.equal(payload.result, 'sent');
  assert.equal(payload.pending, false);
  assert.equal(payload.valueCoin, '100.00');
  assert.equal(payload.valueForwardedCoin, '98.80');
});

test('callback keys accept supported RSA public PEM encodings', () => {
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spki = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const pkcs1 = publicKey.export({ type: 'pkcs1', format: 'pem' }).toString();

  assert.equal(new CallbackPublicKey(spki).pem, spki);
  assert.equal(new CallbackPublicKey(pkcs1).pem, pkcs1);
});

test('callback keys reject private, encrypted, non-RSA, mixed, and malformed material without disclosure', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const { publicKey: ecPublicKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const rejected = [
    privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
    privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    privateKey
      .export({
        type: 'pkcs8',
        format: 'pem',
        cipher: 'aes-256-cbc',
        passphrase: 'synthetic-test-passphrase',
      })
      .toString(),
    ecPublicKey.export({ type: 'spki', format: 'pem' }).toString(),
    publicKey.export({ type: 'spki', format: 'pem' }).toString() +
      privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    '-----BEGIN PUBLIC KEY-----\nmalformed\n-----END PUBLIC KEY-----\n',
  ];

  for (const material of rejected) {
    let error;
    try {
      new CallbackPublicKey(material);
      assert.fail('Expected callback key rejection.');
    } catch (caught) {
      assert.ok(caught instanceof CallbackVerificationError);
      error = caught;
    }
    assert.equal(error.message, 'The callback verification key must be a supported RSA public key.');
    assert.equal(error.message.includes(material), false);
    assert.equal(error.message.includes('synthetic-test-passphrase'), false);
  }
});

test('timestamp window includes both 300-second boundaries', () => {
  assert.doesNotThrow(() => verifier(Number(TIMESTAMP) + 300).verify(goldenRequest()));
  assert.doesNotThrow(() => verifier(Number(TIMESTAMP) - 300).verify(goldenRequest()));
});

test('timestamps outside either boundary and windows over backend maximum fail', () => {
  assert.throws(() => verifier(Number(TIMESTAMP) + 301).verify(goldenRequest()), /freshness/u);
  assert.throws(() => verifier(Number(TIMESTAMP) - 301).verify(goldenRequest()), /freshness/u);
  assert.throws(() => verifier(Number(TIMESTAMP), 301), CallbackVerificationError);
});

test('tampered bytes, request target, host, and malformed signatures fail closed', () => {
  assert.throws(() => verifier().verify(goldenRequest({ rawBody: Buffer.from(`${BODY}\n`) })), /signature is invalid/u);
  assert.throws(
    () => verifier().verify(goldenRequest({ requestTarget: `${REQUEST_TARGET}&changed=1` })),
    /signature is invalid/u,
  );
  assert.throws(() => verifier().verify(goldenRequest({ host: 'merchant.example:443' })), /hostname/u);
  assert.throws(() => verifier().verify(goldenRequest({ signature: 'not+base64!' })), /strict Base64/u);
  assert.throws(() => verifier().verify(goldenRequest({ timestamp: '9'.repeat(20) })), /timestamp/u);
});

test('malformed canonical inputs and invalid verification clocks fail closed', () => {
  assert.throws(() => verifier().verify(goldenRequest({ rawBody: 'not-a-buffer' })), /raw request Buffer/u);
  assert.throws(() => verifier().verify(goldenRequest({ method: 'POST\nGET' })), /method/u);
  assert.throws(() => verifier().verify(goldenRequest({ host: 'user@merchant.example' })), /hostname/u);
  assert.throws(() => verifier().verify(goldenRequest({ requestTarget: 'https://merchant.example/' })), /target/u);
  assert.throws(() => verifier().verify(goldenRequest({ requestTarget: '/callback#fragment' })), /target/u);

  const invalidClockVerifier = new CallbackVerifier(new CallbackPublicKey(PUBLIC_KEY), {
    clock: () => Number.NaN,
  });
  assert.throws(() => invalidClockVerifier.verify(goldenRequest()), /clock/u);
});

test('verified callback returns defensive raw-body copies', () => {
  const request = goldenRequest();
  const verified = verifier().verify(request);
  request.rawBody.fill(0);
  const firstCopy = verified.rawBody();
  assert.equal(firstCopy.toString(), BODY);
  firstCopy.fill(0);
  assert.equal(verified.rawBody().toString(), BODY);
});

test('verified malformed and inconsistent JSON cannot become a typed payload', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const ephemeralVerifier = new CallbackVerifier(
    new CallbackPublicKey(publicKey.export({ type: 'spki', format: 'pem' }).toString()),
    { clock: () => 1 },
  );

  const verifyBody = (body) => {
    const canonical = Buffer.concat([Buffer.from('v1\n1\nPOST\nmerchant.example\n/callback\n'), body]);
    return ephemeralVerifier.verify({
      timestamp: '1',
      signature: sign('RSA-SHA256', canonical, privateKey).toString('base64'),
      method: 'POST',
      host: 'merchant.example',
      requestTarget: '/callback',
      rawBody: body,
    });
  };

  assert.throws(() => verifyBody(Buffer.from('{')).jsonPayload(), CallbackPayloadError);
  const inconsistentBody = Buffer.from(BODY.replace('"value_coin":"100.00"', '"value_coin":"99.00"'));
  assert.throws(() => verifyBody(inconsistentBody).jsonPayload(), /aliases/u);
});
