export class CryptPaysError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ConfigurationError extends CryptPaysError {}

export class InvalidArgumentError extends CryptPaysError {}

export class TransportError extends CryptPaysError {}

export class TimeoutError extends TransportError {}

export class MalformedResponseError extends CryptPaysError {}

export class CallbackVerificationError extends CryptPaysError {}

export class CallbackPayloadError extends CryptPaysError {}

export class HttpError extends CryptPaysError {
  public constructor(
    public readonly statusCode: number,
    public readonly retryAfterSeconds: number | null = null,
    message = `CryptPays returned unexpected HTTP status ${statusCode}.`,
  ) {
    super(message);
  }
}

export class RateLimitError extends HttpError {}

export class ApiError extends HttpError {
  public constructor(
    statusCode: number,
    public readonly apiCode: number,
    public readonly error: string,
    public readonly apiMessage: string,
    public readonly validationErrors: Readonly<Record<string, unknown>> = {},
    retryAfterSeconds: number | null = null,
  ) {
    super(statusCode, retryAfterSeconds, `CryptPays API error ${apiCode}.`);
    this.name = new.target.name;
  }
}
