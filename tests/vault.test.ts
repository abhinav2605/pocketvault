import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deriveKey,
  newSalt,
  encryptVault,
  decryptVault,
  parseEnvelope,
  validCardNumber,
  deriveBiometricKeyMaterial,
  importBiometricKey,
} from "../src/vault.ts";
import type { Card } from "../src/vault.ts";

const cards: Card[] = [
  {
    id: "test",
    name: "Test card",
    bank: "Test bank",
    holder: "Test User",
    number: "4111111111111111",
    expiry: "12/29",
    color: "forest",
    favorite: false,
  },
];

test("vault encrypts card data and round trips without persisting plaintext", async () => {
  const salt = newSalt();
  const key = await deriveKey("test-password-only-123", salt);
  const encrypted = await encryptVault(cards, key, salt);
  assert.ok(!JSON.stringify(encrypted).includes(cards[0].number));
  assert.ok(!JSON.stringify(encrypted).includes(cards[0].holder));
  assert.deepEqual(
    await decryptVault(parseEnvelope(JSON.stringify(encrypted)), key),
    cards,
  );
  const second = await encryptVault(cards, key, salt);
  assert.notEqual(encrypted.iv, second.iv);
  assert.notEqual(encrypted.data, second.data);
  const wrongKey = await deriveKey("wrong-password", salt);
  await assert.rejects(() => decryptVault(encrypted, wrongKey));
  const tampered = {
    ...encrypted,
    data: (encrypted.data[0] === "A" ? "B" : "A") + encrypted.data.slice(1),
  };
  await assert.rejects(() => decryptVault(tampered, key));
});

test("rejects invalid backup envelopes and invalid card numbers", () => {
  assert.throws(() => parseEnvelope('{"version":2}'));
  assert.throws(() =>
    parseEnvelope('{"version":1,"salt":"x","iv":"y","data":"z"}'),
  );
  assert.equal(validCardNumber("4111 1111 1111 1111"), true);
  assert.equal(validCardNumber("378282246310005"), true);
  assert.equal(validCardNumber("4111111111111112"), false);
  assert.equal(validCardNumber("0000000000000000"), false);
});

test("biometric enrollment derives the existing vault key without making session keys extractable", async () => {
  const salt = newSalt();
  const password = "biometric-test-password-only";
  const sessionKey = await deriveKey(password, salt);
  assert.equal(sessionKey.extractable, false);
  await assert.rejects(() => crypto.subtle.exportKey("raw", sessionKey));
  const encrypted = await encryptVault(cards, sessionKey, salt);
  const bytes = await deriveBiometricKeyMaterial(password, salt);
  assert.equal(bytes.length, 32);
  const encoded = btoa(String.fromCharCode(...bytes));
  const biometricKey = await importBiometricKey(encoded);
  bytes.fill(0);
  assert.equal(biometricKey.extractable, false);
  assert.deepEqual(await decryptVault(encrypted, biometricKey), cards);
});

test("wrong-password biometric material cannot open the vault and malformed keys are rejected", async () => {
  const salt = newSalt();
  const key = await deriveKey("correct-test-password", salt);
  const encrypted = await encryptVault(cards, key, salt);
  const bytes = await deriveBiometricKeyMaterial("wrong-test-password", salt);
  const wrongKey = await importBiometricKey(
    btoa(String.fromCharCode(...bytes)),
  );
  bytes.fill(0);
  await assert.rejects(() => decryptVault(encrypted, wrongKey));
  await assert.rejects(() => importBiometricKey(btoa("short")));
  await assert.rejects(() => importBiometricKey("not base64"));
});
