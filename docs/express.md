# Express callback integration

Register callback routes before general JSON or form parsing middleware. The configured callback hostname must come from trusted deployment configuration, never `Host` or `X-Forwarded-Host`.

```ts
import express, { type Request, type Response } from 'express';
import {
  CallbackVerifier,
  CryptPaysClient,
  type CallbackPayload,
} from '@cryptpays/sdk';

const app = express();
const client = new CryptPaysClient();
const callbackHostname = 'merchant.example';

// Fetch at startup or through an application-owned bounded cache. Do not fetch
// a new key for every callback or retry indefinitely after invalid signatures.
const verifier = new CallbackVerifier(await client.getCallbackPublicKey());

function singleRawHeader(request: Request, expectedName: string): string | null {
  const values: string[] = [];
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    if (request.rawHeaders[index]?.toLowerCase() === expectedName) {
      values.push(request.rawHeaders[index + 1] ?? '');
    }
  }
  return values.length === 1 ? values[0] : null;
}

function verifyCallback(request: Request, rawBody: Buffer) {
  const timestamp = singleRawHeader(request, 'x-cryptpay-timestamp');
  const signature = singleRawHeader(request, 'x-cryptpay-signature');
  if (timestamp === null || signature === null) {
    throw new Error('Missing or ambiguous callback signature headers');
  }

  return verifier.verify({
    timestamp,
    signature,
    method: request.method,
    host: callbackHostname,
    requestTarget: request.originalUrl,
    rawBody,
  });
}

async function acknowledge(
  response: Response,
  persist: () => Promise<void>,
): Promise<void> {
  try {
    await persist();
  } catch {
    // A transaction rollback remains retryable because it is not acknowledged.
    response.status(500).send('callback persistence failed');
    return;
  }
  response.status(200).send('ok');
}

// Application-owned implementation described in transactional-processing.md.
declare function persistVerifiedCallback(payload: CallbackPayload): Promise<void>;

app.post(
  '/cryptpays/callback',
  express.raw({ type: 'application/json', limit: '256kb' }),
  async (request, response) => {
    let payload: CallbackPayload;
    try {
      if (!Buffer.isBuffer(request.body)) throw new Error('Raw body was not captured');
      payload = verifyCallback(request, request.body).jsonPayload();
    } catch {
      response.status(400).send('invalid callback');
      return;
    }
    await acknowledge(response, () => persistVerifiedCallback(payload));
  },
);

// Optional form transport: configure this distinct route when creating the payment.
app.post(
  '/cryptpays/callback-form',
  express.raw({ type: 'application/x-www-form-urlencoded', limit: '256kb' }),
  async (request, response) => {
    let payload: CallbackPayload;
    try {
      if (!Buffer.isBuffer(request.body)) throw new Error('Raw body was not captured');
      payload = verifyCallback(request, request.body).formPayload();
    } catch {
      response.status(400).send('invalid callback');
      return;
    }
    await acknowledge(response, () => persistVerifiedCallback(payload));
  },
);

// Optional GET transport. The gateway contract requires an empty request body.
app.get('/cryptpays/callback-get', async (request, response) => {
  let payload: CallbackPayload;
  try {
    if (request.headers['content-length'] !== undefined || request.headers['transfer-encoding'] !== undefined) {
      throw new Error('GET callback body is not allowed');
    }
    payload = verifyCallback(request, Buffer.alloc(0)).getPayload();
  } catch {
    response.status(400).send('invalid callback');
    return;
  }
  await acknowledge(response, () => persistVerifiedCallback(payload));
});

// Parsers for unrelated application routes come after the callback routes.
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
```

JSON POST is recommended. Choose the parser from trusted route configuration rather than callback fields. Confirm that the proxy and Express preserve `request.originalUrl` byte-for-byte; if a proxy rewrites the path or query, preserve the externally signed target at the trusted edge.

See [transactional processing](transactional-processing.md) for pending-to-confirmed state transitions, concurrency, rollback, and exactly-once fulfillment guidance.
