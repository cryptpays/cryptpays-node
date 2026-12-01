# Security policy

## Supported versions

The `0.1.x` line is pre-stable and receives security fixes while it is the current development line. A formal long-term support policy will be defined before `1.0.0`.

## Reporting a vulnerability

Report suspected vulnerabilities privately to `security@cryptpays.com`. Do not open a public issue containing exploit details, callback URLs, merchant data, transaction records, credentials, wallet material, or production configuration. CryptPays does not promise a bug bounty or a guaranteed response time.

Include the affected SDK version, a minimal local reproduction, expected impact, and any suggested mitigation. Use synthetic values and redact capability-bearing callback URLs.

## Security boundaries

This package:

- calls only the verified public Merchant API surface;
- contains no authentication secrets, production credentials, private keys, mnemonics, or blockchain signing;
- never calls Admin, provider-webhook, private Node, wallet, broadcast, payout, or infrastructure APIs;
- does not automatically retry payment creation;
- validates the exact returned payout address and callback identity;
- treats every monetary value as a decimal string;
- verifies callbacks over the exact raw method, hostname, request target, body, and timestamp;
- parses JSON, form, and GET callback fields only after verification and rejects ambiguous authenticated input;
- accepts only supported RSA public-key material for callback verification;
- disables redirects and retries by default;
- does not log requests, responses, callback URLs, or callback payloads;
- performs no telemetry or automatic fulfillment.

Applications remain responsible for secret-safe logging, trusted proxy configuration, durable callback idempotency, order validation, authorization around payment logs, dependency updates, public-key caching, and returning HTTP 200 only after successful durable processing. Use a database lock or equivalent atomic transition plus a unique fulfillment constraint; timestamp freshness alone is not replay protection for business effects.

Treat `baseUrl`, payment callback URLs, and payout addresses as trusted server-side configuration or validated merchant data, never arbitrary end-user input. A custom `baseUrl` directs the injected fetch implementation to that host. The SDK never dereferences callback URLs; CryptPays also applies server-side callback-destination validation.

An injected fetch implementation may have its own logging, tracing, proxy, redirect, or retry behavior. The SDK requests `redirect: "manual"`, but applications must ensure the implementation honors it and redacts request URLs, query strings, and bodies. Payment-log queries contain the complete capability-bearing callback URL.

## Callback URL confidentiality

The callback URL is both a payment identity and the lookup input for payment logs. Generate a high-entropy, unguessable per-order reference. Keep the complete URL server-side, redact it from logs and traces, and never expose payment-log lookup through an unauthenticated browser or mobile endpoint.

## Dependency and release integrity

Review Yarn dependency advisories, the packed-file manifest, and the release diff before tagging. Publication, npm registration, signing, provenance, and the included MIT license remain subject to project-owner approval. This repository contains no release credentials or automated publishing configuration.
