"use client";

import Image from "next/image";
import type { FormEvent, RefObject } from "react";
import type { AuditResponse } from "@/lib/achievements";
import { downloadTextFile } from "@/lib/browser-download";
import { missedAnAnswer } from "@/lib/github-audit";
import { githubAchievementDetailUrl } from "@/lib/github-profile";
import { formatChange, formatCount } from "@/lib/i18n/format";
import type { Say } from "@/lib/i18n/words";
import {
  compareProfiles,
  comparisonAchievementLabel,
  profileComparisonCsvFilename,
  serializeProfileComparisonCsv,
  type ComparisonAchievement,
} from "@/lib/profile-comparison";
import { useLanguage } from "./language";

function signClass(difference: number) {
  if (difference === 0) return undefined;
  return difference > 0 ? "is-positive" : "is-negative";
}

function AchievementState({ achievement, side, login }: {
  achievement: ComparisonAchievement;
  side: "primary" | "secondary";
  login: string;
}) {
  const { locale, words } = useLanguage();
  const state = achievement[side];
  const eventsUrl = state.unlocked ? githubAchievementDetailUrl(login, achievement.slug) : null;
  return (
    <td className={state.unlocked ? "is-visible" : undefined}>
      {comparisonAchievementLabel(state, locale)}{" "}
      {eventsUrl ? (
        <a
          href={eventsUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={words.comparison.eventsOf(achievement.name, login)}
        >
          {words.comparison.events} <span aria-hidden="true">↗</span>
        </a>
      ) : null}
    </td>
  );
}

function ComparisonResult({ primary, secondary, onRemove, onSwap, swapDisabled, resultHeadingRef }: {
  primary: AuditResponse;
  secondary: AuditResponse;
  onRemove: () => void;
  onSwap: () => void;
  swapDisabled: boolean;
  resultHeadingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const { locale, words } = useLanguage();
  const text = words.comparison;
  const comparison = compareProfiles(primary, secondary, locale);
  const [first, second] = [primary.profile.login, secondary.profile.login];
  const count = (value: number | null) => (value === null ? "—" : formatCount(value, locale));
  const unread = [primary, secondary].filter(({ visibleAchievementCount }) => visibleAchievementCount === null);

  function downloadCsv() {
    downloadTextFile(
      serializeProfileComparisonCsv(first, second, comparison, locale),
      "text/csv;charset=utf-8",
      profileComparisonCsvFilename(first, second, new Date().toISOString()),
    );
  }

  return (
    <div className="comparison-panel">
      <div className="comparison-heading">
        <div>
          <h3 className="audit-focus-target" id="comparison-result" ref={resultHeadingRef} tabIndex={-1}>
            {first} × {second}
          </h3>
          <p>{text.neutral}</p>
        </div>
        <div className="comparison-heading-actions">
          <button type="button" onClick={downloadCsv}>{text.download}</button>
          <button className="comparison-swap-button" type="button" onClick={onSwap} disabled={swapDisabled}>
            {swapDisabled ? text.swapping : text.swap}
          </button>
          <button type="button" onClick={onRemove}>{text.close}</button>
        </div>
      </div>

      <div className="comparison-identities" role="group" aria-label={text.profiles}>
        {[primary, secondary].map(({ profile }, index) => (
          <div className="comparison-identity" key={profile.login}>
            <Image src={profile.avatarUrl} alt="" width={52} height={52} unoptimized />
            <div>
              <span className="eyebrow">{index === 0 ? text.primary : text.secondary}</span>
              <strong>{profile.name || profile.login}</strong>
              <a href={profile.htmlUrl} target="_blank" rel="noreferrer">
                @{profile.login} <span aria-hidden="true">↗</span>
              </a>
            </div>
          </div>
        ))}
      </div>

      {missedAnAnswer(secondary) ? (
        <p className="comparison-warning" role="status">{text.partial}</p>
      ) : null}

      <div className="comparison-table-wrap">
        <table className="comparison-table">
          <caption>{text.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{text.signal}</th>
              <th scope="col">@{first}</th>
              <th scope="col">@{second}</th>
              <th scope="col">{text.delta}</th>
            </tr>
          </thead>
          <tbody>
            {comparison.metrics.map((metric) => (
              <tr key={metric.id}>
                <th scope="row">{metric.label}</th>
                <td>{count(metric.primary)}</td>
                <td>{count(metric.secondary)}</td>
                {metric.difference === null ? <td>—</td> : (
                  <td className={signClass(metric.difference)}>{formatChange(metric.difference, locale)}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* What two profiles share is unknown as soon as the badges of one of them are. */}
      {unread.length ? (
        <p className="comparison-note">
          {unread.length === 1 ? text.badgesUnread(unread[0].profile.login) : text.noBadgesRead}
        </p>
      ) : (
        <>
          <div className="comparison-summary" role="group" aria-label={text.summary}>
            <span><strong>{count(comparison.sharedUnlocked)}</strong> {text.shared}</span>
            <span><strong>{count(comparison.primaryOnlyUnlocked?.length ?? null)}</strong> {text.onlyPrimary}</span>
            <span><strong>{count(comparison.secondaryOnlyUnlocked?.length ?? null)}</strong> {text.onlySecondary}</span>
          </div>

          <table className="comparison-table is-achievements">
            <caption>{text.achievements}</caption>
            <thead>
              <tr>
                <th scope="col">{text.achievement}</th>
                <th scope="col">@{first}</th>
                <th scope="col">@{second}</th>
              </tr>
            </thead>
            <tbody>
              {comparison.achievements.map((achievement) => (
                <tr key={achievement.slug}>
                  <th scope="row">{achievement.name}</th>
                  <AchievementState achievement={achievement} side="primary" login={first} />
                  <AchievementState achievement={achievement} side="secondary" login={second} />
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

/** The question and its answer in one place: the form, then what came back. */
export function Comparison({
  primary,
  secondary,
  login,
  loading,
  error,
  formError,
  errorRef,
  resultHeadingRef,
  onSubmit,
  onRemove,
  onSwap,
}: {
  primary: AuditResponse;
  secondary: AuditResponse | null;
  login: string | null;
  loading: boolean;
  error: Say | null;
  formError: Say | null;
  errorRef: RefObject<HTMLDivElement | null>;
  resultHeadingRef: RefObject<HTMLHeadingElement | null>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onRemove: () => void;
  onSwap: () => void;
}) {
  const { words } = useLanguage();
  const text = words.comparison;

  return (
    <section className="comparison" id="comparison" aria-labelledby="comparison-title">
      <div className="comparison-control">
        <div>
          <h2 id="comparison-title">{text.title}</h2>
          <p>{text.intro}</p>
        </div>
        <form onSubmit={onSubmit}>
          <label htmlFor="comparison-login">{text.login}</label>
          <div>
            <span aria-hidden="true">@</span>
            <input
              key={login ?? "empty-comparison"}
              id="comparison-login"
              name="compare"
              defaultValue={login ?? ""}
              placeholder="monalisa"
              maxLength={200}
              list="recent-github-profiles"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={Boolean(formError)}
              aria-describedby={formError ? "comparison-form-error" : undefined}
            />
            <button type="submit" disabled={loading}>
              {loading ? text.busy : login ? text.update : text.submit}
            </button>
          </div>
          {formError ? <p id="comparison-form-error" role="alert">{formError(words)}</p> : null}
        </form>
      </div>

      {loading ? (
        <div className="comparison-loading" role="status" aria-label={text.loadingLabel}>
          <span aria-hidden="true" />
          <p>{text.loading}</p>
        </div>
      ) : null}

      {error ? (
        <div
          className="comparison-error audit-focus-target"
          role="alert"
          aria-labelledby="comparison-error-title"
          ref={errorRef}
          tabIndex={-1}
        >
          <strong id="comparison-error-title">{text.failed}</strong>
          <p>{error(words)}</p>
          <button type="button" onClick={onRemove}>{text.remove}</button>
        </div>
      ) : null}

      {secondary ? (
        <ComparisonResult
          primary={primary}
          secondary={secondary}
          onRemove={onRemove}
          onSwap={onSwap}
          swapDisabled={loading}
          resultHeadingRef={resultHeadingRef}
        />
      ) : null}
    </section>
  );
}
