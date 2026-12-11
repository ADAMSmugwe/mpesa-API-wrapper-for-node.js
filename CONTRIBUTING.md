# Contributing to `adams-mpesa-sdk`

Thank you for helping improve `adams-mpesa-sdk`!

## Prerequisites

- **Node.js:** `>= 18.0.0` (Node 18, 20, and 22 are tested in CI)
- **npm:** included with Node.js

## Local Setup

```bash
git clone https://github.com/ADAMSmugwe/mpesa-API-wrapper-for-node.js.git
cd mpesa-API-wrapper-for-node.js
npm ci
```

## Verification Workflow

Before opening a pull request, run the full verification suite locally:

```bash
npm run lint
npm run typecheck:examples
npm run test:coverage
npm run build
node test-imports.mjs
node -e "const pkg = require('./dist/index.js'); if (!pkg.Mpesa || !pkg.default) process.exit(1); console.log('CJS OK')"
node bin/cli.js --help
```

## Coding & Compatibility Guidelines

- Preserve backward compatibility for existing public `Mpesa` methods, exported types, and error classes.
- Keep runtime `dependencies` minimal (optional integrations such as `express`, `bullmq`, and `ioredis` belong in optional `peerDependencies`).
- Never retry non-idempotent financial POSTs (`stkPush`, `b2c`) on ambiguous timeouts or network errors, and never retry `MpesaAuthError` or non-429 4xx responses.
- Never commit `.env` files, real API credentials, certificates, or personal phone numbers.
- Add unit tests in `test/` for all new behavior and maintain coverage thresholds (`>= 85%` statements, `>= 70%` branches).

## Submitting a Pull Request

1. Create a feature branch from `main`.
2. Keep changes focused and well-tested.
3. Update `README.md` or `CHANGELOG.md` if public behavior or configuration changes.
4. Open a pull request against `main` describing the motivation and verification results.
