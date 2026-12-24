import type { AuditResponse } from "./achievements.ts";
import { AuditReadingError, readAuditApiResponse } from "./audit-contract.ts";
import { buildAuditRequestUrl } from "./audit-request.ts";
import { DEPLOYMENT_KIND, type DeploymentKind } from "./deployment.ts";
import { featuredLogin, isFeaturedProfile, type FeaturedProfile } from "./featured.ts";
import { GITHUB_API_HEADERS, auditFailure, auditProfile, lostSince } from "./github-audit.ts";
import { GitHubRequestError, formatGitHubRetryAt, githubFailureDiagnostic } from "./github-request.ts";
import { DEFAULT_LOCALE } from "./i18n/locale.ts";
import type { Say } from "./i18n/words.ts";
import { sessionStore, readSessionCache, writeSessionCache } from "./session-cache.ts";
import { sitePath } from "./site.ts";
import { readSkyData, type SkyData } from "./sky-data.ts";

type ReadingOptions = {
  /** Set when the person asked for a new reading; stored ones are then ignored. */
  refresh?: string | null;
  fetcher?: typeof fetch;
  store?: Pick<Storage, "getItem" | "setItem"> | null;
};

const badgesNeedAServer: Say = (words) => words.diagnostics.badgesNeedAServer;

function badgesReadAt(iso: string): Say {
  const time = formatGitHubRetryAt(iso) ?? iso;
  return (words) => words.warnings.badgesReadAt(time);
}

/** The Pages workflow stores a reading a day; past this age the chart asks GitHub first. */
const FEATURED_FRESH_MS = 36 * 60 * 60_000;

/** The stored reading of an example profile, or null when there is none to use. */
export async function readFeaturedProfile(
  login: string,
  fetcher: typeof fetch = fetch,
): Promise<FeaturedProfile | null> {
  const name = featuredLogin(login);
  if (!name) return null;
  try {
    const response = await fetcher(sitePath(`/featured/${name}.json`));
    const profile: unknown = response.ok ? await response.json() : null;
    return isFeaturedProfile(profile) ? profile : null;
  } catch {
    return null;
  }
}

/** Repositories for the chart. The visitor's browser reads them, in every deployment. */
export async function readSky(
  login: string,
  { refresh = null, fetcher = fetch, store = sessionStore() }: ReadingOptions = {},
): Promise<SkyData> {
  const key = `sky:${login.toLowerCase()}`;
  const recent = refresh ? null : readSessionCache<SkyData>(store, key);
  if (recent) return recent;

  const stored = (await readFeaturedProfile(login, fetcher))?.sky ?? null;
  if (stored && !refresh && Date.now() - Date.parse(stored.readAt) < FEATURED_FRESH_MS) return stored;
  try {
    const sky = await readSkyData(login, { fetcher, headers: GITHUB_API_HEADERS });
    writeSessionCache(store, key, sky);
    return sky;
  } catch (error) {
    // An older chart, which prints its own date, is better than none.
    if (stored && !refresh) return stored;
    throw error;
  }
}

/** The latest chart this browser can show without asking GitHub, for when a new reading failed. */
export async function readPreviousSky(
  login: string,
  { fetcher = fetch, store = sessionStore() }: Pick<ReadingOptions, "fetcher" | "store"> = {},
): Promise<SkyData | null> {
  return readSessionCache<SkyData>(store, `sky:${login.toLowerCase()}`)
    ?? (await readFeaturedProfile(login, fetcher))?.sky
    ?? null;
}

export function skyFailureMessage(error: unknown): Say {
  const { reason, retryAt } = error instanceof GitHubRequestError ? error : { reason: "network", retryAt: null };
  if (reason === "not-found") return (words) => words.sky.noSuchUser;
  if (reason === "rate-limit") {
    const retryLabel = retryAt ? formatGitHubRetryAt(retryAt) : null;
    return (words) => (retryLabel ? words.sky.limitedUntil(retryLabel) : words.sky.limited);
  }
  return (words) => words.sky.unreadable(githubFailureDiagnostic(error, words.locale).message);
}

/**
 * The audit, from the API of this deployment or, on a static site, straight from GitHub.
 * Its sentences come in the default language; localizeAudit says them in the reader's.
 */
export async function readAudit(
  login: string,
  fallback: Say,
  {
    refresh = null,
    signal,
    fetcher = fetch,
    store = sessionStore(),
    kind = DEPLOYMENT_KIND,
    previous = null,
  }: ReadingOptions & {
    signal?: AbortSignal;
    kind?: DeploymentKind;
    /** The reading on the screen. A refresh that would lose a part of it fails instead. */
    previous?: AuditResponse | null;
  } = {},
): Promise<AuditResponse> {
  function accept(audit: AuditResponse) {
    const lost = refresh ? lostSince(previous, audit) : null;
    if (lost) throw new AuditReadingError(lost);
    return audit;
  }

  if (kind === "server") {
    const response = await fetcher(buildAuditRequestUrl(login, refresh), { signal }).catch((error) => {
      if (signal?.aborted) throw error;
      throw new AuditReadingError((words) => words.failures.network);
    });
    return accept(await readAuditApiResponse(response, fallback));
  }

  const key = `audit:${login.toLowerCase()}`;
  const stored = refresh ? null : readSessionCache<AuditResponse>(store, key);
  if (stored) return stored;

  const badges = (await readFeaturedProfile(login, fetcher))?.badges ?? null;
  let audit;
  try {
    audit = await auditProfile(login, {
      locale: DEFAULT_LOCALE,
      fetcher,
      readAchievements: async () => {
        if (badges) return badges.achievements;
        throw new GitHubRequestError("network", null, { detail: badgesNeedAServer });
      },
      notes: badges ? [badgesReadAt(badges.readAt)] : [],
    });
  } catch (error) {
    // Nothing stands between this browser and GitHub, so a lost connection is the reader's.
    const offline = error instanceof GitHubRequestError && error.reason === "network";
    throw new AuditReadingError(offline ? (words) => words.failures.network : auditFailure(error).say);
  }
  writeSessionCache(store, key, accept(audit));
  return audit;
}
