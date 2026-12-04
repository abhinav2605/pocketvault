export type Card = {
  id: string;
  name: string;
  bank: string;
  holder: string;
  number: string;
  expiry: string;
  billingAddress?: string;
  color: "forest" | "rose" | "ink" | "gold";
  favorite: boolean;
};

export type Envelope = { version: 1; salt: string; iv: string; data: string };
export const STORAGE_KEY = "pocket-vault.encrypted.v1";

function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function decode(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

export function parseEnvelope(value: string): Envelope {
  const parsed = JSON.parse(value);
  if (
    parsed?.version !== 1 ||
    typeof parsed.salt !== "string" ||
    typeof parsed.iv !== "string" ||
    typeof parsed.data !== "string"
  ) {
    throw new Error("This is not a Pocket Vault backup.");
  }
  if (
    decode(parsed.salt).length !== 16 ||
    decode(parsed.iv).length !== 12 ||
    decode(parsed.data).length < 16 ||
    parsed.data.length > 1_000_000
  ) {
    throw new Error("The vault file is invalid or damaged.");
  }
  return parsed;
}

async function importPassword(password: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey", "deriveBits"],
  );
}

function derivationParameters(salt: string): Pbkdf2Params {
  return {
    name: "PBKDF2",
    salt: decode(salt),
    iterations: 600_000,
    hash: "SHA-256",
  };
}

export async function deriveKey(
  password: string,
  salt: string,
): Promise<CryptoKey> {
  const material = await importPassword(password);
  return crypto.subtle.deriveKey(
    derivationParameters(salt),
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function deriveBiometricKeyMaterial(
  password: string,
  salt: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const material = await importPassword(password);
  const bits = await crypto.subtle.deriveBits(
    derivationParameters(salt),
    material,
    256,
  );
  return new Uint8Array(bits);
}

export async function importBiometricKey(
  encodedKey: string,
): Promise<CryptoKey> {
  const bytes = decode(encodedKey);
  try {
    if (bytes.length !== 32) throw new Error("Invalid biometric vault key.");
    return await crypto.subtle.importKey(
      "raw",
      bytes,
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    bytes.fill(0);
  }
}

export function newSalt(): string {
  return encode(crypto.getRandomValues(new Uint8Array(16)));
}

export async function encryptVault(
  cards: Card[],
  key: CryptoKey,
  salt: string,
): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(cards)),
  );
  return {
    version: 1,
    salt,
    iv: encode(iv),
    data: encode(new Uint8Array(data)),
  };
}

export async function decryptVault(
  envelope: Envelope,
  key: CryptoKey,
): Promise<Card[]> {
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode(envelope.iv) },
    key,
    decode(envelope.data),
  );
  const cards: unknown = JSON.parse(new TextDecoder().decode(plaintext));
  if (!Array.isArray(cards) || !cards.every(isCard))
    throw new Error("The vault contains invalid card data.");
  return cards;
}

function isCard(value: unknown): value is Card {
  if (!value || typeof value !== "object") return false;
  const card = value as Card;
  return (
    ["id", "name", "bank", "holder", "number", "expiry"].every(
      (field) => typeof card[field as keyof Card] === "string",
    ) &&
    ["forest", "rose", "ink", "gold"].includes(card.color) &&
    typeof card.favorite === "boolean" &&
    card.number.length <= 19 &&
    card.name.length <= 60 &&
    card.holder.length <= 80 &&
    (card.billingAddress === undefined ||
      (typeof card.billingAddress === "string" &&
        card.billingAddress.length <= 500))
  );
}

export function validCardNumber(value: string): boolean {
  const digits = value.replace(/[ -]/g, "");
  if (!/^\d{13,19}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index--) {
    let digit = Number(digits[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

export function network(number: string): string {
  if (/^4/.test(number)) return "Visa";
  if (/^3[47]/.test(number)) return "Amex";
  if (/^(5[1-5]|2[2-7])/.test(number)) return "Mastercard";
  if (/^(6011|65|64[4-9])/.test(number)) return "Discover";
  return "Card";
}

export function isExpired(expiry: string): boolean {
  const [month, year] = expiry.split("/").map(Number);
  return new Date(2000 + year, month, 1).getTime() <= Date.now();
}
