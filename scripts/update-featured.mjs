// Reads the example profiles and stores them in public/featured.
//
// GitHub shows badges only in the HTML of a profile, which a browser cannot read
// from another site, so this runs where there is no such limit: a terminal or CI.
// usage: node --experimental-strip-types scripts/update-featured.mjs [output folder]
// GITHUB_TOKEN is optional, goes to api.github.com only and is never written.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FEATURED_LOGINS } from "../lib/featured.ts";
import { GITHUB_API_HEADERS } from "../lib/github-audit.ts";
import { parseVisibleAchievements } from "../lib/github-profile.ts";
import { fetchGitHubWithTimeout, githubFailureFromResponse } from "../lib/github-request.ts";
import { readSkyData } from "../lib/sky-data.ts";

const folder = process.argv[2] ?? fileURLToPath(new URL("../public/featured", import.meta.url));
const agent = { "User-Agent": "constellation-profile-observatory" };
const token = process.env.GITHUB_TOKEN;
const headers = {
  ...GITHUB_API_HEADERS,
  ...agent,
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
};

async function readBadges(login) {
  const response = await fetchGitHubWithTimeout(`https://github.com/${login}`, { headers: agent });
  if (!response.ok) throw githubFailureFromResponse(response);
  return { readAt: new Date().toISOString(), achievements: parseVisibleAchievements(await response.text(), login) };
}

function previous(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** One repository per line keeps the stored files readable in a diff. */
function serialize({ sky, badges }) {
  const { repositories, ...about } = sky;
  const rows = repositories.map((repository) => `    ${JSON.stringify(repository)}`).join(",\n");
  return `{\n  "badges": ${JSON.stringify(badges)},\n  "sky": {\n    ${
    JSON.stringify(about).slice(1, -1)
  },\n    "repositories": [\n${rows}\n    ]\n  }\n}\n`;
}

mkdirSync(folder, { recursive: true });
let failures = 0;
for (const login of FEATURED_LOGINS) {
  const path = join(folder, `${login}.json`);
  const stored = previous(path);
  const attempt = async (label, read, fallback) => {
    try {
      return await read();
    } catch (error) {
      failures += 1;
      console.error(`${login}: ${label} not read (${error.message}); ${fallback ? "kept the stored one" : "none stored"}`);
      return fallback ?? null;
    }
  };
  const sky = await attempt("repositories", () => readSkyData(login, { headers }), stored?.sky);
  const badges = await attempt("badges", () => readBadges(login), stored?.badges);
  if (!sky) continue;
  writeFileSync(path, serialize({ sky, badges }));
  console.log(`${login}: ${sky.repositories.length} of ${sky.total} repositories, ${badges?.achievements.length ?? "no"} badges`);
}
// A failed reading keeps yesterday's file and its date, so the site still builds.
if (failures) console.error(`${failures} reading(s) failed`);
