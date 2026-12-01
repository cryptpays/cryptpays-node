# Transactional and idempotent callback processing

CryptPays verifies delivery authenticity; the merchant application owns order state, database transactions, authorization, and fulfillment. Pending and confirmed callbacks intentionally share one UUID.

The following TypeScript is an illustrative application contract, not an SDK database implementation:

```ts
import type { CallbackPayload } from '@cryptpays/sdk';

interface MerchantPaymentRow {
  readonly orderReference: string;
  readonly ticker: string;
  readonly addressOut: string;
  readonly expectedIncomingTransaction?: string;
  readonly status: 'created' | 'pending' | 'confirmed';
  readonly callbackUuid?: string;
}

interface PaymentTransaction {
  lockPayment(orderReference: string): Promise<MerchantPaymentRow>;
  recordPending(orderReference: string, uuid: string): Promise<void>;
  recordConfirmed(orderReference: string, uuid: string, transactionId: string): Promise<void>;
  enqueueFulfillmentOnce(orderReference: string, uuid: string): Promise<void>;
}

interface MerchantDatabase {
  transaction<T>(work: (transaction: PaymentTransaction) => Promise<T>): Promise<T>;
}

async function persistVerifiedCallback(
  database: MerchantDatabase,
  payload: CallbackPayload,
): Promise<void> {
  const orderReference = payload.additional.order_id;
  if (typeof orderReference !== 'string' || orderReference === '') {
    throw new Error('Missing authenticated order reference');
  }

  await database.transaction(async (transaction) => {
    // SELECT ... FOR UPDATE, an advisory lock, or an equivalent atomic mechanism.
    const payment = await transaction.lockPayment(orderReference);

    if (payment.ticker !== payload.coin || payment.addressOut !== payload.addressOut) {
      throw new Error('Callback identity does not match the stored payment');
    }

    if (payload.isPending()) {
      // A duplicate pending event is harmless. A delayed pending event must never
      // downgrade a confirmed payment.
      if (payment.status !== 'confirmed') {
        await transaction.recordPending(orderReference, payload.uuid);
      }
      return;
    }

    if (payment.status === 'confirmed') {
      // Repeated or concurrent confirmed delivery must not enqueue another effect.
      if (payment.callbackUuid !== payload.uuid) {
        throw new Error('Order is already confirmed by another callback identity');
      }
      return;
    }

    if (payload.transactionIdIn === null) {
      throw new Error('Confirmed callback is missing its incoming transaction identity');
    }
    if (
      payment.expectedIncomingTransaction !== undefined &&
      payment.expectedIncomingTransaction !== payload.transactionIdIn
    ) {
      throw new Error('Incoming transaction does not match the order');
    }

    await transaction.recordConfirmed(orderReference, payload.uuid, payload.transactionIdIn);
    // Back this with a unique database constraint on the fulfillment identity.
    // An outbox worker can perform application fulfillment after commit.
    await transaction.enqueueFulfillmentOnce(orderReference, payload.uuid);
  });
}
```

Required application behavior:

- Pending followed by confirmed advances the same UUID to confirmed.
- Confirmed without an earlier pending event is valid.
- Duplicate pending and duplicate confirmed deliveries are idempotent.
- A delayed pending delivery cannot downgrade confirmed state.
- Concurrent confirmed deliveries serialize through a lock or atomic update and a unique fulfillment constraint.
- A database rollback must return a non-200 response so CryptPays can retry.
- Return exactly HTTP 200 only after the transaction commits. Do not return 201, 202, 204, or a redirect as success.

Timestamp freshness limits stale replay but does not replace durable business idempotency. Validate the stored order reference, ticker, payout address, incoming transaction identity, and decimal-string amount policy before fulfillment.
