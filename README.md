# CryptPays Node.js / TypeScript SDK

Official server-side client for the public CryptPays Merchant API. Version `0.1.0` is an initial, pre-stable release.

The SDK provides currency discovery, currency information, payment-address creation, public pricing, callback public-key retrieval, server-side payment logs, and RSA-SHA256 callback verification. It contains no wallet keys, blockchain signing, payout logic, Admin APIs, private Node APIs, telemetry, or production credentials.

- Official guide: [Node.js SDK documentation](https://docs.cryptpays.com/sdk-node.html)
- Package: [@cryptpays/sdk on npm](https://www.npmjs.com/package/@cryptpays/sdk)
- Source and issues: [github.com/cryptpays/cryptpays-node](https://github.com/cryptpays/cryptpays-node)
- SDK directory: [CryptPays integrations](https://cryptpays.com/integrations)
- Release history: [CryptPays changelog](https://cryptpays.com/changelog)

## Requirements

- Node.js 22 or newer; the supported release matrix covers maintained Node.js 22, 24, and 26 lines
- Yarn 1.x for repository development
- The built-in Fetch API or a compatible injected implementation

The package is TypeScript-first and ships ESM, CommonJS, and declaration files with no runtime dependencies. Node.js 20 is not supported because it is end-of-life.

## Installation

Install the released package from npm:

```bash
npm install @cryptpays/sdk@^0.1.0
```

Yarn users can install the same release with `yarn add @cryptpays/sdk@^0.1.0`.

Contributors can validate a local release archive without publishing it:

```bash
yarn install --frozen-lockfile
yarn pack
# From a separate local consumer project:
yarn add ./cryptpays-sdk-v0.1.0.tgz
```

## Quick start

Complete minimal examples are available for [JavaScript](docs/javascript-quick-start.md) and [TypeScript](docs/typescript-quick-start.md).

Basic initialization requires no API key or transport setup:

```ts
import { CryptPaysClient } from '@cryptpays/sdk';

const client = new CryptPaysClient();
```

Timeout and safe-read retry policies remain explicitly configurable:

```ts
import { CryptPaysClient, RetryPolicy } from '@cryptpays/sdk';

const client = new CryptPaysClient({
  requestTimeoutMs: 15_000,
  // Retries remain opt-in and apply only to safe GET methods.
  retryPolicy: RetryPolicy.safeReads({ maxAttempts: 3 }),
});
```

The Merchant API is keyless. Do not invent or send an API key. HTTPS is required by default; `allowInsecureHttp` exists only for isolated local tests using a custom base URL. An injected `fetch` implementation is supported for server runtimes, policy enforcement, and testing.

Safe-read retries default to HTTP `429`, `502`, `503`, and `504` plus transport failures. Exponential delays and `Retry-After` are honored up to the policy's explicit `maximumDelayMs`; payment creation never enters this retry path.

## Discover currencies and pricing

```ts
const currencies = await client.listCurrencies();
const usdt = currencies.bep20_usdt;

const info = await client.getCurrencyInfo('bep20_usdt');
console.log(info.minimumTransaction);

const pricing = await client.getPricing();
const tier = pricing.tierForVolume('10000.000000000000000001');
console.log(tier?.feePercent);
```

Currency availability is runtime data. Do not hardcode a network or token list. Monetary amounts, minimums, prices, and percentages are validated and returned as decimal strings; never convert them through JavaScript `number` arithmetic. `tierForVolume()` uses exact decimal-string comparison and half-open tier boundaries; it does not calculate or guarantee a commission, network fee, or settlement amount.

## Create or reuse a payment address

```ts
import { CallbackTransport, PaymentPriority } from '@cryptpays/sdk';

const callbackUrl = 'https://merchant.example/cryptpays/callback?order_id=opaque-random-reference';
const addressOut = '0x1111111111111111111111111111111111111111';

const payment = await client.createPayment({
  ticker: 'bep20_usdt',
  callbackUrl,
  addressOut,
  notifyPending: false,
  callbackTransport: CallbackTransport.JsonPost,
  priority: PaymentPriority.Default,
});

console.log(payment.addressIn, payment.minimumTransactionCoin);
```

Creation always uses JSON `POST`; callback delivery defaults to JSON `POST`. The SDK compares the returned `address_out` and `callback_url` byte-for-byte with the request and fails closed on a mismatch.

Payment creation is never automatically retried. After an uncertain transport outcome, reconcile deliberately with the same exact request identity. The backend may return the existing compatible address and its stored immutable configuration; the SDK does not cache or mutate this behavior.

CryptPays creation does not register an order amount, expiration, refund, cancellation, underpayment, or overpayment policy. Do not infer those behaviors from this SDK.

## Callback verification

Fetch the public key outside the callback hot path and cache it with an application-managed bounded TTL:

```ts
import { CallbackVerifier } from '@cryptpays/sdk';

const publicKey = await client.getCallbackPublicKey();
const verifier = new CallbackVerifier(publicKey);

// Obtain these values directly from your HTTP framework before parsing the body.
const verified = verifier.verify({
  method: rawMethod,
  host: externallyConfiguredHostname,
  requestTarget: exactPathAndQuery,
  rawBody: exactBodyBuffer,
  timestamp: timestampHeader,
  signature: signatureHeader,
});
// Select the configured transport explicitly after verification.
const payload = verified.jsonPayload(); // Recommended transport.

if (payload.isConfirmed()) {
  // Validate order identity, ticker, destination, transaction and amount,
  // then fulfill this UUID exactly once in durable storage.
}
```

`CallbackPublicKey` accepts RSA public-key PEM material only. Private, encrypted-private, non-RSA, and malformed keys are rejected with a generic error before the supplied material is retained or exposed.

The verified result supports all gateway callback transports:

```ts
import { CallbackTransport } from '@cryptpays/sdk';

verified.jsonPayload(); // JSON POST (recommended)
verified.formPayload(); // application/x-www-form-urlencoded POST
verified.getPayload();  // GET query parameters with an empty body
verified.payload(CallbackTransport.JsonPost); // Explicit generic form
```

Parsing uses only the authenticated raw body and exact request target. Duplicate parameters, duplicate top-level JSON keys, malformed percent encoding, conflicting query/body fields, invalid integers, and inconsistent lifecycle fields fail closed. Pending and confirmed callbacks intentionally share one UUID; use `payload.isPending()`, `payload.isConfirmed()`, and `payload.lifecycle` to implement application-owned transactional idempotency.

Do not derive the signed hostname from an untrusted `Host` or forwarded-host header. See [Callback verification](docs/callback-verification.md), [transactional processing](docs/transactional-processing.md), [Express](docs/express.md), and [Fastify](docs/fastify.md).

For checkout presentation, the optional [address-only QR recipe](docs/qr-code.md) keeps QR generation in the merchant application and adds no SDK dependency.

## Payment logs

```ts
const logs = await client.getPaymentLogs('bep20_usdt', callbackUrl);
```

`getPaymentLogs()` is for trusted server-side reconciliation only. The complete callback URL is capability-sensitive, and the response may contain addresses, transaction identifiers, delivery destinations, and merchant response bodies. Never expose this method to browsers or mobile clients, and redact its URL and response from logs and tracing.

## Error handling

```ts
import { ApiError, TimeoutError, TransportError } from '@cryptpays/sdk';

try {
  await client.getPricing();
} catch (error) {
  if (error instanceof ApiError) {
    console.error(error.statusCode, error.apiCode, error.error);
  } else if (error instanceof TimeoutError) {
    console.error('CryptPays request timed out');
  } else if (error instanceof TransportError) {
    console.error('CryptPays transport failed');
  }
}
```

SDK-generated transport and HTTP exception messages omit request URLs, bodies, and server-supplied error text. `ApiError` exposes structured `error`, `apiMessage`, and `validationErrors` properties only for deliberate application access. Your injected `fetch` wrapper may have separate logging or telemetry; configure it to redact callback URLs and payloads.

## Development

```bash
yarn install --frozen-lockfile
yarn typecheck
yarn lint
yarn format:check
yarn test
yarn test:coverage
yarn build
yarn test:package
yarn audit
```

Tests mock every HTTP request and use the PHP SDK's byte-identical synthetic language-neutral conformance fixture, including deterministic signed JSON, form, and GET vectors. They never create a real payment or call a live CryptPays endpoint. `test:package` validates the release manifest, rejects private-key material and development files, and tests ESM, CommonJS, and declarations from an isolated local installation.

## License

Released under the [MIT License](LICENSE).
