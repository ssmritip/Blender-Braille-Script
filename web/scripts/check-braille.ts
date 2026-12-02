/**
 * Checks the text-to-Braille translation against the examples in CFC's briefs.
 *
 * Run: npm run check:braille
 */
import { cellDots } from "../lib/braille/cells";
import { LanguageId, translateText } from "../lib/braille/translate";

// Expected cells, written as dot numbers separated by spaces ("-" = blank cell).
const examples: [LanguageId, string, string][] = [
  // Spanish brief, section 4
  ["es", "año", "1 12456 135"],
  ["es", "Año", "46 1 12456 135"],
  ["es", "canción", "14 1 1345 14 24 346 1345"],
  ["es", "pingüino", "1234 24 1345 1245 1256 24 1345 135"],
  ["es", "Ángel", "46 12356 1345 1245 15 123"],
  ["es", "¿Qué?", "26 46 12345 136 2346 26"],
  ["es", "¡Hola!", "235 46 125 135 123 1 235"],
  ["es", "Niño.", "46 1345 24 12456 135 3"],
  ["es", "(sí)", "126 234 34 345"],
  ["es", "Tactil.", "46 2345 1 14 2345 24 123 3"],
  ["en", "Tactil.", "6 2345 1 14 2345 24 123 256"],
  // Extra letters and their capitals
  ["es", "ñüáéíóú", "12456 1256 12356 2346 34 346 23456"],
  ["es", "ÑÜÁÉÍÓÚ", "46 46 12456 1256 12356 2346 34 346 23456"],
  // A word in all capitals: two capital signs, then the letters
  ["es", "CFC", "46 46 14 124 14"],
  ["es", "CFC Nepal", "46 46 14 124 14 - 46 1345 15 1234 1 123"],
  ["es", "¿CFC?", "26 46 46 14 124 14 26"],
  ["en", "CFC", "6 6 14 124 14"],
  ["en", "(CFC)", "235 6 6 14 124 14 356"],
  ["es", '"sí" “no”', "236 234 34 236 - 236 1345 135 236"],
  ["es", "12", "3456 1 12"],
  // Direct cells and mixed scripts still work in Spanish
  ["es", "\\[1-2-3]", "123456 123"],
  ["es", "Año जून", "46 1 12456 135 - 245 1256 1345"],
  // English is unchanged
  ["en", "HELLO", "6 6 125 15 123 123 135"],
  ["en", "(a)", "235 1 356"],
  // Nepali
  ["ne", "त्र ऋ", "5 12456 - 5 1235"],
];

const unknownExamples: [LanguageId, string, string[]][] = [
  ["es", "a@b/", ["@", "/"]],
  ["en", "año", ["ñ"]],
  ["en", "a@", ["@"]],
];

let failed = 0;
const show = (lang: LanguageId, text: string) =>
  translateText(text, lang)
    .lines.map((line) => line.map((c) => cellDots(c).join("") || "-").join(" "))
    .join(" / ");

for (const [lang, text, expected] of examples) {
  const actual = show(lang, text);
  const ok = actual === expected;
  if (!ok) failed++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${lang}  ${text.padEnd(12)} ${actual}${ok ? "" : `   (expected ${expected})`}`,
  );
}
for (const [lang, text, expected] of unknownExamples) {
  const actual = translateText(text, lang).unknown.map((u) => u.char);
  const ok = actual.join() === expected.join();
  if (!ok) failed++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${lang}  ${text.padEnd(12)} unknown: ${actual.join(" ")}`,
  );
}

if (failed > 0) {
  console.error(`\n${failed} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll translation checks passed.");
