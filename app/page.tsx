"use client";

import { Suspense } from "react";
import { LanguageProvider, useLanguage } from "./language";
import { Observatory } from "./observatory";
import { SearchForm } from "./search-form";
import { SiteNav } from "./site-nav";
import { SkyShell } from "./sky-section";

const PAGE_TITLE = "Constellation — GitHub Profile Observatory";

/** The same first screen, drawn before the address of the page is known. */
function PageFallback() {
  const { locale, words } = useLanguage();
  return (
    <main lang={locale}>
      <a className="skip-link" href="#main-content">{words.site.skip}</a>
      <SkyShell nav={<SiteNav />} search={<SearchForm />} />
    </main>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<PageFallback />}>
      <LanguageProvider title={() => PAGE_TITLE}>
        <Observatory />
      </LanguageProvider>
    </Suspense>
  );
}
