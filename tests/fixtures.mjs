export const TIMESTAMP = '1735689600';
export const METHOD = 'post';
export const HOST = 'Merchant.Example';
export const REQUEST_TARGET = '/payments/callback?order_id=abc%2B123';
export const BODY =
  '{"uuid":"9ab63121-41f8-4c56-9c28-c78e9b44b487","address_in":"0x2222222222222222222222222222222222222222","address_out":"0x1111111111111111111111111111111111111111","txid_in":"0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","txid_out":"0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","confirmations":12,"value":"100.00","value_coin":"100.00","value_forwarded":"98.80","value_forwarded_coin":"98.80","fee":"1.00","fee_coin":"1.20","price":"1.00","coin":"bep20_usdt","result":"sent","pending":0}';
export const SIGNATURE =
  'B/ZDbqJvLn6QO3XmbJrE7UWKWrQxQTAxLduUK+AC4+q2PBGjeqUJivTXs0MEsU9Am/Vf+Gw+731VOSyOQ36pAwiI8XlUVWfdE5n/XqURpo6CiaBOCgXm2BH6opfsFYYOsImZSWHJ4PnlGo+deuD8hZ4IoxjABlqOh4wLasn9/z7HxlhPlvgDk64YgckB4Ft0b8VpfTdzvD1lGni0/7x8JeOTimV+NJ1IhCq2z606vj2dGumI9aKPJoz91DsDJVhI9KikU+NeDlw7uTW5wKUEaUu0DcQqGIVb3XYRJpr8mqPVifFpD9P3DI6964OSP4sLskCnUs3EO+rkS9oSkTCFJQ==';
export const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA7Yr8qTK6ej5l7gYQOvof
FF/wYUPHWEJfYSFM+mAgFPh8DKNni0XgR0/Kpbv6y3Pp5g6p5skcy9yS83YYIqT2
BuWG25HvYWVqc8ydFJn7beZZ6TuKuhILXAVKvYWPj9yqW+SwKvYVQXBVfMTxRGfK
HE9STsix3GumpNKL52UWZweOUZx6U+AtXrlZDhjmOlNb6PyfK9RhF7TuoEVF9yHt
7hhWMp3yWGs96mcCCBzNB260upOjn8fVxIfc7cNuqzzW/jQrBIUcU6Gd69MI+25W
enSOfr78webXwkjxD7q4wUzhD6t0hVX58ivD3Oz5m7uH2BVAWT+JDlMhzOzqW1Lr
rQIDAQAB
-----END PUBLIC KEY-----`;

export function goldenRequest(overrides = {}) {
  return {
    timestamp: TIMESTAMP,
    signature: SIGNATURE,
    method: METHOD,
    host: HOST,
    requestTarget: REQUEST_TARGET,
    rawBody: Buffer.from(BODY),
    ...overrides,
  };
}

export function currencyFixture() {
  return {
    name: 'Tether USD (BEP-20)',
    ticker: 'bep20_usdt',
    minimum: '1.250000000000000000',
    decimals: 18,
    type: 'token',
    asset_name: 'Tether USD',
    symbol: 'USDT',
    network_key: 'bsc',
    network_name: 'BNB Smart Chain',
    network_standard: 'BEP-20',
    network_family: 'evm',
    is_mainnet: true,
    confirmations_required: 12,
  };
}

export function paymentFixture(callbackUrl, addressOut) {
  return {
    address_in: '0x2222222222222222222222222222222222222222',
    address_out: addressOut,
    callback_url: callbackUrl,
    priority: 'default',
    minimum_transaction_coin: '1.250000000000000000',
    status: 'success',
    future_field: 'preserved',
  };
}
