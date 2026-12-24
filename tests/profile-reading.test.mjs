import assert from "node:assert/strict";
import test from "node:test";
import { isAuditResponse } from "../lib/audit-contract.ts";
import { buildAuditMarkdown } from "../lib/audit-report.ts";
import { isPartialAudit } from "../lib/github-audit.ts";
import {
  BADGES_NEED_A_SERVER,
  readAudit,
  readFeaturedProfile,
  readSky,
  skyFailureMessage,
} from "../lib/profile-reading.ts";
import { SESSION_CACHE_MS, readSessionCache, writeSessionCache } from "../lib/session-cache.ts";

const user = (login) => ({
  login,
  name: null,
  bio: null,
  avatar_url: "https://avatars.githubusercontent.com/u/1",
  html_url: `https://github.com/${login}`,
  followers: 10,
  following: 2,
  public_repos: 1,
});

const repository = {
  name: "live",
  description: null,
  stargazers_count: 7,
  forks_count: 1,
  html_url: "https://github.com/octocat/live",
  language: "Go",
  created_at: "2024-01-01T00:00:00Z",
  pushed_at: "2025-01-01T00:00:00Z",
  archived: false,
  fork: false,
  private: false,
};

function featured(readAt) {
  return {
    sky: { login: "antfu", total: 0, readAt, repositories: [] },
    badges: { readAt: "2026-12-24T03:04:05.000Z", achievements: [{ name: "YOLO", slug: "yolo", tier: 1 }] },
  };
}

/** Stands in for the network and remembers every address the browser would ask for. */
function network({ stored = null, limited = false } = {}) {
  const requested = [];
  const fetcher = async (input) => {
    const url = String(input);
    requested.push(url);
    if (url.startsWith("/")) {
      return stored ? Response.json(stored) : new Response("missing", { status: 404 });
    }
    if (limited) {
      return new Response("limited", { status: 403, headers: { "x-ratelimit-reset": "2208988800" } });
    }
    if (/^https:\/\/api\.github\.com\/users\/[\w-]+$/.test(url)) return Response.json(user(url.split("/").at(-1)));
    if (url.includes("/repos?")) return Response.json([repository]);
    if (url.includes("/search/repositories?")) return Response.json({ total_count: 1, items: [repository] });
    if (url.includes("/search/issues?")) return Response.json({ total_count: 17 });
    throw new Error(`unexpected request: ${url}`);
  };
  return { fetcher, requested };
}

function memory() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

test("audits a profile from a static page without asking for the HTML of GitHub", async () => {
  const { fetcher, requested } = network();
  const audit = await readAudit("octocat", "failed", { fetcher, store: null, kind: "pages" });

  assert.ok(isAuditResponse(audit));
  assert.equal(audit.metrics.mergedPullRequests, 17);
  assert.equal(audit.metrics.topRepository.stars, 7);
  assert.ok(requested.every((url) => new URL(url).origin === "https://api.github.com"));
});

test("says that badges are unavailable on a static page, never zero", async () => {
  const { fetcher } = network();
  const audit = await readAudit("octocat", "failed", { fetcher, store: null, kind: "pages" });

  assert.equal(audit.sources.achievements, "unavailable");
  assert.equal(audit.visibleAchievementCount, null);
  assert.deepEqual(audit.sourceDiagnostics.achievements, { reason: "network", message: BADGES_NEED_A_SERVER });
  assert.ok(audit.achievements.every(({ badgeStatus }) => badgeStatus === "unavailable"));
  assert.ok(audit.warnings.some((warning) => warning.includes(BADGES_NEED_A_SERVER)));
  assert.ok(isPartialAudit(audit));
});

test("uses the stored badges of an example profile and says when they were read", async () => {
  const { fetcher, requested } = network({ stored: featured("2026-12-24T03:04:05.000Z") });
  const audit = await readAudit("ANTFU", "failed", { fetcher, store: null, kind: "pages" });

  assert.ok(isAuditResponse(audit));
  assert.equal(requested[0], "/featured/antfu.json");
  assert.equal(audit.visibleAchievementCount, 1);
  assert.equal(isPartialAudit(audit), false);
  assert.deepEqual(audit.warnings, [
    "Selos lidos em 2026-12-24 03:04:05 UTC. Os outros números são desta leitura.",
  ]);
  // The note travels with the files a person downloads.
  const report = buildAuditMarkdown({ audit, shareUrl: "https://navesz.github.io/constellation/?login=antfu" });
  assert.match(report, /Selos lidos em 2026-12-24/);
});

test("asks the API of the deployment when there is one", async () => {
  const requested = [];
  const fetcher = async (url) => {
    requested.push(url);
    return Response.json({ error: "Perfil não encontrado no GitHub." }, { status: 404 });
  };
  await assert.rejects(
    readAudit("octocat", "failed", { fetcher, store: null, kind: "server", refresh: "abc" }),
    /Perfil não encontrado no GitHub\./,
  );
  assert.deepEqual(requested, ["/api/audit?login=octocat&refresh=abc"]);
});

test("reuses a reading for a few minutes and reads again when asked", async () => {
  const { fetcher, requested } = network();
  const store = memory();
  const options = { fetcher, store, kind: "pages" };
  await readAudit("octocat", "failed", options);
  await readSky("octocat", options);
  const first = requested.length;

  await readAudit("Octocat", "failed", options);
  await readSky("Octocat", options);
  assert.equal(requested.length, first);

  await readAudit("octocat", "failed", { ...options, refresh: "token" });
  await readSky("octocat", { ...options, refresh: "token" });
  assert.ok(requested.length > first);
});

test("forgets a stored reading after five minutes and survives a blocked storage", () => {
  const store = memory();
  writeSessionCache(store, "x", { value: 1 }, 1000);
  assert.deepEqual(readSessionCache(store, "x", 1000 + SESSION_CACHE_MS - 1), { value: 1 });
  assert.equal(readSessionCache(store, "x", 1000 + SESSION_CACHE_MS), null);
  assert.equal(readSessionCache(store, "x", 0), null);
  assert.equal(readSessionCache(store, "other", 1000), null);

  const blocked = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("full"); },
  };
  assert.doesNotThrow(() => writeSessionCache(blocked, "x", 1));
  assert.equal(readSessionCache(blocked, "x"), null);
  assert.equal(readSessionCache(null, "x"), null);
});

test("draws an example from today's stored reading without spending the visitor's quota", async () => {
  const { fetcher, requested } = network({ stored: featured(new Date().toISOString()) });
  const sky = await readSky("antfu", { fetcher, store: null });
  assert.equal(sky.login, "antfu");
  assert.deepEqual(requested, ["/featured/antfu.json"]);
});

test("asks GitHub when the stored reading of an example is old, and falls back to it", async () => {
  const stored = featured("2020-01-01T00:00:00.000Z");
  const live = network({ stored });
  assert.equal((await readSky("antfu", { fetcher: live.fetcher, store: null })).repositories[0].name, "live");

  const limited = network({ stored, limited: true });
  const old = await readSky("antfu", { fetcher: limited.fetcher, store: null });
  assert.equal(old.readAt, "2020-01-01T00:00:00.000Z");
  // Someone who asked for a new reading must hear that it failed.
  await assert.rejects(readSky("antfu", { fetcher: limited.fetcher, store: null, refresh: "token" }));
});

test("explains a spent quota with the time it returns", async () => {
  const { fetcher } = network({ limited: true });
  const failure = await readSky("octocat", { fetcher, store: null }).catch((error) => error);
  assert.equal(
    skyFailureMessage(failure),
    "O GitHub limitou as consultas anônimas desta rede até 2040-01-01 00:00:00 UTC.",
  );
  await assert.rejects(
    readAudit("octocat", "failed", { fetcher, store: null, kind: "pages" }),
    /O GitHub limitou novas consultas\. Tente novamente após 2040-01-01 00:00:00 UTC\./,
  );
});

test("ignores a stored reading that is missing or damaged", async () => {
  assert.equal(await readFeaturedProfile("octocat", async () => assert.fail("not an example")), null);
  assert.equal(await readFeaturedProfile("antfu", async () => new Response("", { status: 404 })), null);
  assert.equal(await readFeaturedProfile("antfu", async () => Response.json({ sky: {} })), null);
  assert.equal(await readFeaturedProfile("antfu", async () => { throw new TypeError("offline"); }), null);
});
