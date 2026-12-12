# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.2.0] - 2026-12-11

### Added
- **Observability & Telemetry Hooks (`E1`):** Added `MpesaLogger`, `MpesaHooks` (`onRequest`, `onResponse`, `onError`, `onRetry`, `onTokenRefresh`), `RequestOptions` (`requestId`, `timeout`), correlation IDs (`X-Request-ID`), `durationMs` timing, and exception-safe sanitized logging across `authenticatedPost` and `TokenManager`.
- **Framework-Agnostic Callback Parsers & ResultCode Catalog (`E2`):** Added `src/core/result-codes.ts` (`DARAJA_RESULT_CODES`, `describeResultCode`, `isSuccessResult`, `isUserCancelledResult`, `isRetryableResult`) and `src/callbacks/parsers.ts` (`verifyCallbackRequest`, `parseStkCallback`, `parseC2bCallback`, `parseDarajaResultCallback` + semantic aliases `parseB2cResult`, `parseB2bResult`, `parseReversalResult`, `parseAccountBalanceResult`, `parseTransactionStatusResult`, and `parseQueueTimeoutCallback`) with zero Express coupling.
- **Multi-Tenant Isolation & `MpesaClientPool` (`E3`):** Added `createTokenStorageScope(environment, consumerKey)` (SHA-256 scoped storage keys) and `withScope()` on all built-in `TokenStorage` adapters (`MemoryTokenStorage`, `RedisTokenStorage`, `MongoDBTokenStorage`, `FileTokenStorage`), automatic scoping in `TokenManager`, and `MpesaClientPool` (`register`, `get`, `has`, `remove`, `listTenants`, `clear`).
- Added unit test suites `test/observability.test.ts`, `test/callbacks-parsers.test.ts`, and `test/pool.test.ts`, and documented all three Enterprise Tier 1 features in `README.md`.

### Changed
- Refactored `src/middleware/callback.ts` to delegate verification and payload parsing to `src/callbacks/parsers.ts` while maintaining 100% backward compatibility.

## [2.1.0] - 2026-12-11

### Added
- **Account Balance Query (`accountBalance()`):** `AccountBalanceService` (`/mpesa/accountbalance/v1/query`), types (`AccountBalanceRequest`, `AccountBalanceResponse`, `IdentifierType`), CLI `balance` command, and unit tests (`test/account-balance.test.ts`).
- **Transaction Reversal (`reverseTransaction()`):** `ReversalService` (`/mpesa/reversal/v1/request`, `idempotent: false` so ambiguous timeouts are never auto-retried), types (`ReversalRequest`, `ReversalResponse`), CLI `reverse` command, and unit tests (`test/reversal.test.ts`).
- **Business to Business (`b2b()`):** `B2BService` (`/mpesa/b2b/v1/paymentrequest`, `idempotent: false`), types (`B2BRequest`, `B2BResponse`, `B2BCommandId`), CLI `b2b` command, and unit tests (`test/b2b.test.ts`).
- **Dynamic QR Code (`generateQr()`):** `QrService` (`/mpesa/qrcode/v1/generate`), types (`DynamicQrRequest`, `DynamicQrResponse`, `QrTransactionCode`), CLI `qr` command, and unit tests (`test/qr.test.ts`).
- Updated `README.md` **Supported & Roadmap Daraja APIs** table and examples.

### Changed
- Rebranded the package and repository from `adams-mpesa-sdk` to `daraja-ts`, and added `daraja` as a CLI binary alongside `mpesa-cli`.

## [2.0.1] - 2026-12-11

### Security
- Upgraded `axios` to `^1.22.0` (`package-lock.json` committed) so `npm audit --omit=dev` reports 0 vulnerabilities.
- Marked `verifySignature`, `secretKey`, `signatureHeader`, and `verifyCallbackSignature` `@deprecated` in JSDoc (`src/middleware/callback.ts`) and documented the three real Daraja protections (`secretToken`, `allowedIps`, and server-side verification via `stkQuery()` / `transactionStatus()`) in `README.md`, `QUICKSTART.md`, `SECURITY.md`, and `examples/callback-handling.ts`.

### Added
- Canonical `consumerKey`, `consumerSecret`, and `environment` fields on `MpesaConfig` (with `cKey`, `cSecret`, and `env` preserved as `@deprecated` backward-compatible aliases via `resolveCredentials()`).
- Pluggable `logger?: WebhookQueueLogger | false` option on `WebhookQueueOptions`, `mpesaQueueMiddleware`, and `processWebhook` in `src/queue/webhook-queue.ts` (defaults to `console`, supports Pino/Winston or `false` to silence).
- Unit test suites `test/webhook-queue.test.ts`, `test/cli.test.ts`, and `test/config.test.ts`; included `src/index.ts` and `src/queue/**` in Jest coverage (`94.04%` statements, `78.11%` branches).
- `SECURITY.md`, `CONTRIBUTING.md`, `examples/tsconfig.json` (`npm run typecheck:examples`), and the **Supported & Roadmap Daraja APIs** table in `README.md`.

### Changed & Fixed
- Updated `README.md`, `QUICKSTART.md`, `ADVANCED_FEATURES.md`, `.env.example`, and all `examples/*.ts` to use `consumerKey`, `consumerSecret`, and `environment`.
- Defaulted `MPesa-STK-Push.postman_collection.json` to Safaricom Daraja **Sandbox** (`https://sandbox.safaricom.co.ke`).
- Moved live testing scripts into `scripts/` (`scripts/test-live.ts`, `scripts/test-stk-push.ts`, `scripts/test-token-only.ts`, `scripts/test-live-integration.mjs`), removed the broken `dashboard` script, and expanded `npm run lint` to cover `src/**/*.ts`, `test/**/*.ts`, and `bin/**/*.ts`.
- Committed `package-lock.json` (removed from `.gitignore`) and updated `.github/workflows/ci.yml` to use `cache: 'npm'`, `npm ci`, and `npm run typecheck:examples`.

## [2.0.0] - 2026-12-09

### ⚠️ Breaking Changes & Migration

1. **Node.js `>=18.0.0` required** — `engines.node` was raised from older versions. Upgrade your runtime to Node 18, 20, or 22 (the versions tested in CI).
2. **`generateSecurityCredential` requires a public key certificate** — the signature is now `generateSecurityCredential(initiatorPassword, publicKeyCert)` and performs real RSA encryption. Download the Safaricom sandbox/production `.cer` from the Daraja portal and pass its PEM contents as the second argument.
3. **Amounts must be positive integers** — `validateAmount`, `stkPush`, `c2bSimulate`, and `b2c` now throw `InvalidAmountError` for decimals, zero, or negative values instead of silently rounding. Round amounts (e.g. `Math.ceil(amount)`) before calling the SDK.
4. **Missing callback/result/timeout URLs fail fast** — requests without a `callbackUrl` (STK) or `resultUrl`/`timeoutUrl` (B2C, status) now throw a `ValidationError` before any network call. Pass them per request or set defaults once on `MpesaConfig` (`callbackUrl`, `resultUrl`, `timeoutUrl`).

### Security
- Implemented true RSA encryption (`crypto.publicEncrypt` with `RSA_PKCS1_PADDING`) in `generateSecurityCredential(initiatorPassword, publicKeyCert)`.
- Hardened `verifyCallbackSignature` with byte-length checks prior to `crypto.timingSafeEqual` (prevents `RangeError` on mismatched signatures).
- Updated callback middleware (`mpesaCallbackMiddleware`, `c2bCallbackMiddleware`) to prefer `req.rawBody` for HMAC verification, guard undefined `req.body` (400), prevent leaking `error.message` in HTTP 500 responses, and support optional `allowedIps` and `secretToken` checks.
- Hardened `FileTokenStorage` to write token files with `mode: 0o600` using ESM-safe `fs` imports.
- Expanded `sanitizeForLogging` to guard against circular references, recurse into arrays of objects, and redact `authorization`, `token`, `secret`, `consumerKey`, `consumerSecret`, `initiatorPassword`, `privateKey`, and `securityCredential`.

### Fixed & Changed
- Fixed `generateTimestamp` to always emit `YYYYMMDDHHmmss` in East Africa Time (`Africa/Nairobi`, UTC+3) regardless of host server timezone.
- Fixed `formatPhoneNumber` to support `1xxxxxxxx` prefixes cleanly and removed dead branches.
- Enforced strict integer `>= 1` amount validation (`InvalidAmountError`) across `validateAmount`, `stkPush`, `c2bSimulate`, and `b2c` so decimal/zero amounts never silently round to `0`.
- Prevented `executeWithRetry` from retrying `MpesaAuthError`, non-429 4xx errors, or ambiguous network timeouts on non-idempotent financial POSTs (`stkPush`, `b2c`); preserved `lastError` in `MaxRetriesExceededError.details` / `.cause`; respected `maxRetries: 0`.
- Wired `config.tokenStorage` and `autoRefreshToken` into `TokenManager`, clamped short TTLs across token storage adapters, and added `RedisTokenStorage` compatibility for both `ioredis` (`setex`) and `node-redis` v4+ (`setEx`).
- Added shared `authenticatedPost` helper with single 401 token refresh-and-retry.
- Added `transactionType` and `partyB` support for Buy Goods / Till Numbers in `stkPush`, defaulted `c2bRegister` to `/mpesa/c2b/v2/registerurl`, added optional `originatorConversationId` to `b2c`, and added default `callbackUrl` / `resultUrl` / `timeoutUrl` support on `MpesaConfig` with fail-fast `ValidationError`.
- Fixed dual CJS/ESM build using dual TypeScript builds (`dist/index.js` + true ESM `dist/index.mjs` + `dist/index.d.ts`).
- Removed unused `chalk` and `zod` dependencies, moved `express`, `bullmq`, and `ioredis` to optional `peerDependencies`, set `commander` to `^12.1.0`, and raised `engines.node` to `>=18.0.0`.
- Fixed `bin/cli.ts` credential forwarding and strict integer amount parsing; isolated BullMQ Redis connections in `src/queue/webhook-queue.ts`.
- Added GitHub Actions CI workflow (`.github/workflows/ci.yml`) testing Node 18, 20, and 22.

## [1.1.0] - 2025-11-27

### Added

#### CLI Tool
- 🖥️ **Command-line interface** (`mpesa-cli`) for testing and interacting with MPesa API
- Commands: `stk-push`, `stk-query`, `c2b-register`, `b2c`, `token`, `config`
- Global installation support: `npm install -g adams-mpesa-sdk`
- Works with `.env` files for configuration
- Colored output and detailed error messages

#### Token Storage Adapters
- 🔐 **MemoryTokenStorage** - In-memory storage (default)
- 🔐 **RedisTokenStorage** - Distributed token storage with Redis
- 🔐 **FileTokenStorage** - File-based storage for development
- 🔐 **MongoDBTokenStorage** - Database persistence with MongoDB
- 🔐 **TokenStorage** interface for custom implementations
- Support for distributed systems and multiple server instances

#### Webhook Queue Processing
- ⚡ **MpesaWebhookQueue** - BullMQ-based async webhook processing
- Automatic retries with exponential backoff
- Priority-based job processing
- Queue statistics and monitoring
- Express middleware integration (`mpesaQueueMiddleware`)
- Scalable handling of high-volume callbacks

#### Framework Integrations
- 🎯 **NestJS** - Complete module with dependency injection and controllers
- 🎯 **Next.js 14+** - App Router integration with API routes
- TypeScript examples for both frameworks
- Production-ready implementations

#### Documentation
- 📚 **Testing Guide** - Comprehensive guide for testing with Safaricom sandbox
- 📚 **ADVANCED_FEATURES.md** - Detailed guide for advanced features
- 📚 **ANNOUNCEMENT.md** - Social media templates and marketing guide
- Updated examples README with new integrations

### Changed
- 📦 Added `commander` and `chalk` dependencies for CLI
- 📦 Updated `package.json` with `bin` entry for CLI tool
- 📦 Excluded optional queue files from TypeScript compilation
- 📝 Enhanced README with npm download and bundle size badges
- 📝 Expanded examples folder with NestJS and Next.js integrations

### Technical
- Exported token storage adapters from main index
- Added build script for CLI compilation
- Updated tsconfig to exclude optional dependencies
- Improved package structure for global CLI installation

## [1.0.0] - 2025-11-27

### Added
- 🎉 Initial release of Adams MPesa SDK
- ✨ Full TypeScript support with complete type definitions
- 🔐 OAuth token management with automatic caching and refresh
- 💳 STK Push (Lipa Na M-Pesa Online) implementation
- 💰 C2B Payments with URL registration and simulation
- 💸 B2C Payments for sending money to customers
- 📊 Transaction Status query functionality
- 🔄 Automatic retry logic with exponential backoff (3 attempts)
- ✅ Input validation for phone numbers, amounts, URLs, and shortcodes
- 🎯 12 custom error types for specific scenarios
- 📱 Phone number formatting supporting multiple formats
- 🌍 Sandbox and production environment support
- 📝 Comprehensive documentation and README
- 🧪 49 unit tests with full coverage
- 📦 Dual module system (CommonJS and ESM)

### Production Features
- 🛡️ Express middleware for STK Push and C2B callbacks
- 🔐 Callback signature verification using HMAC SHA256
- 🔄 Retry logic with configurable attempts and backoff
- ✅ Validation helpers (validateKenyanPhoneNumber, validatePositiveAmount, etc.)
- 📚 Complete examples folder with working demos:
  - Express STK Push server
  - Callback handling with middleware
  - Error handling strategies
- 🔒 Security best practices documentation
- 📖 Examples documentation in `/examples/README.md`

### Developer Experience
- TypeScript 5.3+ with strict type checking
- Comprehensive error messages
- Debug-friendly logging with sensitive data sanitization
- ESLint and Prettier configuration
- Jest testing framework setup
- Automated build process

### Documentation
- Complete README with usage examples
- Quick start guide
- API configuration reference
- Error handling guide
- Security best practices
  - Callback/webhook handling guide
  - Testing guide

[2.2.0]: https://github.com/ADAMSmugwe/daraja-ts/releases/tag/v2.2.0
[2.1.0]: https://github.com/ADAMSmugwe/daraja-ts/releases/tag/v2.1.0
[2.0.1]: https://github.com/ADAMSmugwe/daraja-ts/releases/tag/v2.0.1
[2.0.0]: https://github.com/ADAMSmugwe/daraja-ts/releases/tag/v2.0.0
[1.1.0]: https://github.com/ADAMSmugwe/daraja-ts/releases/tag/v1.1.0
[1.0.0]: https://github.com/ADAMSmugwe/daraja-ts/releases/tag/v1.0.0