import {
  CallbackTransport,
  CallbackLifecycle,
  CallbackVerifier,
  CryptPaysClient,
  PaymentPriority,
  RetryPolicy,
  type CallbackPayload,
  type CreatePaymentRequest,
  type DecimalString,
} from '../src/index.js';

const client = new CryptPaysClient({
  retryPolicy: RetryPolicy.safeReads({ maxAttempts: 2 }),
});
const request: CreatePaymentRequest = {
  ticker: 'bep20_usdt',
  callbackUrl: 'https://merchant.example/callback',
  addressOut: '0x1111111111111111111111111111111111111111',
  callbackTransport: CallbackTransport.JsonPost,
  priority: PaymentPriority.Default,
};
const payment = client.createPayment(request);
const decimal: Promise<DecimalString | null> = payment.then((value) => value.minimumTransactionCoin);
const payload: CallbackPayload | undefined = undefined;
const verifier: CallbackVerifier | undefined = undefined;
void decimal;
void payload;
void verifier;
void CallbackLifecycle.Pending;
