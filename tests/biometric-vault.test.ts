import { test } from "node:test";
import assert from "node:assert/strict";
import {
  biometricScope,
  createBiometricVault,
  noBiometrics,
} from "../src/biometric-vault.ts";
import type { BiometricBridge } from "../src/biometric-vault.ts";
import {
  deriveBiometricKeyMaterial,
  deriveKey,
  encryptVault,
  newSalt,
} from "../src/vault.ts";
import type { Card } from "../src/vault.ts";

const scope = biometricScope("https://example.supabase.co", "test-account");
const password = "test-master-password-only";
const cards: Card[] = [
  {
    id: "test",
    name: "Test card",
    bank: "Test bank",
    holder: "TEST USER",
    number: "4111111111111111",
    expiry: "12/29",
    color: "forest",
    favorite: false,
  },
];

function fixture() {
  const calls: { name: string; options?: unknown }[] = [];
  let savedKey = "";
  let failUnlock = false;
  const bridge: BiometricBridge = {
    getStatus: async () => {
      calls.push({ name: "status" });
      return { available: true, status: 0 };
    },
    hasVaultKey: async (options) => {
      calls.push({ name: "has", options });
      return { enrolled: !!savedKey };
    },
    storeVaultKey: async (options) => {
      calls.push({
        name: "store",
        options: { scope: options.scope, context: options.context },
      });
      savedKey = options.key;
    },
    getVaultKey: async (options) => {
      calls.push({ name: "get", options });
      if (failUnlock) throw { code: "AUTHENTICATION_FAILED" };
      return { key: savedKey };
    },
    removeVaultKeys: async (options) => {
      calls.push({ name: "remove", options });
      savedKey = "";
    },
    cancel: async () => {
      calls.push({ name: "cancel" });
    },
  };
  return {
    bridge,
    calls,
    setFailUnlock: () => {
      failUnlock = true;
    },
  };
}

async function envelope() {
  const salt = newSalt();
  return encryptVault(cards, await deriveKey(password, salt), salt);
}

test("browser platform never calls native biometrics or stores a key", async () => {
  const mock = fixture();
  const vault = createBiometricVault(mock.bridge, () => false);
  assert.deepEqual(await vault.status(scope, "salt"), noBiometrics);
  await assert.rejects(() =>
    vault.enroll(scope, { version: 1, salt: "", iv: "", data: "" }, password),
  );
  await assert.rejects(() =>
    vault.unlock(scope, { version: 1, salt: "", iv: "", data: "" }),
  );
  await vault.cancel();
  assert.equal(mock.calls.length, 0);
});

test("biometric scope binds the cloud project and account", () => {
  assert.equal(
    scope,
    biometricScope("https://example.supabase.co/", "test-account"),
  );
  assert.notEqual(
    scope,
    biometricScope("https://other.supabase.co", "test-account"),
  );
  assert.notEqual(
    scope,
    biometricScope("https://example.supabase.co", "other-account"),
  );
});

test("verified enrollment unlocks the encrypted vault with a non-extractable key", async () => {
  const mock = fixture();
  const vault = createBiometricVault(mock.bridge, () => true);
  const encrypted = await envelope();
  await vault.enroll(scope, encrypted, password);
  const unlocked = await vault.unlock(scope, encrypted);
  assert.deepEqual(unlocked.cards, cards);
  assert.equal(unlocked.key.extractable, false);
  assert.deepEqual(mock.calls.find((call) => call.name === "get")?.options, {
    scope,
    context: encrypted.salt,
  });
});

test("wrong enrollment password never reaches native storage", async () => {
  const mock = fixture();
  const vault = createBiometricVault(mock.bridge, () => true);
  await assert.rejects(() =>
    vault.enroll(scope, awaitEnvelope, "wrong-password"),
  );
  assert.equal(mock.calls.length, 0);
});

const awaitEnvelope = await envelope();

test("cancelled authentication fails closed rather than unlocking", async () => {
  const mock = fixture();
  const vault = createBiometricVault(mock.bridge, () => true);
  mock.setFailUnlock();
  await assert.rejects(() => vault.unlock(scope, awaitEnvelope), /cancelled/);
  assert.equal(mock.calls.filter((call) => call.name === "get").length, 1);
});

test("disable removes all vault salts for the selected account scope", async () => {
  const mock = fixture();
  const vault = createBiometricVault(mock.bridge, () => true);
  await vault.disable(scope);
  assert.deepEqual(mock.calls, [
    { name: "cancel" },
    { name: "remove", options: { scope } },
  ]);
});

test("a changed vault salt cannot be decrypted using an unrelated key", async () => {
  const mock = fixture();
  const vault = createBiometricVault(mock.bridge, () => true);
  const encrypted = await envelope();
  const otherBytes = await deriveBiometricKeyMaterial(password, newSalt());
  const changedBridge = {
    ...mock.bridge,
    getVaultKey: async () => ({
      key: btoa(String.fromCharCode(...otherBytes)),
    }),
  };
  await assert.rejects(() =>
    createBiometricVault(changedBridge, () => true).unlock(scope, encrypted),
  );
  otherBytes.fill(0);
  assert.equal((await vault.status(scope, encrypted.salt)).enrolled, false);
});
