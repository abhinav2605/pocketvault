import { Capacitor, registerPlugin } from "@capacitor/core";
import {
  decryptVault,
  deriveBiometricKeyMaterial,
  importBiometricKey,
} from "./vault.ts";
import type { Card, Envelope } from "./vault.ts";

export interface BiometricBridge {
  getStatus(): Promise<{ available: boolean; status: number }>;
  hasVaultKey(options: {
    scope: string;
    context: string;
  }): Promise<{ enrolled: boolean }>;
  storeVaultKey(options: {
    scope: string;
    context: string;
    key: string;
  }): Promise<void>;
  getVaultKey(options: {
    scope: string;
    context: string;
  }): Promise<{ key: string }>;
  removeVaultKeys(options: { scope: string }): Promise<void>;
  cancel(): Promise<void>;
}

export type BiometricStatus = {
  supported: boolean;
  available: boolean;
  enrolled: boolean;
};
export const noBiometrics: BiometricStatus = {
  supported: false,
  available: false,
  enrolled: false,
};

export class BiometricVaultError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BiometricVaultError";
  }
}

export function biometricScope(projectUrl: string, accountId: string): string {
  if (!accountId || !/^https?:$/.test(new URL(projectUrl).protocol))
    throw new BiometricVaultError("Invalid biometric vault account.");
  return JSON.stringify([
    "pocket-vault-biometric-v1",
    new URL(projectUrl).origin,
    accountId,
  ]);
}

function biometricFailure(failure: unknown): BiometricVaultError {
  const code =
    failure && typeof failure === "object" && "code" in failure
      ? failure.code
      : "";
  if (code === "KEY_INVALIDATED" || code === "NOT_ENROLLED")
    return new BiometricVaultError(
      "Biometric enrollment is unavailable for this vault. Use your master password, then enroll again.",
    );
  if (code === "AUTHENTICATION_FAILED")
    return new BiometricVaultError(
      "Biometric authentication was cancelled or unavailable. Use your master password.",
    );
  return new BiometricVaultError(
    "Biometric access failed. Use your master password; you can disable and re-enroll biometrics in settings.",
  );
}

export function createBiometricVault(
  bridge: BiometricBridge,
  nativeAndroid: () => boolean,
) {
  function requireNative() {
    if (!nativeAndroid())
      throw new BiometricVaultError(
        "Biometric vault unlocking requires the native Android APK. Use your master password here.",
      );
  }
  return {
    async status(scope: string, context: string): Promise<BiometricStatus> {
      if (!nativeAndroid()) return { ...noBiometrics };
      const [status, enrollment] = await Promise.all([
        bridge.getStatus(),
        bridge.hasVaultKey({ scope, context }),
      ]);
      return {
        supported: true,
        available: status.available,
        enrolled: enrollment.enrolled,
      };
    },
    async enroll(
      scope: string,
      envelope: Envelope,
      password: string,
    ): Promise<void> {
      requireNative();
      const bytes = await deriveBiometricKeyMaterial(password, envelope.salt);
      let encodedKey = "";
      try {
        encodedKey = btoa(String.fromCharCode(...bytes));
        const key = await importBiometricKey(encodedKey);
        await decryptVault(envelope, key);
        await bridge.removeVaultKeys({ scope });
        await bridge.storeVaultKey({
          scope,
          context: envelope.salt,
          key: encodedKey,
        });
      } catch (failure) {
        throw biometricFailure(failure);
      } finally {
        bytes.fill(0);
        encodedKey = "";
      }
    },
    async unlock(
      scope: string,
      envelope: Envelope,
    ): Promise<{ key: CryptoKey; cards: Card[] }> {
      requireNative();
      let encodedKey = "";
      try {
        const result = await bridge.getVaultKey({
          scope,
          context: envelope.salt,
        });
        encodedKey = result.key;
        result.key = "";
        const key = await importBiometricKey(encodedKey);
        const cards = await decryptVault(envelope, key);
        return { key, cards };
      } catch (failure) {
        throw biometricFailure(failure);
      } finally {
        encodedKey = "";
      }
    },
    async disable(scope: string): Promise<void> {
      requireNative();
      await bridge.cancel();
      await bridge.removeVaultKeys({ scope });
    },
    async cancel(): Promise<void> {
      if (nativeAndroid()) await bridge.cancel();
    },
  };
}

const nativeBridge = registerPlugin<BiometricBridge>("BiometricVault");
export const biometricVault = createBiometricVault(
  nativeBridge,
  () =>
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === "android" &&
    Capacitor.isPluginAvailable("BiometricVault"),
);
