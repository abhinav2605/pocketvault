import { test } from "node:test";
import assert from "node:assert/strict";
import { extractCardFields } from "../src/card-scan.ts";

test("extracts a valid number, labelled expiry and cardholder without retaining raw OCR or CVV", () => {
  const result = extractCardFields(
    "VISA\n4111 1111 1111 1111\nVALID THRU 09/29\nCARDHOLDER\nALEX MORGAN\nCVV 123",
  );
  assert.deepEqual(result, {
    number: "4111111111111111",
    expiry: "09/29",
    holder: "ALEX MORGAN",
    warnings: [],
  });
  assert.deepEqual(Object.keys(result).sort(), [
    "expiry",
    "holder",
    "number",
    "warnings",
  ]);
  assert.ok(!JSON.stringify(result).includes("CVV"));
});

test("supports Amex numbers and four-digit expiry years", () => {
  const result = extractCardFields(
    "AMERICAN EXPRESS\n3782 822463 10005\nEXPIRES 06/2030\nALEX MORGAN\nCID 1234",
  );
  assert.equal(result.number, "378282246310005");
  assert.equal(result.expiry, "06/30");
});

test("does not guess invalid, truncated, or ambiguous card numbers", () => {
  assert.equal(extractCardFields("4111111111111112").number, "");
  assert.equal(extractCardFields("41111111111111110000").number, "");
  const result = extractCardFields("4111111111111111\n5555555555554444");
  assert.equal(result.number, "");
  assert.match(result.warnings[0], /Multiple/);
});

test("prefers valid-thru over valid-from and refuses ambiguous unlabelled dates", () => {
  assert.equal(
    extractCardFields("VALID FROM 06/24\nVALID THRU 09/29").expiry,
    "09/29",
  );
  assert.equal(extractCardFields("06/24\n09/29").expiry, "");
  assert.equal(extractCardFields("13/29").expiry, "");
});

test("does not infer bank labels or security codes as cardholder names", () => {
  const result = extractCardFields(
    "CAPITAL ONE\nSECURITY CODE\nCVV 123\nPIN 5678",
  );
  assert.equal(result.holder, "");
  assert.equal(result.number, "");
  assert.equal(extractCardFields("ALEX MORGAN\nJAMIE TAYLOR").holder, "");
  assert.equal(extractCardFields("SECURITY CODE 4111111111111111").number, "");
});
