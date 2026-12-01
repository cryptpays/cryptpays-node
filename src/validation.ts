import { Buffer } from 'node:buffer';
import { InvalidArgumentError, MalformedResponseError } from './errors.js';
import type { DecimalString } from './types.js';

export type UnknownRecord = Record<string, unknown>;

const decimalPattern = /^(?:0|[1-9]\d*)(?:\.\d+)?$/u;

export function asObject(value: unknown, context: string): UnknownRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new MalformedResponseError(`${context} must be a JSON object.`);
  }

  return value as UnknownRecord;
}

export function asList(value: unknown, context: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new MalformedResponseError(`${context} must be a JSON array.`);
  }

  return value;
}

export function stringField(data: UnknownRecord, key: string, context: string): string {
  const value = data[key];
  if (typeof value !== 'string') {
    throw new MalformedResponseError(`${context}.${key} must be a string.`);
  }

  return value;
}

export function nullableStringField(data: UnknownRecord, key: string, context: string): string | null {
  const value = data[key];
  if (value !== null && typeof value !== 'string') {
    throw new MalformedResponseError(`${context}.${key} must be a string or null.`);
  }

  return value;
}

export function optionalNullableStringField(data: UnknownRecord, key: string, context: string): string | null {
  return Object.hasOwn(data, key) ? nullableStringField(data, key, context) : null;
}

export function integerField(data: UnknownRecord, key: string, context: string): number {
  const value = data[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new MalformedResponseError(`${context}.${key} must be an integer.`);
  }

  return value;
}

export function nullableIntegerField(data: UnknownRecord, key: string, context: string): number | null {
  const value = data[key];
  if (value !== null && (typeof value !== 'number' || !Number.isSafeInteger(value))) {
    throw new MalformedResponseError(`${context}.${key} must be an integer or null.`);
  }

  return value;
}

export function booleanField(data: UnknownRecord, key: string, context: string): boolean {
  const value = data[key];
  if (typeof value !== 'boolean') {
    throw new MalformedResponseError(`${context}.${key} must be a boolean.`);
  }

  return value;
}

export function flagField(data: UnknownRecord, key: string, context: string): boolean {
  const value = data[key];
  if (value !== 0 && value !== 1) {
    throw new MalformedResponseError(`${context}.${key} must be 0 or 1.`);
  }

  return value === 1;
}

export function decimalString(value: unknown, context: string): DecimalString {
  if (typeof value !== 'string' || !decimalPattern.test(value)) {
    throw new MalformedResponseError(`${context} must be a non-negative ordinary decimal string.`);
  }

  return value as DecimalString;
}

export function decimalArgument(value: string, context: string): DecimalString {
  if (typeof value !== 'string' || !decimalPattern.test(value)) {
    throw new InvalidArgumentError(`${context} must be a non-negative ordinary decimal string.`);
  }

  return value as DecimalString;
}

export function compareDecimalStrings(left: DecimalString, right: DecimalString): number {
  const [leftWhole = '', leftFraction = ''] = left.split('.', 2);
  const [rightWhole = '', rightFraction = ''] = right.split('.', 2);

  if (leftWhole.length !== rightWhole.length) {
    return leftWhole.length < rightWhole.length ? -1 : 1;
  }
  if (leftWhole !== rightWhole) {
    return leftWhole < rightWhole ? -1 : 1;
  }

  const fractionLength = Math.max(leftFraction.length, rightFraction.length);
  const normalizedLeft = leftFraction.padEnd(fractionLength, '0');
  const normalizedRight = rightFraction.padEnd(fractionLength, '0');
  if (normalizedLeft === normalizedRight) {
    return 0;
  }
  return normalizedLeft < normalizedRight ? -1 : 1;
}

export function additionalFields(data: UnknownRecord, knownKeys: readonly string[]): Readonly<UnknownRecord> {
  const known = new Set(knownKeys);
  return Object.freeze(Object.fromEntries(Object.entries(data).filter(([key]) => !known.has(key))));
}

export function assertTicker(ticker: string): void {
  if (typeof ticker !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,49}$/u.test(ticker)) {
    throw new InvalidArgumentError('The ticker must be a canonical CryptPays ticker.');
  }
}

export function assertCallbackUrl(callbackUrl: string): void {
  if (typeof callbackUrl !== 'string') {
    throw new InvalidArgumentError('The callback URL must be an absolute HTTP(S) URL.');
  }
  let parsed: URL;
  try {
    parsed = new URL(callbackUrl);
  } catch {
    throw new InvalidArgumentError('The callback URL must be an absolute HTTP(S) URL.');
  }

  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.hash !== '' ||
    Buffer.byteLength(callbackUrl, 'utf8') > 2_048
  ) {
    throw new InvalidArgumentError(
      'The callback URL must be an absolute HTTP(S) URL without credentials or a fragment.',
    );
  }
}

export function rfc3986Encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/gu,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}
