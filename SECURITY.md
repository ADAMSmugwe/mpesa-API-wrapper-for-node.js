# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `2.x` | ✅ Yes |
| `< 2.0.0` | ❌ No (upgrade to `2.x`) |

## Reporting a Vulnerability

Because `adams-mpesa-sdk` handles payment flows, OAuth credentials, RSA security credentials, and webhook callbacks, **please do not report security vulnerabilities through public GitHub issues**.

Instead, report vulnerabilities privately via one of the following channels:

1. **GitHub Security Advisories:** Open a private draft advisory on the repository's **Security -> Advisories** tab.
2. **Email:** Send details to **mugweadams439@gmail.com** with `[SECURITY] adams-mpesa-sdk` in the subject line.

Please include:
- A clear description of the vulnerability and affected files/functions.
- Steps to reproduce or a minimal proof-of-concept.
- Potential impact (e.g., credential exposure, callback spoofing, double-spend retry).

You should receive an acknowledgment within **48 hours** and a remediation/release plan within **7 days**.

## Production Security Best Practices

- **Never hardcode credentials** (`consumerKey`, `consumerSecret`, `passkey`, `initiatorPassword`, `securityCredential`) or commit `.env` files.
- **Protect Daraja callbacks with defense-in-depth:** Safaricom Daraja does not sign callbacks with HMAC headers. Always combine `secretToken`, `allowedIps` (with `trust proxy` configured), and server-side verification (`mpesa.stkQuery()` or `mpesa.transactionStatus()`) before fulfilling orders.
- **Encrypt initiator passwords properly:** Use `generateSecurityCredential(initiatorPassword, publicKeyCert)` with Safaricom's official `.cer` PEM certificate.
- **Keep dependencies patched:** Run `npm audit --omit=dev` regularly in CI.
