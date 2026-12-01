import { Buffer } from 'node:buffer';
import { createPublicKey, verify as verifySignature } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { isIP } from 'node:net';
import { CallbackVerificationError } from './errors.js';
import { parseVerifiedCallbackPayload } from './parsers.js';
import { CallbackTransport } from './types.js';
import type { CallbackPayload } from './types.js';

export interface CallbackRequest {
  readonly timestamp: string;
  readonly signature: string;
  readonly method: string;
  readonly host: string;
  readonly requestTarget: string;
  readonly rawBody: Buffer;
}

export interface CallbackVerifierOptions {
  readonly freshnessWindowSeconds?: number;
  readonly clock?: () => number;
}

const publicKeys = new WeakMap<CallbackPublicKey, KeyObject>();

export class CallbackPublicKey {
  public readonly pem: string;

  public constructor(pem: string) {
    if (
      typeof pem !== 'string' ||
      !/^-----BEGIN (PUBLIC KEY|RSA PUBLIC KEY)-----\r?\n(?:[A-Za-z0-9+/=]+\r?\n)+-----END \1-----(?:\r?\n)?$/u.test(
        pem,
      )
    ) {
      throw new CallbackVerificationError('The callback verification key must be a supported RSA public key.');
    }

    let key: KeyObject;
    try {
      key = createPublicKey(pem);
    } catch {
      throw new CallbackVerificationError('The callback verification key must be a supported RSA public key.');
    }

    if (key.type !== 'public' || key.asymmetricKeyType !== 'rsa') {
      throw new CallbackVerificationError('The callback verification key must be a supported RSA public key.');
    }

    this.pem = pem;
    publicKeys.set(this, key);
  }
}

export interface VerifiedCallback {
  readonly timestamp: string;
  readonly method: string;
  readonly host: string;
  readonly requestTarget: string;
  readonly canonicalRequest: Buffer;
  rawBody(): Buffer;
  payload(transport: CallbackTransport): CallbackPayload;
  jsonPayload(): CallbackPayload;
  formPayload(): CallbackPayload;
  getPayload(): CallbackPayload;
}

class VerifiedCallbackResult implements VerifiedCallback {
  readonly #rawBody: Buffer;
  readonly #canonicalRequest: Buffer;

  public constructor(
    public readonly timestamp: string,
    public readonly method: string,
    public readonly host: string,
    public readonly requestTarget: string,
    rawBody: Buffer,
    canonicalRequest: Buffer,
  ) {
    this.#rawBody = Buffer.from(rawBody);
    this.#canonicalRequest = Buffer.from(canonicalRequest);
  }

  public get canonicalRequest(): Buffer {
    return Buffer.from(this.#canonicalRequest);
  }

  public rawBody(): Buffer {
    return Buffer.from(this.#rawBody);
  }

  public jsonPayload(): CallbackPayload {
    return this.payload(CallbackTransport.JsonPost);
  }

  public formPayload(): CallbackPayload {
    return this.payload(CallbackTransport.FormPost);
  }

  public getPayload(): CallbackPayload {
    return this.payload(CallbackTransport.Get);
  }

  public payload(transport: CallbackTransport): CallbackPayload {
    return parseVerifiedCallbackPayload(this.method, this.requestTarget, this.#rawBody, transport);
  }
}

export class CallbackVerifier {
  readonly #freshnessWindowSeconds: number;
  readonly #clock: () => number;

  public constructor(
    private readonly publicKey: CallbackPublicKey,
    options: CallbackVerifierOptions = {},
  ) {
    const window = options.freshnessWindowSeconds ?? 300;
    if (!Number.isInteger(window) || window < 0 || window > 300) {
      throw new CallbackVerificationError('The callback freshness window must be an integer from 0 to 300 seconds.');
    }
    this.#freshnessWindowSeconds = window;
    this.#clock = options.clock ?? (() => Math.floor(Date.now() / 1_000));
  }

  public verify(request: CallbackRequest): VerifiedCallback {
    if (!Buffer.isBuffer(request.rawBody)) {
      throw new CallbackVerificationError('The callback body must be the exact raw request Buffer.');
    }

    const method = this.normalizeMethod(request.method);
    const host = this.normalizeHost(request.host);
    this.assertRequestTarget(request.requestTarget);
    const timestamp = this.validateTimestamp(request.timestamp);
    const signature = this.decodeSignature(request.signature);
    const rawBody = Buffer.from(request.rawBody);
    const canonicalRequest = Buffer.concat([
      Buffer.from(`v1\n${request.timestamp}\n${method}\n${host}\n${request.requestTarget}\n`, 'utf8'),
      rawBody,
    ]);

    const key = publicKeys.get(this.publicKey);
    if (key === undefined || !verifySignature('RSA-SHA256', canonicalRequest, key, signature)) {
      throw new CallbackVerificationError('The callback signature is invalid.');
    }

    return new VerifiedCallbackResult(
      timestamp.toString(),
      method,
      host,
      request.requestTarget,
      rawBody,
      canonicalRequest,
    );
  }

  private validateTimestamp(rawTimestamp: string): bigint {
    if (typeof rawTimestamp !== 'string' || rawTimestamp.length > 19 || !/^(?:0|[1-9]\d*)$/u.test(rawTimestamp)) {
      throw new CallbackVerificationError('The callback timestamp is malformed.');
    }

    const timestamp = BigInt(rawTimestamp);
    const now = this.#clock();
    if (!Number.isSafeInteger(now) || now < 0) {
      throw new CallbackVerificationError('The callback verification clock returned an invalid timestamp.');
    }

    const difference = timestamp >= BigInt(now) ? timestamp - BigInt(now) : BigInt(now) - timestamp;
    if (difference > BigInt(this.#freshnessWindowSeconds)) {
      throw new CallbackVerificationError('The callback timestamp is outside the accepted freshness window.');
    }

    return timestamp;
  }

  private decodeSignature(rawSignature: string): Buffer {
    if (
      typeof rawSignature !== 'string' ||
      rawSignature === '' ||
      rawSignature.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(rawSignature)
    ) {
      throw new CallbackVerificationError('The callback signature is not strict Base64.');
    }

    const decoded = Buffer.from(rawSignature, 'base64');
    if (decoded.length === 0 || decoded.toString('base64') !== rawSignature) {
      throw new CallbackVerificationError('The callback signature is not strict Base64.');
    }
    return decoded;
  }

  private normalizeMethod(method: string): string {
    if (typeof method !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u.test(method)) {
      throw new CallbackVerificationError('The callback method is malformed.');
    }
    return method.toUpperCase();
  }

  private normalizeHost(host: string): string {
    if (typeof host !== 'string' || host === '' || host !== host.trim() || /[\s/@?#]/u.test(host)) {
      throw new CallbackVerificationError('The callback hostname is malformed.');
    }

    const normalized = host.toLowerCase();
    if (isIP(normalized) === 0) {
      if (
        normalized.length > 253 ||
        normalized.includes(':') ||
        !normalized
          .split('.')
          .every((label) => label.length >= 1 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(label))
      ) {
        throw new CallbackVerificationError('The callback hostname is malformed.');
      }
    }
    return normalized;
  }

  private assertRequestTarget(requestTarget: string): void {
    if (
      typeof requestTarget !== 'string' ||
      !requestTarget.startsWith('/') ||
      requestTarget.includes('#') ||
      /[\r\n\0]/u.test(requestTarget)
    ) {
      throw new CallbackVerificationError('The callback request target is malformed.');
    }
  }
}
