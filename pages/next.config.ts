import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

/** Replaces the root next.config.ts in the staged copy that scripts/build-pages.mjs builds. */
const nextConfig: NextConfig = {
  output: "export",
  basePath: "/constellation",
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: { root: fileURLToPath(new URL("..", import.meta.url)) },
};

export default nextConfig;
