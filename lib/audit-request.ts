import { DEFAULT_LOCALE, LANGUAGE_PARAMETER, LOCALE_PARAMETER, type Locale } from "./i18n/locale.ts";

export const AUDIT_REFRESH_WINDOW_MS = 15_000;
export const AUDIT_REFRESH_MAX_SKEW_MS = 5 * 60_000;

export type AuditRefreshRequest = {
  login: string;
  token: string;
};

export function createAuditRefreshToken(nowMs = Date.now()) {
  return Math.floor(nowMs / AUDIT_REFRESH_WINDOW_MS).toString(36);
}

export function isValidAuditRefreshToken(
  token: string | null | undefined,
  nowMs = Date.now(),
) {
  if (!token || !/^[0-9a-z]+$/.test(token)) return false;

  const tokenBucket = Number.parseInt(token, 36);
  if (!Number.isSafeInteger(tokenBucket) || tokenBucket < 0) return false;

  const currentBucket = Math.floor(nowMs / AUDIT_REFRESH_WINDOW_MS);
  const allowedSkewBuckets = Math.ceil(AUDIT_REFRESH_MAX_SKEW_MS / AUDIT_REFRESH_WINDOW_MS);
  return Math.abs(tokenBucket - currentBucket) <= allowedSkewBuckets;
}

const AUDIT_LANGUAGES: readonly string[] = Object.values(LOCALE_PARAMETER);

/** Each parameter once, and each with few possible values, because a query is also a cache key. */
export function hasSupportedAuditQueryParameters(searchParams: URLSearchParams) {
  const supportedNames = ["login", "refresh", LANGUAGE_PARAMETER];
  const language = searchParams.get(LANGUAGE_PARAMETER);
  return [...searchParams.keys()].every((name) => supportedNames.includes(name))
    && supportedNames.every((name) => searchParams.getAll(name).length <= 1)
    && (language === null || AUDIT_LANGUAGES.includes(language));
}

export function buildAuditRequestUrl(
  login: string,
  refreshToken?: string | null,
  locale: Locale = DEFAULT_LOCALE,
) {
  const searchParams = new URLSearchParams({ login });
  if (refreshToken) searchParams.set("refresh", refreshToken);
  if (locale !== DEFAULT_LOCALE) searchParams.set(LANGUAGE_PARAMETER, LOCALE_PARAMETER[locale]);
  return `/api/audit?${searchParams.toString()}`;
}

/** The request itself, when it is about this login. */
export function auditRefreshForLogin(
  request: AuditRefreshRequest | null,
  login: string | null | undefined,
) {
  return request && login && request.login.toLowerCase() === login.toLowerCase() ? request : null;
}

export function canPreserveAuditAfterRefresh(
  audit: { profile: { login: string } } | null,
  requestedLogin: string,
  refreshToken?: string | null,
) {
  return Boolean(
    refreshToken
    && audit
    && audit.profile.login.toLowerCase() === requestedLogin.toLowerCase(),
  );
}
