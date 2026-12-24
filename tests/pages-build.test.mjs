import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { stagePlan, staticFiles } from "../scripts/build-pages.mjs";
import { findPrivateText, rootAddresses } from "../scripts/check-pages.mjs";
import { FEATURED_LOGINS, isFeaturedProfile } from "../lib/featured.ts";
import { PAGES_SITE_URL } from "../lib/site.ts";
import { parseXml } from "./sky-fixtures.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n");

test("stages the app without its API and with the static replacements", () => {
  const plan = stagePlan();
  assert.ok(plan.has("app/page.tsx"));
  assert.equal([...plan.keys()].some((path) => path.startsWith("app/api/")), false);

  const replaced = [...plan].filter(([, source]) => /[\\/]pages[\\/]/.test(source)).map(([path]) => path).sort();
  assert.deepEqual(replaced, ["lib/deployment.ts", "lib/request-origin.ts", "next.config.ts"]);
  // A replacement without a counterpart would mean that the original moved.
  for (const path of replaced) assert.ok(existsSync(new URL(path, root)), `${path} must exist in the app`);
});

test("keeps both copies of the replaced files in step", () => {
  for (const path of ["lib/deployment.ts", "lib/request-origin.ts"]) {
    const names = (source) => [...source.matchAll(/^export (?:async )?(?:const|function|type) (\w+)/gm)]
      .map((match) => match[1]).sort();
    assert.deepEqual(names(read(`pages/${path}`)), names(read(path)));
  }
  const base = read("pages/lib/deployment.ts").match(/BASE_PATH: string = "([^"]+)"/)[1];
  assert.equal(base, new URL(PAGES_SITE_URL).pathname);
  assert.match(read("pages/next.config.ts"), new RegExp(`basePath: "${base}"`));
  assert.match(read("pages/next.config.ts"), /output: "export"/);
});

test("reads request headers in one replaceable place only", () => {
  const readers = readdirSync(new URL("../", import.meta.url), { recursive: true })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => /^(?:app|lib)\/.*\.tsx?$/.test(path) && !path.startsWith("app/api/"))
    .filter((path) => read(path).includes("next/headers"));
  assert.deepEqual(readers, ["lib/request-origin.ts"]);
});

test("publishes the contracts and one chart per example, sheet and format", () => {
  const files = staticFiles();
  assert.equal(JSON.parse(files.get("contracts/openapi.json")).openapi, "3.1.1");
  assert.equal(JSON.parse(files.get("contracts/audit-schema-2.json")).properties.schemaVersion.const, 2);
  assert.equal(JSON.parse(files.get("contracts/export-schema-2.json")).properties.version.const, 2);

  // Every schema is at the address that names it, and so is every schema that another one uses.
  const schemas = [...files].filter(([path]) => path.startsWith("contracts/")).map(([path, text]) => [path, JSON.parse(text)]);
  const references = (value) => (value && typeof value === "object"
    ? Object.entries(value).flatMap(([key, inner]) => (key === "$ref" ? [inner] : references(inner)))
    : []);
  const published = new Set([...files.keys()].map((path) => `${PAGES_SITE_URL}/${path}`));
  for (const [path, schema] of schemas) {
    if (schema.$id) assert.equal(schema.$id, `${PAGES_SITE_URL}/${path}`);
    for (const address of references(schema).filter((address) => !address.startsWith("#"))) {
      assert.ok(published.has(address), `${path} uses ${address}`);
    }
  }
  assert.equal(schemas.filter(([, { $id }]) => $id).length, 3);
  assert.equal(JSON.parse(read("package.json")).homepage, `${PAGES_SITE_URL}/`);

  for (const login of FEATURED_LOGINS) {
    for (const suffix of ["", "-paper", "-wide", "-wide-paper"]) {
      const svg = files.get(`sky/sky-${login.toLowerCase()}${suffix}.svg`);
      assert.equal(parseXml(svg.trimEnd()).tag, "svg");
    }
  }
  for (const [path, contents] of files) assert.deepEqual(findPrivateText(contents), [], path);
});

test("stores only public facts about the example profiles", () => {
  const allowed = ["name", "description", "stars", "language", "createdAt", "pushedAt", "archived"].sort();
  for (const login of FEATURED_LOGINS) {
    const profile = JSON.parse(read(`public/featured/${login}.json`));
    assert.ok(isFeaturedProfile(profile), login);
    assert.deepEqual(Object.keys(profile).sort(), ["badges", "sky"]);
    assert.deepEqual(Object.keys(profile.sky).sort(), ["login", "readAt", "repositories", "total"]);
    assert.equal(profile.sky.login, login);
    assert.ok(profile.sky.total >= profile.sky.repositories.length);
    for (const repository of profile.sky.repositories) {
      assert.deepEqual(Object.keys(repository).sort(), allowed);
    }
  }
});

test("recognizes what must never reach the site", () => {
  assert.deepEqual(findPrivateText("url(C:/Users/someone/repo/font.woff2)"), ["a Windows user folder"]);
  assert.deepEqual(findPrivateText("C:\\\\Users\\\\someone"), ["a Windows user folder"]);
  assert.deepEqual(findPrivateText("/home/runner/work/x"), ["a home folder"]);
  assert.deepEqual(findPrivateText(`ghs_${"a".repeat(36)}`), ["a GitHub token"]);
  assert.deepEqual(findPrivateText("https://github.com/users/x and /constellation/docs/"), []);
  assert.deepEqual(rootAddresses('<a href="/docs?a=1&amp;b=2"></a><img src="https://x/y"><a href="#top">'), ["/docs?a=1&b=2"]);
});
