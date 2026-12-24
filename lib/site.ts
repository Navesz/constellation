import { BASE_PATH } from "./deployment.ts";

/** The deployment with the API. It is private: a visitor meets a request to sign in. */
export const PUBLIC_SITE_URL =
  "https://constellation-profile.leonardonavesworking.chatgpt.site";

/** The static copy that anyone can open. */
export const PAGES_SITE_URL = "https://navesz.github.io/constellation";

/** Paths where the app itself can live; anything else in a shared link is refused. */
export const APP_ROOT_PATHS: readonly string[] = ["/", `${new URL(PAGES_SITE_URL).pathname}/`];

/** Where scripts/build-pages.mjs writes the contracts that the API would serve. */
export const STATIC_CONTRACT_PATHS = {
  openApi: "/contracts/openapi.json",
  auditSchema: "/contracts/audit-schema-2.json",
  exportSchema: "/contracts/export-schema-2.json",
  legacyExportSchema: "/contracts/export-schema-1.json",
} as const;

/** The name of each JSON Schema, which is also where anyone can read it. */
export const SCHEMA_URLS = {
  audit: `${PAGES_SITE_URL}${STATIC_CONTRACT_PATHS.auditSchema}`,
  export: `${PAGES_SITE_URL}${STATIC_CONTRACT_PATHS.exportSchema}`,
  legacyExport: `${PAGES_SITE_URL}${STATIC_CONTRACT_PATHS.legacyExportSchema}`,
} as const;

/** An address inside the app, wherever its root is. */
export function sitePath(path: string) {
  return `${BASE_PATH}${path}`;
}

const PUBLIC_SITE_ORIGIN = new URL(PUBLIC_SITE_URL).origin;
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

type HeaderReader = Pick<Headers, "get">;

function firstForwardedValue(value: string | null) {
  return value?.split(",", 1)[0]?.trim() || null;
}

export function resolveSiteOrigin(incomingHeaders: HeaderReader) {
  const host = firstForwardedValue(
    incomingHeaders.get("x-forwarded-host") ?? incomingHeaders.get("host"),
  );
  if (!host) return PUBLIC_SITE_ORIGIN;

  const forwardedProtocol = firstForwardedValue(incomingHeaders.get("x-forwarded-proto"));
  const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
  const protocol = forwardedProtocol === "http" || forwardedProtocol === "https"
    ? forwardedProtocol
    : localHost ? "http" : "https";

  try {
    const candidate = new URL(`${protocol}://${host}`);
    if (candidate.origin === PUBLIC_SITE_ORIGIN) return PUBLIC_SITE_ORIGIN;
    if (LOCAL_HOSTNAMES.has(candidate.hostname)) return candidate.origin;
  } catch {
    // Fall through to the canonical production origin.
  }

  return PUBLIC_SITE_ORIGIN;
}
