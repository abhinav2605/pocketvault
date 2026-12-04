# Native Android Biometric Vault

Biometric vault unlocking is implemented for a **new Capacitor Android APK**, not the existing PWABuilder/TWA APK. Updating the hosted website does not add this native plugin to a PWABuilder package. The browser, PWA and iOS retain master-password unlocking.

**Native compilation and device verification are outstanding:** this workspace has no Java or Android SDK, so an APK has not been built or tested. The cryptography and JavaScript bridge tests pass, but they do not prove Android Keystore or biometric hardware behavior. Use only test cards until the native build, device tests and independent security review are complete.

## Build

1. Install a current Android Studio and the JDK required by the generated Gradle project. Configure `JAVA_HOME` / Android SDK as appropriate.
2. Install the Android SDK platform requested in [android/variables.gradle](android/variables.gradle), currently API 37. This generated project has minimum API 26 (Android 8). Android Studio will identify any required Gradle/JDK compatibility updates.
3. Keep the public Supabase settings in the ignored local environment file when building. Use only publishable credentials, never a service-role key. The native app embeds the public settings at build time.
4. Build and synchronize the web assets, then open Android Studio:

```sh
npm install
npm test
npm run lint
npm run android:sync
npm run android:open
```

In Android Studio, select the `android` project and build a debug APK for testing. Alternatively, with the toolchain installed, from the project root on Windows:

```powershell
.\android\gradlew.bat -p android :app:assembleDebug
```

The debug APK is generated under `android/app/build/outputs/apk/debug/`. Do not treat a debug build as a production release. Use Android Studio's signed release APK/AAB workflow for distribution, test the release build too, and back up the signing key privately.

The default application ID is `app.pocketvault.mobile`. This is a separate app unless both the application ID and signing certificate match an existing package. Do not assume it can upgrade your PWABuilder APK. Changing the native package requires consistent updates to the Capacitor config, Android namespace/application ID, Java package, plugin registration and ProGuard rules. Never share or commit signing passwords, keystores or signing-key information; these are ignored by Git.

## Enable and Use

1. Enroll a strong fingerprint or supported strong face biometric in Android's device settings.
2. Install the native APK. Sign in to your Supabase account and unlock once with your master password.
3. In **Vault settings**, enable **Biometric vault unlocking**. Re-enter the master password, then complete Android's biometric prompt.
4. Lock the vault. **Unlock with biometrics** is now available on this device, for this account and vault. It fetches the latest encrypted cloud copy, authenticates, imports a non-extractable session key, and decrypts only after a successful prompt.
5. The master-password button remains available. On another device, repeat enrollment after unlocking with the master password. Biometrics do not sign in to Supabase or recover the master password.

Disable the setting to remove this account's biometric keys from the device. The clear-old-keys command removes obsolete enrollment too. Removing fingerprints, adding new biometrics, resetting device security, clearing app data or uninstalling may invalidate/remove enrollment. Re-enter the master password and enroll again. Restoring a vault with a different salt requires new enrollment.

Internet is still required for cloud reads and saves. Existing auto-lock behavior remains in effect. A biometric cancellation, lockout, wrong password, missing key, changed vault salt or decryption failure never opens the vault.

## Native Security Design

- Master passwords and biometric templates are never persisted or uploaded by this enrollment path.
- Enrollment re-derives 32 bytes using the existing PBKDF2 parameters and verifies them against the encrypted vault before native storage. A transient raw key crosses the Capacitor bridge only for wrapping/import, not for cloud storage. Byte buffers are cleared where possible; JavaScript/Java strings and garbage-collected memory cannot guarantee erasure.
- AndroidX `BiometricPrompt` uses a `CryptoObject`. Successful authentication authorizes the actual AES-GCM operation; it is not an auth-only dialog placed before an unprotected storage read.
- The wrapping key is generated inside Android Keystore, requires `BIOMETRIC_STRONG` authentication for every use, and requests invalidation when biometric enrollment changes. Device PIN fallback is deliberately not enabled for that operation; the vault's master password is the fallback.
- Only the wrapped vault key and IV are stored in private Android preferences. Associated data and hashed key aliases bind credentials to the Supabase project, account and vault salt. Re-enrollment replaces this account's older keys, and disable removes all salts for the selected account scope. Other accounts are not deleted.
- Android backup/device-transfer rules exclude app data. `FLAG_SECURE` blocks normal screenshots and recents previews. Keystore hardware/security behavior depends on the device; this is not an attestation or certification of hardware-backed protection.
- Native assets are bundled locally, with no remote `server.url` and no native service-worker registration. Do not grant arbitrary websites navigation into the privileged native WebView. Web updates do not update native bundled code: rebuild/sync and distribute a new signed APK when the native app changes.
- Supabase account session tokens still use the SDK's WebView storage. This feature protects vault key access, not account sign-in. Rooted devices, malicious code/SDKs, compromised WebViews, injected JavaScript, an already-unlocked vault or a coerced biometric remain outside these protections.

Email confirmation and account password-reset links from the native app go to `https://pocketvault-tan.vercel.app`, where the action is completed in the browser. Return to the APK and sign in after completion; native auth deep links are not implemented. If hosting changes, set the optional `VITE_PUBLIC_APP_URL` to your HTTPS hosted origin before building and allow that origin in Supabase Auth redirect settings.

## Required Device Tests

- Build both debug and minified release APKs; verify the plugin is registered and callable.
- Enroll, lock, authenticate and confirm that the same encrypted cloud card opens. Verify wrong-master-password enrollment makes no native credential.
- Cancel the Android prompt and try a non-matching finger; confirm the vault stays locked and password fallback works. Cancelling enrollment must permit a clean retry without an orphan key.
- Add/remove a fingerprint and verify invalidation plus password recovery/re-enrollment. Test devices with no hardware, no enrollment, face-only strong biometrics, and biometric lockout.
- Switch accounts, change the cloud vault salt by restoring a different backup, sign out/in, restart/kill the app, and test scope isolation and re-enrollment. Disable and verify no biometric keys for the account remain.
- Lock/background/sign out while a prompt is pending; confirm a late callback cannot display cards. Check inherited auto-lock behavior, system insets, clipboard and encrypted backup download on real devices.
- Confirm backup/restore or device transfer does not carry biometric credentials, and normal screenshots/recents do not reveal cards. Validate actual database row isolation and encrypted-only storage separately.

## Camera-Assisted Card Entry

The native APK now includes Capacitor Camera, Filesystem and App lifecycle plugins. Run `npm run android:sync` and rebuild the APK after updating; an existing native APK does not acquire these plugins from a web deployment. Native camera capture requests `saveToGallery: false`, no metadata, and uses the returned temporary URI only to read a Blob and delete the app's capture file. Restored native camera results after process death are deleted, not automatically added as cards. Cleanup errors require clearing app cache and retrying/manual entry; complete deletion is not guaranteed across OS/vendor camera implementations.

OCR is Tesseract running in the local WebView with bundled, versioned engine/model assets. Native service workers remain disabled. The APK is larger because the OCR model and engine are bundled. Browser/PWA/PWABuilder camera scanning can use HTTPS browser camera permissions, independently of native biometric support.

After capturing the card front (with security codes covered), review/correct detected fields, apply them to empty form fields, complete nickname/bank and explicitly save. No photo or raw OCR text is uploaded. The chosen existing gallery file is not erased by the app. Recognition accuracy is not guaranteed; manual entry and camera cancellation are always available.

Required camera device checks: capture/permission denial/cancel, landscape orientation, reflective/embossed cards, low-memory camera process restart, temporary-file deletion, no gallery save, no image/text network upload, backing out/locking while capture or OCR is pending, and signed release APK plugin availability. Native camera compilation and these physical-device checks remain unverified on this machine because Java/Android SDK tooling is unavailable.
