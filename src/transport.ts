import { ApiError, HttpError, MalformedResponseError, RateLimitError, TimeoutError, TransportError } from './errors.js';
import type { ResolvedClientConfig } from './config.js';
import { asObject } from './validation.js';

interface RequestOptions {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly accept: 'application/json' | 'text/plain';
  readonly body?: string;
  readonly safeToRetry: boolean;
}

interface TransportResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly body: string;
}

export class ApiTransport {
  public constructor(private readonly config: ResolvedClientConfig) {}

  public async getJson(path: string): Promise<unknown> {
    const response = await this.send({
      method: 'GET',
      path,
      accept: 'application/json',
      safeToRetry: true,
    });
    this.assertSuccessful(response);

    try {
      const value: unknown = JSON.parse(response.body);
      return asObject(value, 'response');
    } catch (error) {
      if (error instanceof MalformedResponseError) {
        throw error;
      }
      throw new MalformedResponseError('CryptPays returned malformed JSON.');
    }
  }

  public async postJsonWithoutRetry(
    path: string,
    payload: Readonly<Record<string, string | number>>,
  ): Promise<unknown> {
    const response = await this.send({
      method: 'POST',
      path,
      accept: 'application/json',
      body: JSON.stringify(payload),
      safeToRetry: false,
    });
    this.assertSuccessful(response);

    try {
      const value: unknown = JSON.parse(response.body);
      return asObject(value, 'response');
    } catch (error) {
      if (error instanceof MalformedResponseError) {
        throw error;
      }
      throw new MalformedResponseError('CryptPays returned malformed JSON.');
    }
  }

  public async getText(path: string): Promise<string> {
    const response = await this.send({
      method: 'GET',
      path,
      accept: 'text/plain',
      safeToRetry: true,
    });
    this.assertSuccessful(response);
    return response.body;
  }

  private async send(options: RequestOptions): Promise<TransportResponse> {
    for (let attempt = 1; attempt <= this.config.retryPolicy.maxAttempts; attempt += 1) {
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, this.config.requestTimeoutMs);

      try {
        const headers = new Headers({
          Accept: options.accept,
          'User-Agent': this.config.userAgent,
        });
        if (options.body !== undefined) {
          headers.set('Content-Type', 'application/json');
        }

        const request: RequestInit = {
          method: options.method,
          headers,
          redirect: 'manual',
          signal: controller.signal,
        };
        if (options.body !== undefined) {
          request.body = options.body;
        }

        const response = await this.config.fetch(`${this.config.baseUrl}/${options.path.replace(/^\/+/, '')}`, request);

        if (
          options.safeToRetry &&
          attempt < this.config.retryPolicy.maxAttempts &&
          this.config.retryPolicy.retriesStatus(response.status)
        ) {
          const retryAfterMs = this.retryAfterMilliseconds(response.headers);
          const delay =
            retryAfterMs === null
              ? this.config.retryPolicy.delayBeforeAttempt(attempt + 1)
              : Math.min(
                  this.config.retryPolicy.maximumDelayMs,
                  Math.max(this.config.retryPolicy.delayBeforeAttempt(attempt + 1), retryAfterMs),
                );
          await response.body?.cancel().catch(() => undefined);
          await this.sleep(delay);
          continue;
        }

        return {
          status: response.status,
          headers: response.headers,
          body: await response.text(),
        };
      } catch {
        if (options.safeToRetry && attempt < this.config.retryPolicy.maxAttempts) {
          await this.sleep(this.config.retryPolicy.delayBeforeAttempt(attempt + 1));
          continue;
        }

        if (timedOut) {
          throw new TimeoutError('The CryptPays request exceeded the configured timeout.');
        }
        throw new TransportError('The CryptPays request failed before receiving a response.');
      } finally {
        clearTimeout(timer);
      }
    }

    throw new TransportError('The CryptPays request failed before receiving a response.');
  }

  private assertSuccessful(response: TransportResponse): void {
    if (response.status === 200) {
      return;
    }

    const retryAfterSeconds = this.retryAfterSeconds(response.headers);
    let data: unknown;
    try {
      data = JSON.parse(response.body);
    } catch {
      data = null;
    }

    if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
      const error = data as Record<string, unknown>;
      if (Number.isInteger(error.code) && typeof error.error === 'string' && typeof error.message === 'string') {
        const validationErrors =
          error.errors !== null && typeof error.errors === 'object' && !Array.isArray(error.errors)
            ? (error.errors as Record<string, unknown>)
            : {};
        throw new ApiError(
          response.status,
          error.code as number,
          error.error,
          error.message,
          validationErrors,
          retryAfterSeconds,
        );
      }
    }

    if (response.status === 429) {
      throw new RateLimitError(response.status, retryAfterSeconds);
    }
    throw new HttpError(response.status, retryAfterSeconds);
  }

  private retryAfterSeconds(headers: Headers): number | null {
    const rawValue = headers.get('Retry-After')?.trim();
    if (rawValue === undefined || rawValue === '') {
      return null;
    }

    if (/^\d+$/u.test(rawValue)) {
      const seconds = Number(rawValue);
      return Number.isSafeInteger(seconds) && seconds <= 86_400 ? seconds : null;
    }

    if (
      !/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/u.test(
        rawValue,
      )
    ) {
      return null;
    }

    const date = Date.parse(rawValue);
    if (!Number.isFinite(date) || new Date(date).toUTCString() !== rawValue) {
      return null;
    }

    const nowSeconds = Math.floor(Date.now() / 1_000);
    return Math.min(86_400, Math.max(0, date / 1_000 - nowSeconds));
  }

  private retryAfterMilliseconds(headers: Headers): number | null {
    const seconds = this.retryAfterSeconds(headers);
    return seconds === null ? null : seconds * 1_000;
  }

  private async sleep(milliseconds: number): Promise<void> {
    if (milliseconds <= 0) {
      return;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, milliseconds);
    });
  }
}
