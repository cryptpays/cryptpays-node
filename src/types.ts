export type DecimalString = string & {
  readonly __decimalString: unique symbol;
};

export const CallbackTransport = Object.freeze({
  Get: 'get',
  FormPost: 'form_post',
  JsonPost: 'json_post',
} as const);

export type CallbackTransport = (typeof CallbackTransport)[keyof typeof CallbackTransport];

export const CallbackLifecycle = Object.freeze({
  Pending: 'pending',
  Confirmed: 'sent',
} as const);

export type CallbackLifecycle = (typeof CallbackLifecycle)[keyof typeof CallbackLifecycle];

export const PaymentPriority = Object.freeze({
  Slow: 'slow',
  Default: 'default',
  Fast: 'fast',
} as const);

export type PaymentPriority = (typeof PaymentPriority)[keyof typeof PaymentPriority];

export interface CreatePaymentRequest {
  readonly ticker: string;
  readonly callbackUrl: string;
  readonly addressOut: string;
  readonly notifyPending?: boolean;
  readonly confirmations?: number;
  readonly callbackTransport?: CallbackTransport;
  readonly priority?: PaymentPriority;
  readonly convertToUsdt?: boolean;
}

export interface Currency {
  readonly name: string;
  readonly ticker: string;
  readonly minimum: DecimalString | null;
  readonly decimals: number;
  readonly type: string;
  readonly assetName: string;
  readonly symbol: string;
  readonly networkKey: string;
  readonly networkName: string;
  readonly networkStandard: string | null;
  readonly networkFamily: string;
  readonly isMainnet: boolean;
  readonly confirmationsRequired: number;
  readonly additional: Readonly<Record<string, unknown>>;
}

export type CurrencyCatalog = Readonly<Record<string, Currency>>;

export interface CurrencyInfo {
  readonly ticker: string;
  readonly status: 'active';
  readonly minimumTransaction: DecimalString | null;
  readonly confirmationsRequired: number;
  readonly feePercent: DecimalString;
  readonly additional: Readonly<Record<string, unknown>>;
}

export interface Payment {
  readonly addressIn: string;
  readonly addressOut: string;
  readonly callbackUrl: string;
  readonly priority: PaymentPriority;
  readonly minimumTransactionCoin: DecimalString | null;
  readonly status: 'success';
  readonly additional: Readonly<Record<string, unknown>>;
}

export interface PricingTier {
  readonly volumeFrom: DecimalString;
  readonly volumeTo: DecimalString | null;
  readonly feePercent: DecimalString;
  readonly additional: Readonly<Record<string, unknown>>;
}

export interface PricingSchedule {
  readonly volumeCurrency: string;
  readonly periodDays: number;
  readonly tiers: readonly PricingTier[];
  readonly additional: Readonly<Record<string, unknown>>;
  tierForVolume(volume: DecimalString | string): PricingTier | null;
}

export interface CallbackDeliveryAttempt {
  readonly requestUrl: string;
  readonly response: string | null;
  readonly responseStatus: number | null;
  readonly nextTry: string | null;
  readonly pending: boolean;
  readonly confirmed: boolean;
  readonly additional: Readonly<Record<string, unknown>>;
}

export interface PaymentLogCallback {
  readonly uuid: string;
  readonly transactionIdIn: string | null;
  readonly vout: number | null;
  readonly transactionIdOut: string | null;
  readonly valueCoin: DecimalString;
  readonly valueForwardedCoin: DecimalString;
  readonly confirmations: number;
  readonly lastUpdate: string | null;
  readonly result: string;
  readonly feePercent: DecimalString;
  readonly feeCoin: DecimalString;
  readonly price: DecimalString | null;
  readonly coin: string;
  readonly deliveryAttempts: readonly CallbackDeliveryAttempt[];
  readonly additional: Readonly<Record<string, unknown>>;
}

export interface PaymentLogs {
  readonly status: 'success';
  readonly addressIn: string;
  readonly addressOut: string;
  readonly callbackUrl: string;
  readonly notifyPending: boolean;
  readonly notifyConfirmations: number;
  readonly priority: PaymentPriority;
  readonly callbacks: readonly PaymentLogCallback[];
  readonly additional: Readonly<Record<string, unknown>>;
}

export interface CallbackPayload {
  readonly uuid: string;
  readonly addressIn: string;
  readonly addressOut: string;
  readonly transactionIdIn: string | null;
  readonly vout: number | null;
  readonly transactionIdOut: string | null;
  readonly confirmations: number;
  readonly valueCoin: DecimalString;
  readonly valueForwardedCoin: DecimalString;
  readonly feePercent: DecimalString;
  readonly feeCoin: DecimalString;
  readonly price: DecimalString | null;
  readonly coin: string;
  readonly result: CallbackLifecycle;
  readonly pending: boolean;
  readonly lifecycle: CallbackLifecycle;
  readonly valueCoinConvert: string | null;
  readonly valueForwardedCoinConvert: string | null;
  readonly additional: Readonly<Record<string, unknown>>;
  isPending(): boolean;
  isConfirmed(): boolean;
}
