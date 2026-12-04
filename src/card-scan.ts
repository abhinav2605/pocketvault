import { validCardNumber } from "./vault.ts";

export type ScannedCard = {
  number: string;
  expiry: string;
  holder: string;
  warnings: string[];
};

const excludedNameWords =
  /\b(VISA|MASTERCARD|AMERICAN|EXPRESS|DISCOVER|BANK|CHASE|CAPITAL|CREDIT|DEBIT|WORLD|PLATINUM|SIGNATURE|BUSINESS|REWARDS|VALID|THRU|FROM|EXPIRY|SECURITY|CVV|CVC|CID|PIN|CARDHOLDER|NAME)\b/i;

function cardholder(line: string): boolean {
  return (
    /^[A-Z][A-Z .'-]{2,79}$/.test(line) &&
    line.split(/\s+/).length >= 2 &&
    !excludedNameWords.test(line)
  );
}

function dates(text: string): string[] {
  return [
    ...new Set(
      Array.from(
        text.matchAll(/\b(0[1-9]|1[0-2])\s*[/.-]\s*(20\d{2}|\d{2})\b/g),
        (match) => `${match[1]}/${match[2].slice(-2)}`,
      ),
    ),
  ];
}

export function extractCardFields(text: string): ScannedCard {
  const empty: ScannedCard = {
    number: "",
    expiry: "",
    holder: "",
    warnings: [],
  };
  if (text.length > 100_000)
    return {
      ...empty,
      warnings: ["Too much text was detected. Enter card details manually."],
    };
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const numberLines = lines.filter(
    (line) => !/\b(CVV|CVC|CID|PIN|SECURITY\s*CODE)\b/i.test(line),
  );
  const numbers = [
    ...new Set(
      numberLines
        .flatMap((line) =>
          Array.from(line.matchAll(/\d(?:[\t -]*\d)+/g), (match) =>
            match[0].replace(/[\t -]/g, ""),
          ),
        )
        .filter(validCardNumber),
    ),
  ];
  const allDates = dates(text);
  const expiryLabel = text.match(
    /\b(?:VALID\s*(?:THRU|THROUGH|UNTIL)|EXPIRES?|EXPIRY(?:\s*DATE)?)\b([\s\S]{0,40})/i,
  );
  const labelledDates = expiryLabel ? dates(expiryLabel[1]) : [];
  const chosenDates = labelledDates.length === 1 ? labelledDates : allDates;
  const holderLabel = lines.findIndex((line) =>
    /^(?:CARDHOLDER(?:\s*NAME)?|NAME\s*ON\s*CARD)\s*:?$/i.test(line),
  );
  const labelledHolder =
    holderLabel >= 0 ? (lines[holderLabel + 1]?.toUpperCase() ?? "") : "";
  const holderCandidates = [
    ...new Set(lines.map((line) => line.toUpperCase()).filter(cardholder)),
  ];
  const warnings: string[] = [];
  if (numbers.length !== 1)
    warnings.push(
      numbers.length > 1
        ? "Multiple valid card numbers were detected. Enter the correct number manually."
        : "No valid card number was detected. Retake the photo or enter it manually.",
    );
  if (chosenDates.length !== 1)
    warnings.push(
      "The expiry date could not be identified reliably. Check it manually.",
    );
  return {
    number: numbers.length === 1 ? numbers[0] : "",
    expiry: chosenDates.length === 1 ? chosenDates[0] : "",
    holder: cardholder(labelledHolder)
      ? labelledHolder
      : holderCandidates.length === 1
        ? holderCandidates[0]
        : "",
    warnings,
  };
}
