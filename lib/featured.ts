import type { ParsedAchievement } from "./github-profile.ts";
import type { SkyData } from "./sky-data.ts";

/**
 * Example profiles. Their readings are stored in public/featured, so the first
 * chart needs no request to GitHub, and the Pages workflow refreshes them daily.
 */
export const FEATURED_LOGINS = ["antfu", "sindresorhus", "torvalds", "matz", "Navesz"] as const;
export const DEFAULT_LOGIN = FEATURED_LOGINS[0];

export type FeaturedProfile = {
  sky: SkyData;
  /** GitHub publishes badges only in the HTML of the profile, which a browser cannot read. */
  badges: { readAt: string; achievements: ParsedAchievement[] } | null;
};

export function featuredLogin(login: string) {
  return FEATURED_LOGINS.find((name) => name.toLowerCase() === login.toLowerCase()) ?? null;
}

export function isFeaturedProfile(value: unknown): value is FeaturedProfile {
  const profile = value as FeaturedProfile | null;
  return typeof profile?.sky?.login === "string"
    && typeof profile.sky.readAt === "string"
    && Number.isInteger(profile.sky.total)
    && Array.isArray(profile.sky.repositories)
    && (profile.badges === null
      || (typeof profile.badges?.readAt === "string" && Array.isArray(profile.badges.achievements)));
}
