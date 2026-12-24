"use client";

import { useSearchParams } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  DEFAULT_LOCALE,
  LANGUAGE_PARAMETER,
  LANGUAGE_STORAGE_KEY,
  chooseLocale,
  parseLocale,
  withLanguage,
  type Locale,
} from "@/lib/i18n/locale";
import { wordsFor, type Words } from "@/lib/i18n/words";

/** What this browser prefers, read once; the switch and an address with ?lang change it. */
let preferred: Locale | null = null;
const listeners = new Set<() => void>();

function stored(storage: () => Storage) {
  try {
    return storage().getItem(LANGUAGE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function preferredLocale() {
  preferred ??= chooseLocale([
    stored(() => window.sessionStorage),
    stored(() => window.localStorage),
    ...(navigator.languages ?? [navigator.language]),
  ]);
  return preferred;
}

/** An address counts for this tab only; the switch is a choice, so it stays for the next visit. */
function prefer(locale: Locale, { lasting }: { lasting: boolean }) {
  preferred = locale;
  for (const storage of [() => window.sessionStorage, ...(lasting ? [() => window.localStorage] : [])]) {
    try {
      storage().setItem(LANGUAGE_STORAGE_KEY, locale);
    } catch {
      // A blocked storage forgets the choice at the next visit, and that is all.
    }
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

type Language = {
  locale: Locale;
  words: Words;
  /** The query of this page in the other language. */
  otherHref: string;
  onSwitch?: (event: MouseEvent<HTMLAnchorElement>) => void;
};

const other = (locale: Locale): Locale => (locale === "en" ? "pt-BR" : "en");

function language(locale: Locale, search = "") {
  return { locale, words: wordsFor(locale), otherHref: withLanguage(search, other(locale)) };
}

// Without a provider everything is in the default language: that is the page as a file.
const LanguageContext = createContext<Language>(language(DEFAULT_LOCALE));

export function useLanguage() {
  return useContext(LanguageContext);
}

/** Follows the address first, then the reader. It reads the query, so it needs a Suspense boundary. */
export function LanguageProvider({ title, children }: {
  title: (words: Words) => string;
  children: ReactNode;
}) {
  const search = useSearchParams().toString();
  const asked = parseLocale(new URLSearchParams(search).get(LANGUAGE_PARAMETER));
  const remembered = useSyncExternalStore(subscribe, preferredLocale, () => DEFAULT_LOCALE);
  const locale = asked ?? remembered;
  const pageTitle = title(wordsFor(locale));

  useEffect(() => {
    if (asked && asked !== preferredLocale()) prefer(asked, { lasting: false });
  }, [asked]);

  useEffect(() => {
    document.documentElement.lang = locale;
    delete document.documentElement.dataset.translating;
  }, [locale]);

  // The router writes the title of the file, in the default language, whenever it settles.
  useEffect(() => {
    const keep = () => {
      if (document.title !== pageTitle) document.title = pageTitle;
    };
    keep();
    const observer = new MutationObserver(keep);
    observer.observe(document.head, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [pageTitle]);

  const value = useMemo<Language>(() => ({
    ...language(locale, search),
    onSwitch(event) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      // The reading on the page stays: only the words and the address change.
      window.history.replaceState(null, "", event.currentTarget.href);
      prefer(other(locale), { lasting: true });
    },
  }), [locale, search]);

  return <LanguageContext value={value}>{children}</LanguageContext>;
}

const NAMES: Record<Locale, string> = { en: "English", "pt-BR": "Português" };

/** Names the other language in that language, so its readers can find it. */
export function LanguageSwitch() {
  const { locale, otherHref, onSwitch } = useLanguage();
  const next = other(locale);
  return (
    <a className="nav-link" href={otherHref} hrefLang={next} lang={next} onClick={onSwitch}>
      {NAMES[next]}
    </a>
  );
}

/** Prints a sentence of the dictionary: `code` and **strong** are its only marks. */
export function Prose({ children }: { children: string }) {
  return children.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((part, index) => {
    if (part.startsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return part;
  });
}
