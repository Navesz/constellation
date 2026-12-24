import type { AuditResponse } from "./achievements.ts";
import { isAuditResponse } from "./audit-contract.ts";
import { constellationExportFilename } from "./export-filename.ts";
import { normalizeGitHubLogin } from "./github-profile.ts";
import { APP_ROOT_PATHS, PAGES_SITE_URL, PUBLIC_SITE_URL, SCHEMA_URLS } from "./site.ts";

export const AUDIT_EXPORT_FORMAT = "constellation-audit";
export const AUDIT_EXPORT_VERSION = 2;
export const AUDIT_EXPORT_SCHEMA_PATH = "/api/export/schema/2";
export const LEGACY_AUDIT_EXPORT_SCHEMA_PATH = "/api/export/schema/1";
export const AUDIT_EXPORT_SCHEMA_URL = SCHEMA_URLS.export;
/** What files carried before the schema had a public address. They are still valid. */
export const FORMER_AUDIT_EXPORT_SCHEMA_URL = `${PUBLIC_SITE_URL}${AUDIT_EXPORT_SCHEMA_PATH}`;
const EXPORT_SCHEMA_URLS: readonly unknown[] = [AUDIT_EXPORT_SCHEMA_URL, FORMER_AUDIT_EXPORT_SCHEMA_URL];

export type AuditDataExport = {
  $schema: typeof AUDIT_EXPORT_SCHEMA_URL;
  format: typeof AUDIT_EXPORT_FORMAT;
  version: typeof AUDIT_EXPORT_VERSION;
  exportedAt: string;
  shareUrl: string;
  privacy: {
    publicDataOnly: true;
    includesLocalHistory: false;
  };
  primary: AuditResponse;
  comparison: AuditResponse | null;
};

export type AuditDataExportOptions = {
  audit: AuditResponse;
  comparison?: AuditResponse | null;
  shareUrl: string;
  exportedAt?: string;
};

export type ParsedAuditDataExport = {
  sourceVersion: 1 | typeof AUDIT_EXPORT_VERSION;
  data: AuditDataExport;
};

export const INVALID_AUDIT_EXPORT_MESSAGE = "This file is not a valid Constellation export.";

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): value is UnknownRecord {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function hasExactKeys(value: UnknownRecord, keys: readonly string[]) {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function validDate(value: unknown): value is string {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function webUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const protocol = new URL(value).protocol;
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

function sameLogin(first: string, second: string) {
  return first.toLowerCase() === second.toLowerCase();
}

function validAuditShareUrl(
  value: unknown,
  primaryLogin: string,
  comparisonLogin?: string | null,
): value is string {
  if (!webUrl(value)) return false;

  const url = new URL(value);
  const expectedKeys = comparisonLogin ? ["compare", "login"] : ["login"];
  const actualKeys = [...url.searchParams.keys()].sort();
  const login = url.searchParams.get("login");
  const comparison = url.searchParams.get("compare");

  return APP_ROOT_PATHS.includes(url.pathname)
    && url.username === ""
    && url.password === ""
    && url.hash === ""
    && actualKeys.length === expectedKeys.length
    && actualKeys.every((key, index) => key === expectedKeys[index])
    && url.searchParams.getAll("login").length === 1
    && url.searchParams.getAll("compare").length === (comparisonLogin ? 1 : 0)
    && login !== null
    && sameLogin(login, primaryLogin)
    && (comparisonLogin ? comparison !== null && sameLogin(comparison, comparisonLogin) : comparison === null);
}

export function buildAuditShareUrl(
  baseUrl: string,
  primaryLogin: string,
  comparisonLogin?: string | null,
) {
  const primary = normalizeGitHubLogin(primaryLogin);
  const comparison = comparisonLogin ? normalizeGitHubLogin(comparisonLogin) : null;
  if (!webUrl(baseUrl) || !primary || (comparisonLogin && !comparison)) {
    throw new Error("A valid shareable address could not be created.");
  }

  const url = new URL(baseUrl);
  if (!APP_ROOT_PATHS.includes(url.pathname)) url.pathname = "/";
  url.search = "";
  url.hash = "";
  url.username = "";
  url.password = "";
  url.searchParams.set("login", primary);
  if (comparison) url.searchParams.set("compare", comparison);
  return url.toString();
}

export function isOfficialAuditShareUrl(value: string) {
  try {
    const url = new URL(value);
    // github.io hosts other projects of the same account, so the path counts there.
    return url.origin === new URL(PUBLIC_SITE_URL).origin
      || `${url.origin}${url.pathname}` === `${PAGES_SITE_URL}/`;
  } catch {
    return false;
  }
}

function validPrivacy(value: unknown): value is AuditDataExport["privacy"] {
  return record(value) &&
    hasExactKeys(value, ["publicDataOnly", "includesLocalHistory"]) &&
    value.publicDataOnly === true &&
    value.includesLocalHistory === false;
}

export function parseAuditDataExport(value: unknown): ParsedAuditDataExport | null {
  if (!record(value)) return null;
  const version = value.version;
  const commonKeys = [
    "format",
    "version",
    "exportedAt",
    "shareUrl",
    "privacy",
    "primary",
    "comparison",
  ] as const;
  const isCurrent = version === AUDIT_EXPORT_VERSION;
  const isLegacy = version === 1;

  if (!isCurrent && !isLegacy) return null;
  if (!hasExactKeys(value, isCurrent ? ["$schema", ...commonKeys] : commonKeys)) return null;
  if (isCurrent && !EXPORT_SCHEMA_URLS.includes(value.$schema)) return null;
  if (
    value.format !== AUDIT_EXPORT_FORMAT ||
    !validDate(value.exportedAt) ||
    !validPrivacy(value.privacy) ||
    !isAuditResponse(value.primary) ||
    (value.comparison !== null && !isAuditResponse(value.comparison))
  ) {
    return null;
  }

  if (!validAuditShareUrl(
    value.shareUrl,
    value.primary.profile.login,
    value.comparison?.profile.login,
  )) return null;

  return {
    sourceVersion: version,
    data: {
      $schema: AUDIT_EXPORT_SCHEMA_URL,
      format: AUDIT_EXPORT_FORMAT,
      version: AUDIT_EXPORT_VERSION,
      exportedAt: value.exportedAt,
      shareUrl: value.shareUrl,
      privacy: value.privacy,
      primary: value.primary,
      comparison: value.comparison,
    },
  };
}

export function readAuditDataExport(contents: string) {
  let value: unknown;
  try {
    value = JSON.parse(contents.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error(INVALID_AUDIT_EXPORT_MESSAGE);
  }

  const parsed = parseAuditDataExport(value);
  if (!parsed) throw new Error(INVALID_AUDIT_EXPORT_MESSAGE);
  return parsed;
}

export function buildAuditDataExport({
  audit,
  comparison,
  shareUrl,
  exportedAt = new Date().toISOString(),
}: AuditDataExportOptions): AuditDataExport {
  const comparisonAudit = comparison ?? null;
  if (!validAuditShareUrl(shareUrl, audit.profile.login, comparisonAudit?.profile.login)) {
    throw new Error("The shareable address does not match the exported profiles.");
  }

  return {
    $schema: AUDIT_EXPORT_SCHEMA_URL,
    format: AUDIT_EXPORT_FORMAT,
    version: AUDIT_EXPORT_VERSION,
    exportedAt,
    shareUrl,
    privacy: {
      publicDataOnly: true,
      includesLocalHistory: false,
    },
    primary: audit,
    comparison: comparisonAudit,
  };
}

export function serializeAuditDataExport(options: AuditDataExportOptions) {
  return `${JSON.stringify(buildAuditDataExport(options), null, 2)}\n`;
}

export function auditDataFilename(login: string, comparisonLogin?: string | null) {
  return constellationExportFilename(login, comparisonLogin, "json");
}
