# Pocket Vault: Security and Operation

An unaudited prototype, not a certified payment vault. Use test cards until an independent security review. No PCI compliance is claimed.

## Run and Verify

Requires Node.js 22.18+ and npm.

```sh
npm install
npm run dev
npm run build
npm run lint
npm test
```

Test production PWA behavior using `npm run build` then `npm run preview`. Install using the browser install action or, on iOS, Share > Add to Home Screen. Install support varies by browser. Service workers are disabled in development.

## Data Protection

- AES-256-GCM with a fresh random 96-bit IV per save. PBKDF2-SHA-256 with 600,000 iterations and a random 128-bit salt derives a non-extractable, in-memory key from the password.
- All card metadata is encrypted before sending to Supabase PostgreSQL. Supabase receives the encrypted envelope, account identifier, revision and timestamps, not the vault master password or readable card details. The frontend uses only public project credentials; RLS restricts database access to the signed-in owner. See [supabase/schema.sql](supabase/schema.sql).
- The account password is handled by Supabase Auth. Account sessions (including access/refresh tokens) are persisted by its browser SDK; protect against XSS and untrusted extensions. The master password is separate, never sent to Supabase, and is not recoverable through account password recovery. Losing it loses access to the vault.
- New card vaults are not written to localStorage by the app. Existing legacy browser-only vaults are preserved and can be explicitly migrated after sign-in. The app shell, fonts and icons are cached by the service worker; cloud API data is not cached by it.
- CVV, PIN, and banking passwords are not stored. Do not enter these into other fields.
- Clearing site data removes the local sign-in session, not a confirmed cloud vault. Sign in and unlock again to recover access. Supabase project/account deletion, service outages, or database loss remain risks. Export encrypted backups and configure/verify provider backups according to your plan. No indefinite retention is promised.
- Backup files retain the master password used when exported. Restore replaces, rather than merges, the account cloud vault on all devices after decrypting successfully and obtaining a confirmed save. Existing exported files are not changed.
- Database writes include the expected revision. Stale or concurrent initial writes are rejected instead of silently overwriting. The entire encrypted vault is one row; no automatic card-level merge is attempted. Each unlock reads the latest version. Offline reads/edits and queued saves are deliberately disabled. An unconfirmed request can have committed before its response was lost: reconnect and reload to establish the outcome.
- Auto-lock after inactivity, after one minute in the background, and on another tab changing storage. The timeout preference is session-only. OS suspension may delay background timers.
- Clipboard contents can be retained in OS history/sync or read by other apps. Clear manually after use. Browser clipboard APIs do not reliably support automatic clearing in the background.
- Encryption at rest does not protect against malware, hostile extensions, a compromised browser, injected JavaScript, or an unlocked vault. Locking drops application references but cannot guarantee erasure from garbage-collected memory.

## Deployment and Mobile

Use HTTPS outside localhost. Clipboard, Web Crypto, and service workers require a secure context. Host on a dedicated origin. Configure security headers at the host, including CSP, frame-ancestors, HSTS and X-Content-Type-Options. The HTML CSP is a starting point, not a substitute for deployment review.

The responsive PWA can be installed on supported phones from an HTTPS hosted URL; localhost is not an anywhere-accessible service. Encrypted cross-device access requires the configured Supabase project and the same account and master password. Email delivery, redirect allowlists, RLS policy verification, backup/retention policies and provider account protection are deployment responsibilities. See [CLOUD_SETUP.md](CLOUD_SETUP.md).

Optional Android biometric vault unlocking is implemented in the native Capacitor project using an authentication-bound Android Keystore wrapping key and AndroidX CryptoObject. Enrollment re-derives and verifies transient raw key material without making normal session keys extractable. Wrapped material is scoped by project/account/salt and stays in private, backup-excluded Android storage. Disabling clears all keys for that account on the device. Master-password fallback remains. See [NATIVE_ANDROID.md](NATIVE_ANDROID.md) for design, limitations and required device tests.

This does not add biometric account sign-in, native autofill, iOS biometrics, or biometric unlocking to browser/PWABuilder packages. Account session tokens retain SDK WebView storage. Native compilation and real-device biometric behavior are unverified here because the Java/Android SDK toolchain is unavailable. Do not use real cards before those checks and an independent review. Clipboard copying remains subject to OS/browser permissions.

## Focused Tests

Node tests cover encryption, invalid envelopes, Luhn validation, account-scoped HTTP filters, encrypted write payloads, creation without upsert, stale revisions, failed requests, biometric-key compatibility, browser gating, wrong-password enrollment, cancellation, scoped removal and changed-salt rejection. Native bridge and cloud responses are mocked: these tests do not validate actual Android compilation/Keystore/biometric hardware, Supabase RLS enforcement, provider retention, live authentication/email, or cross-device deployment. The live checklists in [CLOUD_SETUP.md](CLOUD_SETUP.md) and [NATIVE_ANDROID.md](NATIVE_ANDROID.md) remain required.
