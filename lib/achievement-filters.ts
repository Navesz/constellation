import { isActionableAchievement, type AchievementProgress } from "./achievements.ts";

export type AchievementFilter = "all" | "visible" | "actionable" | "historical" | "withoutPublicCounter";

/** In the order they are offered; their names are in lib/i18n. */
export const ACHIEVEMENT_FILTERS: readonly AchievementFilter[] = [
  "all",
  "visible",
  "actionable",
  "historical",
  "withoutPublicCounter",
];

function hasNoPublicCounter(achievement: AchievementProgress) {
  return (
    achievement.catalogStatus === "discovered" ||
    achievement.measurementKind === "not-public" ||
    achievement.measurementKind === "unavailable"
  );
}

export function filterAchievements(
  achievements: AchievementProgress[],
  filter: AchievementFilter,
) {
  if (filter === "visible") return achievements.filter((achievement) => achievement.unlocked);
  if (filter === "actionable") return achievements.filter(isActionableAchievement);
  if (filter === "historical") {
    return achievements.filter((achievement) => achievement.earningStatus === "historical");
  }
  if (filter === "withoutPublicCounter") return achievements.filter(hasNoPublicCounter);
  return achievements;
}

/** How many each filter shows; null for the visible ones when the badges were not read. */
export function countAchievementFilters(
  achievements: AchievementProgress[],
): Record<AchievementFilter, number | null> {
  const badgesRead = achievements.every((achievement) => achievement.badgeStatus !== "unavailable");
  return {
    all: achievements.length,
    visible: badgesRead ? achievements.filter((achievement) => achievement.unlocked).length : null,
    actionable: achievements.filter(isActionableAchievement).length,
    historical: achievements.filter((achievement) => achievement.earningStatus === "historical").length,
    withoutPublicCounter: achievements.filter(hasNoPublicCounter).length,
  };
}
