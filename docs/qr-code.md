# Optional address-only QR code

QR rendering is an application concern and is deliberately not a dependency of `@cryptpays/sdk`. The maintained MIT-licensed [`qrcode`](https://www.npmjs.com/package/qrcode) package can create a PNG data URL locally without sending the payment address to an external service.

Install it in the merchant application, not the SDK:

```bash
yarn add qrcode
yarn add --dev @types/qrcode # TypeScript applications
```

```ts
import QRCode from 'qrcode';

const qrDataUrl = await QRCode.toDataURL(payment.addressIn, {
  type: 'image/png',
  errorCorrectionLevel: 'M',
  margin: 2,
  width: 256,
});

// Pass qrDataUrl, payment.addressIn, and the selected network name to a view
// that performs its normal contextual HTML escaping.
return response.render('payment', {
  address: payment.addressIn,
  network: selectedCurrency.networkName,
  qrDataUrl,
});
```

The QR content is exactly `payment.addressIn`. Do not prepend an unverified payment URI scheme or append an amount. Always display the selected blockchain network and asset as text beside the QR code, and allow the customer to compare or copy the complete address.
