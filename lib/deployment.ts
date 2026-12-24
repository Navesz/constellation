/**
 * Where this copy of the app runs.
 *
 * "server": the app has its own /api routes and lives at the root of its host.
 * "pages": static files under a sub-path, so the visitor's browser asks GitHub.
 *
 * scripts/build-pages.mjs swaps this file for pages/lib/deployment.ts.
 */
export type DeploymentKind = "server" | "pages";

export const DEPLOYMENT_KIND: DeploymentKind = "server";
export const BASE_PATH: string = "";
