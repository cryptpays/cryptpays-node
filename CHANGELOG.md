# Changelog

All notable changes to this project will be documented in this file.

The format follows Keep a Changelog, and releases use Semantic Versioning.

## [Unreleased]

### Documentation

- Replace pre-publication installation wording with the released npm command and links to the official SDK guide, integrations directory, and public changelog.

## [0.1.0] - 2026-12-01

### Added

- Add authenticated typed parsing for JSON POST, form POST, and GET callbacks.
- Add typed callback lifecycle values with `isPending()` and `isConfirmed()` helpers.
- Add exact-decimal pricing-tier selection without JavaScript number conversion.
- Adopt the PHP SDK's synthetic language-neutral API and signed callback conformance fixture.
- Add complete JavaScript, TypeScript, Express, Fastify, transactional processing, and optional address-only QR guidance.
- Add ESLint, Prettier, declaration validation, and enforced coverage checks as development-only tooling.
- Add a TypeScript-first public Merchant API client with injectable Fetch API transport and zero runtime dependencies.
- Add ESM, CommonJS, and TypeScript declaration builds for maintained Node.js 22, 24, and 26 releases.
- Add typed currency catalog, currency information, pricing, payment creation, callback public key, and server-side payment-log responses.
- Add exact returned payout-address and callback-identity validation.
- Add decimal-string validation for monetary and percentage fields and preservation of additive response fields.
- Add explicit bounded retries for safe reads, disabled by default and prohibited for payment creation.
- Add RSA-SHA256 callback verification over exact raw request bytes with an inclusive 300-second freshness window.

### Changed

- Align strict callback transport validation, required fields, timestamps, signatures, and RSA public-key handling with the published PHP SDK contract.
- Parse integer and strict HTTP-date `Retry-After` values for bounded safe-read retries.
- Sanitize printable API exceptions while retaining structured server details through explicit properties.
- Move the supported runtime matrix to maintained Node.js 22, 24, and 26 releases; Node.js 20 is end-of-life.

### Security

- Reject private, encrypted-private, non-RSA, and malformed callback key material before it can be retained or exposed by `CallbackPublicKey`.
- Reject mixed public/private PEM input, ambiguous callback parameters, duplicate JSON fields, malformed encoding, and conflicting authenticated query/body fields.

### Tests

- Add synthetic SPKI and PKCS#1 RSA public-key acceptance tests and private-key boundary regression coverage.
- Add callback transport, lifecycle, decimal boundary, payment identity, Retry-After, and cross-language conformance regression coverage.
- Validate backend-derived and shared synthetic callback signature vectors, mocked HTTP behavior, and isolated package consumers.
- Add minimal-permission CI for Node.js 22, 24, and 26 with frozen Yarn installs, dependency audits, coverage enforcement, and release-archive validation.
