# Fastify callback integration

Fastify normally parses request bodies before route handlers. Configure a raw-body facility only for callback routes; this example uses `fastify-raw-body` with bytes retained as a `Buffer`.

```ts
import Fastify, { type FastifyRequest } from 'fastify';
import rawBody from 'fastify-raw-body';
import {
  CallbackVerifier,
  CryptPaysClient,
  type CallbackPayload,
} from '@cryptpays/sdk';

const fastify = Fastify();
await fastify.register(rawBody, {
  field: 'rawBody',
  global: false,
  encoding: false,
  runFirst: true,
});

const client = new CryptPaysClient();
const callbackHostname = 'merchant.example'; // Trusted deployment configuration.
const verifier = new CallbackVerifier(await client.getCallbackPublicKey());

function singleRawHeader(request: FastifyRequest, expectedName: string): string | null {
  const values: string[] = [];
  for (let index = 0; index < request.raw.rawHeaders.length; index += 2) {
    if (request.raw.rawHeaders[index]?.toLowerCase() === expectedName) {
      values.push(request.raw.rawHeaders[index + 1] ?? '');
    }
  }
  return values.length === 1 ? values[0] : null;
}

function verifyCallback(request: FastifyRequest, body: Buffer) {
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
    requestTarget: request.raw.url ?? '',
    rawBody: body,
  });
}

declare function persistVerifiedCallback(payload: CallbackPayload): Promise<void>;

fastify.post('/cryptpays/callback', { config: { rawBody: true } }, async (request, reply) => {
  let payload: CallbackPayload;
  try {
    const body = (request as typeof request & { rawBody?: Buffer }).rawBody;
    if (!Buffer.isBuffer(body)) throw new Error('Raw body was not captured');
    payload = verifyCallback(request, body).jsonPayload();
  } catch {
    return reply.code(400).send('invalid callback');
  }

  try {
    await persistVerifiedCallback(payload);
    return reply.code(200).send('ok');
  } catch {
    return reply.code(500).send('callback persistence failed');
  }
});

// For a separately configured form route, retain the exact URL-encoded Buffer
// and call verifyCallback(request, body).formPayload(). For a GET route, reject
// Content-Length/Transfer-Encoding, pass Buffer.alloc(0), and call getPayload().
```

JSON POST is recommended. Select the transport from trusted route configuration. Verify that the selected raw-body plugin supports the merchant application's Fastify major version and that the reverse proxy preserves `request.raw.url` byte-for-byte.

Return exactly HTTP 200 only after the database transaction commits. A persistence failure must remain non-200 so delivery can be retried. See [transactional processing](transactional-processing.md) for lifecycle, duplicate delivery, concurrency, and rollback handling.
