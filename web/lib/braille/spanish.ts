import { Cell, dots } from "./cells";
import { LatinBrailleTable, englishLetters } from "./english";

/**
 * Spanish Braille, from CFC's "SPANISH BRAILLE ALPHABET.docx" and the Spanish
 * Braille brief (30 November 2026). Letter by letter, like English here.
 */

/** Spanish capital sign: one before a capital letter, two before a word in all capitals. */
export const SPANISH_CAPITAL_SIGN: Cell = dots(4, 6);

const spanishLetters: { [key: string]: Cell } = {
  ...englishLetters, // a-z are the same as English
  ñ: dots(1, 2, 4, 5, 6),
  ü: dots(1, 2, 5, 6),
  á: dots(1, 2, 3, 5, 6),
  é: dots(2, 3, 4, 6),
  í: dots(3, 4),
  ó: dots(3, 4, 6),
  ú: dots(2, 3, 4, 5, 6),
};

const QUOTE = dots(2, 3, 6); // one sign for opening and closing quotes
const QUESTION = dots(2, 6); // ¿ and ?
const EXCLAMATION = dots(2, 3, 5); // ¡ and !

const spanishPunctuation: { [key: string]: Cell } = {
  ",": dots(2),
  ";": dots(2, 3),
  ":": dots(2, 5),
  ".": dots(3),
  "-": dots(3, 6),
  "(": dots(1, 2, 6),
  ")": dots(3, 4, 5),
  '"': QUOTE,
  "“": QUOTE,
  "”": QUOTE,
  "¿": QUESTION,
  "?": QUESTION,
  "¡": EXCLAMATION,
  "!": EXCLAMATION,
};

export const spanishTable: LatinBrailleTable = {
  letters: spanishLetters,
  punctuation: spanishPunctuation,
  capitalSign: SPANISH_CAPITAL_SIGN,
  // A word in all capitals gets two capital signs before it, as in English
  // (CFC, 2 December 2026, checked by Elia), not one before each letter.
  doubleCapitalForAllCaps: true,
};
