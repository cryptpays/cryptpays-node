import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ApiError,
  CallbackTransport,
  ConfigurationError,
  CryptPaysClient,
  HttpError,
  InvalidArgumentError,
  MalformedResponseError,
  RetryPolicy,
  TimeoutError,
} from '../dist/esm/index.js';
import { PUBLIC_KEY, currencyFixture, paymentFixture } from './fixtures.mjs';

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
    const item = sequence[index++];
    if (typeof item === 'function') return item(input, init);
    if (item instanceof Error) throw item;
    if (item === undefined) throw new Error('Unexpected request');
    return item.clone();
  };
}

test('currency discovery and information preserve exact decimal strings', async () => {
  const requests = [];
  const client = new CryptPaysClient({
    fetch: mockFetch(
      [
        jsonResponse({ bep20_usdt: currencyFixture() }),
        jsonResponse({
          ticker: 'bep20_usdt',
          status: 'active',
          minimum_transaction: '1.250000000000000000',
          confirmations_required: 12,
          fee_percent: '1.00',
        }),
      ],
      requests,
    ),
  });

  const catalog = await client.listCurrencies();
  const info = await client.getCurrencyInfo('bep20_usdt');
  assert.equal(catalog.bep20_usdt.minimum, '1.250000000000000000');
  assert.equal(info.minimumTransaction, '1.250000000000000000');
  assert.equal(requests[0].input, 'https://api.cryptpays.com/api/cryptocurrencies');
  assert.equal(requests[1].input, 'https://api.cryptpays.com/api/bep20_usdt/info');
  assert.equal(requests[0].init.redirect, 'manual');
});

test('payment creation uses JSON, preserves additions, and does not locally cache reuse', async () => {
  const callbackUrl = 'https://merchant.example/callback?order=secret-token';
  const addressOut = '0x1111111111111111111111111111111111111111';
  const response = jsonResponse(paymentFixture(callbackUrl, addressOut));
  const requests = [];
  const client = new CryptPaysClient({
    fetch: mockFetch([response, response], requests),
  });
  const request = {
    ticker: 'bep20_usdt',
    callbackUrl,
    addressOut,
    notifyPending: true,
    callbackTransport: CallbackTransport.JsonPost,
    convertToUsdt: true,
  };

  const first = await client.createPayment(request);
  const second = await client.createPayment(request);
  const payload = JSON.parse(requests[0].init.body);
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.headers.get('Content-Type'), 'application/json');
  assert.deepEqual([payload.pending, payload.post, payload.json, payload.convert], [1, 1, 1, 1]);
  assert.equal(first.addressIn, second.addressIn);
  assert.equal(first.additional.future_field, 'preserved');
  assert.equal(requests.length, 2);
});

test('payment creation is never retried even with safe-read retries enabled', async () => {
  const requests = [];
  const client = new CryptPaysClient({
    fetch: mockFetch([new Response(null, { status: 503 }), jsonResponse({})], requests),
    retryPolicy: RetryPolicy.safeReads({ initialDelayMs: 0 }),
  });
  await assert.rejects(
    () =>
      client.createPayment({
        ticker: 'bep20_usdt',
        callbackUrl: 'https://merchant.example/callback?order=secret',
        addressOut: '0x1111111111111111111111111111111111111111',
      }),
    HttpError,
  );
  assert.equal(requests.length, 1);
});

test('safe reads retry bounded statuses and transport failures', async () => {
  const requests = [];
  const client = new CryptPaysClient({
    fetch: mockFetch(
      [
        new Error('temporary'),
        new Response(null, { status: 429, headers: { 'Retry-After': '0' } }),
        jsonResponse({
          volume_currency: 'USDT',
          period_days: 30,
          tiers: [{ volume_from: '0.00', volume_to: null, fee_percent: '1.00' }],
        }),
      ],
      requests,
    ),
    retryPolicy: RetryPolicy.safeReads({
      maxAttempts: 3,
      initialDelayMs: 0,
      maximumDelayMs: 0,
    }),
  });
  assert.equal((await client.getPricing()).tiers[0].feePercent, '1.00');
  assert.equal(requests.length, 3);
});

test('safe reads honor Retry-After within the configured delay bound', async () => {
  const client = new CryptPaysClient({
    fetch: mockFetch([
      new Response(null, { status: 429, headers: { 'Retry-After': '1' } }),
      jsonResponse({ volume_currency: 'USDT', period_days: 30, tiers: [] }),
    ]),
    retryPolicy: RetryPolicy.safeReads({
      maxAttempts: 2,
      initialDelayMs: 0,
      maximumDelayMs: 20,
    }),
  });
  const started = performance.now();
  await client.getPricing();
  assert.ok(performance.now() - started >= 15);
});

test('structured errors are typed without callback URL leakage', async () => {
  const callbackUrl = 'https://merchant.example/callback?secret=do-not-log';
  const requests = [];
  const client = new CryptPaysClient({
    fetch: mockFetch(
      [
        jsonResponse(
          {
            status: 'error',
            code: 1201,
            error: 'PAYMENT_NOT_FOUND',
            message: 'No payment was found for do-not-log.',
          },
          404,
        ),
      ],
      requests,
    ),
  });

  await assert.rejects(
    () => client.getPaymentLogs('bep20_usdt', callbackUrl),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.apiCode, 1201);
      assert.equal(error.apiMessage, 'No payment was found for do-not-log.');
      assert.ok(!error.message.includes('do-not-log'));
      return true;
    },
  );
  assert.match(requests[0].input, /callback=https%3A%2F%2Fmerchant\.example/u);
});

test('malformed JSON, numeric money, and returned identity mismatches fail closed', async () => {
  await assert.rejects(
    () =>
      new CryptPaysClient({
        fetch: mockFetch([new Response('{')]),
      }).getPricing(),
    MalformedResponseError,
  );
  await assert.rejects(
    () =>
      new CryptPaysClient({
        fetch: mockFetch([
          jsonResponse({
            ticker: 'bep20_usdt',
            status: 'active',
            minimum_transaction: 1.25,
            confirmations_required: 12,
            fee_percent: '1.00',
          }),
        ]),
      }).getCurrencyInfo('bep20_usdt'),
    MalformedResponseError,
  );
  await assert.rejects(
    () =>
      new CryptPaysClient({
        fetch: mockFetch([jsonResponse(paymentFixture('https://merchant.example/callback', 'different-address'))]),
      }).createPayment({
        ticker: 'bep20_usdt',
        callbackUrl: 'https://merchant.example/callback',
        addressOut: 'expected-address',
      }),
    /destination does not match/u,
  );
});

test('pricing, callback key, and server-side payment logs are typed', async () => {
  const callbackUrl = 'https://merchant.example/callback?order=capability%2Bvalue';
  const requests = [];
  const client = new CryptPaysClient({
    fetch: mockFetch(
      [
        jsonResponse({
          volume_currency: 'USDT',
          period_days: 30,
          tiers: [{ volume_from: '0.00', volume_to: '10000.00', fee_percent: '1.00' }],
        }),
        new Response(PUBLIC_KEY),
        jsonResponse({
          status: 'success',
          address_in: 'deposit',
          address_out: 'merchant',
          callback_url: callbackUrl,
          notify_pending: false,
          notify_confirmations: 3,
          priority: 'default',
          callbacks: [
            {
              uuid: 'uuid',
              txid_in: 'a'.repeat(64),
              vout: 1,
              txid_out: 'b'.repeat(64),
              value_coin: '0.001000000000000000',
              value_forwarded_coin: '0.000970000000000000',
              confirmations: 3,
              last_update: '2026-10-21T00:00:00.000000Z',
              result: 'done',
              fee_percent: '1.00',
              fee_coin: '0.000030000000000000',
              price: null,
              coin: 'bitcoin_btc',
              logs: [
                {
                  request_url: callbackUrl,
                  responses: 'ok',
                  response_status: 200,
                  next_try: null,
                  pending: 0,
                  confirmed: 1,
                },
              ],
            },
          ],
        }),
      ],
      requests,
    ),
  });

  assert.equal((await client.getPricing()).periodDays, 30);
  assert.match((await client.getCallbackPublicKey()).pem, /BEGIN PUBLIC KEY/u);
  assert.equal((await client.getPaymentLogs('bitcoin_btc', callbackUrl)).callbacks[0].vout, 1);
  assert.match(requests[2].input, /callback=https%3A%2F%2Fmerchant\.example/u);
});

test('request timeout aborts fetch and produces a timeout without sensitive data', async () => {
  const secret = 'secret-capability';
  const fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
  const client = new CryptPaysClient({ fetch, requestTimeoutMs: 5 });
  await assert.rejects(
    () => client.getPaymentLogs('bep20_usdt', `https://merchant.example/callback?token=${secret}`),
    (error) => error instanceof TimeoutError && !error.message.includes(secret),
  );
});

test('request timeout remains active while the response body is read', async () => {
  const fetch = async (_input, init) => ({
    status: 200,
    headers: new Headers({ 'Content-Type': 'application/json' }),
    body: null,
    text: () =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
  });
  const client = new CryptPaysClient({ fetch, requestTimeoutMs: 5 });
  await assert.rejects(() => client.getPricing(), TimeoutError);
});

test('runtime payment input validation rejects malformed booleans and confirmations', async () => {
  const client = new CryptPaysClient({ fetch: mockFetch([]) });
  const base = {
    ticker: 'bep20_usdt',
    callbackUrl: 'https://merchant.example/callback',
    addressOut: 'destination',
  };
  await assert.rejects(() => client.createPayment({ ...base, confirmations: 0 }), InvalidArgumentError);
  await assert.rejects(() => client.createPayment({ ...base, notifyPending: 'yes' }), InvalidArgumentError);
  await assert.rejects(() => client.createPayment(null), InvalidArgumentError);
  await assert.rejects(() => client.createPayment({ ...base, addressOut: '' }), InvalidArgumentError);
  await assert.rejects(() => client.createPayment({ ...base, addressOut: 'a'.repeat(501) }), InvalidArgumentError);
  await assert.rejects(() => client.createPayment({ ...base, callbackTransport: 'xml_post' }), InvalidArgumentError);
  await assert.rejects(() => client.createPayment({ ...base, priority: 'urgent' }), InvalidArgumentError);
  await assert.rejects(() => client.createPayment({ ...base, convertToUsdt: 1 }), InvalidArgumentError);
});

test('client and retry configuration reject unsafe or ambiguous values', () => {
  const invalidClientOptions = [
    { baseUrl: 'not-an-absolute-url' },
    { baseUrl: 'http://api.example' },
    { baseUrl: 'https://user:secret@api.example' },
    { baseUrl: 'https://api.example?environment=private' },
    { requestTimeoutMs: 0 },
    { userAgent: 'invalid\r\nheader' },
  ];
  for (const options of invalidClientOptions) {
    assert.throws(() => new CryptPaysClient(options), ConfigurationError);
  }

  assert.throws(() => RetryPolicy.safeReads({ maxAttempts: 0 }), ConfigurationError);
  assert.throws(() => RetryPolicy.safeReads({ initialDelayMs: 10, maximumDelayMs: 5 }), ConfigurationError);
  assert.throws(() => RetryPolicy.safeReads({ retryableStatusCodes: [200] }), ConfigurationError);

  const policy = RetryPolicy.safeReads({
    maxAttempts: 2,
    initialDelayMs: 10,
    maximumDelayMs: 15,
    retryableStatusCodes: [503, 503],
  });
  assert.deepEqual(policy.retryableStatusCodes, [503]);
  assert.equal(policy.delayBeforeAttempt(1), 0);
  assert.equal(policy.delayBeforeAttempt(4), 15);
});

test('all returned request identities are checked before use', async () => {
  await assert.rejects(
    () =>
      new CryptPaysClient({
        fetch: mockFetch([
          jsonResponse({
            ticker: 'ethereum_eth',
            status: 'active',
            minimum_transaction: null,
            confirmations_required: 12,
            fee_percent: '1.00',
          }),
        ]),
      }).getCurrencyInfo('bep20_usdt'),
    /ticker does not match/u,
  );

  const requestedCallback = 'https://merchant.example/callback?order=requested';
  await assert.rejects(
    () =>
      new CryptPaysClient({
        fetch: mockFetch([
          jsonResponse({
            status: 'success',
            address_in: 'deposit',
            address_out: 'merchant',
            callback_url: 'https://merchant.example/callback?order=different',
            notify_pending: false,
            notify_confirmations: 3,
            priority: 'default',
            callbacks: [],
          }),
        ]),
      }).getPaymentLogs('bep20_usdt', requestedCallback),
    /payment-log callback does not match/u,
  );
});
