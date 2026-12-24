import assert from "node:assert/strict";
import test from "node:test";
import { auditFailureMessage, isAuditResponse } from "../lib/audit-contract.ts";
import { localizeAudit } from "../lib/audit-language.ts";
import { buildAuditMarkdown } from "../lib/audit-report.ts";
import { badgesOutOfReach, isPartialAudit, missedAnAnswer } from "../lib/github-audit.ts";
import { wordsFor } from "../lib/i18n/words.ts";
import {
  readAudit,
  readFeaturedProfile,
  readPreviousSky,
  readSky,
  skyFailureMessage,
} from "../lib/profile-reading.ts";
import { auditAccount } from "./audit-fixtures.mjs";
import { SESSION_CACHE_MS, readSessionCache, writeSessionCache } from "../lib/session-cache.ts";

const failed = () => "failed";
const [english, portuguese] = [wordsFor("en"), wordsFor("pt-BR")];
const rejection = (promise) => promise.then(() => assert.fail("must fail"), (error) => error);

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
function network({ stored = null, limited = false, answers = {} } = {}) {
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
    const special = Object.keys(answers).find((part) => url.includes(part));
    if (special) return answers[special]();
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
  const audit = await readAudit("octocat", failed, { fetcher, store: null, kind: "pages" });

  assert.ok(isAuditResponse(audit));
  assert.equal(audit.metrics.mergedPullRequests, 17);
  assert.equal(audit.metrics.topRepository.stars, 7);
  assert.ok(requested.every((url) => new URL(url).origin === "https://api.github.com"));
});

test("says that badges are unavailable on a static page, never zero", async () => {
  const { fetcher } = network();
  const audit = await readAudit("octocat", failed, { fetcher, store: null, kind: "pages" });

  assert.equal(audit.sources.achievements, "unavailable");
  assert.equal(audit.visibleAchievementCount, null);
  assert.deepEqual(audit.sourceDiagnostics.achievements, { reason: "network", message: english.diagnostics.badgesNeedAServer });
  assert.ok(audit.achievements.every(({ badgeStatus }) => badgeStatus === "unavailable"));
  assert.deepEqual(audit.warnings, [english.warnings.badgesNeedAServer]);
  assert.ok(isPartialAudit(audit));
});

test("tells badges that this site never asks for apart from a source that did not answer", async () => {
  const quiet = await readAudit("octocat", failed, { fetcher: network().fetcher, store: null, kind: "pages" });
  for (const audit of [quiet, localizeAudit(quiet, "pt-BR")]) {
    assert.equal(badgesOutOfReach(audit), true);
    assert.equal(missedAnAnswer(audit), false);
  }
  assert.deepEqual(localizeAudit(quiet, "pt-BR").warnings, [portuguese.warnings.badgesNeedAServer]);

  const broken = network({ answers: { "/search/issues?": () => new Response("", { status: 503 }) } });
  const audit = await readAudit("octocat", failed, { fetcher: broken.fetcher, store: null, kind: "pages" });
  assert.equal(audit.metrics.mergedPullRequests, null);
  assert.equal(missedAnAnswer(audit), true);
  assert.equal(audit.warnings.length, 2);

  // The server does ask for the badges, so there their absence is a failure.
  const lost = await auditAccount("lost-signal", { locale: "en" });
  assert.equal(badgesOutOfReach(lost), false);
  const badgesOnly = { ...lost, sources: { achievements: "unavailable", mergedPullRequests: "available", repositories: "available" } };
  assert.equal(missedAnAnswer(badgesOnly), true);
});

test("reads an account without public repositories as zero, although GitHub refuses the search", async () => {
  const refusal = () => Response.json({ message: "Validation Failed" }, { status: 422 });
  const empty = network({
    answers: {
      "/users/ghost": () => Response.json({ ...user("ghost"), public_repos: 0 }),
      "/search/repositories?": refusal,
    },
  });
  const audit = await readAudit("ghost", failed, { fetcher: empty.fetcher, store: null, kind: "pages" });
  assert.equal(audit.sources.repositories, "available");
  assert.equal(audit.metrics.topRepository, null);
  assert.equal(audit.achievements.find(({ slug }) => slug === "starstruck").current, 0);
  assert.equal(empty.requested.some((url) => url.includes("/search/repositories?")), false);

  // Where the profile counts repositories, the same refusal is a gap.
  const refused = network({ answers: { "/search/repositories?": refusal } });
  const gap = await readAudit("octocat", failed, { fetcher: refused.fetcher, store: null, kind: "pages" });
  assert.equal(gap.sources.repositories, "unavailable");
});

test("does not take a part of a search for the whole count", async () => {
  const partial = () => Response.json({ total_count: 3, incomplete_results: true, items: [repository] });
  const { fetcher } = network({ answers: { "/search/": partial } });
  const audit = await readAudit("octocat", failed, { fetcher, store: null, kind: "pages" });
  assert.equal(audit.metrics.mergedPullRequests, null);
  assert.equal(audit.metrics.topRepository, null);
  assert.equal(audit.sourceDiagnostics.mergedPullRequests.message, english.diagnostics.incompleteSearch);
  assert.ok(isAuditResponse(audit));
  assert.equal(localizeAudit(audit, "pt-BR").sourceDiagnostics.repositories.message, portuguese.diagnostics.incompleteSearch);
});

test("uses the stored badges of an example profile and says when they were read", async () => {
  const { fetcher, requested } = network({ stored: featured("2026-12-24T03:04:05.000Z") });
  const audit = await readAudit("ANTFU", failed, { fetcher, store: null, kind: "pages" });

  assert.ok(isAuditResponse(audit));
  assert.equal(requested[0], "/featured/antfu.json");
  assert.equal(audit.visibleAchievementCount, 1);
  assert.equal(isPartialAudit(audit), false);
  assert.deepEqual(audit.warnings, [
    "Badges read on 2026-12-24 03:04:05 UTC. The other numbers are from this reading.",
  ]);
  // The note travels with the files a person downloads, in the language of the page.
  const report = buildAuditMarkdown({
    audit: localizeAudit(audit, "pt-BR"),
    shareUrl: "https://navesz.github.io/constellation/?login=antfu",
    locale: "pt-BR",
  });
  assert.match(report, /Selos lidos em 2026-12-24 03:04:05 UTC\. Os outros números são desta leitura\./);
  assert.doesNotMatch(report, /Badges read/);
});

test("asks the API of the deployment when there is one", async () => {
  const requested = [];
  const fetcher = async (url) => {
    requested.push(url);
    return Response.json({ error: english.failures.notFound }, { status: 404 });
  };
  const error = await rejection(
    readAudit("octocat", failed, { fetcher, store: null, kind: "server", refresh: "abc" }),
  );
  assert.equal(auditFailureMessage(error, failed)(portuguese), "Perfil não encontrado no GitHub.");
  assert.deepEqual(requested, ["/api/audit?login=octocat&refresh=abc"]);
});

test("tells a lost connection apart from a request that was given up", async () => {
  const offline = async () => { throw new TypeError("Failed to fetch"); };
  for (const kind of ["server", "pages"]) {
    const error = await rejection(readAudit("octocat", failed, { fetcher: offline, store: null, kind }));
    assert.equal(auditFailureMessage(error, failed)(english), english.failures.network, kind);
  }

  const controller = new AbortController();
  controller.abort();
  const aborted = async () => { throw controller.signal.reason; };
  const reason = await rejection(readAudit("octocat", failed, {
    fetcher: aborted, store: null, kind: "server", signal: controller.signal,
  }));
  assert.equal(reason.name, "AbortError");
});

test("reuses a reading for a few minutes and reads again when asked", async () => {
  const { fetcher, requested } = network();
  const store = memory();
  const options = { fetcher, store, kind: "pages" };
  await readAudit("octocat", failed, options);
  await readSky("octocat", options);
  const first = requested.length;

  await readAudit("Octocat", failed, options);
  await readSky("Octocat", options);
  assert.equal(requested.length, first);

  await readAudit("octocat", failed, { ...options, refresh: "token" });
  await readSky("octocat", { ...options, refresh: "token" });
  assert.ok(requested.length > first);
});

test("keeps the numbers on the screen when a refresh would lose one of them", async () => {
  const store = memory();
  const previous = await readAudit("octocat", failed, { fetcher: network().fetcher, store, kind: "pages" });
  const limited = () => new Response("", { status: 403, headers: { "x-ratelimit-reset": "2208988800" } });
  const { fetcher } = network({ answers: { "/search/issues?": limited } });
  const again = { fetcher, store, kind: "pages", refresh: "token", previous };

  const error = await rejection(readAudit("octocat", failed, again));
  assert.equal(
    auditFailureMessage(error, failed)(english),
    `${english.warnings.mergedPullRequests} Reason: ${english.diagnostics["rate-limit"]}. Try again after 2040-01-01 00:00:00 UTC.`,
  );
  assert.match(auditFailureMessage(error, failed)(portuguese), /^A busca de pull requests não respondeu.*2040-01-01/);
  // Nor does the poorer reading take the place of the good one in the memory of the tab.
  assert.equal((await readAudit("octocat", failed, { fetcher, store, kind: "pages" })).metrics.mergedPullRequests, 17);

  // Without an older number there is nothing to lose, and the reading arrives with its gap.
  for (const options of [{ ...again, previous: null }, { ...again, previous: { ...previous, profile: user("hubot") } }]) {
    assert.equal((await readAudit("octocat", failed, options)).metrics.mergedPullRequests, null);
  }
  // Badges that were never there are not lost.
  const { fetcher: calm } = network();
  assert.equal((await readAudit("octocat", failed, { ...again, fetcher: calm })).metrics.mergedPullRequests, 17);
});

test("finds the latest chart without asking GitHub when a new reading failed", async () => {
  const stored = featured("2020-01-01T00:00:00.000Z");
  const { fetcher, requested } = network({ stored, limited: true });
  const store = memory();
  assert.equal((await readPreviousSky("antfu", { fetcher, store })).readAt, "2020-01-01T00:00:00.000Z");
  assert.equal(await readPreviousSky("octocat", { fetcher, store }), null);
  assert.deepEqual(requested, ["/featured/antfu.json"]);

  await readSky("octocat", { fetcher: network().fetcher, store });
  assert.equal((await readPreviousSky("Octocat", { fetcher, store })).repositories[0].name, "live");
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
  const say = skyFailureMessage(await rejection(readSky("octocat", { fetcher, store: null })));
  assert.equal(say(portuguese), "O GitHub limitou as consultas anônimas desta rede até 2040-01-01 00:00:00 UTC.");
  assert.equal(say(english), "GitHub limited anonymous requests from this network until 2040-01-01 00:00:00 UTC.");

  const audit = await rejection(readAudit("octocat", failed, { fetcher, store: null, kind: "pages" }));
  assert.equal(
    auditFailureMessage(audit, failed)(portuguese),
    "O GitHub limitou novas consultas. Tente novamente após 2040-01-01 00:00:00 UTC.",
  );
});

test("names what stopped the chart in both languages", async () => {
  const missing = await rejection(readSky("octocat", {
    fetcher: async () => new Response("", { status: 404 }), store: null,
  }));
  assert.equal(skyFailureMessage(missing)(english), "This user does not exist on GitHub.");
  assert.equal(skyFailureMessage(missing)(portuguese), "Esse usuário não existe no GitHub.");
  const broken = await rejection(readSky("octocat", {
    fetcher: async () => new Response("", { status: 503 }), store: null,
  }));
  assert.equal(skyFailureMessage(broken)(english), "The repositories could not be read: GitHub answered with an error.");
  assert.equal(skyFailureMessage(broken)(portuguese), "Não foi possível ler os repositórios: GitHub respondeu com erro.");
});

test("ignores a stored reading that is missing or damaged", async () => {
  assert.equal(await readFeaturedProfile("octocat", async () => assert.fail("not an example")), null);
  assert.equal(await readFeaturedProfile("antfu", async () => new Response("", { status: 404 })), null);
  assert.equal(await readFeaturedProfile("antfu", async () => Response.json({ sky: {} })), null);
  assert.equal(await readFeaturedProfile("antfu", async () => { throw new TypeError("offline"); }), null);
});
