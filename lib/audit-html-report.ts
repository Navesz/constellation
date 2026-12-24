import {
  ACHIEVEMENT_CATALOG_REVIEWED_AT,
  GITHUB_ACHIEVEMENTS_REFERENCE_URL,
  achievementCriteriaLabel,
  selectClosestMilestone,
  type AchievementProgress,
  type AuditResponse,
} from "./achievements.ts";
import { buildAuditEvidenceSources } from "./audit-sources.ts";
import { constellationExportFilename } from "./export-filename.ts";
import { reportSignals, reportStatus, reportWarnings, type AuditReportOptions } from "./audit-report.ts";
import { githubAchievementDetailUrl } from "./github-profile.ts";
import { formatChange, formatCount } from "./i18n/format.ts";
import { wordsFor } from "./i18n/words.ts";
import { compareProfiles } from "./profile-comparison.ts";

function escapeHtml(value: string | number) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeWebUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? escapeHtml(url.toString())
      : null;
  } catch {
    return null;
  }
}

function link(label: string, url: string) {
  const safeUrl = safeWebUrl(url);
  return safeUrl
    ? `<a href="${safeUrl}" rel="noreferrer noopener">${escapeHtml(label)}</a>`
    : `<span>${escapeHtml(label)}</span>`;
}

function formatGeneratedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toISOString().replace("T", " ").replace(".000Z", " UTC");
}

export function auditHtmlReportFilename(login: string, comparisonLogin?: string | null) {
  return constellationExportFilename(login, comparisonLogin, "html");
}

export function buildAuditHtml(options: AuditReportOptions) {
  const { audit, comparison, shareUrl, locale } = options;
  const { profile, sources, metrics } = audit;
  const words = wordsFor(locale);
  const { report } = words;
  const count = (value: number | null) =>
    escapeHtml(value === null ? report.unavailable : formatCount(value, locale));
  const change = (value: number | null) =>
    escapeHtml(value === null ? report.unavailable : formatChange(value, locale));
  const headings = (names: string[]) =>
    `<thead><tr>${names.map((name) => `<th>${escapeHtml(name)}</th>`).join("")}</tr></thead>`;

  function renderEvidenceTable(subject: AuditResponse, heading: string) {
    const rows = buildAuditEvidenceSources(subject, locale).map((source) => `
          <tr>
            <th scope="row">${escapeHtml(source.label)}</th>
            <td>${escapeHtml(source.method)}</td>
            <td><span class="status status-${source.status}">${escapeHtml(source.status === "available" ? report.available : report.unavailable)}</span></td>
            <td>${escapeHtml(source.result)}</td>
            <td>${link(source.urlLabel, source.url)}</td>
          </tr>`).join("");

    return `
      <section>
        <h2>${escapeHtml(heading)}</h2>
        <div class="table-wrap">
          <table>
            ${headings([report.source, report.method, report.state, report.result, report.evidence])}
            <tbody>${rows}</tbody>
          </table>
        </div>
      </section>`;
  }

  function renderAchievement(achievement: AchievementProgress) {
    const eventUrl = achievement.unlocked
      ? githubAchievementDetailUrl(profile.login, achievement.slug)
      : null;
    const links = [
      eventUrl ? link(report.events, eventUrl) : null,
      achievement.documentationUrl ? link(report.context, achievement.documentationUrl) : null,
    ].filter(Boolean).join(" · ");

    return `
          <article class="achievement">
            <div class="achievement-heading">
              <h3>${escapeHtml(achievement.name)}</h3>
              <span>${escapeHtml(reportStatus(achievement, words))}</span>
            </div>
            <p>${escapeHtml(achievement.description)}</p>
            <dl>
              <div><dt>${escapeHtml(report.progress)}</dt><dd>${escapeHtml(achievement.progressLabel)}</dd></div>
              <div><dt>${escapeHtml(report.confidence)}</dt><dd>${escapeHtml(achievement.confidenceLabel)}</dd></div>
              <div><dt>${escapeHtml(report.criteria)}</dt><dd>${escapeHtml(achievementCriteriaLabel(achievement, locale))}</dd></div>
            </dl>
            ${links ? `<p class="links">${links}</p>` : ""}
          </article>`;
  }

  const milestone = selectClosestMilestone(audit.achievements);
  const warnings = reportWarnings(options, words);
  const signals = reportSignals(audit, words).map(({ label, value }) =>
    `<article class="metric"><span>${escapeHtml(label)}</span><strong>${count(value)}</strong></article>`);
  const achievements = audit.achievements.length > 0
    ? audit.achievements.map(renderAchievement).join("")
    : `<p>${escapeHtml(sources.achievements === "unavailable"
      ? report.achievementsUnavailable
      : report.noAchievements)}</p>`;
  const profileName = profile.name
    ? `<p class="profile-name">${escapeHtml(profile.name)}</p>`
    : "";
  const profileBio = profile.bio
    ? `<p class="profile-bio">${escapeHtml(profile.bio)}</p>`
    : "";
  const repository = sources.repositories === "available" && metrics.topRepository
    ? `
      <section>
        <p class="eyebrow">${escapeHtml(report.topProject.toLocaleLowerCase(locale))}</p>
        <h2>${link(metrics.topRepository.name, metrics.topRepository.url)}</h2>
        <p><strong>${count(metrics.topRepository.stars)}</strong> ${escapeHtml(report.stars)} · <strong>${count(metrics.topRepository.forks)}</strong> ${escapeHtml(report.forks)}</p>
        ${metrics.topRepository.description ? `<p>${escapeHtml(metrics.topRepository.description)}</p>` : ""}
      </section>`
    : "";
  const milestoneSection = milestone
    ? `
        <article class="milestone">
          <h3>${escapeHtml(milestone.name)}</h3>
          <p><strong>${escapeHtml(milestone.progressLabel)}</strong></p>
          <p>${escapeHtml(report.next(milestone.nextThreshold, milestone.nextAction))}</p>
          <small>${escapeHtml(report.readingConfidence(milestone.confidenceLabel))}</small>
        </article>`
    : `<p>${escapeHtml(report.noMilestone)}</p>`;
  let comparisonSection = "";

  if (comparison) {
    const result = compareProfiles(audit, comparison, locale);
    const [first, second] = [profile.login, comparison.profile.login];
    const metricRows = result.metrics.map((metric) => `
            <tr>
              <th scope="row">${escapeHtml(metric.label)}</th>
              <td>${count(metric.primary)}</td>
              <td>${count(metric.secondary)}</td>
              <td>${change(metric.difference)}</td>
            </tr>`).join("");
    comparisonSection = `
      <section>
        <p class="eyebrow">${escapeHtml(report.comparison)}</p>
        <h2>@${escapeHtml(first)} × @${escapeHtml(second)}</h2>
        <p>${escapeHtml(report.deltaOf(second, first))}</p>
        <div class="table-wrap">
          <table>
            ${headings([report.signal, `@${first}`, `@${second}`, report.delta])}
            <tbody>${metricRows}</tbody>
          </table>
        </div>
        <p>${escapeHtml(report.sharedAchievements)}: <strong>${count(result.sharedUnlocked)}</strong>. ${escapeHtml(report.exclusive(first))}: <strong>${count(result.primaryOnlyUnlocked?.length ?? null)}</strong>. ${escapeHtml(report.exclusive(second))}: <strong>${count(result.secondaryOnlyUnlocked?.length ?? null)}</strong>.</p>
      </section>
      ${renderEvidenceTable(comparison, report.sourcesOf(second))}`;
  }

  const warningsSection = warnings.length > 0
    ? `
      <section>
        <h2>${escapeHtml(report.limits)}</h2>
        <ul>${warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul>
      </section>`
    : "";

  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Constellation — @${escapeHtml(profile.login)}</title>
  <style>
    :root { color-scheme: light; --ink: #17201d; --muted: #5f6c66; --line: #cbd5d0; --paper: #f5f3ea; --card: #fffef8; --accent: #32654b; --warn: #7f3f24; }
    * { box-sizing: border-box; }
    body { margin: 0; color: var(--ink); background: var(--paper); font: 16px/1.55 ui-sans-serif, system-ui, sans-serif; }
    main { width: min(1040px, calc(100% - 32px)); margin: 0 auto; padding: 64px 0; }
    header, section { padding: 28px 0; border-bottom: 1px solid var(--line); }
    h1, h2, h3, p { margin-top: 0; }
    h1 { margin-bottom: 4px; font-size: clamp(2.2rem, 7vw, 5rem); letter-spacing: -0.06em; line-height: .95; }
    h2 { margin-bottom: 18px; font-size: 1.55rem; }
    h3 { margin-bottom: 6px; }
    a { color: var(--accent); text-underline-offset: 3px; }
    .eyebrow, dt { color: var(--muted); font-size: .75rem; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
    .profile-name { margin: 12px 0 0; font-size: 1.25rem; font-weight: 700; }
    .profile-bio { max-width: 680px; color: var(--muted); }
    .lead { max-width: 760px; color: var(--muted); }
    .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px; overflow: hidden; border: 1px solid var(--line); background: var(--line); }
    .metric { min-height: 120px; padding: 18px; background: var(--card); }
    .metric span { display: block; min-height: 44px; color: var(--muted); }
    .metric strong { display: block; font-size: 1.8rem; }
    .achievements { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
    .achievement, .milestone { break-inside: avoid; padding: 20px; border: 1px solid var(--line); background: var(--card); }
    .achievement-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
    .achievement-heading span { color: var(--muted); font-size: .78rem; }
    dl { margin-bottom: 0; }
    dl div { display: grid; grid-template-columns: 110px 1fr; gap: 12px; margin-top: 7px; }
    dd { margin: 0; }
    .links { margin: 14px 0 0; font-size: .85rem; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: .9rem; }
    th, td { padding: 10px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
    thead th { color: var(--muted); font-size: .75rem; letter-spacing: .08em; text-transform: uppercase; }
    .status { white-space: nowrap; }
    .status-unavailable { color: var(--warn); }
    footer { padding-top: 28px; color: var(--muted); font-size: .85rem; }
    @media (max-width: 720px) { .metrics, .achievements { grid-template-columns: 1fr; } .achievement-heading { display: block; } }
    @media print { body { background: white; font-size: 11pt; } main { width: 100%; padding: 0; } a { color: inherit; } .metrics { grid-template-columns: repeat(3, 1fr); } section { break-before: auto; } }
  </style>
</head>
<body>
  <main>
    <header>
      <p class="eyebrow">${escapeHtml(report.kind)}</p>
      <h1>@${escapeHtml(profile.login)}</h1>
      ${profileName}
      ${profileBio}
      <p class="lead">${escapeHtml(report.generatedShort(formatGeneratedAt(audit.generatedAt)))}</p>
      <p>${link(report.openProfile, profile.htmlUrl)} · ${link(report.openAudit, shareUrl)}</p>
    </header>
    <section>
      <h2>${escapeHtml(report.signals)}</h2>
      <div class="metrics">
        ${signals.join("\n        ")}
      </div>
    </section>
    ${repository}
    ${renderEvidenceTable(audit, report.sources)}
    <section>
      <h2>${escapeHtml(report.achievements)}</h2>
      <p class="lead">${escapeHtml(report.catalog(ACHIEVEMENT_CATALOG_REVIEWED_AT))} ${link(report.officialContext, GITHUB_ACHIEVEMENTS_REFERENCE_URL)}.</p>
      <div class="achievements">${achievements}</div>
    </section>
    <section>
      <h2>${escapeHtml(report.closest)}</h2>
      ${milestoneSection}
    </section>
    ${comparisonSection}
    ${warningsSection}
    <footer>${escapeHtml(`${report.footer} ${report.selfContained}`)}</footer>
  </main>
</body>
</html>
`;
}
