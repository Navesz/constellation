"use client";

import Image from "next/image";
import type { ReactNode, RefObject } from "react";
import type { AuditResponse } from "@/lib/achievements";
import { buildAuditRequestUrl } from "@/lib/audit-request";
import type { AuditShareResult } from "@/lib/audit-sharing";
import { DEPLOYMENT_KIND } from "@/lib/deployment";
import { badgesOutOfReach } from "@/lib/github-audit";
import { formatCompact, formatCount } from "@/lib/i18n/format";
import { useLanguage } from "./language";

export type ShareStatus = AuditShareResult | "idle" | "sharing";
export type ReportFormat = "markdown" | "html" | "json";

function Metric({ label, value, children }: { label: string; value: number | null; children?: ReactNode }) {
  const { locale } = useLanguage();
  return (
    <div>
      <dt>{label}</dt>
      <dd className={value === null ? "metric-unavailable" : undefined}>
        {value === null ? "—" : formatCount(value, locale)}
      </dd>
      {children}
    </div>
  );
}

function Metrics({ audit }: { audit: AuditResponse }) {
  const { audit: words, report } = useLanguage().words;
  const { metrics, profile, sources, visibleAchievementCount } = audit;
  const repositoriesRead = sources.repositories === "available";
  const { topRepository } = metrics;

  return (
    <div role="group" aria-label={words.metrics}>
      <dl className="metric-grid">
        <Metric label={words.mergedPullRequests} value={metrics.mergedPullRequests} />
        <Metric label={words.topRepositoryStars} value={repositoriesRead ? topRepository?.stars ?? 0 : null}>
          <dd className="metric-source">
            {topRepository ? (
              <a href={topRepository.url} target="_blank" rel="noreferrer" title={topRepository.description ?? undefined}>
                {topRepository.name} <span aria-hidden="true">↗</span>
              </a>
            ) : repositoriesRead ? words.noRepository : report.unavailable}
          </dd>
        </Metric>
        <Metric label={words.publicRepositories} value={profile.publicRepos} />
        <Metric label={words.visibleAchievements} value={visibleAchievementCount}>
          {visibleAchievementCount === null ? (
            <dd className="metric-source">{badgesOutOfReach(audit) ? words.badgesNotRead : report.unavailable}</dd>
          ) : null}
        </Metric>
      </dl>
    </div>
  );
}

export function ProfileHeader({
  audit,
  headingRef,
  refreshing,
  preparing,
  shareStatus,
  comparisonLogin,
  onRefresh,
  onShare,
  onDownload,
}: {
  audit: AuditResponse;
  headingRef: RefObject<HTMLHeadingElement | null>;
  refreshing: boolean;
  /** A second profile is on its way, so files and links would leave it out. */
  preparing: boolean;
  shareStatus: ShareStatus;
  comparisonLogin: string | null;
  onRefresh: () => void;
  onShare: () => void;
  onDownload: (format: ReportFormat) => void;
}) {
  const { locale, words } = useLanguage();
  const { audit: text, comparison } = words;
  const { profile } = audit;
  const shareLabel = {
    idle: text.share,
    sharing: text.sharing,
    shared: text.shared,
    copied: text.copied,
    cancelled: text.share,
    unavailable: text.share,
  }[shareStatus];

  return (
    <section className="profile-strip" aria-label={text.summary}>
      <div className="identity">
        <Image src={profile.avatarUrl} alt="" width={96} height={96} unoptimized />
        <div>
          <h2 className="audit-focus-target" ref={headingRef} tabIndex={-1}>
            {profile.name || profile.login}
          </h2>
          <p className="identity-line">
            <a href={profile.htmlUrl} target="_blank" rel="noreferrer">
              @{profile.login} <span aria-hidden="true">↗</span>
            </a>
            <span><strong>{formatCompact(profile.followers, locale)}</strong> {text.followers}</span>
            <span><strong>{formatCompact(profile.following, locale)}</strong> {text.following}</span>
          </p>
          <p className="profile-bio">{profile.bio || text.noBio}</p>
        </div>
      </div>

      <Metrics audit={audit} />

      <div className="profile-actions">
        <button type="button" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? text.refreshing : text.refresh}
        </button>
        <button type="button" onClick={onShare} disabled={shareStatus === "sharing" || preparing}>
          {shareLabel}
        </button>
        {comparisonLogin ? <a href="#comparison">{comparison.inHeader(comparisonLogin)}</a> : null}
        <div className="profile-exports" role="group" aria-labelledby="profile-exports-label">
          <span id="profile-exports-label">{preparing ? text.preparing : text.export}</span>
          <div translate="no">
            <button type="button" onClick={() => onDownload("markdown")} disabled={preparing} aria-label={text.downloadMarkdown}>
              Markdown
            </button>
            <button type="button" onClick={() => onDownload("html")} disabled={preparing} aria-label={text.downloadHtml}>
              HTML
            </button>
            <button type="button" onClick={() => onDownload("json")} disabled={preparing} aria-label={text.downloadJson}>
              JSON
            </button>
            {DEPLOYMENT_KIND === "server" ? (
              <a
                href={buildAuditRequestUrl(profile.login, null, locale)}
                target="_blank"
                rel="noreferrer"
                aria-label={text.openApi}
              >
                API <span aria-hidden="true">↗</span>
              </a>
            ) : null}
          </div>
        </div>
      </div>
      {shareStatus !== "idle" && shareStatus !== "sharing" ? (
        <p className={`profile-share-status is-${shareStatus}`} role="status" aria-live="polite">
          {text.shareResult[shareStatus]}
        </p>
      ) : null}
    </section>
  );
}
