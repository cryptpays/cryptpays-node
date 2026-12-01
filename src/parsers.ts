import { CallbackPayloadError, MalformedResponseError } from './errors.js';
import { Buffer } from 'node:buffer';
import { CallbackLifecycle, CallbackTransport, PaymentPriority } from './types.js';
import type {
  CallbackDeliveryAttempt,
  CallbackPayload,
  Currency,
  CurrencyCatalog,
  CurrencyInfo,
  Payment,
  PaymentLogCallback,
  PaymentLogs,
  PricingSchedule,
  PricingTier,
} from './types.js';
import {
  additionalFields,
  asList,
  asObject,
  booleanField,
  compareDecimalStrings,
  decimalArgument,
  decimalString,
  flagField,
  integerField,
  nullableIntegerField,
  nullableStringField,
  optionalNullableStringField,
  stringField,
} from './validation.js';
import type { UnknownRecord } from './validation.js';

const priorities = new Set<string>(Object.values(PaymentPriority));

function paymentPriority(value: string, context: string): PaymentPriority {
  if (!priorities.has(value)) {
    throw new MalformedResponseError(`${context} is not recognized.`);
  }

  return value as PaymentPriority;
}

export function parseCurrency(value: unknown): Currency {
  const data = asObject(value, 'currency');
  const minimum = nullableStringField(data, 'minimum', 'currency');

  return Object.freeze({
    name: stringField(data, 'name', 'currency'),
    ticker: stringField(data, 'ticker', 'currency'),
    minimum: minimum === null ? null : decimalString(minimum, 'currency.minimum'),
    decimals: integerField(data, 'decimals', 'currency'),
    type: stringField(data, 'type', 'currency'),
    assetName: stringField(data, 'asset_name', 'currency'),
    symbol: stringField(data, 'symbol', 'currency'),
    networkKey: stringField(data, 'network_key', 'currency'),
    networkName: stringField(data, 'network_name', 'currency'),
    networkStandard: nullableStringField(data, 'network_standard', 'currency'),
    networkFamily: stringField(data, 'network_family', 'currency'),
    isMainnet: booleanField(data, 'is_mainnet', 'currency'),
    confirmationsRequired: integerField(data, 'confirmations_required', 'currency'),
    additional: additionalFields(data, [
      'name',
      'ticker',
      'minimum',
      'decimals',
      'type',
      'asset_name',
      'symbol',
      'network_key',
      'network_name',
      'network_standard',
      'network_family',
      'is_mainnet',
      'confirmations_required',
    ]),
  });
}

export function parseCurrencyCatalog(value: unknown): CurrencyCatalog {
  const data = asObject(value, 'currency_catalog');
  const catalog: Record<string, Currency> = {};

  for (const [ticker, rawCurrency] of Object.entries(data)) {
    const currency = parseCurrency(rawCurrency);
    if (currency.ticker !== ticker) {
      throw new MalformedResponseError('A currency catalog key does not match its ticker.');
    }
    catalog[ticker] = currency;
  }

  return Object.freeze(catalog);
}

export function parseCurrencyInfo(value: unknown): CurrencyInfo {
  const data = asObject(value, 'currency_info');
  const status = stringField(data, 'status', 'currency_info');
  if (status !== 'active') {
    throw new MalformedResponseError('currency_info.status must be active.');
  }
  const minimum = nullableStringField(data, 'minimum_transaction', 'currency_info');

  return Object.freeze({
    ticker: stringField(data, 'ticker', 'currency_info'),
    status,
    minimumTransaction: minimum === null ? null : decimalString(minimum, 'currency_info.minimum_transaction'),
    confirmationsRequired: integerField(data, 'confirmations_required', 'currency_info'),
    feePercent: decimalString(stringField(data, 'fee_percent', 'currency_info'), 'currency_info.fee_percent'),
    additional: additionalFields(data, [
      'ticker',
      'status',
      'minimum_transaction',
      'confirmations_required',
      'fee_percent',
    ]),
  });
}

export function parsePayment(value: unknown): Payment {
  const data = asObject(value, 'payment');
  const status = stringField(data, 'status', 'payment');
  if (status !== 'success') {
    throw new MalformedResponseError('payment.status must be success.');
  }
  const minimum = nullableStringField(data, 'minimum_transaction_coin', 'payment');

  return Object.freeze({
    addressIn: stringField(data, 'address_in', 'payment'),
    addressOut: stringField(data, 'address_out', 'payment'),
    callbackUrl: stringField(data, 'callback_url', 'payment'),
    priority: paymentPriority(stringField(data, 'priority', 'payment'), 'payment.priority'),
    minimumTransactionCoin: minimum === null ? null : decimalString(minimum, 'payment.minimum_transaction_coin'),
    status,
    additional: additionalFields(data, [
      'address_in',
      'address_out',
      'callback_url',
      'priority',
      'minimum_transaction_coin',
      'status',
    ]),
  });
}

function parsePricingTier(value: unknown): PricingTier {
  const data = asObject(value, 'pricing.tiers[]');
  const volumeTo = nullableStringField(data, 'volume_to', 'pricing.tiers[]');

  return Object.freeze({
    volumeFrom: decimalString(stringField(data, 'volume_from', 'pricing.tiers[]'), 'pricing.tiers[].volume_from'),
    volumeTo: volumeTo === null ? null : decimalString(volumeTo, 'pricing.tiers[].volume_to'),
    feePercent: decimalString(stringField(data, 'fee_percent', 'pricing.tiers[]'), 'pricing.tiers[].fee_percent'),
    additional: additionalFields(data, ['volume_from', 'volume_to', 'fee_percent']),
  });
}

export function parsePricingSchedule(value: unknown): PricingSchedule {
  const data = asObject(value, 'pricing');
  const tiers = Object.freeze(asList(data.tiers, 'pricing.tiers').map(parsePricingTier));

  return Object.freeze({
    volumeCurrency: stringField(data, 'volume_currency', 'pricing'),
    periodDays: integerField(data, 'period_days', 'pricing'),
    tiers,
    additional: additionalFields(data, ['volume_currency', 'period_days', 'tiers']),
    tierForVolume(volume: string): PricingTier | null {
      const candidate = decimalArgument(volume, 'Pricing volume');
      return (
        tiers.find(
          (tier) =>
            compareDecimalStrings(candidate, tier.volumeFrom) >= 0 &&
            (tier.volumeTo === null || compareDecimalStrings(candidate, tier.volumeTo) < 0),
        ) ?? null
      );
    },
  });
}

function parseCallbackDeliveryAttempt(value: unknown): CallbackDeliveryAttempt {
  const data = asObject(value, 'payment_logs.callbacks[].logs[]');

  return Object.freeze({
    requestUrl: stringField(data, 'request_url', 'payment_logs.callbacks[].logs[]'),
    response: nullableStringField(data, 'responses', 'payment_logs.callbacks[].logs[]'),
    responseStatus: nullableIntegerField(data, 'response_status', 'payment_logs.callbacks[].logs[]'),
    nextTry: nullableStringField(data, 'next_try', 'payment_logs.callbacks[].logs[]'),
    pending: flagField(data, 'pending', 'payment_logs.callbacks[].logs[]'),
    confirmed: flagField(data, 'confirmed', 'payment_logs.callbacks[].logs[]'),
    additional: additionalFields(data, [
      'request_url',
      'responses',
      'response_status',
      'next_try',
      'pending',
      'confirmed',
    ]),
  });
}

function parsePaymentLogCallback(value: unknown): PaymentLogCallback {
  const data = asObject(value, 'payment_logs.callbacks[]');
  const price = nullableStringField(data, 'price', 'payment_logs.callbacks[]');
  const deliveryAttempts = asList(data.logs, 'payment_logs.callbacks[].logs').map(parseCallbackDeliveryAttempt);

  return Object.freeze({
    uuid: stringField(data, 'uuid', 'payment_logs.callbacks[]'),
    transactionIdIn: nullableStringField(data, 'txid_in', 'payment_logs.callbacks[]'),
    vout: Object.hasOwn(data, 'vout') ? nullableIntegerField(data, 'vout', 'payment_logs.callbacks[]') : null,
    transactionIdOut: nullableStringField(data, 'txid_out', 'payment_logs.callbacks[]'),
    valueCoin: decimalString(
      stringField(data, 'value_coin', 'payment_logs.callbacks[]'),
      'payment_logs.callbacks[].value_coin',
    ),
    valueForwardedCoin: decimalString(
      stringField(data, 'value_forwarded_coin', 'payment_logs.callbacks[]'),
      'payment_logs.callbacks[].value_forwarded_coin',
    ),
    confirmations: integerField(data, 'confirmations', 'payment_logs.callbacks[]'),
    lastUpdate: nullableStringField(data, 'last_update', 'payment_logs.callbacks[]'),
    result: stringField(data, 'result', 'payment_logs.callbacks[]'),
    feePercent: decimalString(
      stringField(data, 'fee_percent', 'payment_logs.callbacks[]'),
      'payment_logs.callbacks[].fee_percent',
    ),
    feeCoin: decimalString(
      stringField(data, 'fee_coin', 'payment_logs.callbacks[]'),
      'payment_logs.callbacks[].fee_coin',
    ),
    price: price === null ? null : decimalString(price, 'payment_logs.callbacks[].price'),
    coin: stringField(data, 'coin', 'payment_logs.callbacks[]'),
    deliveryAttempts: Object.freeze(deliveryAttempts),
    additional: additionalFields(data, [
      'uuid',
      'txid_in',
      'vout',
      'txid_out',
      'value_coin',
      'value_forwarded_coin',
      'confirmations',
      'last_update',
      'result',
      'fee_percent',
      'fee_coin',
      'price',
      'coin',
      'logs',
    ]),
  });
}

export function parsePaymentLogs(value: unknown): PaymentLogs {
  const data = asObject(value, 'payment_logs');
  const status = stringField(data, 'status', 'payment_logs');
  if (status !== 'success') {
    throw new MalformedResponseError('payment_logs.status must be success.');
  }
  const callbacks = asList(data.callbacks, 'payment_logs.callbacks').map(parsePaymentLogCallback);

  return Object.freeze({
    status,
    addressIn: stringField(data, 'address_in', 'payment_logs'),
    addressOut: stringField(data, 'address_out', 'payment_logs'),
    callbackUrl: stringField(data, 'callback_url', 'payment_logs'),
    notifyPending: booleanField(data, 'notify_pending', 'payment_logs'),
    notifyConfirmations: integerField(data, 'notify_confirmations', 'payment_logs'),
    priority: paymentPriority(stringField(data, 'priority', 'payment_logs'), 'payment_logs.priority'),
    callbacks: Object.freeze(callbacks),
    additional: additionalFields(data, [
      'status',
      'address_in',
      'address_out',
      'callback_url',
      'notify_pending',
      'notify_confirmations',
      'priority',
      'callbacks',
    ]),
  });
}

export function parseCallbackPayload(value: unknown): CallbackPayload {
  try {
    const data = asObject(value, 'callback');
    const amount = stringField(data, 'value', 'callback');
    const valueCoin = stringField(data, 'value_coin', 'callback');
    const forwarded = stringField(data, 'value_forwarded', 'callback');
    const valueForwardedCoin = stringField(data, 'value_forwarded_coin', 'callback');

    if (amount !== valueCoin || forwarded !== valueForwardedCoin) {
      throw new CallbackPayloadError('Callback amount aliases do not match.');
    }

    const result = stringField(data, 'result', 'callback');
    const pending = flagField(data, 'pending', 'callback');
    let lifecycle: CallbackLifecycle;
    if (pending && result === CallbackLifecycle.Pending) {
      lifecycle = CallbackLifecycle.Pending;
    } else if (!pending && result === CallbackLifecycle.Confirmed) {
      lifecycle = CallbackLifecycle.Confirmed;
    } else {
      throw new CallbackPayloadError('The callback lifecycle fields are inconsistent.');
    }

    const uuid = stringField(data, 'uuid', 'callback');
    const addressIn = stringField(data, 'address_in', 'callback');
    const addressOut = stringField(data, 'address_out', 'callback');
    const coin = stringField(data, 'coin', 'callback');
    const confirmations = integerField(data, 'confirmations', 'callback');
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(uuid) ||
      addressIn === '' ||
      addressOut === '' ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,49}$/u.test(coin) ||
      confirmations < 0
    ) {
      throw new CallbackPayloadError('The verified callback contains an invalid required field.');
    }

    const vout = Object.hasOwn(data, 'vout') ? nullableIntegerField(data, 'vout', 'callback') : null;
    if (vout !== null && vout < 0) {
      throw new CallbackPayloadError('The verified callback contains an invalid output index.');
    }

    return Object.freeze({
      uuid,
      addressIn,
      addressOut,
      transactionIdIn: optionalNullableStringField(data, 'txid_in', 'callback'),
      vout,
      transactionIdOut: optionalNullableStringField(data, 'txid_out', 'callback'),
      confirmations,
      valueCoin: decimalString(valueCoin, 'callback.value_coin'),
      valueForwardedCoin: decimalString(valueForwardedCoin, 'callback.value_forwarded_coin'),
      feePercent: decimalString(stringField(data, 'fee', 'callback'), 'callback.fee'),
      feeCoin: decimalString(stringField(data, 'fee_coin', 'callback'), 'callback.fee_coin'),
      price:
        optionalNullableStringField(data, 'price', 'callback') === null
          ? null
          : decimalString(stringField(data, 'price', 'callback'), 'callback.price'),
      coin,
      result: lifecycle,
      pending,
      lifecycle,
      valueCoinConvert: optionalNullableStringField(data, 'value_coin_convert', 'callback'),
      valueForwardedCoinConvert: optionalNullableStringField(data, 'value_forwarded_coin_convert', 'callback'),
      additional: additionalFields(data, [
        'uuid',
        'address_in',
        'address_out',
        'txid_in',
        'vout',
        'txid_out',
        'confirmations',
        'value',
        'value_coin',
        'value_forwarded',
        'value_forwarded_coin',
        'fee',
        'fee_coin',
        'price',
        'coin',
        'result',
        'pending',
        'value_coin_convert',
        'value_forwarded_coin_convert',
      ]),
      isPending: () => lifecycle === CallbackLifecycle.Pending,
      isConfirmed: () => lifecycle === CallbackLifecycle.Confirmed,
    });
  } catch (error) {
    if (error instanceof CallbackPayloadError) {
      throw error;
    }
    if (error instanceof MalformedResponseError) {
      throw new CallbackPayloadError(error.message);
    }
    throw error;
  }
}

const callbackIntegerFields = ['confirmations', 'pending', 'vout'] as const;

export function parseVerifiedCallbackPayload(
  method: string,
  requestTarget: string,
  rawBody: Buffer,
  transport: CallbackTransport,
): CallbackPayload {
  const query = parseCallbackQuery(requestTarget);

  let data: UnknownRecord;
  switch (transport) {
    case CallbackTransport.Get:
      if (method !== 'GET' || rawBody.length !== 0) {
        throw new CallbackPayloadError('A verified GET callback must use GET with an empty body.');
      }
      data = normalizeCallbackIntegers(query);
      break;
    case CallbackTransport.FormPost:
      assertCallbackPost(method);
      data = normalizeCallbackIntegers(
        mergeCallbackFields(query, parseUrlEncoded(decodeUtf8(rawBody, 'callback form body'), 'callback form body')),
      );
      break;
    case CallbackTransport.JsonPost:
      assertCallbackPost(method);
      data = mergeCallbackFields(query, parseCallbackJson(rawBody));
      break;
    default:
      throw new CallbackPayloadError('The verified callback transport is not supported.');
  }

  return parseCallbackPayload(data);
}

function assertCallbackPost(method: string): void {
  if (method !== 'POST') {
    throw new CallbackPayloadError('A verified POST callback must use POST.');
  }
}

function parseCallbackQuery(requestTarget: string): UnknownRecord {
  const queryStart = requestTarget.indexOf('?');
  return queryStart === -1 ? {} : parseUrlEncoded(requestTarget.slice(queryStart + 1), 'callback query');
}

function parseUrlEncoded(encoded: string, context: string): UnknownRecord {
  const parameters = Object.create(null) as UnknownRecord;

  for (const pair of encoded.split('&')) {
    if (pair === '') {
      continue;
    }
    if (pair.includes(';') || /%(?![0-9A-Fa-f]{2})/u.test(pair)) {
      throw new CallbackPayloadError(`The verified ${context} contains invalid encoding.`);
    }

    const separator = pair.indexOf('=');
    const encodedName = separator === -1 ? pair : pair.slice(0, separator);
    const encodedValue = separator === -1 ? '' : pair.slice(separator + 1);
    let name: string;
    let value: string;
    try {
      name = decodeURIComponent(encodedName.replace(/\+/gu, ' '));
      value = decodeURIComponent(encodedValue.replace(/\+/gu, ' '));
    } catch {
      throw new CallbackPayloadError(`The verified ${context} contains invalid encoding.`);
    }

    if (
      name === '' ||
      [...name].some((character) => {
        const codePoint = character.codePointAt(0) ?? 0;
        return codePoint <= 0x1f || codePoint === 0x7f;
      })
    ) {
      throw new CallbackPayloadError(`The verified ${context} contains an invalid parameter name.`);
    }
    if (Object.hasOwn(parameters, name)) {
      throw new CallbackPayloadError(`The verified ${context} contains a duplicate parameter.`);
    }
    parameters[name] = value;
  }

  return parameters;
}

function mergeCallbackFields(query: UnknownRecord, body: UnknownRecord): UnknownRecord {
  if (Object.keys(query).some((key) => Object.hasOwn(body, key))) {
    throw new CallbackPayloadError('The verified callback query and body contain conflicting fields.');
  }
  return { ...query, ...body };
}

function normalizeCallbackIntegers(data: UnknownRecord): UnknownRecord {
  const normalized = { ...data };
  for (const field of callbackIntegerFields) {
    if (!Object.hasOwn(normalized, field) || typeof normalized[field] === 'number') {
      continue;
    }
    const value = normalized[field];
    if (typeof value !== 'string' || !/^(?:0|[1-9]\d*)$/u.test(value)) {
      throw new CallbackPayloadError('The verified callback contains a malformed integer field.');
    }
    const integer = Number(value);
    if (!Number.isSafeInteger(integer) || integer < 0) {
      throw new CallbackPayloadError('The verified callback contains an out-of-range integer field.');
    }
    normalized[field] = integer;
  }
  return normalized;
}

function parseCallbackJson(rawBody: Buffer): UnknownRecord {
  const json = decodeUtf8(rawBody, 'callback body');
  let value: unknown;
  try {
    value = JSON.parse(json) as unknown;
  } catch {
    throw new CallbackPayloadError('The verified callback body is not valid JSON.');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new CallbackPayloadError('The verified callback body must be a JSON object.');
  }
  assertUniqueTopLevelJsonKeys(json);
  return value as UnknownRecord;
}

function decodeUtf8(rawBody: Buffer, context: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(rawBody);
  } catch {
    throw new CallbackPayloadError(`The verified ${context} is not valid UTF-8.`);
  }
}

function assertUniqueTopLevelJsonKeys(json: string): void {
  let index = 0;
  index = skipJsonWhitespace(json, index);
  index += 1;
  const keys = new Set<string>();

  while (index < json.length) {
    index = skipJsonWhitespace(json, index);
    if (json[index] === '}') {
      return;
    }

    const keyToken = readJsonString(json, index);
    index = keyToken.nextIndex;
    const key = JSON.parse(keyToken.token) as unknown;
    if (typeof key !== 'string' || keys.has(key)) {
      throw new CallbackPayloadError('The verified callback body contains a duplicate JSON field.');
    }
    keys.add(key);

    index = skipJsonWhitespace(json, index);
    index += 1;
    index = skipJsonValue(json, index);
    index = skipJsonWhitespace(json, index);
    if (json[index] === ',') {
      index += 1;
      continue;
    }
    return;
  }
}

function readJsonString(json: string, start: number): { readonly token: string; readonly nextIndex: number } {
  let index = start + 1;
  let escaped = false;
  while (index < json.length) {
    const character = json[index];
    index += 1;
    if (escaped) {
      escaped = false;
    } else if (character === '\\') {
      escaped = true;
    } else if (character === '"') {
      return { token: json.slice(start, index), nextIndex: index };
    }
  }
  throw new CallbackPayloadError('The verified callback body contains an invalid JSON field name.');
}

function skipJsonValue(json: string, start: number): number {
  let index = start;
  let nestedDepth = 0;
  let inString = false;
  let escaped = false;

  while (index < json.length) {
    const character = json[index] ?? '';
    if (inString) {
      index += 1;
      if (escaped) {
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }

    if (character === '"') {
      inString = true;
    } else if (character === '{' || character === '[') {
      nestedDepth += 1;
    } else if (character === '}' || character === ']') {
      if (nestedDepth === 0) {
        return index;
      }
      nestedDepth -= 1;
    } else if (character === ',' && nestedDepth === 0) {
      return index;
    }
    index += 1;
  }
  return index;
}

function skipJsonWhitespace(json: string, start: number): number {
  let index = start;
  while (index < json.length && /[\t\n\r ]/u.test(json[index] ?? '')) {
    index += 1;
  }
  return index;
}

export function createPaymentPayload(request: {
  readonly callbackUrl: string;
  readonly addressOut: string;
  readonly notifyPending?: boolean;
  readonly confirmations?: number;
  readonly callbackTransport?: CallbackTransport;
  readonly priority?: PaymentPriority;
  readonly convertToUsdt?: boolean;
}): Record<string, string | number> {
  const callbackTransport = request.callbackTransport ?? CallbackTransport.JsonPost;
  const payload: Record<string, string | number> = {
    callback_url: request.callbackUrl,
    address_out: request.addressOut,
    pending: request.notifyPending === true ? 1 : 0,
    post: callbackTransport === CallbackTransport.Get ? 0 : 1,
    json: callbackTransport === CallbackTransport.JsonPost ? 1 : 0,
    priority: request.priority ?? PaymentPriority.Default,
    convert: request.convertToUsdt === true ? 1 : 0,
  };

  if (request.confirmations !== undefined) {
    payload.confirmations = request.confirmations;
  }

  return payload;
}
