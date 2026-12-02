import { Cell, UNKNOWN_CELL, dots } from "./cells";

export const NUMBER_SIGN: Cell = dots(3, 4, 5, 6); // Placed before a sequence of digits.

/** Called with each character that has no Braille pattern in the table used. */
export type OnUnknown = (char: string) => void;

export const englishLetters: { [key: string]: Cell } = {
  a: dots(1),
  b: dots(1, 2),
  c: dots(1, 4),
  d: dots(1, 4, 5),
  e: dots(1, 5),
  f: dots(1, 2, 4),
  g: dots(1, 2, 4, 5),
  h: dots(1, 2, 5),
  i: dots(2, 4),
  j: dots(2, 4, 5),
  k: dots(1, 3),
  l: dots(1, 2, 3),
  m: dots(1, 3, 4),
  n: dots(1, 3, 4, 5),
  o: dots(1, 3, 5),
  p: dots(1, 2, 3, 4),
  q: dots(1, 2, 3, 4, 5),
  r: dots(1, 2, 3, 5),
  s: dots(2, 3, 4),
  t: dots(2, 3, 4, 5),
  u: dots(1, 3, 6),
  v: dots(1, 2, 3, 6),
  w: dots(2, 4, 5, 6),
  x: dots(1, 3, 4, 6),
  y: dots(1, 3, 4, 5, 6),
  z: dots(1, 3, 5, 6),
};

// Digits reuse the letters a-j and follow a number sign.
export const digitCells: Cell[] = [
  dots(2, 4, 5), // 0 (j)
  dots(1), // 1 (a)
  dots(1, 2), // 2 (b)
  dots(1, 4), // 3 (c)
  dots(1, 4, 5), // 4 (d)
  dots(1, 5), // 5 (e)
  dots(1, 2, 4), // 6 (f)
  dots(1, 2, 4, 5), // 7 (g)
  dots(1, 2, 5), // 8 (h)
  dots(2, 4), // 9 (i)
];

// --- Punctuation (single-cell) ---
export const punctuation: { [key: string]: Cell } = {
  ".": dots(2, 5, 6), // Period
  ",": dots(2), // Comma
  "'": dots(3), // Apostrophe
  "-": dots(3, 6), // Hyphen
  ";": dots(2, 3), // Semicolon
  ":": dots(2, 5), // Colon
  "?": dots(2, 3, 6), // Question Mark
  "!": dots(2, 3, 5), // Exclamation Mark
  "“": dots(2, 3, 6), // Opening Quote (same as ?)
  "”": dots(3, 5, 6), // Closing Quote
  "(": dots(2, 3, 5), // Opening Paren (same as !)
  ")": dots(3, 5, 6), // Closing Paren (same as ”)
  "/": dots(3, 4), // Slash
};

export const isAsciiDigit = (c: string) => c >= "0" && c <= "9";

/** Letters, signs and capital rule of an alphabetic (Latin script) Braille code. */
export interface LatinBrailleTable {
  letters: { [key: string]: Cell };
  punctuation: { [key: string]: Cell };
  capitalSign: Cell;
  /** Two capital signs before a word in all capitals (instead of one per letter). */
  doubleCapitalForAllCaps: boolean;
}

export const englishTable: LatinBrailleTable = {
  letters: englishLetters,
  punctuation,
  capitalSign: dots(6),
  doubleCapitalForAllCaps: true,
};

/**
 * Translates one word (no spaces) to uncontracted Braille cells with the given
 * table, adding capital and number indicators.
 */
export function translateLatinWord(
  word: string,
  table: LatinBrailleTable,
  onUnknown: OnUnknown,
): Cell[] {
  const cells: Cell[] = [];
  const chars = [...word.normalize("NFC")];

  // A capital is any character whose lowercase form is a letter in the table
  // (so Ñ and Á count in Spanish).
  const isUpper = (c: string) =>
    c !== c.toLowerCase() && table.letters[c.toLowerCase()] !== undefined;
  const isLower = (c: string) =>
    c === c.toLowerCase() && table.letters[c] !== undefined;

  // A word counts as all-caps when it has 2+ capitals and no lowercase letters.
  const isAllCapsWord =
    table.doubleCapitalForAllCaps &&
    chars.length > 1 &&
    chars.every((c) => !isLower(c)) &&
    chars.filter(isUpper).length > 1;

  let allCapsSignDone = false;
  let i = 0;
  while (i < chars.length) {
    const char = chars[i];

    if (isUpper(char)) {
      if (isAllCapsWord) {
        // Two capital signs before the first capital, even after a leading
        // mark such as "(" or "¿".
        if (!allCapsSignDone) {
          cells.push(table.capitalSign, table.capitalSign);
          allCapsSignDone = true;
        }
      } else {
        // One capital sign for each capital letter
        cells.push(table.capitalSign);
      }
      cells.push(table.letters[char.toLowerCase()]);
      i++;
    } else if (isAsciiDigit(char)) {
      cells.push(NUMBER_SIGN);
      while (i < chars.length && isAsciiDigit(chars[i])) {
        cells.push(digitCells[Number(chars[i])]);
        i++;
      }
    } else {
      const cell = table.letters[char] ?? table.punctuation[char];
      if (cell === undefined) {
        onUnknown(char);
        cells.push(UNKNOWN_CELL);
      } else {
        cells.push(cell);
      }
      i++;
    }
  }

  return cells;
}
