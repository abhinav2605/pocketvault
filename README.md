# Pocket Vault

A mobile-installable card vault built with React, TypeScript, Vite, Supabase Auth/PostgreSQL, and Web Crypto. Card details are encrypted on-device before cloud storage. An **unaudited prototype**: use test cards until an independent security review.

**Cloud provisioning is required.** Follow [CLOUD_SETUP.md](CLOUD_SETUP.md) to create the database, configure authentication, deploy over HTTPS, and install on Android/iPhone. Without public project configuration the app is a read-only demo; it never pretends that local data has been synced.

## Run

Requires Node.js 22.18+ and npm.

```sh
npm install
npm run dev
```

## Verify

```sh
npm test
npm run lint
npm run build
npm run preview
```

## Included

- Account-specific, encrypted cloud vaults with row-level security and revision conflict detection.
- Add, edit, delete, search, network filters, favourites, grid and list views.
- Cardholder, card number, expiry, optional billing address, and per-field copy controls.
- Camera/photo-assisted entry with bundled on-device OCR, editable review, and manual save. Live camera requires HTTPS/localhost and permission; the native APK uses Capacitor Camera. No card photos or raw OCR text are uploaded or written into the vault.
- Masked numbers, temporary reveal, inactivity locking, encrypted backup export/restore, and explicit migration of legacy browser-only vaults.
- Clearly labelled sample cards; personal vaults start empty.
- Installable PWA with cached app assets and locally hosted fonts. Vault access and saves require a connection. On iOS use Share > Add to Home Screen; other supported browsers provide an install action.
- Optional native Android biometric vault unlocking using AndroidX BiometricPrompt and Android Keystore. Requires a newly built Capacitor APK; see [NATIVE_ANDROID.md](NATIVE_ANDROID.md). Native compilation and device verification are not complete on this machine.

No CVV, PIN, or banking-password storage. Clipboard data may be accessible to other apps and clipboard history; clear it manually after use. Vault master passwords cannot be recovered; account password recovery is separate. Clearing browser data does not delete a confirmed cloud vault. Keep encrypted exports and verified database backups.

Each unlock fetches the latest cloud version. Already-open devices refresh manually; stale writes are rejected, not merged. Native cross-app autofill and iOS biometric support are not implemented. Browsers and PWABuilder APKs retain master-password unlocking. See [SECURITY.md](SECURITY.md) for encryption details and threat boundaries. Live Supabase account isolation and hosted-device verification remain required after provisioning.

## Camera Entry

Sign in, unlock your vault, choose **Add a card**, then **Scan with camera** (or the photo-picker icon). Cover any security codes, including front-side codes on some cards. Review or correct the detected number, expiry and holder, then choose **Use detected details**. Only blank fields are filled; your existing entries are preserved. Complete nickname and bank manually, verify every field, then select **Save card**. Photos/scans do not save cards automatically.

Camera permission denial, unsupported browsers, unreadable photos and ambiguous OCR all have manual-entry fallback. JPEG, PNG and WebP photos below 15 MB are accepted; high-resolution images are reduced before OCR. The app ships its own OCR worker/core/model assets, so the first browser scan loads local static assets rather than a third-party OCR service. Recognition is not guaranteed for embossed, reflective, vertical, non-English or damaged cards.
