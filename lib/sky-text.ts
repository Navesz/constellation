import type { Locale } from "./i18n/locale.ts";

/** Every word the chart prints, in the languages of the app. */
export type SkyLocale = Locale;

type SkyWords = {
  months: readonly string[];
  today: string;
  title: (login: string) => string;
  description: (login: string, drawn: number, total: number) => string;
  repositories: (count: string, isOne: boolean) => string;
  stars: (count: string, isOne: boolean) => string;
  truncated: (drawn: string, total: string) => string;
  noRepositories: string;
  noLanguage: string;
  otherLanguages: string;
  pushed: string;
  created: string;
  archived: string;
  legendStars: string;
  legendLanguages: string;
  legendReading: string;
  reading: readonly { term: string; meaning: string }[];
  dataFrom: (date: string) => string;
  age: (days: number) => string;
};

const words: Record<SkyLocale, SkyWords> = {
  "pt-BR": {
    months: ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"],
    today: "hoje",
    title: (login) => `O céu de @${login}`,
    description: (login, drawn, total) =>
      `Mapa celeste com ${drawn} de ${total} repositórios públicos de @${login} no GitHub. Cada estrela é um repositório.`,
    repositories: (count, isOne) => `${count} ${isOne ? "repositório" : "repositórios"}`,
    stars: (count, isOne) => `${count} ${isOne ? "estrela" : "estrelas"}`,
    truncated: (drawn, total) => `os ${drawn} com mais estrelas, de ${total} repositórios`,
    noRepositories: "nenhum repositório público próprio",
    noLanguage: "sem linguagem",
    otherLanguages: "outras",
    pushed: "último push",
    created: "criado",
    archived: "arquivado",
    legendStars: "Estrelas no GitHub",
    legendLanguages: "Linguagem",
    legendReading: "Como ler",
    reading: [
      { term: "Volta", meaning: "ordem de criação, em sentido horário" },
      { term: "Distância", meaning: "tempo desde o último push" },
      { term: "Linha", meaning: "mesma linguagem" },
      { term: "Vazada", meaning: "repositório arquivado" },
      { term: "Tracejado", meaning: "sem push desde a criação" },
    ],
    dataFrom: (date) => `GitHub, ${date}`,
    age: (days) => {
      if (days >= 364) {
        const years = Math.round(days / 365.25);
        return `${years} ${years === 1 ? "ano" : "anos"}`;
      }
      if (days >= 28) {
        const months = Math.round(days / 30.4);
        return `${months} ${months === 1 ? "mês" : "meses"}`;
      }
      if (days >= 7) {
        const weeks = Math.round(days / 7);
        return `${weeks} ${weeks === 1 ? "semana" : "semanas"}`;
      }
      return `${days} ${days === 1 ? "dia" : "dias"}`;
    },
  },
  en: {
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    today: "today",
    title: (login) => `The sky of @${login}`,
    description: (login, drawn, total) =>
      `Star chart with ${drawn} of ${total} public repositories of @${login} on GitHub. Every star is a repository.`,
    repositories: (count, isOne) => `${count} ${isOne ? "repository" : "repositories"}`,
    stars: (count, isOne) => `${count} ${isOne ? "star" : "stars"}`,
    truncated: (drawn, total) => `the ${drawn} most starred of ${total} repositories`,
    noRepositories: "no public repositories of its own",
    noLanguage: "no language",
    otherLanguages: "other",
    pushed: "last push",
    created: "created",
    archived: "archived",
    legendStars: "Stars on GitHub",
    legendLanguages: "Language",
    legendReading: "How to read it",
    reading: [
      { term: "Around", meaning: "order of creation, clockwise" },
      { term: "Outward", meaning: "time since the last push" },
      { term: "Line", meaning: "same language" },
      { term: "Hollow", meaning: "archived repository" },
      { term: "Dashes", meaning: "never pushed after creation" },
    ],
    dataFrom: (date) => `GitHub, ${date}`,
    age: (days) => {
      if (days >= 364) {
        const years = Math.round(days / 365.25);
        return `${years} ${years === 1 ? "year" : "years"}`;
      }
      if (days >= 28) {
        const months = Math.round(days / 30.4);
        return `${months} ${months === 1 ? "month" : "months"}`;
      }
      if (days >= 7) {
        const weeks = Math.round(days / 7);
        return `${weeks} ${weeks === 1 ? "week" : "weeks"}`;
      }
      return `${days} ${days === 1 ? "day" : "days"}`;
    },
  },
};

export function skyWords(locale: SkyLocale) {
  return words[locale];
}

/** Grouped digits without Intl, so that every runtime prints the same characters. */
export function skyCount(value: number, locale: SkyLocale) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, locale === "en" ? "," : ".");
}

/** Steps of the magnitude scale: 100, 1k, 10k. */
export function skyMagnitude(value: number) {
  return value >= 1000 ? `${value / 1000}k` : String(value);
}

/** Time gone by, in whole units that have already passed: five years and ten months are "5 years". */
export function skyElapsed(days: number, locale: SkyLocale) {
  const { age } = words[locale];
  if (days >= 365.25) return age(Math.floor(days / 365.25) * 365.25);
  if (days >= 30.4) return age(Math.min(11, Math.floor(days / 30.4)) * 30.4);
  if (days >= 7) return age(Math.min(3, Math.floor(days / 7)) * 7);
  return age(Math.floor(days));
}

export function skyDate(iso: string, locale: SkyLocale) {
  const date = new Date(iso);
  return `${date.getUTCDate()} ${words[locale].months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
