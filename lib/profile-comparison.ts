import type { AchievementProgress } from "./achievements.ts";
import { normalizeGitHubLogin } from "./github-profile.ts";
import type { Locale } from "./i18n/locale.ts";
import { wordsFor } from "./i18n/words.ts";

export type ComparisonMetricId =
  | "visibleAchievements"
  | "mergedPullRequests"
  | "topRepositoryStars"
  | "followers"
  | "following"
  | "publicRepositories";

export type ComparisonMetric = {
  id: ComparisonMetricId;
  label: string;
  primary: number | null;
  secondary: number | null;
  difference: number | null;
  leader: "primary" | "secondary" | "tie" | "unknown";
};

export type ComparisonAchievementState = {
  unlocked: boolean;
  tier: number;
  current: number | null;
  nextThreshold: number | null;
  badgeStatus: "visible" | "not-visible" | "unavailable";
  measurementKind: AchievementProgress["measurementKind"];
  earningStatus: AchievementProgress["earningStatus"];
};

export type ComparisonAchievement = {
  slug: string;
  name: string;
  primary: ComparisonAchievementState;
  secondary: ComparisonAchievementState;
};

export type ProfileComparison = {
  metrics: ComparisonMetric[];
  achievements: ComparisonAchievement[];
  /** Null when the badges of a profile were not read: nobody knows what the two share. */
  sharedUnlocked: number | null;
  primaryOnlyUnlocked: string[] | null;
  secondaryOnlyUnlocked: string[] | null;
};

type ComparableAudit = {
  profile: {
    followers: number;
    following: number;
    publicRepos: number;
  };
  metrics: {
    mergedPullRequests: number | null;
    topRepository: { stars: number } | null;
  };
  sources: {
    repositories: "available" | "unavailable";
  };
  visibleAchievementCount: number | null;
  achievements: Array<{
    slug: string;
    name: string;
    unlocked: boolean;
    tier: number;
    current: number | null;
    nextThreshold: number | null;
    badgeStatus: "visible" | "not-visible" | "unavailable";
    measurementKind: AchievementProgress["measurementKind"];
    earningStatus: AchievementProgress["earningStatus"];
  }>;
};

export function buildProfileComparisonPath(
  primaryLogin: string,
  secondaryLogin: string,
) {
  const primary = normalizeGitHubLogin(primaryLogin);
  const secondary = normalizeGitHubLogin(secondaryLogin);
  if (!primary || !secondary || primary.toLowerCase() === secondary.toLowerCase()) {
    throw new Error("A comparison needs two valid, different logins.");
  }

  const parameters = new URLSearchParams({
    login: primary,
    compare: secondary,
  });
  return `/?${parameters.toString()}`;
}

function exportNamePart(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "profile";
}

export function profileComparisonCsvFilename(
  primaryLogin: string,
  secondaryLogin: string,
  exportedAt: string,
) {
  const parsedDate = new Date(exportedAt);
  const date = Number.isNaN(parsedDate.getTime()) ? "export" : parsedDate.toISOString().slice(0, 10);
  return `constellation-comparison-${exportNamePart(primaryLogin)}-vs-${exportNamePart(secondaryLogin)}-${date}.csv`;
}

function metric(
  id: ComparisonMetricId,
  label: string,
  primary: number | null,
  secondary: number | null,
): ComparisonMetric {
  if (primary === null || secondary === null) {
    return { id, label, primary, secondary, difference: null, leader: "unknown" };
  }

  const difference = secondary - primary;
  const leader = difference === 0 ? "tie" : difference > 0 ? "secondary" : "primary";
  return { id, label, primary, secondary, difference, leader };
}

function repositoryStars(audit: ComparableAudit) {
  return audit.sources.repositories === "available" ? audit.metrics.topRepository?.stars ?? 0 : null;
}

function achievementState(
  achievement: ComparableAudit["achievements"][number] | undefined,
): ComparisonAchievementState {
  return achievement
    ? {
        unlocked: achievement.unlocked,
        tier: achievement.tier,
        current: achievement.current,
        nextThreshold: achievement.nextThreshold,
        badgeStatus: achievement.badgeStatus,
        measurementKind: achievement.measurementKind,
        earningStatus: achievement.earningStatus,
      }
    : {
        unlocked: false,
        tier: 0,
        current: null,
        nextThreshold: null,
        badgeStatus: "unavailable",
        measurementKind: "unavailable",
        earningStatus: "unknown",
      };
}

export function comparisonAchievementLabel(state: ComparisonAchievementState, locale: Locale) {
  const words = wordsFor(locale).comparison.state;
  if (state.badgeStatus === "unavailable") return words.unavailable;
  if (state.earningStatus === "historical") {
    return state.unlocked ? words.historicalVisible : words.historicalClosed;
  }
  if (state.unlocked) return words.level(state.tier);
  if (state.measurementKind === "not-public" || state.current === null) return words.notPublic;
  if (state.nextThreshold) return words.towards(state.current, state.nextThreshold);
  if (state.measurementKind === "measured") return words.measured(state.current);
  return words.notVisible;
}

function csvCell(value: string | number | null) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);

  const safeValue = /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safeValue) ? `"${safeValue.replace(/"/g, '""')}"` : safeValue;
}

export function serializeProfileComparisonCsv(
  primaryLogin: string,
  secondaryLogin: string,
  comparison: ProfileComparison,
  locale: Locale,
) {
  const header = [
    "section",
    "signal",
    "primary_login",
    "primary_value",
    "secondary_login",
    "secondary_value",
    "secondary_minus_primary",
  ];
  const metricRows = comparison.metrics.map((metric) => [
    "metric",
    metric.label,
    primaryLogin,
    metric.primary,
    secondaryLogin,
    metric.secondary,
    metric.difference,
  ]);
  const achievementRows = comparison.achievements.map((achievement) => [
    "achievement",
    achievement.name,
    primaryLogin,
    comparisonAchievementLabel(achievement.primary, locale),
    secondaryLogin,
    comparisonAchievementLabel(achievement.secondary, locale),
    null,
  ]);

  return `\uFEFF${[header, ...metricRows, ...achievementRows]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n")}\r\n`;
}

export function compareProfiles(
  primary: ComparableAudit,
  secondary: ComparableAudit,
  locale: Locale,
): ProfileComparison {
  const { signals } = wordsFor(locale);
  const secondaryBySlug = new Map(secondary.achievements.map((achievement) => [achievement.slug, achievement]));
  const allAchievements = new Map(
    [...primary.achievements, ...secondary.achievements].map((achievement) => [achievement.slug, achievement.name]),
  );
  const achievements = [...allAchievements].map(([slug, name]) => {
    const primaryAchievement = primary.achievements.find((achievement) => achievement.slug === slug);
    const secondaryAchievement = secondaryBySlug.get(slug);

    return {
      slug,
      name,
      primary: achievementState(primaryAchievement),
      secondary: achievementState(secondaryAchievement),
    };
  });
  const bothRead = primary.visibleAchievementCount !== null && secondary.visibleAchievementCount !== null;
  const unlockedOn = (onPrimary: boolean, onSecondary: boolean) => (bothRead
    ? achievements
        .filter((achievement) =>
          achievement.primary.unlocked === onPrimary && achievement.secondary.unlocked === onSecondary)
        .map((achievement) => achievement.slug)
    : null);

  const compared = (id: ComparisonMetricId, read: (audit: ComparableAudit) => number | null) =>
    metric(id, signals[id], read(primary), read(secondary));

  return {
    metrics: [
      compared("visibleAchievements", (audit) => audit.visibleAchievementCount),
      compared("mergedPullRequests", (audit) => audit.metrics.mergedPullRequests),
      compared("topRepositoryStars", repositoryStars),
      compared("followers", (audit) => audit.profile.followers),
      compared("following", (audit) => audit.profile.following),
      compared("publicRepositories", (audit) => audit.profile.publicRepos),
    ],
    achievements,
    sharedUnlocked: unlockedOn(true, true)?.length ?? null,
    primaryOnlyUnlocked: unlockedOn(true, false),
    secondaryOnlyUnlocked: unlockedOn(false, true),
  };
}
