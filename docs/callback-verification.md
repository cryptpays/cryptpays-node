# Callback verification

CryptPays callbacks are authenticated with RSA-SHA256. Verification must use the exact raw request bytes and must complete before JSON, form, or query fields are trusted.

## Signed headers

- `X-CryptPay-Signature`: strict standard-base64 RSA-SHA256 signature.
- `X-CryptPay-Timestamp`: decimal Unix timestamp included in the signature.

Reject missing, malformed, stale, future-out-of-window, or invalid values. The allowed freshness window is inclusive: an absolute difference of exactly 300 seconds succeeds, while 301 seconds fails. Applications may reduce, but cannot increase, this backend-defined maximum.

## Canonical request

The signed bytes are the following values joined by one line-feed byte (`\n`):

```text
v1
{timestamp}
{UPPERCASE_METHOD}
{lowercase_hostname_without_scheme_or_port}
{exact_path_and_query}
{exact_raw_body}
```

There is no extra line feed after the body. `v1` is the signature format version, not an HTTP route version.

- Use a trusted, externally configured callback hostname without scheme or port.
- Preserve query ordering, repeated parameters, percent escapes, and literal plus signs.
- GET callbacks have an empty body.
- Capture JSON or form bytes before parsing middleware consumes or reserializes them.
- Never sort JSON keys or query fields.
- Never fall back to accepting an unsigned request.

## Verification API

```ts
import { CallbackVerifier } from '@cryptpays/sdk';

const key = await client.getCallbackPublicKey();
const verifier = new CallbackVerifier(key, { freshnessWindowSeconds: 300 });

const verified = verifier.verify({
  timestamp: timestampHeader,
  signature: signatureHeader,
  method: rawMethod,
  host: 'merchant.example',
  requestTarget: exactRequestTarget,
  rawBody: exactRawBodyBuffer,
});

// Parsing becomes available only on the verified result. Select the transport
// that was configured when the payment address was created.
const payload = verified.jsonPayload(); // JSON POST (recommended).
```

`rawBody` must be a Node.js `Buffer`. The verifier canonicalizes only the method and hostname; it does not decode, normalize, or recreate the request target or body.

## Authenticated transport parsing

The verified result supports each gateway callback transport:

| Transport | Method | Body | Parser |
| --- | --- | --- | --- |
| JSON POST (recommended) | `POST` | Exact JSON bytes | `verified.jsonPayload()` |
| Form POST | `POST` | Exact URL-encoded bytes | `verified.formPayload()` |
| GET | `GET` | Empty | `verified.getPayload()` |

`verified.payload(CallbackTransport.JsonPost)` is the equivalent explicit generic API. Choose the transport from trusted application configuration or route state, never from unverified request fields.

The parser consumes only the authenticated raw body and request target. It rejects duplicate parameters, duplicate top-level JSON keys, malformed percent encoding, conflicting query/body fields, malformed integer fields, invalid required values, decimal exponents or signs, and inconsistent lifecycle combinations. Authenticated application references from the callback URL query remain available through `payload.additional`.

## Public-key caching and rotation

`GET /api/pubkey` returns current public RSA verification material, not a shared secret.

- Fetch and cache it outside the callback hot path with an application-managed bounded TTL.
- Inject the cached `CallbackPublicKey` into `CallbackVerifier`.
- `CallbackPublicKey` accepts supported RSA public-key PEM encodings only. It rejects private, encrypted-private, non-RSA, and malformed material before retaining or exposing it.
- A controlled one-time refresh after failure may accommodate key rotation, but the request must still verify afterward.
- CryptPays currently documents no key identifier or overlap guarantee; fail closed if refresh does not verify.

## Lifecycle and replay handling

Pending and confirmed callbacks share a UUID:

- `result="pending"`, `pending=1`: informational only; never fulfill.
- `result="sent"`, `pending=0`: eligible for fulfillment only after business validation.

The typed payload exposes `CallbackLifecycle.Pending`, `CallbackLifecycle.Confirmed`, `payload.lifecycle`, `payload.isPending()`, and `payload.isConfirmed()`.

The 300-second timestamp check limits stale replay but does not provide business idempotency. Store state durably using UUID plus lifecycle stage, or an equivalent allowed transition. A pending event must not suppress the later confirmed event, and repeated confirmed delivery must fulfill only once.

Before fulfillment, validate callback/order identity, canonical ticker, the stored payout destination, incoming transaction identity (`txid_in` and `vout` for UTXO assets), and decimal-string amounts under the merchant's own order policy.

Return exactly HTTP 200 only after the durable transaction commits. Other statuses—including 201, 202, 204, and redirects—are delivery failures and may be retried by CryptPays.
