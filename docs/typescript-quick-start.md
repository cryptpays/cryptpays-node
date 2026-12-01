# TypeScript quick start

The SDK ships declarations and requires no generated types. This example keeps monetary values as decimal strings and selects a currency from the live catalog rather than a hardcoded supported-currency list.

```ts
import {
  CallbackTransport,
  CryptPaysClient,
  CryptPaysError,
  type Currency,
  type Payment,
} from '@cryptpays/sdk';

const client = new CryptPaysClient();

async function createCheckout(): Promise<{
  currency: Currency;
  payment: Payment;
}> {
  const currencies = await client.listCurrencies();
  const currency = currencies.bep20_usdt;
  if (currency === undefined) {
    throw new Error('Selected currency is not currently available');
  }

  const payment = await client.createPayment({
    ticker: currency.ticker,
    callbackUrl: 'https://merchant.example/cryptpays/callback?order_id=opaque-order-7f31',
    addressOut: '0x1111111111111111111111111111111111111111',
    callbackTransport: CallbackTransport.JsonPost,
  });

  return { currency, payment };
}

try {
  const { currency, payment } = await createCheckout();
  console.log({
    network: currency.networkName,
    asset: currency.assetName,
    address: payment.addressIn,
    minimumDeposit: payment.minimumTransactionCoin,
  });
} catch (error: unknown) {
  if (error instanceof CryptPaysError) {
    console.error('CryptPays request failed:', error.message);
  } else {
    throw error;
  }
}
```

Do not convert `minimumTransactionCoin`, prices, fee percentages, or callback amounts to JavaScript `number`. Continue with the [callback verification guide](callback-verification.md) and [transactional processing guide](transactional-processing.md).
