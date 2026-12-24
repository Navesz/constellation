"use client";

import Link from "next/link";
import { AUDIT_SCHEMA_VERSION } from "@/lib/achievements";
import { AUDIT_EXPORT_SCHEMA_PATH, AUDIT_EXPORT_VERSION } from "@/lib/audit-export";
import { AUDIT_SCHEMA_PATH } from "@/lib/audit-schema";
import { DEPLOYMENT_KIND } from "@/lib/deployment";
import { API_DOCS_PATH, OPENAPI_PATH, STATUS_PATH } from "@/lib/openapi";
import { PUBLIC_SITE_URL, STATIC_CONTRACT_PATHS, sitePath } from "@/lib/site";
import { LanguageSwitch, Prose, useLanguage } from "../language";
import { REPOSITORY_URL } from "../site-nav";
import { ExportValidator } from "./export-validator";

const HAS_API = DEPLOYMENT_KIND === "server";
const API_BASE = HAS_API ? PUBLIC_SITE_URL : "http://localhost:3000";
const GET = "GET";
const GET_HEAD = "GET · HEAD";
const AUDIT_EXAMPLE = "/api/audit?login=octocat";

const curlExample = `curl --get \\
  --data-urlencode "login=octocat" \\
  "http://localhost:3000/api/audit"`;

const browserExample = (noReference: string) => `const response = await fetch(
  "/api/audit?login=octocat"
);
const requestId = response.headers.get(
  "X-Constellation-Request-Id"
);

if (!response.ok) {
  const problem = await response.json();
  throw new Error(
    problem.error + " [" + (requestId ?? "${noReference}") + "]"
  );
}

const schemaVersion = response.headers.get(
  "X-Constellation-Schema-Version"
);
const audit = await response.json();`;

const statusExample = `{
  "status": "ok",
  "service": "constellation",
  "auditSchemaVersion": ${AUDIT_SCHEMA_VERSION},
  "auditExportVersion": ${AUDIT_EXPORT_VERSION},
  "dependencies": {
    "github": "not-checked"
  },
  "contracts": {
    "auditSchema": "https://example.test/api/audit/schema/2",
    "exportSchema": "https://example.test/api/export/schema/${AUDIT_EXPORT_VERSION}",
    "openApi": "https://example.test/api/openapi.json",
    "documentation": "https://example.test/docs"
  },
  "checkedAt": "2026-07-31T12:00:00.000Z"
}`;

export function Guide() {
  const { locale, words } = useLanguage();
  const { docs, site } = words;
  const { contracts, quickstart, responses, routes, status } = docs;
  return (
    <main className="docs-shell" lang={locale}>
      <a className="skip-link" href="#main-content">{site.skip}</a>
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      <nav className="site-nav" aria-label={docs.menu}>
        <Link className="brand" href="/" aria-label={docs.home}>
          <span className="brand-mark" aria-hidden="true">✦</span>
          <span translate="no">Constellation</span>
        </Link>
        <div className="nav-actions">
          <Link className="nav-link nav-link-wide" href="/">{docs.open}</Link>
          <a className="nav-link" href={REPOSITORY_URL} target="_blank" rel="noreferrer">
            {docs.code} <span aria-hidden="true">↗</span>
          </a>
          <LanguageSwitch />
        </div>
      </nav>

      <article className="docs-page">
        <header className="docs-hero">
          <div>
            <p className="kicker"><span /> {docs.kind(AUDIT_SCHEMA_VERSION)}</p>
            <h1 id="main-content" tabIndex={-1}>{docs.heading}</h1>
            <p>{docs.lede}</p>
          </div>
          <dl className="docs-contract-card">
            <div><dt>{docs.card.base}</dt><dd>{API_BASE}</dd></div>
            <div><dt>{docs.card.format}</dt><dd>{docs.card.formatValue}</dd></div>
            <div><dt>{docs.card.access}</dt><dd>{HAS_API ? docs.card.accessServer : docs.card.accessStatic}</dd></div>
            <div><dt>{docs.card.cors}</dt><dd>{docs.card.corsValue}</dd></div>
          </dl>
        </header>

        {HAS_API ? null : (
          <p className="docs-static-note"><Prose>{docs.staticNote}</Prose></p>
        )}

        <section className="docs-section docs-quickstart" aria-labelledby="quickstart-title">
          <div>
            <p className="eyebrow">{quickstart.kind}</p>
            <h2 id="quickstart-title">{quickstart.title}</h2>
            <p>{quickstart.text}{HAS_API ? ` ${quickstart.privateSession}` : null}</p>
            <p><Prose>{quickstart.language}</Prose></p>
          </div>
          <pre aria-label={quickstart.example}><code>{curlExample}</code></pre>
        </section>

        <section className="docs-section" aria-labelledby="routes-title">
          <div className="docs-section-heading">
            <div>
              <p className="eyebrow">{routes.kind}</p>
              <h2 id="routes-title">{routes.title}</h2>
            </div>
            <p>{routes.note}</p>
          </div>
          <div className="docs-route-grid">
            <article><span>{GET}</span><code>{AUDIT_EXAMPLE}</code><p>{routes.audit}</p></article>
            <article><span>{GET_HEAD}</span><code>{AUDIT_SCHEMA_PATH}</code><p>{routes.schema}</p></article>
            <article><span>{GET_HEAD}</span><code>{AUDIT_EXPORT_SCHEMA_PATH}</code><p>{routes.exportSchema}</p></article>
            <article><span>{GET_HEAD}</span><code>{OPENAPI_PATH}</code><p>{routes.openApi}</p></article>
            <article><span>{GET}</span><code>{API_DOCS_PATH}</code><p>{routes.docs}</p></article>
            <article className="docs-route-wide"><span>{GET_HEAD}</span><code>{STATUS_PATH}</code><p>{routes.status}</p></article>
          </div>
        </section>

        <section className="docs-section docs-contracts" aria-labelledby="contracts-title">
          <div>
            <p className="eyebrow">{contracts.kind}</p>
            <h2 id="contracts-title">{contracts.title}</h2>
            <p><Prose>{contracts.links}</Prose></p>
            <p><Prose>{contracts.etag}</Prose></p>
            <p><Prose>{contracts.requestId}</Prose></p>
            <p><Prose>{contracts.head}</Prose></p>
            <div className="docs-contract-links">
              <a href={HAS_API ? OPENAPI_PATH : sitePath(STATIC_CONTRACT_PATHS.openApi)}>{contracts.openOpenApi} <span aria-hidden="true">↗</span></a>
              <a href={HAS_API ? AUDIT_SCHEMA_PATH : sitePath(STATIC_CONTRACT_PATHS.auditSchema)}>{contracts.openSchema} <span aria-hidden="true">↗</span></a>
              <a href={HAS_API ? AUDIT_EXPORT_SCHEMA_PATH : sitePath(STATIC_CONTRACT_PATHS.exportSchema)}>{contracts.openExportSchema} <span aria-hidden="true">↗</span></a>
              {HAS_API ? <a href={STATUS_PATH}>{contracts.openStatus} <span aria-hidden="true">↗</span></a> : null}
            </div>
          </div>
          <pre aria-label={contracts.example}><code>{browserExample(contracts.noReference)}</code></pre>
        </section>

        <ExportValidator />

        <section className="docs-section" aria-labelledby="responses-title">
          <div className="docs-section-heading">
            <div>
              <p className="eyebrow">{responses.kind}</p>
              <h2 id="responses-title">{responses.title}</h2>
            </div>
            <p><Prose>{responses.note}</Prose></p>
          </div>
          <div className="docs-response-table-wrap">
            <table className="docs-response-table">
              <thead><tr><th>{responses.columns.http}</th><th>{responses.columns.meaning}</th><th>{responses.columns.action}</th></tr></thead>
              <tbody>
                {responses.states.map(([code, meaning, action]) => (
                  <tr key={code}><td><code>{code}</code></td><td>{meaning}</td><td>{action}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="docs-section docs-quickstart" aria-labelledby="status-title">
          <div>
            <p className="eyebrow">{status.kind}</p>
            <h2 id="status-title">{status.title}</h2>
            <p><Prose>{status.text}</Prose></p>
          </div>
          <pre aria-label={status.example}><code>{statusExample}</code></pre>
        </section>

        <section className="docs-principles" aria-labelledby="principles-title">
          <div>
            <p className="eyebrow">{docs.limits.kind}</p>
            <h2 id="principles-title">{docs.limits.title}</h2>
          </div>
          <ul>
            <li><Prose>{HAS_API ? docs.limits.publicDataPrivate : docs.limits.publicData}</Prose></li>
            {docs.limits.items.map((item) => <li key={item}><Prose>{item}</Prose></li>)}
          </ul>
        </section>
      </article>

      <footer>
        <span>{docs.footer}</span>
        <Link href="/">{docs.back}</Link>
      </footer>
    </main>
  );
}
