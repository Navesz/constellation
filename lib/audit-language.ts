import { describeAchievement, type AuditResponse, type AuditSourceDiagnostic } from "./achievements.ts";
import { sourceWarnings } from "./github-audit.ts";
import { LOCALES, type Locale } from "./i18n/locale.ts";
import { recognize, wordsFor } from "./i18n/words.ts";

/** How formatGitHubRetryAt writes a moment inside a sentence. */
const MOMENT = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/g;

function diagnosticIn(diagnostic: AuditSourceDiagnostic | null, locale: Locale) {
  if (!diagnostic) return null;
  const say = recognize(diagnostic.message, (words) => words.diagnostics);
  return say ? { ...diagnostic, message: say(wordsFor(locale)) } : diagnostic;
}

function diagnosticsIn({ sourceDiagnostics }: AuditResponse, locale: Locale) {
  return {
    achievements: diagnosticIn(sourceDiagnostics.achievements, locale),
    mergedPullRequests: diagnosticIn(sourceDiagnostics.mergedPullRequests, locale),
    repositories: diagnosticIn(sourceDiagnostics.repositories, locale),
  };
}

/** Every warning this app could have written about this audit, always in the same order. */
function possibleWarnings(audit: AuditResponse, locale: Locale) {
  const words = wordsFor(locale);
  const moments = audit.warnings.flatMap((warning) => warning.match(MOMENT) ?? []);
  return [
    ...sourceWarnings(diagnosticsIn(audit, locale), words),
    ...moments.map(words.warnings.badgesReadAt),
  ];
}

/**
 * The same audit, said in another language.
 *
 * An audit carries sentences: schema version 2 has them in the achievements, the
 * diagnostics and the warnings. Changing the language must not cost the visitor a
 * new reading of GitHub, so the sentences are written again from the facts next to
 * them. A text that this app did not write stays as it came.
 */
export function localizeAudit(audit: AuditResponse, locale: Locale): AuditResponse {
  const translated = possibleWarnings(audit, locale);
  const known = new Map(LOCALES.flatMap((language) =>
    possibleWarnings(audit, language).map((warning, index) => [warning, translated[index]] as const)));

  return {
    ...audit,
    sourceDiagnostics: diagnosticsIn(audit, locale),
    achievements: audit.achievements.map((achievement) => ({
      ...achievement,
      ...describeAchievement(achievement, locale),
    })),
    warnings: audit.warnings.map((warning) => known.get(warning) ?? warning),
  };
}
