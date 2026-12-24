import type { Locale } from "./locale.ts";

const counts: Record<Locale, Intl.NumberFormat> = {
  en: new Intl.NumberFormat("en-US"),
  "pt-BR": new Intl.NumberFormat("pt-BR"),
};

const compactCounts: Record<Locale, Intl.NumberFormat> = {
  en: new Intl.NumberFormat("en-US", { notation: "compact" }),
  "pt-BR": new Intl.NumberFormat("pt-BR", { notation: "compact" }),
};

// English names the month, because 04/05 is a different day on each side of the Atlantic.
const moments: Record<Locale, Intl.DateTimeFormatOptions> = {
  en: { dateStyle: "medium", timeStyle: "short" },
  "pt-BR": { dateStyle: "short", timeStyle: "short" },
};

/** The one way a count is written, so a row never disagrees with the metric above it. */
export function formatCount(value: number, locale: Locale) {
  return counts[locale].format(value);
}

export function formatCompact(value: number, locale: Locale) {
  return compactCounts[locale].format(value);
}

/** A change since another count, with its sign and a real minus. */
export function formatChange(value: number, locale: Locale) {
  if (value === 0) return "0";
  return `${value > 0 ? "+" : "−"}${formatCount(Math.abs(value), locale)}`;
}

/** A moment on the clock of the reader. */
export function formatMoment(iso: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, moments[locale]).format(new Date(iso));
}

/** A calendar day that has no time zone, such as the day of a review. */
export function formatDay(day: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(`${day}T00:00:00Z`));
}
