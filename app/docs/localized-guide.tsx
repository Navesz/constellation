"use client";

import { Suspense } from "react";
import { LanguageProvider } from "../language";
import { Guide } from "./guide";

export function LocalizedGuide() {
  // The fallback is the whole guide in English, so the static file can be read without scripts.
  return (
    <Suspense fallback={<Guide />}>
      <LanguageProvider title={(words) => words.docs.title}>
        <Guide />
      </LanguageProvider>
    </Suspense>
  );
}
