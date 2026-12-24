import assert from "node:assert/strict";
import test from "node:test";
import { wordsFor } from "../lib/i18n/words.ts";
import { skyFailureMessage } from "../lib/profile-reading.ts";
import { SKY_MAX_REPOSITORIES, readSkyData, skyRepositories } from "../lib/sky-data.ts";

function row(name, changes = {}) {
  return {
    name,
    description: null,
    stargazers_count: 0,
    language: "TypeScript",
    created_at: "2024-01-02T03:04:05Z",
    pushed_at: "2025-01-02T03:04:05Z",
    archived: false,
    fork: false,
    private: false,
    owner: { login: "Octocat" },
    ...changes,
  };
}

function github(pages, { last = pages.length, search = [], total = 0, status = 200, headers = {} } = {}) {
  const requested = [];
  const fetcher = async (input) => {
    const url = new URL(input);
    requested.push(`${url.origin}${url.pathname}${url.search}`);
    if (status !== 200) return new Response("no", { status, headers });
    const page = Number(url.searchParams.get("page"));
    if (url.pathname === "/search/repositories") {
      return Response.json({ total_count: total, items: search.slice((page - 1) * 100, page * 100) });
    }
    return Response.json(pages[page - 1] ?? [], {
      headers: last > 1
        ? { link: `<https://api.github.com/x?per_page=100&page=2>; rel="next", <https://api.github.com/x?per_page=100&page=${last}>; rel="last"` }
        : {},
    });
  };
  return { fetcher, requested };
}

const now = () => new Date("2026-01-01T00:00:00Z");

test("draws only what the public can see: no private repositories and no forks", () => {
  const names = skyRepositories([
    row("mine"),
    row("secret", { private: true }),
    row("unknown-visibility", { private: undefined }),
    row("someone-elses", { fork: true }),
  ]).map(({ name }) => name);
  assert.deepEqual(names, ["mine"]);
});

test("keeps repositories that were never pushed or whose history is older than them", () => {
  const [empty, imported, plain] = ["empty", "imported", "plain"].map((name) => name);
  const repositories = new Map(skyRepositories([
    row(empty, { pushed_at: null, language: null }),
    row(imported, { pushed_at: "2019-01-01T00:00:00Z" }),
    row(plain),
  ]).map((repository) => [repository.name, repository]));

  assert.equal(repositories.get(empty).pushedAt, "2024-01-02T03:04:05.000Z");
  assert.equal(repositories.get(empty).language, null);
  assert.equal(repositories.get(imported).pushedAt, repositories.get(imported).createdAt);
  assert.equal(repositories.get(plain).pushedAt, "2025-01-02T03:04:05.000Z");
});

test("orders by stars, then by the last push, then by name", () => {
  const names = skyRepositories([
    row("b"), row("a"),
    row("recent", { pushed_at: "2025-06-01T00:00:00Z" }),
    row("famous", { stargazers_count: 9 }),
  ]).map(({ name }) => name);
  assert.deepEqual(names, ["famous", "recent", "a", "b"]);
});

test("reads a small account with one request and uses its own spelling", async () => {
  const { fetcher, requested } = github([[row("one"), row("copy", { fork: true })]]);
  const sky = await readSkyData("OCTOCAT", { fetcher, now });

  assert.deepEqual(requested, [
    "https://api.github.com/users/OCTOCAT/repos?sort=pushed&per_page=100&page=1",
  ]);
  assert.equal(sky.login, "Octocat");
  assert.equal(sky.total, 1);
  assert.equal(sky.readAt, "2026-01-01T00:00:00.000Z");
});

test("reads every page of the listing up to three", async () => {
  const pages = [1, 2, 3].map((page) => Array.from({ length: 100 }, (_, index) => row(`r${page}-${index}`)));
  const { fetcher, requested } = github(pages);
  const sky = await readSkyData("octocat", { fetcher, now });

  assert.equal(requested.length, 3);
  assert.equal(sky.repositories.length, 300);
  assert.equal(sky.total, 300);
});

test("keeps the most starred repositories of a larger account and says how many there are", async () => {
  const search = Array.from({ length: 450 }, (_, index) => row(`r${index}`, { stargazers_count: 1000 - index }));
  const { fetcher, requested } = github([[row("recent")]], { last: 12, search, total: 1132 });
  const sky = await readSkyData("octocat", { fetcher, now });

  assert.equal(requested.length, 4);
  for (const [index, url] of requested.slice(1).entries()) {
    const query = new URL(url).searchParams;
    assert.equal(query.get("q"), "user:octocat fork:false");
    assert.equal(query.get("sort"), "stars");
    assert.equal(query.get("order"), "desc");
    assert.equal(query.get("page"), String(index + 1));
  }
  assert.equal(sky.repositories.length, SKY_MAX_REPOSITORIES);
  assert.equal(sky.repositories.at(-1).stars, 701);
  assert.equal(sky.total, 1132);
});

test("does not draw a search that GitHub left unfinished as if it were the whole account", async () => {
  const listing = github([[row("recent")]], { last: 12 });
  const unfinished = async (input) => (String(input).includes("/search/")
    ? Response.json({ total_count: 120, incomplete_results: true, items: [row("found")] })
    : listing.fetcher(input));
  const error = await readSkyData("octocat", { fetcher: unfinished }).catch((caught) => caught);
  assert.equal(error.reason, "upstream-error");
  assert.equal(
    skyFailureMessage(error)(wordsFor("en")),
    "The repositories could not be read: GitHub ran out of time and answered with a part of the search.",
  );
});

test("stops searching when an account with many forks has few repositories of its own", async () => {
  const { fetcher, requested } = github([[]], { last: 4, search: [row("only")], total: 1 });
  const sky = await readSkyData("octocat", { fetcher, now });
  assert.equal(requested.length, 2);
  assert.equal(sky.total, 1);
});

test("passes failures on instead of drawing an empty sky", async () => {
  const missing = github([], { status: 404 });
  await assert.rejects(readSkyData("nobody", { fetcher: missing.fetcher }), { reason: "not-found" });

  const limited = github([], { status: 403, headers: { "x-ratelimit-reset": "2208988800" } });
  await assert.rejects(readSkyData("octocat", { fetcher: limited.fetcher }), {
    reason: "rate-limit",
    retryAt: "2040-01-01T00:00:00.000Z",
  });

  await assert.rejects(
    readSkyData("octocat", { fetcher: async () => Response.json({ message: "?" }) }),
    { reason: "invalid-response" },
  );
});
