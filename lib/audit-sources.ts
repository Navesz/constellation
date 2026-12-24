import type { AuditResponse, AuditSourceAvailability } from "./achievements";
import { badgesOutOfReach } from "./github-audit.ts";
import { formatGitHubRetryAt } from "./github-request.ts";
import type { Locale } from "./i18n/locale.ts";
import { wordsFor } from "./i18n/words.ts";

export type AuditEvidenceSource = {
  id: "profile" | "achievements" | "mergedPullRequests" | "repositories";
  label: string;
  method: string;
  detail: string;
  status: AuditSourceAvailability;
  result: string;
  url: string;
  urlLabel: string;
};

function githubSearchUrl(path: "issues" | "repositories", parameters: Record<string, string>) {
  const url = new URL(`https://api.github.com/search/${path}`);
  for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, value);
  return url.toString();
}

/** The diagnostics keep the language of the audit; localizeAudit changes both together. */
export function buildAuditEvidenceSources(audit: AuditResponse, locale: Locale): AuditEvidenceSource[] {
  const words = wordsFor(locale).evidence;
  const { metrics, profile, sources } = audit;
  const { topRepository } = metrics;

  const counted = (value: number | null, say: (value: number) => string) =>
    value === null ? words.notReturned : say(value);

  function lost(source: "achievements" | "mergedPullRequests" | "repositories") {
    const diagnostic = audit.sourceDiagnostics?.[source];
    if (!diagnostic) return words.readingUnavailable;
    if (source === "achievements" && badgesOutOfReach(audit)) return words.leftOut(diagnostic.message);
    const time = diagnostic.retryAt ? formatGitHubRetryAt(diagnostic.retryAt) : null;
    return time ? words.lostUntil(diagnostic.message, time) : words.lost(diagnostic.message);
  }

  const about = ({ label, method, detail }: { label: string; method: string; detail: string }) =>
    ({ label, method, detail });

  return [
    {
      id: "profile",
      ...about(words.profile),
      status: "available",
      result: words.profile.result(profile.followers, profile.publicRepos),
      url: `https://api.github.com/users/${encodeURIComponent(profile.login)}`,
      urlLabel: words.openJson,
    },
    {
      id: "achievements",
      ...about(words.achievements),
      status: sources.achievements,
      result: sources.achievements === "available"
        ? counted(audit.visibleAchievementCount, words.achievements.result)
        : lost("achievements"),
      url: `${profile.htmlUrl}?tab=achievements`,
      urlLabel: words.openAchievements,
    },
    {
      id: "mergedPullRequests",
      ...about(words.mergedPullRequests),
      status: sources.mergedPullRequests,
      result: sources.mergedPullRequests === "available"
        ? counted(metrics.mergedPullRequests, words.mergedPullRequests.result)
        : lost("mergedPullRequests"),
      url: githubSearchUrl("issues", {
        q: `is:pr author:${profile.login} is:merged`,
      }),
      urlLabel: words.openJson,
    },
    {
      id: "repositories",
      ...about(words.repositories),
      status: sources.repositories,
      result: sources.repositories === "available"
        ? topRepository
          ? `${topRepository.name} · ${words.repositories.result(topRepository.stars)}`
          : words.repositories.none
        : lost("repositories"),
      url: githubSearchUrl("repositories", {
        q: `user:${profile.login} fork:false`,
        sort: "stars",
        order: "desc",
        per_page: "1",
      }),
      urlLabel: words.openJson,
    },
  ];
}
