import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';
import { resolveClientConfig } from './config.js';
import type { CryptPaysClientOptions } from './config.js';
import { InvalidArgumentError, MalformedResponseError } from './errors.js';
import {
  createPaymentPayload,
  parseCurrencyCatalog,
  parseCurrencyInfo,
  parsePayment,
  parsePaymentLogs,
  parsePricingSchedule,
} from './parsers.js';
import { ApiTransport } from './transport.js';
import { CallbackTransport, PaymentPriority } from './types.js';
import type {
  CreatePaymentRequest,
  CurrencyCatalog,
  CurrencyInfo,
  Payment,
  PaymentLogs,
  PricingSchedule,
} from './types.js';
import { assertCallbackUrl, assertTicker, rfc3986Encode } from './validation.js';
import { CallbackPublicKey } from './callback.js';

const callbackTransports = new Set<string>(Object.values(CallbackTransport));
const priorities = new Set<string>(Object.values(PaymentPriority));

export class CryptPaysClient {
  readonly #transport: ApiTransport;

  public constructor(options: CryptPaysClientOptions = {}) {
    this.#transport = new ApiTransport(resolveClientConfig(options));
  }

  public async listCurrencies(): Promise<CurrencyCatalog> {
    return parseCurrencyCatalog(await this.#transport.getJson('cryptocurrencies'));
  }

  public async getCurrencyInfo(ticker: string): Promise<CurrencyInfo> {
    assertTicker(ticker);
    const result = parseCurrencyInfo(await this.#transport.getJson(`${encodeURIComponent(ticker)}/info`));
    if (!this.safeEqual(result.ticker, ticker)) {
      throw new MalformedResponseError('The returned currency ticker does not match the request.');
    }
    return result;
  }

  public async createPayment(request: CreatePaymentRequest): Promise<Payment> {
    this.validatePaymentRequest(request);
    const result = parsePayment(
      await this.#transport.postJsonWithoutRetry(
        `${encodeURIComponent(request.ticker)}/create`,
        createPaymentPayload(request),
      ),
    );

    if (!this.safeEqual(result.addressOut, request.addressOut)) {
      throw new MalformedResponseError('The returned payment destination does not match the request.');
    }
    if (!this.safeEqual(result.callbackUrl, request.callbackUrl)) {
      throw new MalformedResponseError('The returned payment callback does not match the request.');
    }
    return result;
  }

  public async getPricing(): Promise<PricingSchedule> {
    return parsePricingSchedule(await this.#transport.getJson('pricing'));
  }

  public async getCallbackPublicKey(): Promise<CallbackPublicKey> {
    return new CallbackPublicKey(await this.#transport.getText('pubkey'));
  }

  public async getPaymentLogs(ticker: string, callbackUrl: string): Promise<PaymentLogs> {
    assertTicker(ticker);
    assertCallbackUrl(callbackUrl);
    const result = parsePaymentLogs(
      await this.#transport.getJson(`${encodeURIComponent(ticker)}/logs?callback=${rfc3986Encode(callbackUrl)}`),
    );
    if (!this.safeEqual(result.callbackUrl, callbackUrl)) {
      throw new MalformedResponseError('The returned payment-log callback does not match the request.');
    }
    return result;
  }

  private validatePaymentRequest(request: CreatePaymentRequest): void {
    if (request === null || typeof request !== 'object') {
      throw new InvalidArgumentError('The payment request must be an object.');
    }
    assertTicker(request.ticker);
    assertCallbackUrl(request.callbackUrl);
    if (
      typeof request.addressOut !== 'string' ||
      request.addressOut === '' ||
      Buffer.byteLength(request.addressOut, 'utf8') > 500
    ) {
      throw new InvalidArgumentError('The destination address must be a non-empty string of at most 500 bytes.');
    }
    if (
      request.confirmations !== undefined &&
      (!Number.isSafeInteger(request.confirmations) || request.confirmations < 1)
    ) {
      throw new InvalidArgumentError('Confirmations must be a positive integer.');
    }
    if (request.callbackTransport !== undefined && !callbackTransports.has(request.callbackTransport)) {
      throw new InvalidArgumentError('The callback transport is not supported.');
    }
    if (request.priority !== undefined && !priorities.has(request.priority)) {
      throw new InvalidArgumentError('The payment priority is not supported.');
    }
    if (request.notifyPending !== undefined && typeof request.notifyPending !== 'boolean') {
      throw new InvalidArgumentError('notifyPending must be a boolean.');
    }
    if (request.convertToUsdt !== undefined && typeof request.convertToUsdt !== 'boolean') {
      throw new InvalidArgumentError('convertToUsdt must be a boolean.');
    }
  }

  private safeEqual(left: string, right: string): boolean {
    const leftBytes = Buffer.from(left, 'utf8');
    const rightBytes = Buffer.from(right, 'utf8');
    return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
  }
}
