# Cloud Storage and Mobile Installation

The cloud integration is implemented, but no hosted database or deployment has been provisioned. Until the following steps are completed, the app is a preview and cannot save new personal vaults. Localhost addresses on a computer cannot be used from a phone as an anywhere-accessible service.

Use only test cards until an independent security review. This is not a certified payment vault. No storage system guarantees permanent retention: keep encrypted backups and verify restores.

## 1. Create Your Supabase Project

1. Sign in at https://supabase.com/dashboard and create a project. Choose an appropriate region and review the plan's uptime, inactivity-pause, retention and backup policies.
2. In the project's SQL Editor, run [supabase/schema.sql](supabase/schema.sql). It creates the encrypted `public.vaults` table, account-specific row-level security policies, and a revision-checking trigger. No readable card details or master password columns are created.
3. Keep row-level security enabled. The browser must use the **publishable** key (or legacy **anon** key), never the secret key, service-role key, database password or connection string.
4. In Authentication, enable email/password sign-in and email confirmation. For reliable production email, configure an appropriate SMTP provider and review auth rate limits and abuse protection.
5. In Authentication URL Configuration, set the Site URL to your final HTTPS app URL and allow that exact origin as a redirect URL. Add your local development URL separately while developing. Avoid broad production redirect wildcards.

## 2. Configure and Deploy

Use [.env.example](.env.example) as the variable reference. Set these values in an ignored `.env.local` file for development:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

These are public frontend configuration values, not secret server credentials. Do not send passwords, secret keys or service-role credentials through chat. The app rejects privileged keys. The included CSP permits standard HTTPS `*.supabase.co` endpoints; custom domains need a deliberate CSP update.

For deployment, connect this project to an HTTPS static host such as Netlify, Vercel, or Cloudflare Pages:

- Build command: `npm run build`
- Output directory: `dist`
- Node.js: 22.18+ (Node 24 LTS recommended)
- Configure the same two public environment variables in the host's build settings, then rebuild/redeploy. Vite embeds them at build time; changing variables alone does not update an existing build.
- Serve over HTTPS on a dedicated, stable origin. Configure CSP and `frame-ancestors`, HSTS, `X-Content-Type-Options: nosniff`, and a restrictive Permissions-Policy at the host. Do not give the service worker or HTML immutable caching headers. App asset filenames are hashed; the service worker handles offline app assets.
- The service worker does not cache Supabase responses or queue database writes. After deploying changes, close/reopen all installed app windows to activate an available worker update.

```sh
npm install
npm test
npm run lint
npm run build
npm run preview
```

Local preview remains useful for testing but is not a publicly hosted service. Keep the Supabase project and hosting account under your control and enable appropriate provider account protection.

## 3. Start Your Vault

1. Open the deployed URL, choose **Sign in**, create an account, and confirm the email.
2. Sign in and create a vault with a separate, strong **master password**. The account password is sent only to Supabase Auth; the master password is used only in the browser to derive the encryption key.
3. Add a test card. Success is shown only after the encrypted database write is confirmed. Settings shows the last confirmed revision and time.
4. From another browser or phone, sign in to the same account and unlock with the same master password. Each unlock fetches the latest cloud vault. An already-open device uses **Refresh cloud vault** or locks/unlocks to load changes; updates are not a live collaborative merge.
5. After a successful round trip, export an encrypted backup and verify that it can be restored. Configure provider database backups and monitor retention; database backups and your encrypted export are separate safeguards.

Resetting an **account password** does not recover the vault's **master password**. Losing the master password makes the encrypted cards inaccessible. Clearing browser data signs you out but does not delete a confirmed cloud vault. Deleting the Supabase account/project or database can delete it.

## 4. Migrate Existing Browser Data

The old browser-only vault is not automatically uploaded, overwritten, or deleted. Open the app on the **same origin** where you used the old version (scheme, hostname and port matter), sign in, and use **Vault settings > Migrate browser-only vault**. Confirm that this is the intended account before restoring.

If the hosted app has a different origin, use the original local app's encrypted backup export, then **Restore from backup** in the hosted app. Restoring replaces the account's cloud vault on all devices after decryption and a confirmed save; it does not merge cards. Keep your original export until the migration is verified on another device. Legacy browser data is left untouched.

If the local app has not yet been configured for cloud accounts, export from the previous browser-only version before updating, or configure the cloud integration on that original origin to use migration.

## 5. Install on Your Phone

Use the final **HTTPS hosted URL**, not `127.0.0.1`:

- **Android:** open in Chrome and use the browser's Install app / Add to Home screen action. Where available, **Vault settings > Install Pocket Vault** opens the install prompt.
- **iPhone:** open in Safari, use **Share > Add to Home Screen**, and enable **Open as Web App** if offered.

Launch from the home-screen icon and sign in. Browser and installed-app storage/session sharing varies, so a fresh sign-in may be necessary. Use a current browser; the app relies on Web Crypto and modern AbortSignal APIs. Internet is required for account operations and vault reads/writes. The app shell may open offline, but offline card access and editing are deliberately not included in this version. Browser/PWABuilder packages do not provide biometric vault unlocking; a separate Capacitor Android APK supports opt-in device biometrics, as described in [NATIVE_ANDROID.md](NATIVE_ANDROID.md). Native cross-app autofill is not implemented; copying details remains subject to OS/browser permissions and clipboard exposure.

## 6. Required Live Verification

The automated tests use mocked HTTP responses. They do **not** prove the policies were installed correctly in a real project. Before using sensitive data:

1. With test account A, create a vault and inspect its row in the Supabase Table Editor: the envelope must contain ciphertext, not readable names or card numbers.
2. With test account B, verify the client cannot select, insert, or update A's `user_id`, and that no signed-out client can access vault rows. Use the public client credentials and user sessions, not the admin SQL Editor or service-role key, because admin access bypasses RLS.
3. Save a test card on A's phone, lock/unlock A's desktop, and confirm the change. Clear the desktop's site data, sign in again, and confirm recovery with the master password.
4. Open A's vault on two devices. Save on one, then attempt a save on the stale other copy. Confirm that the second device shows a conflict rather than overwriting the first.
5. Disconnect the network during a save and confirm that no successful-save message appears. A dropped response can leave the outcome unknown even if the server committed; reconnect and reload to check, rather than assuming failure or blindly retrying.
6. Test email confirmation, account password recovery, backup export/restore, phone installation, auto-lock and clipboard permissions on your actual devices. Arrange an independent security review.
