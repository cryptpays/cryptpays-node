# JavaScript quick start

This is the shortest server-side payment-address workflow. It uses synthetic merchant values; replace them with trusted application configuration and an opaque order reference.

```js
import {
  CallbackTransport,
  CryptPaysClient,
  CryptPaysError,
} from '@cryptpays/sdk';

const client = new CryptPaysClient();

try {
  const currencies = await client.listCurrencies();
  const currency = currencies.bep20_usdt;
  if (!currency) throw new Error('Selected currency is not currently available');

  const payment = await client.createPayment({
    ticker: currency.ticker,
    callbackUrl: 'https://merchant.example/cryptpays/callback?order_id=opaque-order-7f31',
    addressOut: '0x1111111111111111111111111111111111111111',
    callbackTransport: CallbackTransport.JsonPost,
  });

  // Render these values with normal HTML escaping. Keep callbackUrl server-side.
  console.log(`Network: ${currency.networkName}`);
  console.log(`Send ${currency.assetName} to: ${payment.addressIn}`);
  console.log(`Minimum deposit: ${payment.minimumTransactionCoin ?? 'not supplied'}`);
} catch (error) {
  if (error instanceof CryptPaysError) {
    console.error('CryptPays request failed:', error.message);
  } else {
    throw error;
  }
}
```

Payment creation is never retried automatically. Reuse behavior belongs to the gateway: repeating the exact compatible identity may return the existing address, while changed immutable configuration must not be assumed to update it.

Continue with the [callback verification guide](callback-verification.md) and [transactional processing guide](transactional-processing.md) before enabling fulfillment.
