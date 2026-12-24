"use client";

import Link from "next/link";
import { LanguageSwitch, useLanguage } from "./language";

export const REPOSITORY_URL = "https://github.com/Navesz/constellation";

export function SiteNav() {
  const { site } = useLanguage().words;
  return (
    <nav className="site-nav" aria-label={site.menu}>
      <a className="brand" href="#top" aria-label={site.home}>
        <span className="brand-mark" aria-hidden="true">✦</span>
        <span translate="no">Constellation</span>
      </a>
      <div className="nav-actions">
        <Link className="nav-link nav-link-guide" href="/docs">{site.guide}</Link>
        <a className="nav-link" href={REPOSITORY_URL} target="_blank" rel="noreferrer">
          {site.project} <span aria-hidden="true">↗</span>
        </a>
        <LanguageSwitch />
      </div>
    </nav>
  );
}

export function SiteFooter() {
  const { site } = useLanguage().words;
  return (
    <footer>
      <span>{site.independent}</span>
      <span>{site.delay}</span>
      <Link href="/docs">{site.guide}</Link>
    </footer>
  );
}
