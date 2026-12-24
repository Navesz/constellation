import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseXml } from "./sky-fixtures.mjs";

const script = fileURLToPath(new URL("../scripts/sky.mjs", import.meta.url));

/** GitHub as the command would meet it, answered from memory. */
const github = `data:text/javascript,${encodeURIComponent(`
  const row = { description: null, language: "Ruby", stargazers_count: 7, archived: false, fork: false, private: false,
    created_at: "2024-01-01T00:00:00Z", pushed_at: "2026-01-01T00:00:00Z", owner: { login: "Octocat" } };
  globalThis.fetch = async (url) => {
    if (String(url).includes("/missing/")) return new Response("{}", { status: 404 });
    if (String(url).includes("/busy/")) return new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1798761600" } });
    return Response.json([{ ...row, name: "one" }, { ...row, name: "two" }]);
  };
`)}`;

function sky(...words) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", "--import", github, script, ...words],
    { encoding: "utf8" },
  );
  return { status, stdout, stderr };
}
const folder = () => mkdtempSync(join(tmpdir(), "constellation-sky-"));

test("draws the sheet that was asked for", () => {
  const out = join(folder(), "new", "sky.svg");
  const { status, stderr } = sky("octocat", out, "--phone", "--paper", "--lang", "pt-BR", "--still");
  assert.equal(status, 0, stderr);
  assert.match(stderr, /@Octocat: 2 of 2 repositories/);
  const svg = parseXml(readFileSync(out, "utf8").trimEnd());
  assert.equal(svg.attrs.width, "648");
  assert.equal(svg.children[0].text, "O céu de @Octocat");
});

test("writes the sheets of a README beside it and prints the lines to paste", () => {
  const home = folder();
  const readme = join(home, "README.md");
  writeFileSync(readme, "# Hello\n");
  const { status, stdout, stderr } = sky("octocat", "--readme", readme);
  assert.equal(status, 0, stderr);
  assert.deepEqual(readdirSync(join(home, "sky")).sort(), [
    "sky-octocat-phone-paper.svg", "sky-octocat-phone.svg", "sky-octocat-wide-paper.svg", "sky-octocat-wide.svg",
  ]);
  const addresses = [...stdout.matchAll(/(?:srcset|src)="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(addresses.length, 4);
  for (const address of addresses) assert.ok(existsSync(join(home, address)), address);
  assert.equal(readFileSync(readme, "utf8"), "# Hello\n");
});

test("explains a failure in a sentence and leaves no file behind", () => {
  const out = join(folder(), "sky.svg");
  const missing = sky("missing", out);
  assert.deepEqual(missing, { status: 1, stdout: "", stderr: "@missing: This user does not exist on GitHub.\n" });
  assert.match(sky("missing", out, "--lang", "pt-BR").stderr, /^@missing: Esse usuário não existe/);
  assert.match(sky("busy", out).stderr, /^@busy: GitHub limited anonymous requests from this network until 2027-01-01/);
  assert.equal(existsSync(out), false);
});

test("shows the usage when the request does not make sense", () => {
  for (const words of [[], ["octocat"], ["not a login", "a.svg"], ["octocat", "a.svg", "--nope"],
    ["octocat", "a.svg", "--wide", "--phone"], ["octocat", "a.svg", "--readme", "README.md"], ["octocat", "--readme", "README.md", "--paper"]]) {
    const { status, stderr } = sky(...words);
    assert.equal(status, 2, words.join(" "));
    assert.match(stderr, /^usage: npm run sky -- <login> <out\.svg>/);
  }
});
