import { AUDIT_SCHEMA_VERSION } from "@/lib/achievements";
import { GITHUB_API_HEADERS, auditFailure, auditProfile } from "@/lib/github-audit";
import { normalizeGitHubLogin, readVisibleAchievements } from "@/lib/github-profile";
import { LANGUAGE_PARAMETER, chooseLocale } from "@/lib/i18n/locale";
import { wordsFor } from "@/lib/i18n/words";
import { PUBLIC_API_LINK_HEADER } from "@/lib/openapi";
import {
  hasSupportedAuditQueryParameters,
  isValidAuditRefreshToken,
} from "@/lib/audit-request";
import {
  GitHubRequestError,
  fetchGitHubWithTimeout,
  githubFailureFromResponse,
  githubRetryAfterHeader,
} from "@/lib/github-request";
import { publicApiHeaders, publicApiOptionsResponse } from "@/lib/public-api";

const USER_AGENT = "constellation-profile-observatory";
const AUDIT_API_ALLOWED_METHODS = "GET, OPTIONS";

async function readProfileBadges(login: string) {
  const response = await fetchGitHubWithTimeout(`https://github.com/${encodeURIComponent(login)}`, {
    headers: { "User-Agent": USER_AGENT },
  });

  if (!response.ok) throw githubFailureFromResponse(response);
  const html = await response.text().catch((error) => {
    throw new GitHubRequestError("invalid-response", response.status, { cause: error });
  });
  return readVisibleAchievements(html, login);
}

function auditError(
  body: { error: string; retryAt?: string },
  status: number,
  headers?: HeadersInit,
) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Link", PUBLIC_API_LINK_HEADER);
  return Response.json(body, {
    status,
    headers: publicApiHeaders(responseHeaders, AUDIT_API_ALLOWED_METHODS),
  });
}

export function OPTIONS() {
  return publicApiOptionsResponse(AUDIT_API_ALLOWED_METHODS);
}

export function HEAD() {
  return new Response(null, {
    status: 405,
    headers: publicApiHeaders({
      Allow: AUDIT_API_ALLOWED_METHODS,
      "Cache-Control": "no-store",
      Link: PUBLIC_API_LINK_HEADER,
    }, AUDIT_API_ALLOWED_METHODS),
  });
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const locale = chooseLocale([searchParams.get(LANGUAGE_PARAMETER)]);
  const words = wordsFor(locale);
  if (!hasSupportedAuditQueryParameters(searchParams)) {
    return auditError({ error: words.failures.invalidQuery }, 400);
  }

  const refreshToken = searchParams.get("refresh");
  if (refreshToken !== null && !isValidAuditRefreshToken(refreshToken)) {
    return auditError(
      { error: words.failures.expiredRefresh },
      400,
    );
  }

  const login = normalizeGitHubLogin(searchParams.get("login"));

  if (!login) {
    return auditError({ error: words.failures.invalidLogin }, 400);
  }

  try {
    const audit = await auditProfile(login, {
      locale,
      readAchievements: readProfileBadges,
      headers: { ...GITHUB_API_HEADERS, "User-Agent": USER_AGENT },
    });

    return Response.json(
      audit,
      {
        headers: publicApiHeaders({
          "X-Constellation-Schema-Version": String(AUDIT_SCHEMA_VERSION),
          Link: PUBLIC_API_LINK_HEADER,
          "Cache-Control": audit.warnings.length
            ? "public, s-maxage=30, stale-while-revalidate=60"
            : "public, s-maxage=300, stale-while-revalidate=600",
        }, AUDIT_API_ALLOWED_METHODS),
      },
    );
  } catch (error) {
    const { status, say, retryAt } = auditFailure(error);
    const retryAfter = retryAt ? githubRetryAfterHeader(retryAt) : null;
    const body = { error: say(words), ...(retryAt ? { retryAt } : {}) };
    return auditError(body, status, retryAfter ? { "Retry-After": retryAfter } : undefined);
  }
}
