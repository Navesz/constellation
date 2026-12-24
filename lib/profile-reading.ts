import type { AuditResponse } from "./achievements.ts";
import { readAuditApiResponse } from "./audit-contract.ts";
import { buildAuditRequestUrl } from "./audit-request.ts";
import { DEPLOYMENT_KIND, type DeploymentKind } from "./deployment.ts";
import { featuredLogin, isFeaturedProfile, type FeaturedProfile } from "./featured.ts";
import { GITHUB_API_HEADERS, auditFailure, auditProfile } from "./github-audit.ts";
import { GitHubRequestError, formatGitHubRetryAt, githubFailureDiagnostic } from "./github-request.ts";
import { sessionStore, readSessionCache, writeSessionCache } from "./session-cache.ts";
import { sitePath } from "./site.ts";
import { readSkyData, type SkyData } from "./sky-data.ts";

type ReadingOptions = {
  /** Set when the person asked for a new reading; stored ones are then ignored. */
  refresh?: string | null;
  fetcher?: typeof fetch;
  store?: Pick<Storage, "getItem" | "setItem"> | null;
};

export const BADGES_NEED_A_SERVER =
  "o GitHub só mostra os selos na página do perfil, que um site estático não consegue ler; aqui só os perfis de exemplo têm essa leitura gravada";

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

export function skyFailureMessage(error: unknown) {
  const diagnostic = githubFailureDiagnostic(error);
  if (diagnostic.reason === "not-found") return "Esse usuário não existe no GitHub.";
  if (diagnostic.reason === "rate-limit") {
    const retryLabel = "retryAt" in diagnostic ? formatGitHubRetryAt(diagnostic.retryAt) : null;
    return retryLabel
      ? `O GitHub limitou as consultas anônimas desta rede até ${retryLabel}.`
      : "O GitHub limitou as consultas anônimas desta rede por alguns minutos.";
  }
  return `Não foi possível ler os repositórios: ${diagnostic.message}.`;
}

/** The audit, from the API of this deployment or, on a static site, straight from GitHub. */
export async function readAudit(
  login: string,
  failureMessage: string,
  {
    refresh = null,
    signal,
    fetcher = fetch,
    store = sessionStore(),
    kind = DEPLOYMENT_KIND,
  }: ReadingOptions & { signal?: AbortSignal; kind?: DeploymentKind } = {},
): Promise<AuditResponse> {
  if (kind === "server") {
    return readAuditApiResponse(
      await fetcher(buildAuditRequestUrl(login, refresh), { signal }),
      failureMessage,
    );
  }

  const key = `audit:${login.toLowerCase()}`;
  const stored = refresh ? null : readSessionCache<AuditResponse>(store, key);
  if (stored) return stored;

  const badges = (await readFeaturedProfile(login, fetcher))?.badges ?? null;
  try {
    const audit = await auditProfile(login, {
      fetcher,
      readAchievements: async () => {
        if (badges) return badges.achievements;
        throw new GitHubRequestError("network", null, { detail: BADGES_NEED_A_SERVER });
      },
      notes: badges
        ? [`Selos lidos em ${formatGitHubRetryAt(badges.readAt)}. Os outros números são desta leitura.`]
        : [],
    });
    writeSessionCache(store, key, audit);
    return audit;
  } catch (error) {
    throw new Error(auditFailure(error).error);
  }
}
