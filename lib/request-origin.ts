import { headers } from "next/headers";
import { resolveSiteOrigin } from "./site";

/** Base for social metadata. pages/lib/request-origin.ts replaces it where no request exists. */
export async function siteOriginForMetadata() {
  return resolveSiteOrigin(await headers());
}
