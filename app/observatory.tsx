"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import type { AuditResponse } from "@/lib/achievements";
import { auditFailureMessage } from "@/lib/audit-contract";
import {
  auditDataFilename,
  buildAuditShareUrl,
  serializeAuditDataExport,
} from "@/lib/audit-export";
import {
  AUDIT_HISTORY_STORAGE_KEY,
  auditHistoryBackupFilename,
  auditTimelineCsvFilename,
  buildAuditTimeline,
  compareAuditSnapshots,
  countAuditHistorySnapshots,
  createAuditSnapshot,
  findComparisonSnapshot,
  listRecentAuditProfiles,
  mergeAuditHistories,
  parseAuditHistory,
  parseAuditHistoryBackup,
  serializeAuditHistory,
  serializeAuditHistoryBackup,
  serializeAuditTimelineCsv,
  type RecentAuditProfile,
} from "@/lib/audit-history";
import {
  AUDIT_HISTORY_RECORDING_STORAGE_KEY,
  applyAuditHistoryRecordingPreference,
  parseAuditHistoryRecordingPreference,
  serializeAuditHistoryRecordingPreference,
} from "@/lib/audit-history-preference";
import {
  clearStoredAuditHistory,
  readStoredRecentAuditProfiles,
} from "@/lib/audit-history-storage";
import { auditHtmlReportFilename, buildAuditHtml } from "@/lib/audit-html-report";
import { localizeAudit } from "@/lib/audit-language";
import { auditReportFilename, buildAuditMarkdown } from "@/lib/audit-report";
import { canPreserveAuditAfterRefresh } from "@/lib/audit-request";
import { buildAuditSharePayload, shareAudit } from "@/lib/audit-sharing";
import { downloadTextFile } from "@/lib/browser-download";
import { comparisonFocusTarget } from "@/lib/comparison-focus";
import { DEFAULT_LOGIN } from "@/lib/featured";
import { missedAnAnswer } from "@/lib/github-audit";
import { loginFromInput, normalizeGitHubLogin } from "@/lib/github-profile";
import { formatMoment } from "@/lib/i18n/format";
import type { Say, Words } from "@/lib/i18n/words";
import { readAudit } from "@/lib/profile-reading";
import { buildProfileComparisonPath } from "@/lib/profile-comparison";
import { sitePath } from "@/lib/site";
import { AchievementMap, ClosestMilestone } from "./achievements";
import { Comparison } from "./comparison";
import { EvidenceLedger } from "./evidence";
import { useLanguage } from "./language";
import { LocalMemory, type LocalProgressMemory } from "./local-memory";
import { ProfileHeader, type ReportFormat, type ShareStatus } from "./profile-header";
import { SearchForm } from "./search-form";
import { SiteFooter, SiteNav } from "./site-nav";
import { SkySection } from "./sky-section";
import { useRefreshRequest } from "./use-refresh-request";

const MAX_HISTORY_BACKUP_BYTES = 512 * 1024;

/** Messages wait as sentences without a language, so they follow the switch too. */
type Failure = { login: string; say: Say };

type ComparisonRequestState = {
  login: string;
  audit: AuditResponse | null;
  error: Say | null;
};

function isAuditOf(audit: AuditResponse | null, login: string): audit is AuditResponse {
  return audit?.profile.login.toLowerCase() === login.toLowerCase();
}

/** One profile: what is read, what is remembered, and the page that shows both. */
export function Observatory() {
  const { locale, words } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const routeLogin = normalizeGitHubLogin(searchParams.get("login")) ?? DEFAULT_LOGIN;
  const requestedComparisonLogin = normalizeGitHubLogin(searchParams.get("compare"));
  const comparisonLogin =
    requestedComparisonLogin?.toLowerCase() === routeLogin.toLowerCase()
      ? null
      : requestedComparisonLogin;
  const shareRouteKey = `${routeLogin.toLowerCase()}|${comparisonLogin?.toLowerCase() ?? ""}`;
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [searchInvalid, setSearchInvalid] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshRequest, askRefresh] = useRefreshRequest(routeLogin);
  const [refreshError, setRefreshError] = useState<{ say: Say } | null>(null);
  const [shareState, setShareState] = useState<{
    routeKey: string;
    status: ShareStatus;
  }>({ routeKey: shareRouteKey, status: "idle" });
  const [localProgress, setLocalProgress] = useState<LocalProgressMemory | null>(null);
  const [comparisonState, setComparisonState] = useState<ComparisonRequestState | null>(null);
  const [comparisonFormError, setComparisonFormError] = useState<{ say: Say } | null>(null);
  const [comparisonRefresh, askComparisonRefresh] = useRefreshRequest(comparisonLogin);
  const [comparisonRefreshing, setComparisonRefreshing] = useState(false);
  const [historyStatus, setHistoryStatus] = useState<{ say: Say } | null>(null);
  const [recentProfiles, setRecentProfiles] = useState<RecentAuditProfile[]>([]);
  const currentAuditRef = useRef<AuditResponse | null>(null);
  const currentComparisonRef = useRef<AuditResponse | null>(null);
  const auditResultHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const auditErrorRef = useRef<HTMLElement | null>(null);
  const pendingAuditFocusLoginRef = useRef<string | null>(null);
  const pendingSkyFocusLoginRef = useRef<string | null>(null);
  const comparisonResultHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const comparisonErrorRef = useRef<HTMLDivElement | null>(null);
  const pendingComparisonFocusLoginRef = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const refreshToken = refreshRequest?.token ?? null;

    async function loadAudit() {
      try {
        setRecentProfiles(readStoredRecentAuditProfiles(window.localStorage));
      } catch {
        setRecentProfiles([]);
      }

      try {
        const held = currentAuditRef.current;
        const payload = !refreshToken && isAuditOf(held, routeLogin)
          ? held
          : await readAudit(routeLogin, (said) => said.failures.profile, {
              refresh: refreshToken,
              signal: controller.signal,
              previous: held,
            });
        if (controller.signal.aborted) return;

        const currentSnapshot = createAuditSnapshot(payload);
        try {
          const history = parseAuditHistory(window.localStorage.getItem(AUDIT_HISTORY_STORAGE_KEY));
          const recordingEnabled = parseAuditHistoryRecordingPreference(
            window.localStorage.getItem(AUDIT_HISTORY_RECORDING_STORAGE_KEY),
          );
          const previous = findComparisonSnapshot(history, currentSnapshot);
          const changes = previous ? compareAuditSnapshots(currentSnapshot, previous) : null;
          const recording = applyAuditHistoryRecordingPreference(
            history,
            currentSnapshot,
            recordingEnabled,
          );
          const nextHistory = recording.history;

          if (recording.recorded) {
            window.localStorage.setItem(AUDIT_HISTORY_STORAGE_KEY, serializeAuditHistory(nextHistory));
          }

          setRecentProfiles(listRecentAuditProfiles(nextHistory));

          setLocalProgress({
            current: currentSnapshot,
            previous,
            changes,
            timeline: buildAuditTimeline(nextHistory, currentSnapshot.login),
            recorded: recording.recorded,
            recordingEnabled,
            storageAvailable: true,
            cleared: false,
          });
        } catch {
          setLocalProgress({
            current: currentSnapshot,
            previous: null,
            changes: null,
            timeline: [],
            recorded: false,
            recordingEnabled: false,
            storageAvailable: false,
            cleared: false,
          });
        }

        currentAuditRef.current = payload;
        setAudit(payload);
        setRefreshError(null);
        setError(null);
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        const say = auditFailureMessage(caught, (said) => said.failures.unexpected);
        const previousAudit = currentAuditRef.current;
        const canPreservePrevious = canPreserveAuditAfterRefresh(
          previousAudit,
          routeLogin,
          refreshToken,
        );

        if (canPreservePrevious) {
          setRefreshError({ say: (said) => said.audit.previousKept(say(said)) });
        } else {
          currentAuditRef.current = null;
          setAudit(null);
          setLocalProgress(null);
          setError({ login: routeLogin, say });
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadAudit();
    return () => controller.abort();
  }, [routeLogin, refreshRequest]);

  useEffect(() => {
    if (!comparisonLogin) {
      currentComparisonRef.current = null;
      return;
    }
    const activeComparisonLogin: string = comparisonLogin;
    const refreshToken = comparisonRefresh?.token ?? null;
    const controller = new AbortController();

    async function loadComparison() {
      try {
        const held = currentComparisonRef.current;
        const payload = !refreshToken && isAuditOf(held, activeComparisonLogin)
          ? held
          : await readAudit(activeComparisonLogin, (said) => said.failures.secondProfile, {
              refresh: refreshToken,
              signal: controller.signal,
              previous: held,
            });
        if (controller.signal.aborted) return;

        currentComparisonRef.current = payload;
        setComparisonState({ login: activeComparisonLogin, audit: payload, error: null });
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        const say = auditFailureMessage(caught, (said) => said.failures.unexpectedComparison);
        const held = currentComparisonRef.current;
        const kept = canPreserveAuditAfterRefresh(held, activeComparisonLogin, refreshToken) ? held : null;
        currentComparisonRef.current = kept;
        setComparisonState({
          login: activeComparisonLogin,
          audit: kept,
          error: kept ? (said) => said.comparison.previousKept(say(said)) : say,
        });
      } finally {
        if (!controller.signal.aborted) setComparisonRefreshing(false);
      }
    }

    void loadComparison();
    return () => controller.abort();
  }, [comparisonLogin, comparisonRefresh]);

  // Everything on the page and in the files speaks the language of the reader.
  const shownAudit = useMemo(() => audit && localizeAudit(audit, locale), [audit, locale]);

  const auditIsCurrent = Boolean(
    audit && audit.profile.login.toLowerCase() === routeLogin.toLowerCase(),
  );
  const routeIsPending = Boolean(audit && !auditIsCurrent);
  const errorIsCurrent = error?.login.toLowerCase() === routeLogin.toLowerCase();
  const primaryRefreshing = Boolean(loading && auditIsCurrent);
  const showLoading = Boolean(!auditIsCurrent && (loading || !errorIsCurrent));
  const comparisonIsCurrent = Boolean(
    comparisonLogin && comparisonState?.login.toLowerCase() === comparisonLogin.toLowerCase(),
  );
  const comparisonAudit = comparisonIsCurrent ? comparisonState?.audit ?? null : null;
  const shownComparison = useMemo(
    () => comparisonAudit && localizeAudit(comparisonAudit, locale),
    [comparisonAudit, locale],
  );
  const comparisonError = comparisonIsCurrent ? comparisonState?.error ?? null : null;
  const comparisonLoading = Boolean(
    comparisonLogin && (!comparisonIsCurrent || comparisonRefreshing),
  );
  const activeShareState = shareState.routeKey === shareRouteKey
    ? shareState.status
    : "idle";

  useEffect(() => {
    const pendingLogin = pendingAuditFocusLoginRef.current;
    if (
      loading
      || !pendingLogin
      || pendingLogin.toLowerCase() !== routeLogin.toLowerCase()
    ) {
      return;
    }

    const focusTarget = errorIsCurrent
      ? auditErrorRef.current
      : auditIsCurrent
        ? auditResultHeadingRef.current
        : null;

    if (!focusTarget) return;
    focusTarget.focus();
    pendingAuditFocusLoginRef.current = null;
  }, [auditIsCurrent, errorIsCurrent, loading, routeLogin]);

  useEffect(() => {
    const focusTarget = comparisonFocusTarget({
      pendingLogin: pendingComparisonFocusLoginRef.current,
      comparisonLogin,
      loading: comparisonLoading,
      hasResult: Boolean(comparisonAudit),
      hasError: Boolean(comparisonError),
    });
    if (!focusTarget) return;

    const target = focusTarget === "error"
      ? comparisonErrorRef.current
      : comparisonResultHeadingRef.current;
    if (!target) return;

    target.focus();
    pendingComparisonFocusLoginRef.current = null;
  }, [comparisonAudit, comparisonError, comparisonLoading, comparisonLogin]);

  function requestAuditRefresh() {
    setLoading(true);
    setRefreshError(null);
    setError(null);
    askRefresh();
  }

  function retryFailedAudit() {
    pendingAuditFocusLoginRef.current = routeLogin;
    requestAuditRefresh();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const requestedLogin = loginFromInput(String(formData.get("login") ?? ""));

    if (!requestedLogin) {
      setSearchInvalid(true);
      return;
    }

    setSearchInvalid(false);
    setShareState({ routeKey: shareRouteKey, status: "idle" });
    pendingSkyFocusLoginRef.current = requestedLogin;

    if (requestedLogin.toLowerCase() === routeLogin.toLowerCase()) {
      // The first reading of this very profile is still on its way.
      if (!showLoading) requestAuditRefresh();
      return;
    }

    currentAuditRef.current = null;
    setRefreshError(null);
    setLoading(true);
    setAudit(null);
    setLocalProgress(null);
    setError(null);
    router.push(`/?login=${encodeURIComponent(requestedLogin)}`, { scroll: false });
  }

  function submitComparison(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const requestedLogin = loginFromInput(String(formData.get("compare") ?? ""));

    if (!requestedLogin) {
      setComparisonFormError({ say: (said) => said.comparison.invalid });
      return;
    }
    if (requestedLogin.toLowerCase() === routeLogin.toLowerCase()) {
      setComparisonFormError({ say: (said) => said.comparison.same });
      return;
    }

    setComparisonFormError(null);
    pendingComparisonFocusLoginRef.current = requestedLogin;
    if (comparisonLogin?.toLowerCase() === requestedLogin.toLowerCase()) {
      setComparisonState((current) => current ? { ...current, error: null } : current);
      setComparisonRefreshing(true);
      askComparisonRefresh();
      return;
    }

    setComparisonRefreshing(false);
    const params = new URLSearchParams(searchParams.toString());
    params.set("login", audit?.profile.login ?? routeLogin);
    params.set("compare", requestedLogin);
    router.push(`/?${params.toString()}`, { scroll: false });
  }

  function removeComparison() {
    const params = new URLSearchParams(searchParams.toString());
    params.set("login", audit?.profile.login ?? routeLogin);
    params.delete("compare");
    setComparisonFormError(null);
    pendingComparisonFocusLoginRef.current = null;
    setComparisonRefreshing(false);
    router.push(`/?${params.toString()}`, { scroll: false });
  }

  /** Both readings are already here, so they change places and GitHub is not asked. */
  function swapComparison() {
    if (!audit || !comparisonAudit || comparisonLoading) return;

    const nextPrimary = comparisonAudit;
    const nextSecondary = audit;
    currentAuditRef.current = nextPrimary;
    currentComparisonRef.current = nextSecondary;
    // Together with the address, or the page would be empty between the two.
    startTransition(() => {
      setAudit(nextPrimary);
      setComparisonState({
        login: nextSecondary.profile.login,
        audit: nextSecondary,
        error: null,
      });
      setLocalProgress(null);
      setHistoryStatus(null);
      setRefreshError(null);
      setComparisonFormError(null);
      setError(null);
      router.push(
        buildProfileComparisonPath(
          nextPrimary.profile.login,
          nextSecondary.profile.login,
        ),
        { scroll: false },
      );
    });
  }

  function buildShareUrl(comparison?: string | null) {
    return new URL(buildAuditShareUrl(
      `${window.location.origin}${sitePath("/")}`,
      audit?.profile.login ?? routeLogin,
      comparison,
    ));
  }

  async function shareCurrentAudit() {
    if (!audit || activeShareState === "sharing") return;

    const shareUrl = buildShareUrl(comparisonAudit?.profile.login);
    const payload = buildAuditSharePayload(
      audit.profile.login,
      comparisonAudit?.profile.login,
      shareUrl.toString(),
      locale,
    );
    setShareState({ routeKey: shareRouteKey, status: "sharing" });
    setShareState({
      routeKey: shareRouteKey,
      status: await shareAudit(payload, navigator),
    });
  }

  function downloadReport(format: ReportFormat) {
    if (!shownAudit) return;

    const comparison = shownComparison;
    const [login, comparisonName] = [shownAudit.profile.login, comparison?.profile.login];
    const options = {
      audit: shownAudit,
      comparison,
      shareUrl: buildShareUrl(comparisonName).toString(),
      locale,
    };
    if (format === "markdown") {
      downloadTextFile(
        buildAuditMarkdown(options),
        "text/markdown;charset=utf-8",
        auditReportFilename(login, comparisonName),
      );
    } else if (format === "html") {
      downloadTextFile(
        buildAuditHtml(options),
        "text/html;charset=utf-8",
        auditHtmlReportFilename(login, comparisonName),
      );
    } else {
      downloadTextFile(
        serializeAuditDataExport(options),
        "application/json;charset=utf-8",
        auditDataFilename(login, comparisonName),
      );
    }
  }

  /** Says how a request about the local memory ended. */
  function report(say: (status: Words["memory"]["status"]) => string) {
    setHistoryStatus({ say: (said) => say(said.memory.status) });
  }

  function downloadHistoryBackup() {
    try {
      const history = parseAuditHistory(window.localStorage.getItem(AUDIT_HISTORY_STORAGE_KEY));
      const snapshotCount = countAuditHistorySnapshots(history);
      if (snapshotCount === 0) {
        report((status) => status.nothingToBackUp);
        return;
      }

      const exportedAt = new Date().toISOString();
      downloadTextFile(
        serializeAuditHistoryBackup(history, exportedAt),
        "application/json;charset=utf-8",
        auditHistoryBackupFilename(exportedAt),
      );
      report((status) => status.backedUp(snapshotCount));
    } catch {
      report((status) => status.backupBlocked);
    }
  }

  function downloadHistoryTimeline() {
    if (!audit || !localProgress?.timeline.length) {
      report((status) => status.noTimeline);
      return;
    }

    const exportedAt = new Date().toISOString();
    const { login } = audit.profile;
    const count = localProgress.timeline.length;
    downloadTextFile(
      serializeAuditTimelineCsv(localProgress.timeline),
      "text/csv;charset=utf-8",
      auditTimelineCsvFilename(login, exportedAt),
    );
    report((status) => status.timelineSaved(login, count));
  }

  async function importHistoryBackup(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    if (file.size > MAX_HISTORY_BACKUP_BYTES) {
      report((status) => status.tooLarge);
      return;
    }

    try {
      const backup = parseAuditHistoryBackup(await file.text());
      if (!backup) {
        report((status) => status.invalid);
        return;
      }

      const currentHistory = parseAuditHistory(window.localStorage.getItem(AUDIT_HISTORY_STORAGE_KEY));
      const mergedHistory = mergeAuditHistories(currentHistory, backup.history);
      window.localStorage.setItem(AUDIT_HISTORY_STORAGE_KEY, serializeAuditHistory(mergedHistory));
      setRecentProfiles(listRecentAuditProfiles(mergedHistory));

      if (audit) {
        const currentSnapshot = createAuditSnapshot(audit);
        const previous = findComparisonSnapshot(mergedHistory, currentSnapshot);
        const recordingEnabled = localProgress?.recordingEnabled
          ?? parseAuditHistoryRecordingPreference(
            window.localStorage.getItem(AUDIT_HISTORY_RECORDING_STORAGE_KEY),
          );
        setLocalProgress({
          current: currentSnapshot,
          previous,
          changes: previous ? compareAuditSnapshots(currentSnapshot, previous) : null,
          timeline: buildAuditTimeline(mergedHistory, currentSnapshot.login),
          recorded: currentSnapshot.complete && recordingEnabled,
          recordingEnabled,
          storageAvailable: true,
          cleared: false,
        });
      }

      const snapshotCount = countAuditHistorySnapshots(mergedHistory);
      const profileCount = Object.keys(mergedHistory).length;
      report((status) => status.restored(snapshotCount, profileCount));
    } catch {
      report((status) => status.restoreFailed);
    }
  }

  function clearProfileLocalProgress() {
    if (!audit || !localProgress) return;

    const { login } = audit.profile;
    try {
      const result = clearStoredAuditHistory(window.localStorage, { scope: "profile", login });
      setRecentProfiles(listRecentAuditProfiles(result.history));
      report((status) => status.profileErased(login));

      setLocalProgress({
        ...localProgress,
        previous: null,
        changes: null,
        timeline: [],
        recorded: false,
        cleared: true,
      });
    } catch {
      setLocalProgress({
        ...localProgress,
        storageAvailable: false,
      });
    }
  }

  function clearAllLocalProgress() {
    if (!localProgress) return;

    try {
      clearStoredAuditHistory(window.localStorage, { scope: "all" });
      setRecentProfiles([]);
      report((status) => status.allErased);
      setLocalProgress({
        ...localProgress,
        previous: null,
        changes: null,
        timeline: [],
        recorded: false,
        recordingEnabled: false,
        cleared: true,
      });
    } catch {
      setLocalProgress({
        ...localProgress,
        storageAvailable: false,
      });
    }
  }

  function toggleHistoryRecording() {
    if (!audit || !localProgress?.storageAvailable) return;

    const recordingEnabled = !localProgress.recordingEnabled;
    try {
      window.localStorage.setItem(
        AUDIT_HISTORY_RECORDING_STORAGE_KEY,
        serializeAuditHistoryRecordingPreference(recordingEnabled),
      );

      if (!recordingEnabled) {
        setLocalProgress({
          ...localProgress,
          recordingEnabled: false,
        });
        return;
      }

      const history = parseAuditHistory(window.localStorage.getItem(AUDIT_HISTORY_STORAGE_KEY));
      const currentSnapshot = createAuditSnapshot(audit);
      const previous = findComparisonSnapshot(history, currentSnapshot);
      const recording = applyAuditHistoryRecordingPreference(history, currentSnapshot, true);

      if (recording.recorded) {
        window.localStorage.setItem(
          AUDIT_HISTORY_STORAGE_KEY,
          serializeAuditHistory(recording.history),
        );
      }
      setRecentProfiles(listRecentAuditProfiles(recording.history));
      setLocalProgress({
        current: currentSnapshot,
        previous,
        changes: previous ? compareAuditSnapshots(currentSnapshot, previous) : null,
        timeline: buildAuditTimeline(recording.history, currentSnapshot.login),
        recorded: recording.recorded,
        recordingEnabled: true,
        storageAvailable: true,
        cleared: recording.recorded ? false : localProgress.cleared,
      });
    } catch {
      setLocalProgress({
        ...localProgress,
        storageAvailable: false,
      });
    }
  }

  const partial = shownAudit ? missedAnAnswer(shownAudit) : false;
  // Badges that this site never reads are explained where they would be, not as a failure up here.
  const notices = shownAudit?.warnings.filter((warning) => warning !== words.warnings.badgesNeedAServer) ?? [];

  return (
    <main lang={locale}>
      <a className="skip-link" href="#main-content">{words.site.skip}</a>
      <SkySection
        login={routeLogin}
        request={refreshRequest}
        pendingFocusRef={pendingSkyFocusLoginRef}
        nav={<SiteNav />}
        search={(
          <SearchForm
            key={routeLogin}
            login={routeLogin}
            busy={showLoading}
            invalid={searchInvalid}
            recentProfiles={recentProfiles}
            onSubmit={submit}
          />
        )}
      />

      {error && errorIsCurrent ? (
        <section
          className="error-panel audit-focus-target"
          role="alert"
          aria-labelledby="audit-error-title"
          ref={auditErrorRef}
          tabIndex={-1}
        >
          <span aria-hidden="true">!</span>
          <div>
            <strong id="audit-error-title">{words.audit.stopped}</strong>
            <p>{error.say(words)}</p>
            <button className="error-retry" type="button" onClick={retryFailedAudit}>{words.audit.retry}</button>
          </div>
        </section>
      ) : null}

      {showLoading && (!audit || routeIsPending) ? (
        <section className="loading-grid" aria-label={words.audit.loading} aria-live="polite">
          <div /><div /><div /><div />
        </section>
      ) : null}

      {shownAudit && auditIsCurrent ? (
        <div className="dashboard">
          {notices.length ? (
            <section
              className={partial ? "data-warning" : "data-warning is-note"}
              role="status"
              aria-label={partial ? words.audit.partialLabel : words.audit.datesLabel}
            >
              <strong>{partial ? words.audit.partial : words.audit.dates}</strong>
              <ul>
                {notices.map((warning) => <li key={warning}>{warning}</li>)}
              </ul>
            </section>
          ) : null}

          {refreshError ? (
            <section className="refresh-warning" role="status" aria-label={words.audit.refreshFailedLabel}>
              <strong>{words.audit.refreshFailed}</strong>
              <span>{refreshError.say(words)}</span>
            </section>
          ) : null}

          <ProfileHeader
            audit={shownAudit}
            headingRef={auditResultHeadingRef}
            refreshing={primaryRefreshing}
            preparing={comparisonLoading}
            shareStatus={activeShareState}
            comparisonLogin={comparisonLogin}
            onRefresh={requestAuditRefresh}
            onShare={shareCurrentAudit}
            onDownload={downloadReport}
          />

          <ClosestMilestone achievements={shownAudit.achievements} />

          <AchievementMap audit={shownAudit} />

          <Comparison
            primary={shownAudit}
            secondary={shownComparison}
            login={comparisonLogin}
            loading={comparisonLoading}
            error={comparisonError}
            formError={comparisonFormError?.say ?? null}
            errorRef={comparisonErrorRef}
            resultHeadingRef={comparisonResultHeadingRef}
            onSubmit={submitComparison}
            onRemove={removeComparison}
            onSwap={swapComparison}
          />

          <EvidenceLedger audit={shownAudit} comparison={shownComparison} />

          <p className="freshness">
            {words.audit.generatedOn}{" "}
            <time dateTime={shownAudit.generatedAt}>{formatMoment(shownAudit.generatedAt, locale)}</time>
            {partial ? <span> · {words.audit.partialAudit}</span> : null}
          </p>
        </div>
      ) : null}

      <LocalMemory
        key={routeLogin.toLowerCase()}
        login={routeLogin}
        audit={auditIsCurrent ? shownAudit : null}
        memory={auditIsCurrent ? localProgress : null}
        recentProfiles={recentProfiles}
        status={historyStatus?.say ?? null}
        actions={{
          onClearAll: clearAllLocalProgress,
          onClearProfile: clearProfileLocalProgress,
          onDownloadBackup: downloadHistoryBackup,
          onDownloadTimeline: downloadHistoryTimeline,
          onImportBackup: importHistoryBackup,
          onToggleRecording: toggleHistoryRecording,
        }}
      />

      <SiteFooter />
    </main>
  );
}
