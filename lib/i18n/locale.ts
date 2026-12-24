/** The languages this app speaks. English is what anyone gets who asks for nothing. */
export type Locale = "en" | "pt-BR";

export const LOCALES: readonly Locale[] = ["en", "pt-BR"];
export const DEFAULT_LOCALE: Locale = "en";

/** How each language is written in an address: ?lang=pt. */
export const LANGUAGE_PARAMETER = "lang";
export const LOCALE_PARAMETER = { en: "en", "pt-BR": "pt" } as const;

/** The name of the switch in both storages of the browser. */
export const LANGUAGE_STORAGE_KEY = "constellation:language";

/** Reads "pt", "pt-BR", "en_US" and so on; anything else is not one of our languages. */
export function parseLocale(value: string | null | undefined): Locale | null {
  const language = value?.trim().match(/^(en|pt)(?=[-_]|$)/i)?.[1].toLowerCase();
  if (!language) return null;
  return language === "pt" ? "pt-BR" : "en";
}

/** The first language that we speak, from the most to the least specific request. */
export function chooseLocale(requests: Iterable<string | null | undefined>): Locale {
  for (const request of requests) {
    const locale = parseLocale(request);
    if (locale) return locale;
  }
  return DEFAULT_LOCALE;
}

/** The same address in another language. */
export function withLanguage(search: string, locale: Locale) {
  const parameters = new URLSearchParams(search);
  parameters.set(LANGUAGE_PARAMETER, LOCALE_PARAMETER[locale]);
  return `?${parameters.toString()}`;
}
