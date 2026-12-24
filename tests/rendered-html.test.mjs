import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { foreignTo } from "./dictionary.mjs";

async function loadWorker() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  return (await import(workerUrl.href)).default;
}

const environment = {
  ASSETS: {
    fetch: async () => new Response("Not found", { status: 404 }),
  },
};

const executionContext = {
  waitUntil() {},
  passThroughOnException() {},
};

const requestIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function publicRequestId(response) {
  const requestId = response.headers.get("x-constellation-request-id") ?? "";
  assert.match(requestId, requestIdPattern);
  return requestId;
}

const publicApiLinkHeader =
  '</api/audit/schema/2>; rel="describedby"; type="application/schema+json", '
  + '</api/openapi.json>; rel="service-desc"; type="application/openapi+json", '
  + '</docs>; rel="service-doc"; type="text/html", '
  + '</api/status>; rel="status"; type="application/json"';

test("server-renders the finished Constellation experience", async () => {
  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    environment,
    executionContext,
  );

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(
    response.headers.get("strict-transport-security"),
    "max-age=31536000; includeSubDomains",
  );
  assert.equal(
    response.headers.get("permissions-policy"),
    "accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), xr-spatial-tracking=(), web-share=(self)",
  );
  assert.equal(response.headers.get("x-constellation-request-id"), null);
  assert.equal(
    response.headers.get("content-security-policy"),
    "base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  );

  const html = await response.text();
  assert.match(html, /<title>Constellation — GitHub Profile Observatory<\/title>/i);
  assert.match(html, /<meta property="og:description" content="The sky map of any GitHub profile: every public repository/);
  assert.match(html, /<form class="search" action="\/"/);
  assert.match(html, /href="\/\?login=torvalds"/);
  assert.match(html, /href="\/docs"[^>]*>API guide/);
  assert.match(html, /class="skip-link" href="#main-content">Skip to the main content/);
  assert.match(html, /<h1 id="main-content" tabindex="-1">Every repository, a star\./);
  assert.match(html, /\/og\.png/);
  // :root derives --mono from the font variables, so <html> itself must carry them.
  assert.match(html, /<html lang="en" class="[^"]+ [^"]+">/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton|Your site is taking shape/i);
});

async function pageText(path) {
  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request(`http://localhost${path}`, { headers: { accept: "text/html" } }),
    environment,
    executionContext,
  );
  assert.equal(response.status, 200);
  // Scripts carry both dictionaries; only what a person reads counts here.
  return (await response.text())
    .replaceAll(/<script\b[\s\S]*?<\/script>/g, "")
    .replaceAll(/<style\b[\s\S]*?<\/style>/g, "")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"');
}

test("renders each page in the language of its address, with no sentence of the other", async () => {
  for (const [path, locale, words] of [
    ["/", "en", /Public data only\./],
    ["/?lang=en", "en", /Or try an example/],
    ["/?lang=pt", "pt-BR", /Cada repositório, uma estrela\.[\s\S]*Somente dados públicos/],
    ["/?login=octocat&lang=pt-BR", "pt-BR", /O mapa do céu de qualquer perfil do GitHub/],
    ["/docs", "en", /Integrate the observatory without guessing the contract\./],
    ["/docs?lang=pt", "pt-BR", /Integre o observatório sem adivinhar o contrato\./],
  ]) {
    const sent = await pageText(path);
    // React streams a long page after its English fallback; the last <main> is the one that stays.
    const html = sent.slice(sent.lastIndexOf("<main"));
    assert.match(html, words, path);
    assert.match(html, new RegExp(`<main[^>]* lang="${locale}"`), path);
    assert.deepEqual(foreignTo(locale, html), [], path);
  }
});

test("offers the other language by its own name, in an address that works by itself", async () => {
  const english = await pageText("/?login=octocat");
  assert.match(english, /<a class="nav-link" href="\?login=octocat&amp;lang=pt" hrefLang="pt-BR" lang="pt-BR">Português<\/a>/i);
  const portuguese = await pageText("/?login=octocat&lang=pt");
  assert.match(portuguese, /<a class="nav-link" href="\?login=octocat&amp;lang=en" hrefLang="en" lang="en">English<\/a>/i);
});

test("announces a favicon and serves it as an image", async () => {
  const worker = await loadWorker();
  const page = await worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    environment,
    executionContext,
  );
  const link = (await page.text()).match(/<link[^>]*rel="icon"[^>]*>/)?.[0] ?? "";
  const href = link.match(/href="([^"]+)"/)?.[1];

  assert.match(link, /type="image\/svg\+xml"/);
  assert.ok(href);
  const icon = await worker.fetch(
    new Request(new URL(href, "http://localhost/")),
    environment,
    executionContext,
  );
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get("content-type") ?? "", /^image\/svg\+xml\b/);
  assert.match(await icon.text(), /^<svg\b/);
});

test("describes a social image that is light and has the announced size", async () => {
  const image = await readFile(new URL("../public/og.png", import.meta.url));
  assert.ok(image.byteLength < 300_000, `og.png has ${image.byteLength} bytes`);

  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    environment,
    executionContext,
  );
  const html = await response.text();
  // Width and height sit at fixed offsets of the PNG header.
  assert.match(html, new RegExp(`property="og:image:width" content="${image.readUInt32BE(16)}"`));
  assert.match(html, new RegExp(`property="og:image:height" content="${image.readUInt32BE(20)}"`));
});

test("does not reflect an untrusted forwarded host into social metadata", async () => {
  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/", {
      headers: {
        accept: "text/html",
        "x-forwarded-host": "metadata-attacker.example",
        "x-forwarded-proto": "https",
      },
    }),
    environment,
    executionContext,
  );

  assert.equal(response.status, 200);
  const html = await response.text();
  assert.doesNotMatch(html, /metadata-attacker\.example/);
  assert.match(
    html,
    /https:\/\/constellation-profile\.leonardonavesworking\.chatgpt\.site\/og\.png/,
  );
});

test("serves the machine-readable audit schema with long-lived caching", async () => {
  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/api/audit/schema/2"),
    environment,
    executionContext,
  );

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^application\/schema\+json\b/i);
  assert.equal(response.headers.get("x-constellation-schema-version"), "2");
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.match(response.headers.get("etag") ?? "", /^W\/"sha256-[0-9a-f]{64}"$/);
  assert.match(response.headers.get("access-control-expose-headers") ?? "", /ETag/);
  assert.equal(response.headers.get("link"), publicApiLinkHeader);
  const requestId = publicRequestId(response);
  assert.equal(
    response.headers.get("cache-control"),
    "public, s-maxage=86400, stale-while-revalidate=604800",
  );
  const schema = await response.json();
  assert.equal(schema.properties.schemaVersion.const, 2);
  assert.equal(schema.additionalProperties, false);

  const unchanged = await worker.fetch(
    new Request("http://localhost/api/audit/schema/2", {
      headers: { "If-None-Match": response.headers.get("etag") ?? "" },
    }),
    environment,
    executionContext,
  );
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.headers.get("etag"), response.headers.get("etag"));
  assert.equal(unchanged.headers.get("link"), publicApiLinkHeader);
  assert.equal(unchanged.headers.get("x-constellation-schema-version"), "2");
  assert.notEqual(publicRequestId(unchanged), requestId);
  assert.equal(await unchanged.text(), "");

  const unchangedHead = await worker.fetch(
    new Request("http://localhost/api/audit/schema/2", {
      method: "HEAD",
      headers: { "If-None-Match": response.headers.get("etag") ?? "" },
    }),
    environment,
    executionContext,
  );
  assert.equal(unchangedHead.status, 304);
  assert.equal(unchangedHead.headers.get("etag"), response.headers.get("etag"));
  publicRequestId(unchangedHead);
  assert.equal(await unchangedHead.text(), "");
});

test("serves current and legacy export schemas with explicit versions", async () => {
  const worker = await loadWorker();

  for (const [path, version, selfDescribing] of [
    ["/api/export/schema", "2", true],
    ["/api/export/schema/2", "2", true],
    ["/api/export/schema/1", "1", false],
  ]) {
    const response = await worker.fetch(
      new Request(`http://localhost${path}`),
      environment,
      executionContext,
    );

    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^application\/schema\+json\b/i);
    assert.equal(response.headers.get("x-constellation-export-version"), version);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.match(response.headers.get("etag") ?? "", /^W\/"sha256-[0-9a-f]{64}"$/);
    assert.equal(
      response.headers.get("cache-control"),
      "public, s-maxage=86400, stale-while-revalidate=604800",
    );
    const schema = await response.json();
    assert.equal(schema.properties.version.const, Number(version));
    assert.equal(schema.required.includes("$schema"), selfDescribing);
    assert.equal(schema.additionalProperties, false);

    const unchanged = await worker.fetch(
      new Request(`http://localhost${path}`, {
        headers: { "If-None-Match": response.headers.get("etag") ?? "" },
      }),
      environment,
      executionContext,
    );
    assert.equal(unchanged.status, 304);
    assert.equal(unchanged.headers.get("etag"), response.headers.get("etag"));
    assert.equal(unchanged.headers.get("x-constellation-export-version"), version);
    assert.equal(await unchanged.text(), "");
  }
});

test("serves the OpenAPI entry document with long-lived caching", async () => {
  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/api/openapi.json"),
    environment,
    executionContext,
  );

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^application\/openapi\+json\b/i);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("link"), publicApiLinkHeader);
  publicRequestId(response);
  assert.match(response.headers.get("etag") ?? "", /^W\/"sha256-[0-9a-f]{64}"$/);
  assert.equal(
    response.headers.get("cache-control"),
    "public, s-maxage=86400, stale-while-revalidate=604800",
  );

  const unchanged = await worker.fetch(
    new Request("http://localhost/api/openapi.json", {
      headers: { "If-None-Match": `W/"old", ${response.headers.get("etag")}` },
    }),
    environment,
    executionContext,
  );
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.headers.get("etag"), response.headers.get("etag"));
  assert.equal(unchanged.headers.get("link"), publicApiLinkHeader);
  assert.equal(await unchanged.text(), "");
  const description = await response.json();
  assert.equal(description.openapi, "3.1.1");
  assert.equal(description.paths["/api/audit"].get.operationId, "getProfileAudit");
  assert.equal(
    description.paths["/api/audit"].get.responses["200"].content["application/json"].schema.$ref,
    "https://constellation-profile.leonardonavesworking.chatgpt.site/api/audit/schema/2",
  );
});

test("reports application health without contacting GitHub or caching the observation", async (context) => {
  const originalFetch = globalThis.fetch;
  let externalRequestCount = 0;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => {
    externalRequestCount += 1;
    return new Response("Unexpected request", { status: 500 });
  };

  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/api/status"),
    environment,
    executionContext,
  );

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/i);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("link"), publicApiLinkHeader);
  publicRequestId(response);

  const status = await response.json();
  assert.equal(status.status, "ok");
  assert.equal(status.service, "constellation");
  assert.equal(status.auditSchemaVersion, 2);
  assert.equal(status.auditExportVersion, 2);
  assert.deepEqual(status.dependencies, { github: "not-checked" });
  assert.deepEqual(status.contracts, {
    auditSchema: "http://localhost/api/audit/schema/2",
    exportSchema: "http://localhost/api/export/schema/2",
    openApi: "http://localhost/api/openapi.json",
    documentation: "http://localhost/docs",
  });
  assert.equal(Number.isNaN(Date.parse(status.checkedAt)), false);
  assert.equal(externalRequestCount, 0);
});

test("server-renders a human integration guide next to the machine contracts", async () => {
  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/docs", { headers: { accept: "text/html" } }),
    environment,
    executionContext,
  );

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>API guide — Constellation<\/title>/i);
  assert.match(html, /<h1 id="main-content" tabindex="-1">Integrate the observatory/);
  assert.match(html, /class="skip-link" href="#main-content">Skip to the main content/);
  assert.match(html, /\/api\/audit\?login=octocat/);
  assert.match(html, /\/api\/audit\/schema\/2/);
  assert.match(html, /\/api\/export\/schema\/2/);
  assert.match(html, /Check the file before you trust it\./);
  assert.match(html, /Choose a \.json export/);
  assert.match(html, /Read locally · no upload/);
  assert.match(html, /rebuild Markdown, HTML and normalized JSON locally/);
  assert.match(html, /only the official origin becomes a direct link/);
  assert.match(html, /\/api\/openapi\.json/);
  assert.match(html, /<code>If-None-Match<\/code>/);
  assert.match(html, /<code>X-Constellation-Request-Id<\/code>/);
  assert.match(html, /GET · HEAD/);
  assert.match(html, /Method not allowed/);
  assert.match(html, /\/api\/status/);
  assert.match(html, /Health without spending an external request\./);
  assert.match(html, /Retry-After/);
  assert.match(html, /<strong>Canonical origin:<\/strong>/);
  assert.match(html, /Defensive browsing/);
  assert.match(html, /No spam/);
  assert.match(html, /<code>lang=pt<\/code>/);
});

test("answers CORS preflight consistently for the public API routes", async () => {
  const worker = await loadWorker();

  for (const path of [
    "/api/audit",
    "/api/audit/schema",
    "/api/audit/schema/2",
    "/api/export/schema",
    "/api/export/schema/1",
    "/api/export/schema/2",
    "/api/openapi.json",
    "/api/status",
  ]) {
    const response = await worker.fetch(
      new Request(`http://localhost${path}`, {
        method: "OPTIONS",
        headers: {
          Origin: "https://integration.example",
          "Access-Control-Request-Method": "GET",
        },
      }),
      environment,
      executionContext,
    );

    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    const allowedMethods = path === "/api/audit"
      ? "GET, OPTIONS"
      : "GET, HEAD, OPTIONS";
    assert.equal(response.headers.get("access-control-allow-methods"), allowedMethods);
    assert.equal(response.headers.get("access-control-allow-headers"), "Accept, Content-Type, If-None-Match");
    assert.equal(response.headers.get("access-control-max-age"), "86400");
    assert.equal(response.headers.get("allow"), allowedMethods);
    assert.match(
      response.headers.get("access-control-expose-headers") ?? "",
      /X-Constellation-Request-Id/,
    );
    publicRequestId(response);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(await response.text(), "");
  }
});

test("serves metadata-only HEAD responses without contacting GitHub", async (context) => {
  const originalFetch = globalThis.fetch;
  let externalRequestCount = 0;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => {
    externalRequestCount += 1;
    return new Response("Unexpected request", { status: 500 });
  };

  const worker = await loadWorker();
  for (const path of [
    "/api/status",
    "/api/openapi.json",
    "/api/audit/schema",
    "/api/audit/schema/2",
    "/api/export/schema",
    "/api/export/schema/1",
    "/api/export/schema/2",
  ]) {
    const response = await worker.fetch(
      new Request(`http://localhost${path}`, { method: "HEAD" }),
      environment,
      executionContext,
    );

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-methods"), "GET, HEAD, OPTIONS");
    assert.equal(response.headers.get("link"), publicApiLinkHeader);
    publicRequestId(response);
    assert.equal(await response.text(), "");
  }
  assert.equal(externalRequestCount, 0);
});

test("rejects audit HEAD requests before contacting GitHub", async (context) => {
  const originalFetch = globalThis.fetch;
  let externalRequestCount = 0;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => {
    externalRequestCount += 1;
    return new Response("Unexpected request", { status: 500 });
  };

  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/api/audit?login=octocat", { method: "HEAD" }),
    environment,
    executionContext,
  );

  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET, OPTIONS");
  assert.equal(response.headers.get("access-control-allow-methods"), "GET, OPTIONS");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("link"), publicApiLinkHeader);
  publicRequestId(response);
  assert.equal(await response.text(), "");
  assert.equal(externalRequestCount, 0);
});

test("rejects an invalid GitHub login before making an external request", async () => {
  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/api/audit?login=-invalid"),
    environment,
    executionContext,
  );

  assert.equal(response.status, 400);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("link"), publicApiLinkHeader);
  publicRequestId(response);
  assert.deepEqual(await response.json(), {
    error: "Enter a valid GitHub username.",
  });

  const portuguese = await worker.fetch(
    new Request("http://localhost/api/audit?login=-invalid&lang=pt"),
    environment,
    executionContext,
  );
  assert.equal(portuguese.status, 400);
  assert.deepEqual(await portuguese.json(), { error: "Informe um usuário válido do GitHub." });
});

test("rejects unbounded cache keys before making an external request", async (context) => {
  const originalFetch = globalThis.fetch;
  let externalRequestCount = 0;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () => {
    externalRequestCount += 1;
    return new Response("Unexpected request", { status: 500 });
  };

  const worker = await loadWorker();
  const rejectedUrls = [
    "http://localhost/api/audit?login=octocat&refresh=invalid/token",
    "http://localhost/api/audit?login=octocat&nonce=random",
    "http://localhost/api/audit?login=octocat&login=hubot",
    "http://localhost/api/audit?login=octocat&lang=fr",
    "http://localhost/api/audit?login=octocat&lang=pt&lang=en",
  ];

  for (const url of rejectedUrls) {
    const response = await worker.fetch(
      new Request(url),
      environment,
      executionContext,
    );

    assert.equal(response.status, 400);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
  }

  assert.equal(externalRequestCount, 0);
});

test("returns an honest partial audit when secondary GitHub sources fail", async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : input.url;

    if (url === "https://api.github.com/users/octocat") {
      return Response.json({
        login: "octocat",
        name: "The Octocat",
        bio: "A test profile",
        avatar_url: "https://avatars.githubusercontent.com/u/583231",
        html_url: "https://github.com/octocat",
        followers: 100,
        following: 2,
        public_repos: 8,
      });
    }

    return new Response("Temporarily unavailable", { status: 503 });
  };

  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/api/audit?login=octocat"),
    environment,
    executionContext,
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "public, s-maxage=30, stale-while-revalidate=60");
  assert.equal(response.headers.get("x-constellation-schema-version"), "2");
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(
    response.headers.get("access-control-expose-headers"),
    "ETag, Link, Retry-After, X-Constellation-Export-Version, X-Constellation-Request-Id, X-Constellation-Schema-Version",
  );
  assert.equal(
    response.headers.get("link"),
    publicApiLinkHeader,
  );
  publicRequestId(response);
  const audit = await response.json();
  assert.equal(audit.schemaVersion, 2);
  assert.deepEqual(audit.sources, {
    achievements: "unavailable",
    mergedPullRequests: "unavailable",
    repositories: "unavailable",
  });
  assert.deepEqual(audit.sourceDiagnostics, {
    achievements: { reason: "upstream-error", message: "GitHub answered with an error" },
    mergedPullRequests: { reason: "upstream-error", message: "GitHub answered with an error" },
    repositories: { reason: "upstream-error", message: "GitHub answered with an error" },
  });
  assert.equal(audit.visibleAchievementCount, null);
  assert.equal(audit.metrics.mergedPullRequests, null);
  assert.equal(audit.metrics.topRepository, null);
  assert.equal(audit.warnings.length, 3);
  assert.ok(audit.warnings.every((warning) => warning.includes("Reason: GitHub answered with an error.")));

  const quickdraw = audit.achievements.find((item) => item.slug === "quickdraw");
  assert.equal(quickdraw.badgeStatus, "unavailable");
  assert.equal(quickdraw.progressLabel, "state unavailable");

  const translated = await worker.fetch(
    new Request("http://localhost/api/audit?login=octocat&lang=pt"),
    environment,
    executionContext,
  );
  const portuguese = await translated.json();
  assert.deepEqual(portuguese.sources, audit.sources);
  assert.equal(portuguese.sourceDiagnostics.repositories.message, "GitHub respondeu com erro");
  assert.ok(portuguese.warnings.every((warning) => warning.includes("Motivo: GitHub respondeu com erro.")));
  assert.equal(
    portuguese.achievements.find((item) => item.slug === "quickdraw").progressLabel,
    "estado temporariamente indisponível",
  );
});

test("keeps the public profile lookup as the required source", async (context) => {
  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => {
    requestCount += 1;
    return new Response("Not found", { status: 404 });
  };

  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/api/audit?login=missing-user"),
    environment,
    executionContext,
  );

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: "Profile not found on GitHub.",
  });
  assert.equal(requestCount, 1);
});

test("reports a required-profile rate limit without starting secondary lookups", async (context) => {
  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => {
    requestCount += 1;
    return new Response("Rate limited", {
      status: 429,
      headers: { "x-ratelimit-reset": "2208988800" },
    });
  };

  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/api/audit?login=octocat"),
    environment,
    executionContext,
  );

  assert.equal(response.status, 429);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("retry-after"), "Sun, 01 Jan 2040 00:00:00 GMT");
  assert.deepEqual(await response.json(), {
    error: "GitHub limited new requests. Try again after 2040-01-01 00:00:00 UTC.",
    retryAt: "2040-01-01T00:00:00.000Z",
  });
  assert.equal(requestCount, 1);
});

test("returns official context for a visible historical achievement", async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : input.url;

    if (url === "https://api.github.com/users/octocat") {
      return Response.json({
        login: "octocat",
        name: "The Octocat",
        bio: null,
        avatar_url: "https://avatars.githubusercontent.com/u/583231",
        html_url: "https://github.com/octocat",
        followers: 100,
        following: 2,
        public_repos: 8,
      });
    }
    if (url.startsWith("https://api.github.com/search/repositories")) {
      return Response.json({ items: [] });
    }
    if (url.startsWith("https://api.github.com/search/issues")) {
      return Response.json({ total_count: 0 });
    }
    if (url === "https://github.com/octocat") {
      return new Response(`
        <meta property="profile:username" content="octocat" />
        <a href="/octocat?achievement=mars-2020-contributor&amp;tab=achievements">
          <img alt="Achievement: Mars 2020 Contributor">
        </a>
        <a href="/hubot?achievement=pull-shark&amp;tab=achievements">
          <img alt="Achievement: Pull Shark">
        </a>`);
    }

    return new Response("Unexpected request", { status: 500 });
  };

  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/api/audit?login=octocat"),
    environment,
    executionContext,
  );

  assert.equal(response.status, 200);
  const audit = await response.json();
  assert.equal(audit.visibleAchievementCount, 1);
  const historical = audit.achievements.find((item) => item.slug === "mars-2020-contributor");
  assert.equal(historical.catalogStatus, "modeled");
  assert.equal(historical.earningStatus, "historical");
  assert.equal(historical.nextThreshold, null);
  assert.equal(historical.progressLabel, "historical recognition confirmed");
  assert.match(historical.documentationUrl, /^https:\/\/docs\.github\.com\//);
});

test("selects the top repository from a star-sorted search across the full profile", async (context) => {
  const originalFetch = globalThis.fetch;
  const requestedUrls = [];
  let page = '<meta property="profile:username" content="prolific-user" />';
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    requestedUrls.push(url);

    if (url.startsWith("https://api.github.com/")) {
      assert.equal(init?.headers?.["X-GitHub-Api-Version"], "2026-03-10");
    }
    if (url === "https://api.github.com/users/prolific-user") {
      return Response.json({
        login: "prolific-user",
        name: "Prolific User",
        bio: null,
        avatar_url: "https://avatars.githubusercontent.com/u/1",
        html_url: "https://github.com/prolific-user",
        followers: 10,
        following: 2,
        public_repos: 240,
      });
    }
    if (url.startsWith("https://api.github.com/search/repositories")) {
      const search = new URL(url);
      assert.equal(search.searchParams.get("q"), "user:prolific-user fork:false");
      assert.equal(search.searchParams.get("sort"), "stars");
      assert.equal(search.searchParams.get("order"), "desc");
      assert.equal(search.searchParams.get("per_page"), "1");
      return Response.json({
        items: [{
          name: "older-breakout-project",
          description: "The strongest public project",
          stargazers_count: 987,
          forks_count: 42,
          html_url: "https://github.com/prolific-user/older-breakout-project",
        }],
      });
    }
    if (url.startsWith("https://api.github.com/search/issues")) {
      return Response.json({ total_count: 17 });
    }
    if (url === "https://github.com/prolific-user") return new Response(page);

    return new Response("Unexpected request", { status: 500 });
  };

  const worker = await loadWorker();
  const response = await worker.fetch(
    new Request("http://localhost/api/audit?login=prolific-user"),
    environment,
    executionContext,
  );

  assert.equal(response.status, 200);
  const audit = await response.json();
  assert.deepEqual(audit.metrics.topRepository, {
    name: "older-breakout-project",
    description: "The strongest public project",
    stars: 987,
    forks: 42,
    url: "https://github.com/prolific-user/older-breakout-project",
  });
  assert.deepEqual(audit.sourceDiagnostics, {
    achievements: null,
    mergedPullRequests: null,
    repositories: null,
  });
  assert.equal(audit.visibleAchievementCount, 0);
  assert.equal(
    requestedUrls.some((url) => url.includes("/users/prolific-user/repos")),
    false,
  );

  // A page that is not the profile says nothing about its badges, least of all that there are none.
  page = "<title>Sign in to GitHub</title>";
  const signedOut = await (await worker.fetch(
    new Request("http://localhost/api/audit?login=prolific-user"),
    environment,
    executionContext,
  )).json();
  assert.equal(signedOut.visibleAchievementCount, null);
  assert.equal(signedOut.sourceDiagnostics.achievements.reason, "invalid-response");
});
