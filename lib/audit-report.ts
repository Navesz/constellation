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
import { githubAchievementDetailUrl } from "./github-profile.ts";
import { formatChange, formatCount } from "./i18n/format.ts";
import type { Locale } from "./i18n/locale.ts";
import { wordsFor, type Words } from "./i18n/words.ts";
import { compareProfiles } from "./profile-comparison.ts";

export type AuditReportOptions = {
  /** Its own sentences are printed as they are: localizeAudit puts them in the same language. */
  audit: AuditResponse;
  comparison?: AuditResponse | null;
  shareUrl: string;
  locale: Locale;
};

function escapeMarkdown(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/[\r\n]+/g, " ")
    .replace(/([|`*_\[\]<>])/g, "\\$1")
    .trim();
}

/** The names of the signals are written for the middle of a sentence. */
function heading(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatGeneratedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return escapeMarkdown(value);
  return `${date.toISOString().replace("T", " ").replace(".000Z", " UTC")}`;
}

export function reportStatus(achievement: AchievementProgress, { report }: Words) {
  if (achievement.badgeStatus === "unavailable") return report.status.unavailable;
  if (achievement.earningStatus === "historical") {
    return achievement.unlocked ? report.status.historicalVisible : report.status.historicalClosed;
  }
  return achievement.unlocked ? report.status.visible(achievement.tier) : report.status.notVisible;
}

/** The six signals of one profile; null where the source did not answer. */
export function reportSignals({ metrics, profile, sources, visibleAchievementCount }: AuditResponse, words: Words) {
  const { signals } = words;
  return [
    [signals.visibleAchievements, sources.achievements === "available" ? visibleAchievementCount : null],
    [signals.mergedPullRequests, sources.mergedPullRequests === "available" ? metrics.mergedPullRequests : null],
    [signals.topRepositoryStars, sources.repositories === "available" ? metrics.topRepository?.stars ?? 0 : null],
    [signals.publicRepositories, profile.publicRepos],
    [signals.followers, profile.followers],
    [signals.following, profile.following],
  ].map(([label, value]) => ({ label: heading(label as string), value: value as number | null }));
}

export function reportWarnings({ audit, comparison }: AuditReportOptions, { report }: Words) {
  return [
    ...audit.warnings,
    ...(comparison?.warnings ?? []).map((warning) =>
      report.comparisonWarning(comparison?.profile.login ?? "", warning)),
  ];
}

export function auditReportFilename(login: string, comparisonLogin?: string | null) {
  return constellationExportFilename(login, comparisonLogin, "md");
}

export function buildAuditMarkdown(options: AuditReportOptions) {
  const { audit, comparison, shareUrl, locale } = options;
  const { profile, sources, metrics } = audit;
  const words = wordsFor(locale);
  const { report } = words;
  const count = (value: number | null) => (value === null ? report.unavailable : formatCount(value, locale));
  const change = (value: number | null) => (value === null ? report.unavailable : formatChange(value, locale));

  function achievementLine(achievement: AchievementProgress) {
    const details = [
      reportStatus(achievement, words),
      escapeMarkdown(achievement.progressLabel),
      escapeMarkdown(achievement.confidenceLabel),
      escapeMarkdown(achievementCriteriaLabel(achievement, locale)),
    ];
    const detailUrl = achievement.unlocked
      ? githubAchievementDetailUrl(profile.login, achievement.slug)
      : null;
    if (detailUrl) details.push(`[${report.events}](${detailUrl})`);
    if (achievement.documentationUrl) details.push(`[${report.context}](${achievement.documentationUrl})`);
    return `- **${escapeMarkdown(achievement.name)}** — ${details.join(" · ")}`;
  }

  function evidenceTable(subject: AuditResponse) {
    return [
      `| ${report.source} | ${report.method} | ${report.state} | ${report.result} | ${report.evidence} |`,
      "| --- | --- | --- | --- | --- |",
      ...buildAuditEvidenceSources(subject, locale).map((source) => (
        `| ${escapeMarkdown(source.label)} | ${escapeMarkdown(source.method)} | ${source.status === "available" ? report.available : report.unavailable} | ${escapeMarkdown(source.result)} | [${escapeMarkdown(source.urlLabel)}](${source.url}) |`
      )),
    ];
  }

  const milestone = selectClosestMilestone(audit.achievements);
  const warnings = reportWarnings(options, words);
  const lines = [
    `# Constellation — @${escapeMarkdown(profile.login)}`,
    "",
    `> ${report.generated(formatGeneratedAt(audit.generatedAt))}`,
    "",
    `[${report.openProfile}](${profile.htmlUrl}) · [${report.openAudit}](${shareUrl})`,
    "",
    `## ${report.signals}`,
    "",
    `| ${report.signal} | ${report.value} |`,
    "| --- | ---: |",
    ...reportSignals(audit, words).map(({ label, value }) => `| ${label} | ${count(value)} |`),
  ];

  if (sources.repositories === "available" && metrics.topRepository) {
    lines.push(
      "",
      `## ${report.topProject}`,
      "",
      `### [${escapeMarkdown(metrics.topRepository.name)}](${metrics.topRepository.url})`,
      "",
      `${count(metrics.topRepository.stars)} ${report.stars} · ${count(metrics.topRepository.forks)} ${report.forks}`,
    );
    if (metrics.topRepository.description) {
      lines.push("", escapeMarkdown(metrics.topRepository.description));
    }
  }

  lines.push("", `## ${report.sources}`, "", ...evidenceTable(audit));

  lines.push(
    "",
    `## ${report.achievements}`,
    "",
    `> ${report.catalog(ACHIEVEMENT_CATALOG_REVIEWED_AT)} [${report.officialContext}](${GITHUB_ACHIEVEMENTS_REFERENCE_URL}).`,
    "",
  );
  if (audit.achievements.length > 0) {
    lines.push(...audit.achievements.map(achievementLine));
  } else {
    lines.push(sources.achievements === "unavailable" ? report.achievementsUnavailable : report.noAchievements);
  }

  lines.push("", `## ${report.closest}`, "");
  if (milestone) {
    lines.push(
      `**${escapeMarkdown(milestone.name)}** — ${escapeMarkdown(milestone.progressLabel)}`,
      "",
      report.next(milestone.nextThreshold, escapeMarkdown(milestone.nextAction)),
      "",
      `_${report.readingConfidence(escapeMarkdown(milestone.confidenceLabel))}_`,
    );
  } else {
    lines.push(report.noMilestone);
  }

  if (comparison) {
    const result = compareProfiles(audit, comparison, locale);
    const [first, second] = [profile.login, comparison.profile.login].map(escapeMarkdown);
    lines.push(
      "",
      `## ${report.comparisonWith(second)}`,
      "",
      report.deltaOf(second, first),
      "",
      `| ${report.signal} | @${first} | @${second} | ${report.delta} |`,
      "| --- | ---: | ---: | ---: |",
      ...result.metrics.map((metric) =>
        `| ${escapeMarkdown(metric.label)} | ${count(metric.primary)} | ${count(metric.secondary)} | ${change(metric.difference)} |`
      ),
      "",
      [
        `${report.sharedAchievements}: **${count(result.sharedUnlocked)}**.`,
        `${report.exclusive(first)}: **${count(result.primaryOnlyUnlocked?.length ?? null)}**.`,
        `${report.exclusive(second)}: **${count(result.secondaryOnlyUnlocked?.length ?? null)}**.`,
      ].join(" "),
      "",
      `### ${report.sourcesOf(second)}`,
      "",
      ...evidenceTable(comparison),
    );
  }

  if (warnings.length > 0) {
    lines.push("", `## ${report.limits}`, "", ...warnings.map((warning) => `- ${escapeMarkdown(warning)}`));
  }

  lines.push("", "---", "", report.footer, "");

  return lines.join("\n");
}
