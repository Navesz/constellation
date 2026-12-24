import {
  AUDIT_SCHEMA_VERSION,
  buildAchievementProgress,
  type AuditResponse,
} from "./achievements.ts";
import type { ParsedAchievement } from "./github-profile.ts";
import {
  GitHubRequestError,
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
  /** Badges come from a page, not from the API, so each deployment brings its own reader. */
  readAchievements: (login: string) => Promise<ParsedAchievement[]>;
  /** Said next to the result when the sources were not all read at the same time. */
  notes?: string[];
  headers?: Record<string, string>;
  fetcher?: typeof fetch;
  now?: () => Date;
};

function warningWithDiagnostic(message: string, diagnostic: ReturnType<typeof githubFailureDiagnostic>) {
  const retryLabel = "retryAt" in diagnostic ? formatGitHubRetryAt(diagnostic.retryAt) : null;
  return `${message} Motivo: ${diagnostic.message}.${retryLabel ? ` Tente novamente após ${retryLabel}.` : ""}`;
}

/** Reads one public profile. Only the profile itself is required; the other sources may fail alone. */
export async function auditProfile(
  login: string,
  {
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
    githubJson<GitHubRepositorySearch>(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(`user:${login} fork:false`)}&sort=stars&order=desc&per_page=1`,
    ),
    githubJson<{ total_count: number }>(
      `https://api.github.com/search/issues?q=${encodeURIComponent(`is:pr author:${login} is:merged`)}`,
    ),
    readAchievements(profile.login),
  ]);

  const repositorySearch =
    repositorySearchResult.status === "fulfilled" ? repositorySearchResult.value : null;
  const mergedSearch = mergedSearchResult.status === "fulfilled" ? mergedSearchResult.value : null;
  const visibleAchievements = achievementsResult.status === "fulfilled" ? achievementsResult.value : null;
  const repositoryDiagnostic = repositorySearchResult.status === "rejected"
    ? githubFailureDiagnostic(repositorySearchResult.reason)
    : null;
  const mergedPullRequestDiagnostic = mergedSearchResult.status === "rejected"
    ? githubFailureDiagnostic(mergedSearchResult.reason)
    : null;
  const achievementDiagnostic = achievementsResult.status === "rejected"
    ? githubFailureDiagnostic(achievementsResult.reason)
    : null;
  const warnings: string[] = [];

  if (repositoryDiagnostic) {
    warnings.push(warningWithDiagnostic(
      "Os repositórios não responderam; estrelas e projeto principal ficaram indisponíveis.",
      repositoryDiagnostic,
    ));
  }
  if (mergedPullRequestDiagnostic) {
    warnings.push(warningWithDiagnostic(
      "A busca de pull requests não respondeu; esse contador ficou indisponível.",
      mergedPullRequestDiagnostic,
    ));
  }
  if (achievementDiagnostic) {
    warnings.push(warningWithDiagnostic(
      "Os selos públicos não responderam; o estado das conquistas pode estar incompleto.",
      achievementDiagnostic,
    ));
  }
  warnings.push(...notes);

  const topRepository = repositorySearch?.items[0] ?? null;
  const achievements = buildAchievementProgress(
    visibleAchievements ?? [],
    {
      mergedPullRequests: mergedSearch?.total_count,
      topRepositoryStars: repositorySearch === null ? undefined : topRepository?.stargazers_count ?? 0,
    },
    {
      achievementScanAvailable: visibleAchievements !== null,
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
    sourceDiagnostics: {
      achievements: achievementDiagnostic,
      mergedPullRequests: mergedPullRequestDiagnostic,
      repositories: repositoryDiagnostic,
    },
    visibleAchievementCount: visibleAchievements === null ? null : visibleAchievements.length,
    achievements,
    warnings,
    generatedAt: now().toISOString(),
  };
}

export type AuditFailure = {
  status: 404 | 429 | 502 | 504;
  error: string;
  retryAt?: string;
};

/** A note about dates is a warning too, but only a missing source makes a reading partial. */
export function isPartialAudit(audit: AuditResponse) {
  return Object.values(audit.sources).includes("unavailable");
}

/** The same words for the same failure, whether the API answers or the page asks GitHub itself. */
export function auditFailure(error: unknown): AuditFailure {
  const diagnostic = githubFailureDiagnostic(error);
  if (diagnostic.reason === "not-found") {
    return { status: 404, error: "Perfil não encontrado no GitHub." };
  }
  if (diagnostic.reason === "rate-limit") {
    const retryLabel = "retryAt" in diagnostic ? formatGitHubRetryAt(diagnostic.retryAt) : null;
    return {
      status: 429,
      error: retryLabel
        ? `O GitHub limitou novas consultas. Tente novamente após ${retryLabel}.`
        : "O GitHub limitou novas consultas por alguns minutos. Tente novamente em breve.",
      ...("retryAt" in diagnostic ? { retryAt: diagnostic.retryAt } : {}),
    };
  }
  if (diagnostic.reason === "timeout") {
    return { status: 504, error: "O GitHub demorou demais para responder. Tente novamente em instantes." };
  }
  return { status: 502, error: "O GitHub não respondeu como esperado. Tente novamente." };
}
