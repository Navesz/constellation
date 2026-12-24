// Draws the sky of one GitHub account as an SVG file.
// usage: node --experimental-strip-types scripts/sky.mjs <login> <out.svg> [--wide] [--paper] [--lang en|pt-BR] [--still]
// GITHUB_TOKEN is optional and raises the hourly quota. Only public repositories are drawn.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { GITHUB_API_HEADERS } from "../lib/github-audit.ts";
import { normalizeGitHubLogin } from "../lib/github-profile.ts";
import { githubFailureDiagnostic } from "../lib/github-request.ts";
import { readSkyData } from "../lib/sky-data.ts";
import { SKY_FORMATS } from "../lib/sky-export.ts";
import { renderSky } from "../lib/sky.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    wide: { type: "boolean", default: false },
    paper: { type: "boolean", default: false },
    still: { type: "boolean", default: false },
    lang: { type: "string", default: "en" },
  },
});
const [requested, output] = positionals;
const login = normalizeGitHubLogin(requested);
if (!login || !output || !["en", "pt-BR"].includes(values.lang)) {
  console.error("usage: node --experimental-strip-types scripts/sky.mjs <login> <out.svg> [--wide] [--paper] [--lang en|pt-BR] [--still]");
  process.exit(2);
}

const token = process.env.GITHUB_TOKEN;
try {
  const data = await readSkyData(login, {
    headers: {
      ...GITHUB_API_HEADERS,
      "User-Agent": "constellation-profile-observatory",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const svg = renderSky(data, {
    ...SKY_FORMATS[values.wide ? "wide" : "poster"],
    theme: values.paper ? "paper" : "night",
    locale: values.lang,
    motion: !values.still,
  });
  mkdirSync(dirname(resolve(output)), { recursive: true });
  writeFileSync(output, svg);
  console.log(`${output}: ${data.repositories.length} of ${data.total} repositories, ${Math.ceil(Buffer.byteLength(svg) / 1000)} KB`);
} catch (error) {
  const { reason, retryAt } = githubFailureDiagnostic(error);
  console.error(`could not read ${login}: ${reason}${retryAt ? `, try again after ${retryAt}` : ""}`);
  process.exit(1);
}
