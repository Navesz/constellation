import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { FEATURED_LOGINS } from "../lib/featured.ts";

const script = fileURLToPath(new URL("../scripts/update-featured.mjs", import.meta.url));

/** GitHub as the daily job would meet it; `page` writes the HTML of a profile. */
const github = (page) => `data:text/javascript,${encodeURIComponent(`
  const page = ${page};
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.origin === "https://github.com") return new Response(page(url.pathname.slice(1)));
    return Response.json([{ name: "one", description: null, language: "Ruby", stargazers_count: 7, archived: false, fork: false,
      private: false, created_at: "2024-01-01T00:00:00Z", pushed_at: "2026-01-01T00:00:00Z", owner: { login: url.pathname.split("/")[2] } }]);
  };
`)}`;

function run(page, folder = mkdtempSync(join(tmpdir(), "constellation-featured-"))) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", "--import", github(page), script, folder],
    { encoding: "utf8" },
  );
  assert.equal(status, 0, stderr);
  const badges = (login) => JSON.parse(readFileSync(join(folder, `${login}.json`), "utf8")).badges;
  return { folder, stdout, stderr, badges };
}

const withBadge = (login) => `<meta property="profile:username" content="${login}" />
  <a href="/${login}?achievement=yolo&amp;tab=achievements"><img alt="Achievement: YOLO"></a>`;
const withoutBadges = (login) => `<meta property="profile:username" content="${login}" />`;
const signIn = () => "<title>Sign in to GitHub</title>Please sign in to continue";

test("keeps the stored badges when GitHub answers with a page that is not the profile", () => {
  const { folder, badges } = run(withBadge);
  const [login] = FEATURED_LOGINS;
  const before = badges(login);
  assert.equal(before.achievements.length, 1);

  const second = run(signIn, folder);
  assert.deepEqual(second.badges(login), before);
  assert.match(second.stderr, new RegExp(`^${login}: badges not read \\(.+\\); kept the stored one$`, "m"));
  assert.match(second.stderr, new RegExp(`^${FEATURED_LOGINS.length} reading\\(s\\) failed$`, "m"));
});

test("stores no badges, and not zero, when there is no older reading to keep", () => {
  const { badges, stdout } = run(signIn);
  assert.equal(badges("antfu"), null);
  assert.match(stdout, /^antfu: 1 of 1 repositories, no badges$/m);
});

test("believes a profile that shows no badge", () => {
  const { folder } = run(withBadge);
  const { badges, stderr } = run(withoutBadges, folder);
  assert.deepEqual(badges("matz").achievements, []);
  assert.equal(stderr, "");
});

test("survives a damaged file", () => {
  const folder = mkdtempSync(join(tmpdir(), "constellation-featured-"));
  writeFileSync(join(folder, "antfu.json"), "{");
  assert.equal(run(withBadge, folder).badges("antfu").achievements.length, 1);
});
