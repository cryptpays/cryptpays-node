import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  ApiError,
  CallbackLifecycle,
  CallbackPayloadError,
  CallbackPublicKey,
  CallbackTransport,
  CallbackVerificationError,
  CallbackVerifier,
  CryptPaysClient,
  HttpError,
  InvalidArgumentError,
  MalformedResponseError,
} from '../dist/esm/index.js';

const fixture = JSON.parse(await readFile(new URL('./fixtures/conformance-v1.json', import.meta.url), 'utf8'));

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function mockFetch(sequence, requests = []) {
  let index = 0;
  return async (input, init) => {
    requests.push({ input: String(input), init });
    const response = sequence[index++];
    if (response === undefined) throw new Error('Unexpected request');
    return response.clone();
  };
}

function fixtureVerifier(now = Number(fixture.callbacks.timestamp)) {
  return new CallbackVerifier(new CallbackPublicKey(fixture.callbacks.public_key_pem), {
    clock: () => now,
  });
}

function fixtureRequest(vector, overrides = {}) {
  return {
    timestamp: fixture.callbacks.timestamp,
    signature: vector.signature,
    method: vector.method,
    host: vector.host,
    requestTarget: vector.request_target,
    rawBody: Buffer.from(vector.raw_body_base64, 'base64'),
    ...overrides,
  };
}

const syntheticKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const syntheticVerifier = new CallbackVerifier(
  new CallbackPublicKey(syntheticKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString()),
  { clock: () => Number(fixture.callbacks.timestamp) },
);

function verifySynthetic({
  method = 'POST',
  host = 'Merchant.Example',
  requestTarget = '/callbacks/cryptpays',
  rawBody = Buffer.alloc(0),
} = {}) {
  const normalizedMethod = method.toUpperCase();
  const normalizedHost = host.toLowerCase();
  const canonical = Buffer.concat([
    Buffer.from(`v1\n${fixture.callbacks.timestamp}\n${normalizedMethod}\n${normalizedHost}\n${requestTarget}\n`),
    rawBody,
  ]);
  return syntheticVerifier.verify({
    timestamp: fixture.callbacks.timestamp,
    signature: sign('RSA-SHA256', canonical, syntheticKeys.privateKey).toString('base64'),
    method,
    host,
    requestTarget,
    rawBody,
  });
}

test('shared API fixtures preserve nullable minimums, reuse identity, additions, and structured errors', async () => {
  const api = fixture.api;
  const callbackUrl = api.payment_creation_response.callback_url;
  const addressOut = api.payment_creation_response.address_out;
  const requests = [];
  const client = new CryptPaysClient({
    fetch: mockFetch(
      [
        jsonResponse(api.catalog_response),
        jsonResponse(api.currency_info_nullable_minimum),
        jsonResponse(api.payment_creation_response),
        jsonResponse(api.payment_reuse_response),
        jsonResponse(api.structured_error.body, api.structured_error.http_status),
      ],
      requests,
    ),
  });

  const catalog = await client.listCurrencies();
  assert.equal(catalog.bep20_usdt.minimum, null);
  assert.equal(catalog.bep20_usdt.additional.additive_catalog_field, 'preserved');

  const info = await client.getCurrencyInfo('bep20_usdt');
  assert.equal(info.minimumTransaction, null);
  assert.equal(info.additional.additive_info_field, 'preserved');

  const paymentRequest = { ticker: 'bep20_usdt', callbackUrl, addressOut };
  const created = await client.createPayment(paymentRequest);
  const reused = await client.createPayment(paymentRequest);
  assert.equal(created.addressIn, reused.addressIn);
  assert.equal(created.additional.additive_payment_field, 'preserved');
  assert.equal(requests.filter((request) => request.init.method === 'POST').length, 2);

  await assert.rejects(
    () => client.getCurrencyInfo('invalid'),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 422);
      assert.equal(error.apiCode, 1001);
      assert.equal(error.error, 'VALIDATION_ERROR');
      assert.equal(error.apiMessage, 'Synthetic validation failure.');
      assert.deepEqual(error.validationErrors, api.structured_error.body.errors);
      assert.equal(error.message, 'CryptPays API error 1001.');
      return true;
    },
  );
});

test('shared callback vectors verify canonical bytes and parse every transport', () => {
  const parsed = new Map();
  for (const vector of fixture.callbacks.vectors) {
    const verified = fixtureVerifier().verify(fixtureRequest(vector));
    assert.equal(createHash('sha256').update(verified.canonicalRequest).digest('hex'), vector.canonical_sha256);

    const payload = verified.payload(vector.transport);
    parsed.set(vector.id, payload);
    assert.equal(
      payload.lifecycle,
      vector.expected_lifecycle === 'pending' ? CallbackLifecycle.Pending : CallbackLifecycle.Confirmed,
    );
    assert.equal(payload.isPending(), vector.expected_lifecycle === 'pending');
    assert.equal(payload.isConfirmed(), vector.expected_lifecycle === 'confirmed');
    assert.equal(payload.additional.fixture_note, 'additive-field');
    assert.equal(payload.additional.order_id, 'order-001');
  }

  assert.equal(parsed.get('json-confirmed').valueCoin, '100.000000000000000001');
  assert.equal(parsed.get('get-pending').valueCoin, fixture.api.decimal_boundaries.smallest);
  assert.equal(parsed.get('form-confirmed').valueForwardedCoin, '98.800000000000000001');
  assert.equal(parsed.get('get-pending').uuid, parsed.get('json-confirmed').uuid);

  const jsonVector = fixture.callbacks.vectors.find(({ id }) => id === 'json-confirmed');
  const formVector = fixture.callbacks.vectors.find(({ id }) => id === 'form-confirmed');
  const getVector = fixture.callbacks.vectors.find(({ id }) => id === 'get-pending');
  assert.equal(fixtureVerifier().verify(fixtureRequest(jsonVector)).jsonPayload().isConfirmed(), true);
  assert.equal(fixtureVerifier().verify(fixtureRequest(formVector)).formPayload().isConfirmed(), true);
  assert.equal(fixtureVerifier().verify(fixtureRequest(getVector)).getPayload().isPending(), true);
});

test('shared signature and timestamp boundaries are strict and inclusive', () => {
  const vector = fixture.callbacks.vectors[0];
  for (const offset of fixture.callbacks.timestamp_boundaries.accepted_offsets_seconds) {
    assert.doesNotThrow(() =>
      fixtureVerifier(Number(fixture.callbacks.timestamp) + offset).verify(fixtureRequest(vector)),
    );
  }
  for (const offset of fixture.callbacks.timestamp_boundaries.rejected_offsets_seconds) {
    assert.throws(
      () => fixtureVerifier(Number(fixture.callbacks.timestamp) + offset).verify(fixtureRequest(vector)),
      CallbackVerificationError,
    );
  }
  for (const signature of Object.values(fixture.callbacks.invalid_signature_inputs)) {
    assert.throws(() => fixtureVerifier().verify(fixtureRequest(vector, { signature })), CallbackVerificationError);
  }
});

test('authenticated callback parsers reject duplicates, malformed encoding, and conflicts', () => {
  const formVector = fixture.callbacks.vectors.find(({ id }) => id === 'form-confirmed');
  const formBody = Buffer.from(formVector.raw_body_base64, 'base64');

  assert.throws(
    () =>
      verifySynthetic({
        requestTarget: '/callbacks/cryptpays?uuid=query-value',
        rawBody: formBody,
      }).formPayload(),
    /conflicting fields/u,
  );

  assert.throws(
    () =>
      verifySynthetic({
        rawBody: Buffer.concat([formBody, Buffer.from('&uuid=duplicate')]),
      }).formPayload(),
    /duplicate parameter/u,
  );

  assert.throws(
    () =>
      verifySynthetic({
        rawBody: Buffer.concat([formBody, Buffer.from('&malformed=%ZZ')]),
      }).formPayload(),
    /invalid encoding/u,
  );

  assert.throws(
    () =>
      verifySynthetic({
        method: 'GET',
        requestTarget: `${fixture.callbacks.vectors[1].request_target}&uuid=duplicate`,
      }).getPayload(),
    /duplicate parameter/u,
  );

  const confirmed = JSON.stringify(fixture.callbacks.payloads.confirmed);
  const duplicateJson = Buffer.from(confirmed.replace(/^\{"uuid":"([^"]+)",/u, '{"uuid":"$1","uuid":"duplicate",'));
  assert.throws(() => verifySynthetic({ rawBody: duplicateJson }).jsonPayload(), /duplicate JSON field/u);

  assert.throws(
    () =>
      verifySynthetic({
        method: 'GET',
        requestTarget: fixture.callbacks.vectors[1].request_target,
        rawBody: Buffer.from('not-empty'),
      }).getPayload(),
    /empty body/u,
  );
  assert.throws(
    () =>
      verifySynthetic({
        method: 'GET',
        rawBody: Buffer.from(confirmed),
      }).jsonPayload(),
    /must use POST/u,
  );
});

test('callback parser validates required fields, lifecycle combinations, and integer boundaries', () => {
  const confirmed = fixture.callbacks.payloads.confirmed;
  const invalidPayloads = [
    { ...confirmed, uuid: 'not-a-uuid' },
    { ...confirmed, address_in: '' },
    { ...confirmed, coin: 'invalid ticker' },
    { ...confirmed, confirmations: -1 },
    { ...confirmed, vout: -1 },
    { ...confirmed, result: 'pending', pending: 0 },
    {
      ...confirmed,
      value: fixture.api.decimal_boundaries.invalid[1],
      value_coin: fixture.api.decimal_boundaries.invalid[1],
    },
  ];

  for (const payload of invalidPayloads) {
    assert.throws(
      () =>
        verifySynthetic({
          rawBody: Buffer.from(JSON.stringify(payload)),
        }).jsonPayload(),
      CallbackPayloadError,
    );
  }

  const formVector = fixture.callbacks.vectors.find(({ id }) => id === 'form-confirmed');
  const malformedInteger = Buffer.from(formVector.raw_body_base64, 'base64')
    .toString()
    .replace('confirmations=12', 'confirmations=01');
  assert.throws(() => verifySynthetic({ rawBody: Buffer.from(malformedInteger) }).formPayload(), /malformed integer/u);
});

test('pricing tier selection uses exact half-open decimal boundaries without number conversion', async () => {
  const client = new CryptPaysClient({
    fetch: mockFetch([
      jsonResponse({
        volume_currency: 'USDT',
        period_days: 30,
        tiers: [
          {
            volume_from: '0',
            volume_to: '10000.000000000000000001',
            fee_percent: '1.00',
          },
          {
            volume_from: '10000.000000000000000001',
            volume_to: null,
            fee_percent: '0.80',
          },
        ],
      }),
    ]),
  });
  const pricing = await client.getPricing();

  assert.equal(pricing.tierForVolume('0.000000000000000001')?.feePercent, '1.00');
  assert.equal(pricing.tierForVolume('10000.000000000000000000')?.feePercent, '1.00');
  assert.equal(pricing.tierForVolume('10000.000000000000000001')?.feePercent, '0.80');
  assert.equal(pricing.tierForVolume(fixture.api.decimal_boundaries.large)?.feePercent, '0.80');
  assert.throws(() => pricing.tierForVolume('1e4'), InvalidArgumentError);
});

test('integer and strict HTTP-date Retry-After values use the shared vectors', async () => {
  const originalNow = Date.now;
  Date.now = () => fixture.retry_after.reference_unix * 1_000;
  try {
    const expected = [17, 17, 0, null];
    const values = [
      fixture.retry_after.integer_seconds,
      fixture.retry_after.http_date,
      fixture.retry_after.past_http_date,
      fixture.retry_after.invalid,
    ];
    for (let index = 0; index < values.length; index += 1) {
      const client = new CryptPaysClient({
        fetch: mockFetch([
          new Response(null, {
            status: 429,
            headers: { 'Retry-After': values[index] },
          }),
        ]),
      });
      await assert.rejects(
        () => client.getPricing(),
        (error) => error instanceof HttpError && error.retryAfterSeconds === expected[index],
      );
    }
  } finally {
    Date.now = originalNow;
  }
});

test('numeric, exponent, negative, and returned callback identity violations fail closed', async () => {
  for (const invalid of fixture.api.decimal_boundaries.invalid) {
    const client = new CryptPaysClient({
      fetch: mockFetch([
        jsonResponse({
          ...fixture.api.currency_info_nullable_minimum,
          minimum_transaction: invalid,
        }),
      ]),
    });
    await assert.rejects(() => client.getCurrencyInfo('bep20_usdt'), MalformedResponseError);
  }

  const payment = fixture.api.payment_creation_response;
  await assert.rejects(
    () =>
      new CryptPaysClient({
        fetch: mockFetch([
          jsonResponse({
            ...payment,
            callback_url: 'https://merchant.example/callback?secret=unexpected',
          }),
        ]),
      }).createPayment({
        ticker: 'bep20_usdt',
        callbackUrl: payment.callback_url,
        addressOut: payment.address_out,
      }),
    (error) =>
      error instanceof MalformedResponseError &&
      !error.message.includes('secret=unexpected') &&
      !error.message.includes(payment.callback_url),
  );
});
