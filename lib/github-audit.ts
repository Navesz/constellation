import {
  AUDIT_SCHEMA_VERSION,
  buildAchievementProgress,
  type AuditResponse,
} from "./achievements.ts";
import type { ParsedAchievement } from "./github-profile.ts";
import { LOCALES, type Locale } from "./i18n/locale.ts";
import { wordsFor, type Say, type Words } from "./i18n/words.ts";
import {
  GitHubRequestError,
  completeSearch,
  fetchGitHubWithTimeout,
  formatGitHubRetryAt,
  githubFailureDiagnostic,
  githubFailureFromResponse,
} from "./github-request.ts";

/** Accepted by api.github.com from a server and, through CORS, from a browser. */
export const GITHUB_API_HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2026-03-10",
};

type GitHubUser = {
  login: string;
  name: string | null;
  bio: string | null;
  avatar_url: string;
  html_url: string;
  followers: number;
  following: number;
  public_repos: number;
};

type GitHubRepository = {
  name: string;
  description: string | null;
  stargazers_count: number;
  forks_count: number;
  html_url: string;
};

type GitHubRepositorySearch = {
  items: GitHubRepository[];
};

export type AuditProfileOptions = {
  /** The language of the sentences inside the audit. */
  locale: Locale;
  /** Badges come from a page, not from the API, so each deployment brings its own reader. */
  readAchievements: (login: string) => Promise<ParsedAchievement[]>;
  /** Said next to the result when the sources were not all read at the same time. */
  notes?: Say[];
  headers?: Record<string, string>;
  fetcher?: typeof fetch;
  now?: () => Date;
};

/** One sentence per missing source, in the order the page reads them. */
export function sourceWarnings(
  sourceDiagnostics: AuditResponse["sourceDiagnostics"],
  { diagnostics, warnings }: Words,
) {
  return (["repositories", "mergedPullRequests", "achievements"] as const).flatMap((source) => {
    const diagnostic = sourceDiagnostics[source];
    if (!diagnostic) return [];
    if (diagnostic.message === diagnostics.badgesNeedAServer) return [warnings.badgesNeedAServer];
    const reason = warnings.because(warnings[source], diagnostic.message);
    const retryLabel = diagnostic.retryAt ? formatGitHubRetryAt(diagnostic.retryAt) : null;
    return retryLabel ? [warnings.retryAfter(reason, retryLabel)] : [reason];
  });
}

/** Reads one public profile. Only the profile itself is required; the other sources may fail alone. */
export async function auditProfile(
  login: string,
  {
    locale,
    readAchievements,
    notes = [],
    headers = GITHUB_API_HEADERS,
    fetcher = fetch,
    now = () => new Date(),
  }: AuditProfileOptions,
): Promise<AuditResponse> {
  async function githubJson<T>(url: string): Promise<T> {
    const response = await fetchGitHubWithTimeout(url, { headers }, undefined, fetcher);
    if (!response.ok) throw githubFailureFromResponse(response);

    try {
      return await response.json() as T;
    } catch (error) {
      throw new GitHubRequestError("invalid-response", response.status, { cause: error });
    }
  }

  const profile = await githubJson<GitHubUser>(`https://api.github.com/users/${encodeURIComponent(login)}`);
  const [repositorySearchResult, mergedSearchResult, achievementsResult] = await Promise.allSettled([
    // GitHub refuses to search an account without public repositories, as if it did not exist.
    profile.public_repos === 0
      ? { items: [] }
      : githubJson<GitHubRepositorySearch>(
          `https://api.github.com/search/repositories?q=${encodeURIComponent(`user:${login} fork:false`)}&sort=stars&order=desc&per_page=1`,
        ).then(completeSearch),
    githubJson<{ total_count: number }>(
      `https://api.github.com/search/issues?q=${encodeURIComponent(`is:pr author:${login} is:merged`)}`,
    ).then(completeSearch),
    readAchievements(profile.login),
  ]);

  const repositorySearch =
    repositorySearchResult.status === "fulfilled" ? repositorySearchResult.value : null;
  const mergedSearch = mergedSearchResult.status === "fulfilled" ? mergedSearchResult.value : null;
  const visibleAchievements = achievementsResult.status === "fulfilled" ? achievementsResult.value : null;
  const repositoryDiagnostic = repositorySearchResult.status === "rejected"
    ? githubFailureDiagnostic(repositorySearchResult.reason, locale)
    : null;
  const mergedPullRequestDiagnostic = mergedSearchResult.status === "rejected"
    ? githubFailureDiagnostic(mergedSearchResult.reason, locale)
    : null;
  const achievementDiagnostic = achievementsResult.status === "rejected"
    ? githubFailureDiagnostic(achievementsResult.reason, locale)
    : null;
  const sourceDiagnostics = {
    achievements: achievementDiagnostic,
    mergedPullRequests: mergedPullRequestDiagnostic,
    repositories: repositoryDiagnostic,
  };

  const topRepository = repositorySearch?.items[0] ?? null;
  const achievements = buildAchievementProgress(
    visibleAchievements ?? [],
    {
      mergedPullRequests: mergedSearch?.total_count,
      topRepositoryStars: repositorySearch === null ? undefined : topRepository?.stargazers_count ?? 0,
    },
    {
      achievementScanAvailable: visibleAchievements !== null,
      locale,
    },
  );

  return {
    schemaVersion: AUDIT_SCHEMA_VERSION,
    profile: {
      login: profile.login,
      name: profile.name,
      bio: profile.bio,
      avatarUrl: profile.avatar_url,
      htmlUrl: profile.html_url,
      followers: profile.followers,
      following: profile.following,
      publicRepos: profile.public_repos,
    },
    metrics: {
      mergedPullRequests: mergedSearch?.total_count ?? null,
      topRepository: topRepository
        ? {
            name: topRepository.name,
            description: topRepository.description,
            stars: topRepository.stargazers_count,
            forks: topRepository.forks_count,
            url: topRepository.html_url,
          }
        : null,
    },
    sources: {
      achievements: visibleAchievements === null ? "unavailable" : "available",
      mergedPullRequests: mergedSearch === null ? "unavailable" : "available",
      repositories: repositorySearch === null ? "unavailable" : "available",
    },
    sourceDiagnostics,
    visibleAchievementCount: visibleAchievements === null ? null : visibleAchievements.length,
    achievements,
    warnings: [
      ...sourceWarnings(sourceDiagnostics, wordsFor(locale)),
      ...notes.map((note) => note(wordsFor(locale))),
    ],
    generatedAt: now().toISOString(),
  };
}

/**
 * What a new reading lost of an older one, as a sentence, or null when it has everything.
 * Two readings are never mixed, because an audit has one date.
 */
export function lostSince(previous: AuditResponse | null | undefined, audit: AuditResponse): Say | null {
  const kept = previous?.profile.login.toLowerCase() === audit.profile.login.toLowerCase() ? previous.sources : null;
  const source = (["repositories", "mergedPullRequests", "achievements"] as const)
    .find((name) => kept?.[name] === "available" && audit.sources[name] === "unavailable");
  if (!source) return null;
  const only = { achievements: null, mergedPullRequests: null, repositories: null, [source]: audit.sourceDiagnostics[source] };
  return (words) => sourceWarnings(only, words)[0] ?? words.warnings[source];
}

export type AuditFailure = {
  status: 404 | 429 | 502 | 504;
  say: Say;
  retryAt?: string;
};

/** A note about dates is a warning too, but only a missing source makes a reading partial. */
export function isPartialAudit(audit: AuditResponse) {
  return Object.values(audit.sources).includes("unavailable");
}

/**
 * Whether the badges are missing because this site never asks for them, which is not a failure.
 * The versioned shape of an audit has no field for it; the sentence of its diagnostic says it.
 */
export function badgesOutOfReach({ sourceDiagnostics }: AuditResponse) {
  const message = sourceDiagnostics.achievements?.message;
  return LOCALES.some((locale) => wordsFor(locale).diagnostics.badgesNeedAServer === message);
}

/** Whether a source that was asked did not answer. */
export function missedAnAnswer(audit: AuditResponse) {
  const { achievements, ...others } = audit.sources;
  return Object.values(others).includes("unavailable")
    || (achievements === "unavailable" && !badgesOutOfReach(audit));
}

/** The same words for the same failure, whether the API answers or the page asks GitHub itself. */
export function auditFailure(error: unknown): AuditFailure {
  const reason = error instanceof GitHubRequestError ? error.reason : "network";
  if (reason === "not-found") return { status: 404, say: (words) => words.failures.notFound };
  if (reason === "rate-limit") {
    const retryAt = error instanceof GitHubRequestError ? error.retryAt : null;
    return { status: 429, say: limitedRequests(retryAt), ...(retryAt ? { retryAt } : {}) };
  }
  if (reason === "timeout") return { status: 504, say: (words) => words.failures.timeout };
  return { status: 502, say: (words) => words.failures.upstream };
}

export function limitedRequests(retryAt: string | null | undefined): Say {
  const retryLabel = retryAt ? formatGitHubRetryAt(retryAt) : null;
  return (words) => (retryLabel ? words.limitedUntil(retryLabel) : words.failures.limited);
}
