import type { Locale } from "./i18n/locale.ts";
import { wordsFor, type Words } from "./i18n/words.ts";

export type VisibleAchievement = {
  name: string;
  slug: string;
  tier: number;
};

export const AUDIT_SCHEMA_VERSION = 2;
export const ACHIEVEMENT_CATALOG_REVIEWED_AT = "2026-07-31";
export const GITHUB_ACHIEVEMENTS_REFERENCE_URL =
  "https://docs.github.com/en/account-and-profile/reference/profile-reference#earning-achievements";
export const GITHUB_COMMUNITY_ACHIEVEMENT_NOTICE_URL =
  "https://github.com/orgs/community/discussions/18796";

export type AchievementEarningStatus = "active" | "historical" | "unknown";

/** What the catalog knows about a badge; what it says about it is in lib/i18n. */
type AchievementDefinition = {
  name: string;
  slug: string;
  thresholds: number[];
  metric?: "mergedPullRequests" | "topRepositoryStars";
  earningStatus: AchievementEarningStatus;
  documentationUrl: string | null;
};

type CatalogedAchievementDefinition = AchievementDefinition & {
  catalogStatus: "modeled" | "discovered";
};

/** Everything measured or known about one badge, before any sentence is written. */
export type AchievementFacts = CatalogedAchievementDefinition & {
  unlocked: boolean;
  tier: number;
  current: number | null;
  nextThreshold: number | null;
  badgeStatus: "visible" | "not-visible" | "unavailable";
  measurementKind: "measured" | "confirmed-minimum" | "not-public" | "unavailable";
  currentIsMinimum: boolean;
};

type AchievementText = {
  description: string;
  nextAction: string;
  progressLabel: string;
  confidenceLabel: string;
};

export type AchievementProgress = AchievementFacts & AchievementText;

export type AuditSourceAvailability = "available" | "unavailable";

export type AuditSourceFailureReason =
  | "timeout"
  | "rate-limit"
  | "not-found"
  | "upstream-error"
  | "invalid-response"
  | "network";

export type AuditSourceDiagnostic = {
  reason: AuditSourceFailureReason;
  message: string;
  retryAt?: string;
};

export type AuditResponse = {
  schemaVersion: typeof AUDIT_SCHEMA_VERSION;
  profile: {
    login: string;
    name: string | null;
    bio: string | null;
    avatarUrl: string;
    htmlUrl: string;
    followers: number;
    following: number;
    publicRepos: number;
  };
  metrics: {
    mergedPullRequests: number | null;
    topRepository: null | {
      name: string;
      description: string | null;
      stars: number;
      forks: number;
      url: string;
    };
  };
  sources: {
    achievements: AuditSourceAvailability;
    mergedPullRequests: AuditSourceAvailability;
    repositories: AuditSourceAvailability;
  };
  sourceDiagnostics: {
    achievements: AuditSourceDiagnostic | null;
    mergedPullRequests: AuditSourceDiagnostic | null;
    repositories: AuditSourceDiagnostic | null;
  };
  visibleAchievementCount: number | null;
  achievements: AchievementProgress[];
  warnings: string[];
  generatedAt: string;
};

export const achievementDefinitions: AchievementDefinition[] = [
  {
    name: "Quickdraw",
    slug: "quickdraw",
    thresholds: [1],
    earningStatus: "active",
    documentationUrl: null,
  },
  {
    name: "Pull Shark",
    slug: "pull-shark",
    thresholds: [2, 16, 128, 1024],
    metric: "mergedPullRequests",
    earningStatus: "active",
    documentationUrl: null,
  },
  {
    name: "Pair Extraordinaire",
    slug: "pair-extraordinaire",
    thresholds: [1, 10, 24, 48],
    earningStatus: "active",
    documentationUrl: null,
  },
  {
    name: "Galaxy Brain",
    slug: "galaxy-brain",
    thresholds: [2, 8, 16, 32],
    earningStatus: "active",
    documentationUrl: GITHUB_COMMUNITY_ACHIEVEMENT_NOTICE_URL,
  },
  {
    name: "Starstruck",
    slug: "starstruck",
    thresholds: [16, 128, 512, 4096],
    metric: "topRepositoryStars",
    earningStatus: "active",
    documentationUrl: null,
  },
  {
    name: "YOLO",
    slug: "yolo",
    thresholds: [1],
    earningStatus: "active",
    documentationUrl: null,
  },
  {
    name: "Public Sponsor",
    slug: "public-sponsor",
    thresholds: [1],
    earningStatus: "active",
    documentationUrl: null,
  },
  {
    name: "Mars 2020 Contributor",
    slug: "mars-2020-contributor",
    thresholds: [1],
    earningStatus: "historical",
    documentationUrl: "https://docs.github.com/en/account-and-profile/reference/profile-reference#list-of-qualifying-repositories-for-mars-2020-helicopter-contributor-achievement",
  },
  {
    name: "Arctic Code Vault Contributor",
    slug: "arctic-code-vault-contributor",
    thresholds: [1],
    earningStatus: "historical",
    documentationUrl: "https://archiveprogram.github.com/arctic-vault/",
  },
];

export function achievementCriteriaLabel(
  achievement: Pick<AchievementProgress, "catalogStatus" | "earningStatus" | "documentationUrl">,
  locale: Locale,
) {
  const { criteria } = wordsFor(locale).achievements;
  if (achievement.catalogStatus === "discovered") return criteria.discovered;
  if (achievement.earningStatus === "historical" && achievement.documentationUrl) return criteria.historical;
  return criteria.cataloged;
}

/**
 * GitHub's badge can trail the count measured now. A measured count at or past
 * the next level is not progress towards that level, so it never becomes
 * "40 of 16": the reading says what was counted and which level the badge shows.
 */
export function badgeTrailsCount(
  achievement: Pick<AchievementProgress, "unlocked" | "tier" | "current" | "thresholds">,
) {
  const nextTierThreshold = achievement.thresholds[achievement.tier];
  return (
    achievement.unlocked &&
    achievement.current !== null &&
    nextTierThreshold !== undefined &&
    achievement.current >= nextTierThreshold
  );
}

export function achievementMilestoneLabel(achievement: AchievementFacts, locale: Locale) {
  const { milestone } = wordsFor(locale).achievements;
  if (achievement.earningStatus === "historical") return milestone.closed;
  if (badgeTrailsCount(achievement)) {
    return milestone.levelFrom(achievement.tier + 1, achievement.thresholds[achievement.tier]);
  }
  if (achievement.nextThreshold) return milestone.next(achievement.nextThreshold);
  if (achievement.catalogStatus === "discovered") return milestone.unpublished;
  if (achievement.badgeStatus === "unavailable") {
    // A measured count waits for nothing: without a next milestone it is past them all.
    return achievement.measurementKind === "measured" ? milestone.passed : milestone.waiting;
  }
  return achievement.unlocked ? milestone.complete : milestone.none;
}

function confidenceLabel(facts: AchievementFacts, { confidence }: Words["achievements"]) {
  if (facts.earningStatus === "historical") {
    if (facts.measurementKind === "unavailable") return confidence.unavailable;
    return facts.unlocked ? confidence.historicalVisible : confidence.historicalClosed;
  }
  if (facts.catalogStatus === "discovered") return confidence.discovered;
  if (facts.measurementKind === "confirmed-minimum") return confidence.minimum;
  if (facts.measurementKind === "measured") return confidence.measured;
  if (facts.measurementKind === "unavailable") return confidence.unavailable;
  return facts.unlocked ? confidence.privateCounter : confidence.notPublic;
}

function progressLabel(facts: AchievementFacts, { progress }: Words["achievements"]) {
  const { current, nextThreshold, tier, unlocked } = facts;
  if (facts.earningStatus === "historical") {
    if (facts.measurementKind === "unavailable") return progress.unavailable;
    return unlocked ? progress.historicalVisible : progress.historicalClosed;
  }
  if (facts.catalogStatus === "discovered") return progress.discovered;
  if (facts.measurementKind === "unavailable") return progress.unavailable;
  if (facts.measurementKind === "not-public" || current === null) {
    return unlocked ? progress.privateCounter : progress.notPublic;
  }
  if (badgeTrailsCount(facts)) return progress.trails(current, tier);
  if (nextThreshold) {
    return facts.currentIsMinimum
      ? progress.atLeastTowards(current, nextThreshold)
      : progress.towards(current, nextThreshold);
  }
  if (unlocked) return progress.complete;
  return facts.measurementKind === "measured" && current > 0 ? progress.unconfirmed(current) : progress.none;
}

/**
 * The sentences about a badge. They follow from the facts alone, so an audit that
 * was read, stored or exported in one language can be said again in another.
 */
export function describeAchievement(facts: AchievementFacts, locale: Locale): AchievementText {
  const words = wordsFor(locale).achievements;
  const known = facts.catalogStatus === "modeled" && Object.hasOwn(words.catalog, facts.slug);
  return {
    ...(known ? words.catalog[facts.slug as keyof typeof words.catalog] : words.uncataloged),
    progressLabel: progressLabel(facts, words),
    confidenceLabel: confidenceLabel(facts, words),
  };
}

/** Whole percent towards the next level, rounded down: 100 would mean reached. */
export function milestonePercent(achievement: ActionableAchievement) {
  return Math.floor((achievement.current / achievement.nextThreshold) * 100);
}

export function buildAchievementProgress(
  visibleAchievements: VisibleAchievement[],
  metrics: { mergedPullRequests?: number; topRepositoryStars?: number },
  options: { achievementScanAvailable?: boolean; locale: Locale },
): AchievementProgress[] {
  const visibleBySlug = new Map(visibleAchievements.map((item) => [item.slug, item]));
  const achievementScanAvailable = options.achievementScanAvailable ?? true;
  const modeledSlugs = new Set(achievementDefinitions.map((definition) => definition.slug));
  const definitions: CatalogedAchievementDefinition[] = [
    ...achievementDefinitions.map((definition) => ({
      ...definition,
      catalogStatus: "modeled" as const,
    })),
    ...visibleAchievements
      .filter((achievement) => !modeledSlugs.has(achievement.slug))
      .map((achievement) => ({
        name: achievement.name,
        slug: achievement.slug,
        thresholds: [],
        earningStatus: "unknown" as const,
        documentationUrl: null,
        catalogStatus: "discovered" as const,
      })),
  ];

  return definitions.map((definition) => {
    const visible = visibleBySlug.get(definition.slug);
    const measuredCurrent = definition.metric ? metrics[definition.metric] : undefined;
    const tierFloor = visible
      ? definition.thresholds[Math.min(visible.tier, definition.thresholds.length) - 1]
      : undefined;
    const current = measuredCurrent !== undefined || tierFloor !== undefined
      ? Math.max(measuredCurrent ?? 0, tierFloor ?? 0)
      : null;
    const tier = visible?.tier ?? 0;
    const unlocked = Boolean(visible);
    const trailsCount = badgeTrailsCount({
      unlocked,
      tier,
      current,
      thresholds: definition.thresholds,
    });
    const badgeStatus = visible
      ? "visible"
      : achievementScanAvailable
        ? "not-visible"
        : "unavailable";
    const nextThreshold = definition.earningStatus === "historical" || trailsCount
      ? null
      : unlocked
        ? definition.thresholds[tier] ?? null
        : measuredCurrent !== undefined
          ? definition.thresholds.find((threshold) => threshold > measuredCurrent) ?? null
          : achievementScanAvailable
            ? definition.thresholds[0] ?? null
            : null;
    const currentIsMinimum =
      definition.catalogStatus === "modeled" &&
      Boolean(visible) &&
      current !== null &&
      (measuredCurrent === undefined || (tierFloor ?? 0) > measuredCurrent);
    const measurementKind = currentIsMinimum
      ? "confirmed-minimum"
      : measuredCurrent !== undefined
        ? "measured"
        : !achievementScanAvailable
          ? "unavailable"
        : "not-public";
    const facts: AchievementFacts = {
      ...definition,
      unlocked,
      tier,
      current,
      nextThreshold,
      badgeStatus,
      measurementKind,
      currentIsMinimum,
    };
    return { ...facts, ...describeAchievement(facts, options.locale) };
  });
}

export type ActionableAchievement = AchievementProgress & {
  current: number;
  nextThreshold: number;
};

export function isActionableAchievement(
  achievement: AchievementProgress,
): achievement is ActionableAchievement {
  return (
    achievement.current !== null &&
    achievement.nextThreshold !== null &&
    achievement.current < achievement.nextThreshold &&
    (achievement.measurementKind === "measured" || achievement.measurementKind === "confirmed-minimum")
  );
}

/** The smallest distance to a next level, among measured counts and confirmed minimums. */
export function selectClosestMilestone(
  achievements: AchievementProgress[],
): ActionableAchievement | null {
  return achievements
    .filter(isActionableAchievement)
    .sort((left, right) => (
      (left.nextThreshold - left.current) - (right.nextThreshold - right.current)
    ))[0] ?? null;
}
