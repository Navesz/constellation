"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { AuditResponse } from "@/lib/achievements";
import {
  MAX_SNAPSHOTS_PER_PROFILE,
  MAX_TRACKED_PROFILES,
  timelineShowsChange,
  type AuditChanges,
  type AuditSnapshot,
  type AuditTimelineEntry,
  type RecentAuditProfile,
} from "@/lib/audit-history";
import { badgesOutOfReach } from "@/lib/github-audit";
import { formatChange, formatCount, formatMoment } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/locale";
import type { Say, Words } from "@/lib/i18n/words";
import { sitePath } from "@/lib/site";
import { useLanguage } from "./language";

export type LocalProgressMemory = {
  current: AuditSnapshot;
  previous: AuditSnapshot | null;
  changes: AuditChanges | null;
  timeline: AuditTimelineEntry[];
  recorded: boolean;
  recordingEnabled: boolean;
  storageAvailable: boolean;
  cleared: boolean;
};

export type LocalMemoryActions = {
  onClearAll: () => void;
  onClearProfile: () => void;
  onDownloadBackup: () => void;
  onDownloadTimeline: () => void;
  onImportBackup: (event: ChangeEvent<HTMLInputElement>) => void;
  onToggleRecording: () => void;
};

type Signal = Exclude<keyof AuditChanges, "newlyUnlockedSlugs">;
const SIGNALS: readonly Signal[] = [
  "followers",
  "following",
  "visibleAchievements",
  "mergedPullRequests",
  "topRepositoryStars",
  "publicRepositories",
];

/** The signals that moved; a signal that one of the readings lacks is unknown, not zero. */
function movedSignals(changes: AuditChanges | null) {
  return SIGNALS.flatMap((signal) => {
    const value = changes?.[signal];
    return value ? [{ signal, value }] : [];
  });
}

function changeSummary(changes: AuditChanges | null, { memory }: Words, locale: Locale) {
  if (!changes) return memory.firstEntry;
  const parts = movedSignals(changes)
    .map(({ signal, value }) => `${formatChange(value, locale)} ${memory.short[signal]}`);
  if (changes.newlyUnlockedSlugs.length) parts.push(memory.newBadges(changes.newlyUnlockedSlugs.length));
  return parts.length ? parts.join(" · ") : memory.noNumericChange;
}

function useCount() {
  const { locale } = useLanguage();
  return (value: number | null) => (value === null ? "—" : formatCount(value, locale));
}

function RecentProfiles({ profiles, currentLogin }: { profiles: RecentAuditProfile[]; currentLogin: string }) {
  const { locale, words } = useLanguage();
  const count = useCount();
  const text = words.memory;

  return (
    <section className="recent-orbits" aria-labelledby="recent-orbits-title">
      <h3 id="recent-orbits-title">{text.recent}</h3>
      <p>{text.recentNote}</p>
      <ul>
        {profiles.map((profile) => {
          const isCurrent = profile.login.toLowerCase() === currentLogin.toLowerCase();
          return (
            <li key={profile.login.toLowerCase()}>
              <a
                className={isCurrent ? "is-current" : undefined}
                href={sitePath(`/?login=${encodeURIComponent(profile.login)}`)}
                aria-current={isCurrent ? "page" : undefined}
              >
                <span className="recent-orbit-identity">
                  <strong>@{profile.login}</strong>
                  <small>
                    {isCurrent ? `${text.current} · ` : ""}{text.readings(profile.observationCount)}
                  </small>
                </span>
                <span className="recent-orbit-date">
                  {text.observedOn}{" "}
                  <time dateTime={profile.lastObservedAt}>{formatMoment(profile.lastObservedAt, locale)}</time>
                </span>
                <span className="recent-orbit-signals" role="group" aria-label={text.lastSignals(profile.login)}>
                  <span><strong>{count(profile.followers)}</strong> {text.short.followers}</span>
                  <span><strong>{count(profile.following)}</strong> {text.short.following}</span>
                  <span><strong>{count(profile.visibleAchievementCount)}</strong> {text.short.visibleAchievements}</span>
                  <span><strong>{count(profile.mergedPullRequests)}</strong> {text.short.mergedPullRequests}</span>
                  <span><strong>{count(profile.topRepositoryStars)}</strong> {text.short.topRepositoryStars}</span>
                  <span><strong>{count(profile.publicRepositories)}</strong> {text.short.publicRepositories}</span>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function WhatChanged({ audit, memory }: { audit: AuditResponse; memory: LocalProgressMemory }) {
  const { locale, words } = useLanguage();
  const text = words.memory;

  if (!memory.storageAvailable) return <p className="history-empty">{text.blocked}</p>;
  if (memory.cleared) {
    return (
      <p className="history-empty">
        {text.erased} {memory.recordingEnabled ? text.erasedRecording : text.erasedPaused}
      </p>
    );
  }
  if (!memory.previous) {
    const unkept = badgesOutOfReach(audit) ? text.outOfReach : text.partial;
    return (
      <p className="history-empty">
        {!memory.recordingEnabled ? text.paused : memory.recorded ? text.baseline : unkept}
      </p>
    );
  }

  const since = formatMoment(memory.previous.capturedAt, locale);
  const moved = movedSignals(memory.changes);
  const unlockedNames = (memory.changes?.newlyUnlockedSlugs ?? []).map(
    (slug) => audit.achievements.find((achievement) => achievement.slug === slug)?.name ?? slug,
  );
  if (!moved.length && !unlockedNames.length) return <p className="history-empty">{text.noChangesSince(since)}</p>;

  return (
    <>
      <p className="history-since">{text.changesSince(since)}</p>
      <div className="history-signal-grid">
        {moved.map(({ signal, value }) => (
          <article className={value < 0 ? "is-negative" : ""} key={signal}>
            <strong>{formatChange(value, locale)}</strong>
            <span>{text.changes[signal]}</span>
          </article>
        ))}
        {unlockedNames.length ? (
          <article className="history-unlocked">
            <strong aria-hidden="true">✦</strong>
            <span>{text.newBadge(unlockedNames.join(", "))}</span>
          </article>
        ) : null}
      </div>
    </>
  );
}

function Timeline({ timeline }: { timeline: AuditTimelineEntry[] }) {
  const { locale, words } = useLanguage();
  const count = useCount();
  const text = words.memory;
  const { columns } = text;

  return (
    <div className="history-timeline">
      <div className="history-timeline-heading">
        <h3>{text.timeline}</h3>
        <span>{text.distinct(timeline.length)}</span>
      </div>
      <div className="history-table-wrap">
        <table className="history-table">
          <caption>{text.timelineCaption}</caption>
          <thead>
            <tr>
              <th scope="col">{columns.observation}</th>
              <th scope="col">{columns.followers}</th>
              <th scope="col">{columns.following}</th>
              <th scope="col">{columns.badges}</th>
              <th scope="col">{columns.pullRequests}</th>
              <th scope="col">{columns.stars}</th>
              <th scope="col">{columns.repositories}</th>
              <th scope="col">{columns.change}</th>
            </tr>
          </thead>
          <tbody>
            {timeline.map(({ snapshot, changes }, index) => (
              <tr key={`${snapshot.capturedAt}-${index}`}>
                <th scope="row">
                  <time dateTime={snapshot.capturedAt}>{formatMoment(snapshot.capturedAt, locale)}</time>
                  {index === 0 ? <small>{text.latest}</small> : null}
                </th>
                <td>{count(snapshot.followers)}</td>
                <td>{count(snapshot.following)}</td>
                <td>{count(snapshot.visibleAchievementCount)}</td>
                <td>{count(snapshot.mergedPullRequests)}</td>
                <td>{count(snapshot.topRepositoryStars)}</td>
                <td>{count(snapshot.publicRepositories)}</td>
                <td className="timeline-change">{changeSummary(changes, words, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EraseControls({ login, canClearProfile, readings, profiles, onClearProfile, onClearAll }: {
  login: string;
  canClearProfile: boolean;
  readings: number;
  profiles: number;
} & Pick<LocalMemoryActions, "onClearProfile" | "onClearAll">) {
  const { memory: text } = useLanguage().words;
  const [confirming, setConfirming] = useState<"profile" | "all" | null>(null);
  const confirmationRef = useRef<HTMLElement | null>(null);
  const profileButtonRef = useRef<HTMLButtonElement | null>(null);
  const allButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (confirming) confirmationRef.current?.focus();
  }, [confirming]);

  function cancel() {
    const trigger = confirming === "profile" ? profileButtonRef.current : allButtonRef.current;
    setConfirming(null);
    window.requestAnimationFrame(() => trigger?.focus());
  }

  function confirm() {
    if (confirming === "profile") onClearProfile();
    if (confirming === "all") onClearAll();
    setConfirming(null);
  }

  return (
    <div className="history-clear-zone">
      <div className="history-clear-actions">
        {canClearProfile ? (
          <button
            className="history-clear"
            type="button"
            ref={profileButtonRef}
            aria-expanded={confirming === "profile"}
            aria-controls="history-clear-confirmation"
            onClick={() => setConfirming("profile")}
          >
            {text.eraseProfile}
          </button>
        ) : null}
        {readings > 0 ? (
          <button
            className="history-clear history-clear-all"
            type="button"
            ref={allButtonRef}
            aria-expanded={confirming === "all"}
            aria-controls="history-clear-confirmation"
            onClick={() => setConfirming("all")}
          >
            {text.eraseAll}
          </button>
        ) : null}
      </div>
      {confirming ? (
        <section
          className="history-clear-confirmation"
          id="history-clear-confirmation"
          aria-labelledby="history-clear-confirmation-title"
        >
          <strong
            className="audit-focus-target"
            id="history-clear-confirmation-title"
            ref={confirmationRef}
            tabIndex={-1}
          >
            {confirming === "profile" ? text.confirmProfile(login) : text.confirmAll(readings, profiles)}
          </strong>
          <p>{confirming === "profile" ? text.confirmProfileNote : text.confirmAllNote}</p>
          <div>
            <button className="history-clear-confirm" type="button" onClick={confirm}>
              {confirming === "profile" ? text.yesProfile : text.yesAll}
            </button>
            <button type="button" onClick={cancel}>{text.cancel}</button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function ProgressHistory({ audit, memory, status, readings, profiles, actions }: {
  audit: AuditResponse;
  memory: LocalProgressMemory;
  status: Say | null;
  readings: number;
  profiles: number;
  actions: LocalMemoryActions;
}) {
  const { words } = useLanguage();
  const text = words.memory;
  const canClearProfile = memory.storageAvailable
    && !memory.cleared
    && (memory.recorded || Boolean(memory.previous));

  return (
    <>
      <div className="history-privacy">
        <p>{text.privacy(MAX_SNAPSHOTS_PER_PROFILE, MAX_TRACKED_PROFILES)}</p>
        {memory.storageAvailable ? (
          <div className="history-recording-control">
            <span
              className={memory.recordingEnabled ? "is-active" : "is-paused"}
              id="history-recording-state"
              aria-live="polite"
            >
              <i aria-hidden="true" />
              {memory.recordingEnabled ? text.recording : text.notRecording}
            </span>
            <button type="button" aria-describedby="history-recording-state" onClick={actions.onToggleRecording}>
              {memory.recordingEnabled ? text.pause : text.resume}
            </button>
          </div>
        ) : null}
      </div>

      <div aria-live="polite">
        <WhatChanged audit={audit} memory={memory} />
      </div>

      {memory.storageAvailable && !memory.cleared && memory.timeline.length
        ? <Timeline timeline={memory.timeline} />
        : null}

      {canClearProfile || readings > 0 ? (
        <EraseControls
          login={audit.profile.login}
          canClearProfile={canClearProfile}
          readings={readings}
          profiles={profiles}
          onClearProfile={actions.onClearProfile}
          onClearAll={actions.onClearAll}
        />
      ) : null}
      {!memory.recordingEnabled ? (
        <p className="history-note">{text.pausedNote}</p>
      ) : !memory.recorded && memory.previous && !memory.cleared ? (
        <p className="history-note">{badgesOutOfReach(audit) ? text.outOfReach : text.partialNote}</p>
      ) : null}

      {memory.storageAvailable ? (
        <div className="history-backup">
          <div>
            <h3>{text.portability}</h3>
            <p>{text.portabilityNote}</p>
          </div>
          <div className="history-backup-actions">
            {memory.timeline.length ? (
              <button type="button" onClick={actions.onDownloadTimeline}>{text.downloadCsv}</button>
            ) : null}
            <button type="button" onClick={actions.onDownloadBackup}>{text.downloadBackup}</button>
            <label>
              {text.restore}
              <input type="file" accept=".json,application/json" onChange={actions.onImportBackup} />
            </label>
          </div>
          {status ? <p className="history-backup-status" role="status">{status(words)}</p> : null}
        </div>
      ) : null}
    </>
  );
}

/**
 * Everything this browser remembers, in one place at the end of the page.
 * It opens by itself only when the profile has a change to show.
 */
export function LocalMemory({ login, audit, memory, recentProfiles, status, actions }: {
  login: string;
  audit: AuditResponse | null;
  memory: LocalProgressMemory | null;
  recentProfiles: RecentAuditProfile[];
  status: Say | null;
  actions: LocalMemoryActions;
}) {
  const { memory: text } = useLanguage().words;
  const [choice, setChoice] = useState<boolean | null>(null);
  const readings = recentProfiles.reduce((total, profile) => total + profile.observationCount, 0);
  if (!memory && !readings) return null;

  return (
    <details
      className="history-panel"
      open={choice ?? timelineShowsChange(memory?.timeline ?? [])}
      onToggle={(event) => setChoice(event.currentTarget.open)}
    >
      <summary>
        <h2>{text.title}</h2>
        <span>{readings ? text.kept(readings, recentProfiles.length) : text.empty}</span>
      </summary>
      <div className="history-body">
        {audit && memory ? (
          <ProgressHistory
            audit={audit}
            memory={memory}
            status={status}
            readings={readings}
            profiles={recentProfiles.length}
            actions={actions}
          />
        ) : null}
        {recentProfiles.length > 1 ? <RecentProfiles profiles={recentProfiles} currentLogin={login} /> : null}
      </div>
    </details>
  );
}
