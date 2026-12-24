/** Takes the place of lib/deployment.ts in the GitHub Pages build. */
export type DeploymentKind = "server" | "pages";

export const DEPLOYMENT_KIND: DeploymentKind = "pages";
export const BASE_PATH: string = "/constellation";
