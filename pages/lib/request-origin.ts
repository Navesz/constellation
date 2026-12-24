import { PAGES_SITE_URL } from "@/lib/site";

/** Takes the place of lib/request-origin.ts: a static page has no request headers to read. */
export async function siteOriginForMetadata() {
  return PAGES_SITE_URL;
}
