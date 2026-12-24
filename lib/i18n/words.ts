import { en, type Words } from "./en.ts";
import { LOCALES, type Locale } from "./locale.ts";
import { ptBR } from "./pt-br.ts";

export type { Words } from "./en.ts";

const dictionaries: Record<Locale, Words> = { en, "pt-BR": ptBR };

export function wordsFor(locale: Locale): Words {
  return dictionaries[locale];
}

/** A sentence that waits for a language, so that it can follow the reader into another one. */
export type Say = (words: Words) => string;

/**
 * Finds a sentence that this app wrote, in any of its languages, and returns it
 * ready to be said in another. A text from somewhere else gives null.
 */
export function recognize<Key extends string>(
  text: string,
  section: (words: Words) => Record<Key, string>,
): Say | null {
  for (const locale of LOCALES) {
    const entries = Object.entries(section(wordsFor(locale))) as [Key, string][];
    const known = entries.find(([, sentence]) => sentence === text);
    if (known) return (words) => section(words)[known[0]];
  }
  return null;
}
