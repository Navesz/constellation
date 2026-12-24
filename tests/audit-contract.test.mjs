import assert from "node:assert/strict";
import test from "node:test";
import {
  AuditReadingError,
  auditFailureMessage,
  isAuditResponse,
  parseAuditErrorResponse,
  readAuditApiResponse,
} from "../lib/audit-contract.ts";
import { wordsFor } from "../lib/i18n/words.ts";
import { PUBLIC_API_REQUEST_ID_HEADER } from "../lib/public-api.ts";

const fallback = () => "fallback";
const [english, portuguese] = [wordsFor("en"), wordsFor("pt-BR")];

function audit(overrides = {}) {
  return {
    schemaVersion: 2,
    profile: {
      login: "octocat",
      name: "The Octocat",
      bio: "GitHub mascot",
      avatarUrl: "https://avatars.githubusercontent.com/u/583231",
      htmlUrl: "https://github.com/octocat",
      followers: 18_400,
      following: 9,
      publicRepos: 8,
    },
    metrics: {
      mergedPullRequests: 12,
      topRepository: {
        name: "hello-world",
        description: "A public project",
        stars: 2_700,
        forks: 3_100,
        url: "https://github.com/octocat/hello-world",
      },
    },
    sources: {
      achievements: "available",
      mergedPullRequests: "available",
      repositories: "available",
    },
    sourceDiagnostics: {
      achievements: null,
      mergedPullRequests: null,
      repositories: null,
    },
    visibleAchievementCount: 1,
    achievements: [{
      name: "Pull Shark",
      slug: "pull-shark",
      description: "Mescle pull requests.",
      nextAction: "Continue colaborando.",
      thresholds: [2, 16],
      catalogStatus: "modeled",
      earningStatus: "active",
      documentationUrl: null,
      unlocked: true,
      tier: 1,
      current: 12,
      nextThreshold: 16,
      progressLabel: "12 medidos",
      badgeStatus: "visible",
      measurementKind: "measured",
      currentIsMinimum: false,
      confidenceLabel: "contagem pública medida",
    }],
    warnings: [],
    generatedAt: "2026-07-31T12:00:00.000Z",
    ...overrides,
  };
}

test("accepts and reads a complete schema version 2 response", async () => {
  const payload = audit();

  assert.equal(isAuditResponse(payload), true);
  assert.deepEqual(await readAuditApiResponse(Response.json(payload), fallback), payload);
});

test("rejects incompatible versions and malformed nested values", () => {
  const payload = audit();

  assert.equal(isAuditResponse({ ...payload, schemaVersion: 1 }), false);
  assert.equal(isAuditResponse({ ...payload, schemaVersion: 3 }), false);
  assert.equal(isAuditResponse({
    ...payload,
    profile: { ...payload.profile, followers: -1 },
  }), false);
  assert.equal(isAuditResponse({
    ...payload,
    sourceDiagnostics: {
      ...payload.sourceDiagnostics,
      mergedPullRequests: { reason: "rate-limit", message: "limited", retryAt: "invalid" },
    },
  }), false);
  assert.equal(isAuditResponse({
    ...payload,
    achievements: [{ ...payload.achievements[0], badgeStatus: "invented" }],
  }), false);
  assert.equal(isAuditResponse({
    ...payload,
    achievements: [{ ...payload.achievements[0], earningStatus: "retired" }],
  }), false);
  assert.equal(isAuditResponse({
    ...payload,
    achievements: [{ ...payload.achievements[0], documentationUrl: "javascript:alert(1)" }],
  }), false);
});

test("keeps runtime validation aligned with schemas that reject unknown fields", () => {
  const payload = audit();

  assert.equal(isAuditResponse({ ...payload, history: [] }), false);
  assert.equal(isAuditResponse({
    ...payload,
    profile: { ...payload.profile, privateEmail: "hidden@example.test" },
  }), false);
  assert.equal(isAuditResponse({
    ...payload,
    metrics: {
      ...payload.metrics,
      topRepository: { ...payload.metrics.topRepository, private: true },
    },
  }), false);
  assert.equal(isAuditResponse({
    ...payload,
    achievements: [{ ...payload.achievements[0], inventedCounter: 99 }],
  }), false);
  assert.equal(isAuditResponse({
    ...payload,
    achievements: [{ ...payload.achievements[0], metric: "privateCounter" }],
  }), false);
  assert.equal(isAuditResponse({ ...payload, generatedAt: "2026" }), false);
  assert.equal(isAuditResponse({ ...payload, warnings: Array(51).fill("too many") }), false);
});

test("uses a validated API error and falls back for malformed error bodies", async () => {
  assert.deepEqual(parseAuditErrorResponse({
    error: "Try again later.",
    retryAt: "2026-07-31T13:00:00.000Z",
  }), {
    error: "Try again later.",
    retryAt: "2026-07-31T13:00:00.000Z",
  });
  assert.equal(parseAuditErrorResponse({ error: "", retryAt: "invalid" }), null);

  await assert.rejects(
    readAuditApiResponse(Response.json({ error: "A sentence of its own." }, { status: 404 }), fallback),
    /A sentence of its own\./,
  );
  await assert.rejects(
    readAuditApiResponse(Response.json({ detail: "failed" }, { status: 502 }), fallback),
    /fallback/,
  );
});

test("says an API failure in the language of the reader, not in that of the API", async () => {
  const failure = async (body, status) =>
    readAuditApiResponse(Response.json(body, { status }), fallback).catch((error) => error);

  for (const [key, status] of [["notFound", 404], ["expiredRefresh", 400], ["timeout", 504]]) {
    for (const words of [english, portuguese]) {
      const error = await failure({ error: words.failures[key] }, status);
      const say = auditFailureMessage(error, fallback);
      assert.equal(say(english), english.failures[key]);
      assert.equal(say(portuguese), portuguese.failures[key]);
    }
  }
  const limited = await failure({ error: "anything", retryAt: "2040-01-01T00:00:00.000Z" }, 429);
  assert.equal(
    auditFailureMessage(limited, fallback)(portuguese),
    "O GitHub limitou novas consultas. Tente novamente após 2040-01-01 00:00:00 UTC.",
  );
});

test("carries a valid request reference into user-facing API failures", async () => {
  const requestId = "d9428888-122b-4c26-8f17-342f45e1f6d2";

  await assert.rejects(
    readAuditApiResponse(
      Response.json(
        { error: "Perfil não encontrado no GitHub." },
        { status: 404, headers: { [PUBLIC_API_REQUEST_ID_HEADER]: requestId } },
      ),
      fallback,
    ),
    (error) => {
      assert.ok(error instanceof AuditReadingError);
      assert.equal(error.requestId, requestId);
      const say = auditFailureMessage(error, fallback);
      assert.equal(say(english), `Profile not found on GitHub. Request reference: ${requestId}.`);
      assert.equal(
        say(portuguese),
        `Perfil não encontrado no GitHub. Referência da requisição: ${requestId}.`,
      );
      return true;
    },
  );
});

test("ignores malformed request references and keeps other failures reference-free", async () => {
  await assert.rejects(
    readAuditApiResponse(
      Response.json(
        { detail: "failed" },
        { status: 502, headers: { [PUBLIC_API_REQUEST_ID_HEADER]: "unsafe value" } },
      ),
      fallback,
    ),
    (error) => {
      assert.ok(error instanceof AuditReadingError);
      assert.equal(error.requestId, null);
      assert.equal(auditFailureMessage(error, () => "another")(english), "fallback");
      return true;
    },
  );

  // A browser writes its own errors in its own language, so they are not repeated.
  assert.equal(auditFailureMessage(new TypeError("Failed to fetch"), fallback)(portuguese), "fallback");
});

test("turns malformed success payloads into a stable user-facing failure", async () => {
  for (const response of [Response.json({ schemaVersion: 2 }), new Response("not-json", { status: 200 })]) {
    const error = await readAuditApiResponse(response, fallback).catch((caught) => caught);
    assert.ok(error instanceof AuditReadingError);
    assert.equal(auditFailureMessage(error, fallback)(portuguese), portuguese.failures.incompatible);
  }
});
