import { LOCALES } from "../lib/i18n/locale.ts";
import { wordsFor } from "../lib/i18n/words.ts";
import { skyWords } from "../lib/sky-text.ts";

/** Every sentence of a dictionary that takes no argument, as [path, text]. */
export function sentences(value, path = "") {
  if (typeof value === "string") return [[path, value]];
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, inner]) => sentences(inner, path ? `${path}.${key}` : key));
}

const escaped = (text) => text.replaceAll(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Portuguese texts print it too, because it is what GitHub calls the feature. */
const NAMES = ["Achievements", "Achievement"];

/**
 * The sentences that exist in one language only, long enough to be recognized on a page.
 * Marks such as `code` are printed as their own elements, so the pieces around them count.
 */
function onlyIn(locale) {
  const other = LOCALES.find((language) => language !== locale);
  const pieces = (language) => [wordsFor(language), skyWords(language)]
    .flatMap((words) => sentences(words))
    .filter(([path]) => path !== "locale")
    .flatMap(([, text]) => text.split(/`[^`]*`|\*\*/))
    .map((piece) => piece.trim())
    .filter((piece) => /\p{L}{3}/u.test(piece));
  const shared = pieces(other).join("\n");
  return [...new Set(pieces(locale))]
    .filter((piece) => piece.length > 4 && !shared.includes(piece) && !NAMES.includes(piece))
    .map((piece) => ({
      piece,
      // Whole words only: "Stars" is not in "Starstruck".
      pattern: new RegExp(`(?<![\\p{L}\\p{N}])${escaped(piece)}(?![\\p{L}\\p{N}])`, "u"),
    }));
}

const elsewhere = Object.fromEntries(LOCALES.map((locale) =>
  [locale, onlyIn(LOCALES.find((language) => language !== locale))]));

/** Every sentence of the other language that is left in a text; an empty list is a clean one. */
export function foreignTo(locale, text) {
  return elsewhere[locale].filter(({ pattern }) => pattern.test(text)).map(({ piece }) => piece);
}

/** How many sentences foreignTo looks for, so that a test can tell a clean text from a blind check. */
export const watched = (locale) => elsewhere[locale].length;
