import { BLANK_CELL, Cell, FULL_CELL, dots, unicodeToCell } from "./cells";
import { LatinBrailleTable, englishTable, translateLatinWord } from "./english";
import { translateNepaliWord } from "./nepali";
import { spanishTable } from "./spanish";

/**
 * Tokens that work in every language and bypass the language rules:
 *  - `\`             a full six-dot cell (⠿)
 *  - `[1-2-5]`/`[125]` a custom cell with exactly those dots raised
 *  - any Unicode Braille character (U+2800–U+28FF), used as-is
 */
const DIRECT_CELL_PATTERN = /\\|\[[1-6](?:-?[1-6])*\]|[⠀-⣿]/g;

function directCell(token: string): Cell {
  if (token === "\\") return FULL_CELL;
  if (token.startsWith("[")) {
    return dots(...token.slice(1, -1).replace(/-/g, "").split("").map(Number));
  }
  return unicodeToCell(token) ?? BLANK_CELL;
}

export type LanguageId = "en" | "ne" | "es";

export interface BrailleLanguage {
  id: LanguageId;
  /** English name, used in messages and the preview heading. */
  name: string;
  /** Name in the language itself, shown next to the English name. */
  nativeName?: string;
  /** BCP 47 tag for the text input, so screen readers use the right voice. */
  htmlLang: string;
  /** Table for Latin letters, digits and punctuation. */
  latinTable: LatinBrailleTable;
}

export const languages: BrailleLanguage[] = [
  { id: "en", name: "English", htmlLang: "en", latinTable: englishTable },
  // Nepali labels may contain English words; those use the English table.
  {
    id: "ne",
    name: "Nepali",
    nativeName: "नेपाली",
    htmlLang: "ne",
    latinTable: englishTable,
  },
  {
    id: "es",
    name: "Spanish",
    nativeName: "Español",
    htmlLang: "es",
    latinTable: spanishTable,
  },
];

export const isLanguageId = (id: string): id is LanguageId =>
  languages.some((l) => l.id === id);

export const getLanguage = (id: LanguageId): BrailleLanguage =>
  languages.find((l) => l.id === id)!;

const NEPALI = getLanguage("ne");

// Devanagari (U+0900–U+097F) always uses the Nepali table, whatever language is
// selected, so mixed labels like "abc जून" or "Año नमस्ते" work.
const DEVANAGARI_PATTERN = /[ऀ-ॿ]+/g;

/** True if the text contains Devanagari. */
export const hasDevanagari = (text: string) => /[ऀ-ॿ]/.test(text);

/** A character that could not be converted, and the table it was looked up in. */
export interface UnknownCharacter {
  char: string;
  language: BrailleLanguage;
}

function translateRun(
  text: string,
  language: BrailleLanguage,
  unknown: UnknownCharacter[],
): Cell[] {
  const latin = (part: string) =>
    translateLatinWord(part, language.latinTable, (char) =>
      unknown.push({ char, language }),
    );
  const cells: Cell[] = [];
  let last = 0;
  for (const match of text.matchAll(DEVANAGARI_PATTERN)) {
    if (match.index > last) cells.push(...latin(text.slice(last, match.index)));
    cells.push(
      ...translateNepaliWord(match[0], (char) =>
        unknown.push({ char, language: NEPALI }),
      ),
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) cells.push(...latin(text.slice(last)));
  return cells;
}

function translateWord(
  word: string,
  language: BrailleLanguage,
  unknown: UnknownCharacter[],
): Cell[] {
  const cells: Cell[] = [];
  let last = 0;
  for (const match of word.matchAll(DIRECT_CELL_PATTERN)) {
    if (match.index > last) {
      cells.push(
        ...translateRun(word.slice(last, match.index), language, unknown),
      );
    }
    cells.push(directCell(match[0]));
    last = match.index + match[0].length;
  }
  if (last < word.length) {
    cells.push(...translateRun(word.slice(last), language, unknown));
  }
  return cells;
}

export interface Translation {
  /** One line of cells per input line; words are separated by one blank cell. */
  lines: Cell[][];
  /** Characters with no Braille pattern, in order (they print as blank cells). */
  unknown: UnknownCharacter[];
}

/** Translates text to Braille in the given language. */
export function translateText(
  text: string,
  languageId: LanguageId = "en",
): Translation {
  const language = getLanguage(languageId);
  const unknown: UnknownCharacter[] = [];
  const lines = text.split("\n").map((line) => {
    const cells: Cell[] = [];
    const words = line.split(/\s+/).filter((w) => w.length > 0);
    words.forEach((word, index) => {
      if (index > 0) cells.push(BLANK_CELL);
      cells.push(...translateWord(word, language, unknown));
    });
    return cells;
  });
  return { lines, unknown };
}

/**
 * Wraps lines of cells so no line is longer than `maxCellsPerLine`, breaking
 * only at blank cells. A single word longer than the limit stays on its own line.
 */
export function wrapLines(lines: Cell[][], maxCellsPerLine: number): Cell[][] {
  const result: Cell[][] = [];

  for (const line of lines) {
    let current: Cell[] = [];
    let i = 0;
    while (i < line.length) {
      // Blank run (gap between words)
      let j = i;
      while (j < line.length && line[j] === BLANK_CELL) j++;
      const gap = j - i;
      // Following word
      let k = j;
      while (k < line.length && line[k] !== BLANK_CELL) k++;
      const word = line.slice(j, k);

      const isLineStart = current.length === 0;
      if (
        !isLineStart &&
        current.length + gap + word.length > maxCellsPerLine
      ) {
        // Break here; the gap is dropped at the line break.
        result.push(current);
        current = [...word];
      } else {
        for (let g = 0; g < gap; g++) current.push(BLANK_CELL);
        current.push(...word);
      }
      i = k;
    }
    result.push(current);
  }

  return result;
}
