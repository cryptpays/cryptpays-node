import { ConfigurationError } from './errors.js';

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface RetryPolicyOptions {
  readonly maxAttempts?: number;
  readonly initialDelayMs?: number;
  readonly maximumDelayMs?: number;
  readonly retryableStatusCodes?: readonly number[];
}

export class RetryPolicy {
  public readonly maxAttempts: number;
  public readonly initialDelayMs: number;
  public readonly maximumDelayMs: number;
  public readonly retryableStatusCodes: readonly number[];

  private constructor(options: Required<RetryPolicyOptions>) {
    const { maxAttempts, initialDelayMs, maximumDelayMs, retryableStatusCodes } = options;

    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
      throw new ConfigurationError('Retry maxAttempts must be an integer between 1 and 5.');
    }

    if (
      !Number.isInteger(initialDelayMs) ||
      initialDelayMs < 0 ||
      !Number.isInteger(maximumDelayMs) ||
      maximumDelayMs < initialDelayMs ||
      maximumDelayMs > 86_400_000
    ) {
      throw new ConfigurationError('Retry delays must be non-negative integers with a valid maximum.');
    }

    for (const statusCode of retryableStatusCodes) {
      if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
        throw new ConfigurationError('Retry status codes must be HTTP error status codes.');
      }
    }

    this.maxAttempts = maxAttempts;
    this.initialDelayMs = initialDelayMs;
    this.maximumDelayMs = maximumDelayMs;
    this.retryableStatusCodes = Object.freeze([...new Set(retryableStatusCodes)]);
  }

  public static none(): RetryPolicy {
    return new RetryPolicy({
      maxAttempts: 1,
      initialDelayMs: 0,
      maximumDelayMs: 0,
      retryableStatusCodes: [],
    });
  }

  public static safeReads(options: RetryPolicyOptions = {}): RetryPolicy {
    return new RetryPolicy({
      maxAttempts: options.maxAttempts ?? 3,
      initialDelayMs: options.initialDelayMs ?? 100,
      maximumDelayMs: options.maximumDelayMs ?? 1_000,
      retryableStatusCodes: options.retryableStatusCodes ?? [429, 502, 503, 504],
    });
  }

  public retriesStatus(statusCode: number): boolean {
    return this.retryableStatusCodes.includes(statusCode);
  }

  public delayBeforeAttempt(attempt: number): number {
    if (attempt <= 1 || this.initialDelayMs === 0) {
      return 0;
    }

    return Math.min(this.initialDelayMs * 2 ** (attempt - 2), this.maximumDelayMs);
  }
}

export interface CryptPaysClientOptions {
  readonly baseUrl?: string;
  readonly requestTimeoutMs?: number;
  readonly userAgent?: string;
  readonly retryPolicy?: RetryPolicy;
  readonly fetch?: FetchLike;
  readonly allowInsecureHttp?: boolean;
}

export interface ResolvedClientConfig {
  readonly baseUrl: string;
  readonly requestTimeoutMs: number;
  readonly userAgent: string;
  readonly retryPolicy: RetryPolicy;
  readonly fetch: FetchLike;
}

export function resolveClientConfig(options: CryptPaysClientOptions = {}): ResolvedClientConfig {
  const baseUrl = (options.baseUrl ?? 'https://api.cryptpays.com/api').replace(/\/+$/, '');
  let parsed: URL;

  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new ConfigurationError('The CryptPays base URL must be an absolute HTTP(S) URL.');
  }

  if (parsed.protocol !== 'https:' && !(options.allowInsecureHttp === true && parsed.protocol === 'http:')) {
    throw new ConfigurationError('The CryptPays base URL must use HTTPS.');
  }

  if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') {
    throw new ConfigurationError('The CryptPays base URL cannot contain credentials, a query, or a fragment.');
  }

  const requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
  if (!Number.isInteger(requestTimeoutMs) || requestTimeoutMs <= 0 || requestTimeoutMs > 2_147_483_647) {
    throw new ConfigurationError('The request timeout must be a positive integer within the Node.js timer range.');
  }

  const userAgent = options.userAgent ?? '@cryptpays/sdk/0.1.0';
  if (userAgent.trim() === '' || /[\r\n]/u.test(userAgent)) {
    throw new ConfigurationError('The user agent cannot be empty.');
  }

  const fetchImplementation = options.fetch ?? globalThis.fetch;
  if (typeof fetchImplementation !== 'function') {
    throw new ConfigurationError('A Fetch API implementation is required.');
  }

  return Object.freeze({
    baseUrl,
    requestTimeoutMs,
    userAgent,
    retryPolicy: options.retryPolicy ?? RetryPolicy.none(),
    fetch: fetchImplementation.bind(globalThis),
  });
}
