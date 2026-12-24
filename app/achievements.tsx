"use client";

import { useMemo, useState } from "react";
import {
  ACHIEVEMENT_CATALOG_REVIEWED_AT,
  GITHUB_ACHIEVEMENTS_REFERENCE_URL,
  achievementCriteriaLabel,
  achievementMilestoneLabel,
  badgeTrailsCount,
  isActionableAchievement,
  milestonePercent,
  selectClosestMilestone,
  type AchievementProgress,
  type AuditResponse,
} from "@/lib/achievements";
import {
  ACHIEVEMENT_FILTERS,
  countAchievementFilters,
  filterAchievements,
  type AchievementFilter,
} from "@/lib/achievement-filters";
import { badgesOutOfReach } from "@/lib/github-audit";
import { githubAchievementDetailUrl } from "@/lib/github-profile";
import { formatCount, formatDay } from "@/lib/i18n/format";
import type { Words } from "@/lib/i18n/words";
import { useLanguage } from "./language";

const GLYPHS: Record<string, string> = {
  "pair-extraordinaire": "◇",
  "pull-shark": "≈",
  quickdraw: "↗",
  yolo: "↑",
  "galaxy-brain": "✳",
  starstruck: "★",
  "public-sponsor": "♥",
  "mars-2020-contributor": "◉",
  "arctic-code-vault-contributor": "❄",
};

/** A bar without a scale is a picture of a state; only a count towards a level is progress. */
function barState(achievement: AchievementProgress, { bar }: Words["achievements"]) {
  if (achievement.catalogStatus === "discovered") return { label: bar.discovered, width: 100 };
  if (achievement.measurementKind === "unavailable") return { label: bar.unavailable, width: null };
  if (achievement.current === null || achievement.measurementKind === "not-public") {
    return { label: bar.notPublic, width: null };
  }
  if (badgeTrailsCount(achievement)) {
    return { label: bar.trails(achievement.tier + 1, achievement.tier), width: 100 };
  }
  if (achievement.unlocked) return { label: bar.complete, width: 100 };
  return {
    label: achievement.badgeStatus === "unavailable" ? bar.reachedBadgeUnknown : bar.reachedWithoutBadge,
    width: 100,
  };
}

function ProgressBar({ achievement }: { achievement: AchievementProgress }) {
  const { achievements } = useLanguage().words;

  if (isActionableAchievement(achievement)) {
    const percent = milestonePercent(achievement);
    return (
      <span
        className="progress"
        role="progressbar"
        aria-label={achievements.bar.towards}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span style={{ width: `${percent}%` }} />
      </span>
    );
  }

  const { label, width } = barState(achievement, achievements);
  return (
    <span className={width === null ? "progress is-indeterminate" : "progress"} role="img" aria-label={label}>
      <span style={{ width: `${width ?? 0}%` }} />
    </span>
  );
}

function statusLabel(achievement: AchievementProgress, { status }: Words["achievements"]) {
  if (achievement.badgeStatus === "unavailable") return status.unavailable;
  if (achievement.earningStatus === "historical") {
    return achievement.unlocked ? status.historicalVisible : status.historicalClosed;
  }
  if (achievement.catalogStatus === "discovered") return status.discovered(achievement.tier);
  return achievement.unlocked ? status.unlocked(achievement.tier) : status.notVisible;
}

function AchievementRow({ achievement, login, status }: {
  achievement: AchievementProgress;
  login: string;
  status?: string;
}) {
  const { locale, words } = useLanguage();
  const text = words.achievements;
  const eventsUrl = achievement.unlocked ? githubAchievementDetailUrl(login, achievement.slug) : null;

  return (
    <li className={achievement.unlocked ? "achievement is-unlocked" : "achievement"}>
      <details>
        <summary>
          <span className="achievement-glyph" aria-hidden="true">{GLYPHS[achievement.slug] ?? "·"}</span>
          <h3>{achievement.name}</h3>
          <span className="achievement-status">{status ?? statusLabel(achievement, text)}</span>
          {achievement.earningStatus === "historical" ? null : (
            <>
              <ProgressBar achievement={achievement} />
              <span className="achievement-count">{achievement.progressLabel}</span>
            </>
          )}
          <span className={`trust trust-${achievement.measurementKind}`}>
            <i aria-hidden="true" />
            <span>{achievement.confidenceLabel}</span>
          </span>
        </summary>
        <div className="achievement-detail">
          <p>{achievement.description}</p>
          <p className="achievement-notes">
            <span>{achievementMilestoneLabel(achievement, locale)}</span>
            <span>{achievementCriteriaLabel(achievement, locale)}</span>
            {eventsUrl ? (
              <a href={eventsUrl} target="_blank" rel="noreferrer" aria-label={text.eventsOf(achievement.name)}>
                {text.events} <span aria-hidden="true">↗</span>
              </a>
            ) : null}
            {achievement.documentationUrl ? (
              <a
                href={achievement.documentationUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={text.contextOf(achievement.name)}
              >
                {text.context} <span aria-hidden="true">↗</span>
              </a>
            ) : null}
          </p>
        </div>
      </details>
    </li>
  );
}

export function ClosestMilestone({ achievements }: { achievements: AchievementProgress[] }) {
  const { locale, words } = useLanguage();
  const milestone = useMemo(() => selectClosestMilestone(achievements), [achievements]);
  if (!milestone) return null;

  return (
    <section className="milestone" aria-labelledby="milestone-title">
      <div>
        <p className="eyebrow">{words.achievements.closest}</p>
        <h2 id="milestone-title">{milestone.name}</h2>
        <p>{milestone.nextAction}</p>
      </div>
      <div className="milestone-reading">
        <p className="milestone-count">
          {milestone.currentIsMinimum ? <span>{words.achievements.atLeast}</span> : null}
          <strong>{formatCount(milestone.current, locale)}</strong>
          <span>{words.achievements.of(milestone.nextThreshold)}</span>
        </p>
        <ProgressBar achievement={milestone} />
        <p className={`trust trust-${milestone.measurementKind}`}>
          <i aria-hidden="true" />
          <span>{milestone.confidenceLabel}</span>
        </p>
      </div>
    </section>
  );
}

/** On a site that cannot read badges: the few whose public count was measured, and where to see the rest. */
function MeasuredAchievements({ audit: { achievements, profile } }: { audit: AuditResponse }) {
  const text = useLanguage().words.achievements;
  const measured = achievements.filter(({ measurementKind }) => measurementKind === "measured");
  return (
    <section className="achievements" aria-labelledby="achievements-title">
      <div className="section-heading">
        <h2 id="achievements-title">{text.title}</h2>
        <p>{text.outOfReach}{measured.length ? ` ${text.measuredAnyway}` : ""}</p>
      </div>
      {measured.length ? (
        <ul className="achievement-list">
          {measured.map((achievement) => (
            <AchievementRow
              key={achievement.slug}
              achievement={achievement}
              login={profile.login}
              status={text.status.notRead}
            />
          ))}
        </ul>
      ) : null}
      <p className="achievement-link">
        <a href={`${profile.htmlUrl}?tab=achievements`} target="_blank" rel="noreferrer">
          {text.seeOnGitHub(profile.login)} <span aria-hidden="true">↗</span>
        </a>
      </p>
    </section>
  );
}

export function AchievementMap({ audit }: { audit: AuditResponse }) {
  return badgesOutOfReach(audit)
    ? <MeasuredAchievements audit={audit} />
    : <AchievementCatalog achievements={audit.achievements} login={audit.profile.login} />;
}

function AchievementCatalog({ achievements, login }: { achievements: AchievementProgress[]; login: string }) {
  const { locale, words } = useLanguage();
  const text = words.achievements;
  const [filter, setFilter] = useState<AchievementFilter>("all");
  const counts = useMemo(() => countAchievementFilters(achievements), [achievements]);
  const shown = useMemo(() => filterAchievements(achievements, filter), [achievements, filter]);
  const unknown = counts[filter] === null;

  return (
    <section className="achievements" aria-labelledby="achievements-title">
      <div className="section-heading">
        <h2 id="achievements-title">{text.title}</h2>
        <p>
          {text.intro}{" "}
          <a href={GITHUB_ACHIEVEMENTS_REFERENCE_URL} target="_blank" rel="noreferrer">
            {text.reviewed(formatDay(ACHIEVEMENT_CATALOG_REVIEWED_AT, locale))} <span aria-hidden="true">↗</span>
          </a>
        </p>
      </div>

      <div className="achievement-controls">
        <div role="group" aria-label={text.filter}>
          {ACHIEVEMENT_FILTERS.map((id) => (
            <button
              type="button"
              key={id}
              aria-controls="achievement-map"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {text.filters[id]} <span>{counts[id] ?? "—"}</span>
            </button>
          ))}
        </div>
        <p aria-live="polite">{text.shown(shown.length)}</p>
      </div>

      {/* Wide screens say this in every row; a phone shows only the mark there. */}
      <ul className="trust-legend" aria-label={text.legend}>
        <li className="trust trust-measured"><i aria-hidden="true" />{text.legendMeasured}</li>
        <li className="trust trust-confirmed-minimum"><i aria-hidden="true" />{text.legendMinimum}</li>
        <li className="trust trust-not-public"><i aria-hidden="true" />{text.legendPrivate}</li>
        <li className="trust trust-unavailable"><i aria-hidden="true" />{text.legendUnavailable}</li>
      </ul>

      {shown.length ? (
        <ul className="achievement-list" id="achievement-map">
          {shown.map((achievement) => (
            <AchievementRow key={achievement.slug} achievement={achievement} login={login} />
          ))}
        </ul>
      ) : (
        <div className="achievement-empty" id="achievement-map" role="status">
          <strong>{unknown ? text.unknownTitle : text.emptyTitle}</strong>
          <p>{unknown ? text.unknown : text.empty}</p>
          <button type="button" onClick={() => setFilter("all")}>{text.showAll}</button>
        </div>
      )}
    </section>
  );
}
