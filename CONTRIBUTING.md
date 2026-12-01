# Contributing to the CryptPays Node.js SDK

Thank you for helping improve the official server-side SDK. Contributions should preserve the verified public Merchant API contract, security boundaries, TypeScript-first design, ESM/CommonJS compatibility, and zero runtime dependencies unless a change has been explicitly approved.

## Development environment

Use a currently supported Node.js 22, 24, or 26 release and Yarn 1.22.22.

```bash
yarn install --frozen-lockfile
yarn lint
yarn format:check
yarn typecheck
yarn test
yarn test:coverage
yarn test:package
yarn audit
```

Tests must remain deterministic and offline. Use mocked Fetch responses, synthetic identifiers, synthetic callback fixtures, and ephemeral test keys. Never use production credentials, customer data, real transactions, live payment requests, private gateway endpoints, wallet keys, or blockchain signing.

## Changes

- Keep public interfaces typed and idiomatic for JavaScript and TypeScript consumers.
- Preserve decimal strings without conversion through JavaScript `number` arithmetic.
- Never add automatic retries to payment creation.
- Verify callback signatures over the exact raw request target and body before parsing payment fields.
- Preserve unknown additive response fields for forward compatibility.
- Add focused regression tests for bug fixes and contract changes.
- Update public documentation and the changelog when behavior visible to consumers changes.
- Avoid new runtime dependencies. Discuss any proposed dependency before implementation.

Run formatting with `yarn format` only for files intentionally changed, then confirm `yarn format:check` and `git diff --check` pass.

## Pull requests

Keep pull requests focused and explain the verified contract or developer problem being addressed. Include test results, compatibility impact, security considerations, and any public API changes. Maintainers may request changes before accepting a contribution.

## Security reports

Do not disclose suspected vulnerabilities in a public issue or pull request. Follow [SECURITY.md](SECURITY.md) and report privately to `security@cryptpays.com`.

By contributing, you agree that your contribution may be distributed under this repository's MIT License.
