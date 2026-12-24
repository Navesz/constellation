import assert from "node:assert/strict";
import test from "node:test";
import {
  ACHIEVEMENT_CATALOG_REVIEWED_AT,
  GITHUB_ACHIEVEMENTS_REFERENCE_URL,
  GITHUB_COMMUNITY_ACHIEVEMENT_NOTICE_URL,
  achievementCriteriaLabel as achievementCriteriaLabelIn,
  achievementDefinitions,
  achievementMilestoneLabel as achievementMilestoneLabelIn,
  badgeTrailsCount,
  buildAchievementProgress as buildAchievementProgressIn,
  isActionableAchievement,
  milestonePercent,
  selectClosestMilestone,
} from "../lib/achievements.ts";
import {
  githubAchievementDetailUrl,
  loginFromInput,
  normalizeGitHubLogin,
  parseVisibleAchievements,
  readVisibleAchievements,
} from "../lib/github-profile.ts";

// These assertions are the Portuguese of before the English version, unchanged.
const buildAchievementProgress = (visible, metrics, options) =>
  buildAchievementProgressIn(visible, metrics, { ...options, locale: "pt-BR" });
const achievementCriteriaLabel = (achievement) => achievementCriteriaLabelIn(achievement, "pt-BR");
const achievementMilestoneLabel = (achievement) => achievementMilestoneLabelIn(achievement, "pt-BR");

test("normalizes valid GitHub logins and rejects malformed values", () => {
  assert.equal(normalizeGitHubLogin("  @octocat  "), "octocat");
  assert.equal(normalizeGitHubLogin("a".repeat(39)), "a".repeat(39));
  assert.equal(normalizeGitHubLogin("-invalid"), null);
  assert.equal(normalizeGitHubLogin("invalid-"), null);
  assert.equal(normalizeGitHubLogin("a".repeat(40)), null);
});

test("finds the login in the address of a profile that was pasted in a form", () => {
  for (const typed of [
    "antfu", " @antfu ", "https://github.com/antfu", "https://github.com/antfu/", "http://www.github.com/antfu",
    "github.com/antfu", "GitHub.com/antfu?tab=repositories", "https://github.com/antfu/ni", "https://github.com/antfu#top",
  ]) assert.equal(loginFromInput(typed), "antfu", typed);
  for (const typed of [
    "", null, "https://github.com/", "https://gitlab.com/antfu", "https://github.com.example.test/antfu",
    "https://example.test/github.com/antfu", "https://github.com/-antfu", `https://github.com/${"a".repeat(40)}`,
  ]) assert.equal(loginFromInput(typed), null, String(typed));
  // The API and the address of the page still take a login only.
  assert.equal(normalizeGitHubLogin("https://github.com/antfu"), null);
});

test("builds safe GitHub detail links for visible achievements", () => {
  assert.equal(
    githubAchievementDetailUrl("Navesz", "Pull-Shark"),
    "https://github.com/Navesz?achievement=pull-shark&tab=achievements",
  );
  assert.equal(githubAchievementDetailUrl("not a login", "pull-shark"), null);
  assert.equal(githubAchievementDetailUrl("octocat", "pull-shark/escape"), null);
});

test("parses achievement tiers and keeps the highest duplicate tier", () => {
  const html = `
    <a href="/octocat?achievement=pull-shark&amp;tab=achievements">
      <img alt="Achievement: Pull Shark"><span> x2 </span>
    </a>
    <a href="/octocat?achievement=pull-shark&tab=achievements">
      <img alt="Achievement: Pull Shark"><span>x1</span>
    </a>
    <a href="/octocat?achievement=quickdraw&amp;tab=achievements">
      <img alt="Achievement: Quickdraw">
    </a>`;

  assert.deepEqual(parseVisibleAchievements(html, "octocat"), [
    { name: "Pull Shark", slug: "pull-shark", tier: 2 },
    { name: "Quickdraw", slug: "quickdraw", tier: 1 },
  ]);
});

test("parses reordered and encoded GitHub achievement links", () => {
  const html = `
    <a class="achievement" href='https://github.com/OctoCat?tab=achievements&amp;from=profile&amp;achievement=PAIR-EXTRAORDINAIRE'>
      <span><img class="badge" alt='Achievement: Pair &amp; Extraordinaire'></span>
      <strong>x3</strong>
    </a>
    <a href="/octocat?tab=achievements&#38;achievement=quickdraw">
      <img alt="Achievement: Quickdraw">
    </a>`;

  assert.deepEqual(parseVisibleAchievements(html, "octocat"), [
    { name: "Pair & Extraordinaire", slug: "pair-extraordinaire", tier: 3 },
    { name: "Quickdraw", slug: "quickdraw", tier: 1 },
  ]);
});

test("ignores achievement-shaped links outside the audited GitHub profile", () => {
  const html = `
    <a href="https://example.test/octocat?achievement=quickdraw&amp;tab=achievements">
      <img alt="Achievement: Quickdraw">
    </a>
    <a href="/hubot?achievement=pull-shark&amp;tab=achievements">
      <img alt="Achievement: Pull Shark">
    </a>
    <a href="/octocat?achievement=yolo&amp;achievement=quickdraw&amp;tab=achievements">
      <img alt="Achievement: YOLO">
    </a>
    <a href="/octocat?achievement=galaxy-brain&amp;tab=repositories">
      <img alt="Achievement: Galaxy Brain">
    </a>
    <a href="/octocat?achievement=starstruck&amp;tab=achievements#redirect">
      <img alt="Achievement: Starstruck">
    </a>
    <a href="/octocat?achievement=quickdraw&amp;tab=achievements">
      <span alt="Achievement: Quickdraw"></span>
    </a>`;

  assert.deepEqual(parseVisibleAchievements(html, "octocat"), []);
  assert.deepEqual(parseVisibleAchievements(html, "-invalid"), []);
});

test("reads no badges as zero only on the page of that very profile", () => {
  const page = (login, body = "") => `<head><meta property="profile:username" content="${login}" /></head>${body}`;
  const badge = '<a href="/octocat?achievement=yolo&amp;tab=achievements"><img alt="Achievement: YOLO"></a>';

  assert.deepEqual(readVisibleAchievements(page("OctoCat"), "octocat"), []);
  assert.equal(readVisibleAchievements(page("octocat", badge), "octocat").length, 1);
  // The profile text can link to the badge of somebody else.
  assert.deepEqual(readVisibleAchievements(page("octocat", badge.replace("/octocat", "/hubot")), "octocat"), []);

  for (const [what, html] of [
    ["a request to sign in", "<title>Sign in to GitHub</title>Please sign in to continue"],
    ["an empty answer", ""],
    ["another profile", page("hubot")],
    ["badges written in a new way", page("octocat", badge.replaceAll(/<img[^>]*>/g, "<svg></svg>"))],
  ]) {
    assert.throws(() => readVisibleAchievements(html, "octocat"), { reason: "invalid-response" }, what);
  }
});

test("labels badge-derived counts as confirmed minimums", () => {
  const progress = buildAchievementProgress(
    [{ name: "Pull Shark", slug: "pull-shark", tier: 2 }],
    { mergedPullRequests: 1, topRepositoryStars: 7 },
  );

  const pullShark = progress.find((item) => item.slug === "pull-shark");
  assert.equal(pullShark.current, 16);
  assert.equal(pullShark.nextThreshold, 128);
  assert.equal(pullShark.currentIsMinimum, true);
  assert.equal(pullShark.progressLabel, "pelo menos 16 de 128");
  assert.equal(pullShark.confidenceLabel, "mínimo confirmado pelo selo");
});

test("does not say that a measured count waits for its source", () => {
  const read = (topRepositoryStars) => buildAchievementProgress([], { topRepositoryStars }, { achievementScanAvailable: false });
  const milestoneOf = (progress, slug) => achievementMilestoneLabel(progress.find((item) => item.slug === slug));
  assert.equal(milestoneOf(read(5_000), "starstruck"), "Além do último marco conhecido");
  assert.equal(milestoneOf(read(40), "starstruck"), "Próximo: 128");
  assert.equal(milestoneOf(read(40), "quickdraw"), "Aguardando fonte");
});

test("keeps public repository stars as a measured signal", () => {
  const progress = buildAchievementProgress([], {
    mergedPullRequests: 0,
    topRepositoryStars: 7,
  });

  const starstruck = progress.find((item) => item.slug === "starstruck");
  assert.equal(starstruck.unlocked, false);
  assert.equal(starstruck.current, 7);
  assert.equal(starstruck.nextThreshold, 16);
  assert.equal(starstruck.measurementKind, "measured");
  assert.equal(starstruck.progressLabel, "7 de 16");
});

test("keeps private badge progress unknown and out of the closest milestone", () => {
  const progress = buildAchievementProgress([], {
    mergedPullRequests: 3,
    topRepositoryStars: 0,
  });

  const quickdraw = progress.find((item) => item.slug === "quickdraw");
  assert.equal(quickdraw.current, null);
  assert.equal(quickdraw.nextThreshold, 1);
  assert.equal(quickdraw.measurementKind, "not-public");
  assert.equal(quickdraw.progressLabel, "progresso não público");

  const milestone = selectClosestMilestone(progress);
  assert.equal(milestone?.slug, "pull-shark");
  assert.equal(milestone?.current, 3);
  assert.equal(milestone?.nextThreshold, 16);
});

test("returns no milestone when every available counter is private", () => {
  const progress = buildAchievementProgress([], {});
  assert.equal(selectClosestMilestone(progress), null);
});

test("marks badge-only progress as unknown when the achievement scan is unavailable", () => {
  const progress = buildAchievementProgress(
    [],
    {},
    { achievementScanAvailable: false },
  );

  const quickdraw = progress.find((item) => item.slug === "quickdraw");
  assert.equal(quickdraw.unlocked, false);
  assert.equal(quickdraw.badgeStatus, "unavailable");
  assert.equal(quickdraw.nextThreshold, null);
  assert.equal(quickdraw.measurementKind, "unavailable");
  assert.equal(quickdraw.progressLabel, "estado temporariamente indisponível");
});

test("preserves measured progress when only the badge scan is unavailable", () => {
  const progress = buildAchievementProgress(
    [],
    { mergedPullRequests: 3 },
    { achievementScanAvailable: false },
  );

  const pullShark = progress.find((item) => item.slug === "pull-shark");
  assert.equal(pullShark.unlocked, false);
  assert.equal(pullShark.badgeStatus, "unavailable");
  assert.equal(pullShark.current, 3);
  assert.equal(pullShark.nextThreshold, 16);
  assert.equal(pullShark.measurementKind, "measured");
});

test("models official historical achievements without making them actionable", () => {
  const progress = buildAchievementProgress(
    [
      { name: "Mars 2020 Contributor", slug: "mars-2020-contributor", tier: 1 },
      { name: "Arctic Code Vault Contributor", slug: "arctic-code-vault-contributor", tier: 1 },
    ],
    {},
  );

  const mars = progress.find((item) => item.slug === "mars-2020-contributor");
  const arctic = progress.find((item) => item.slug === "arctic-code-vault-contributor");
  assert.ok(mars);
  assert.ok(arctic);
  assert.equal(mars.catalogStatus, "modeled");
  assert.equal(mars.earningStatus, "historical");
  assert.match(mars.documentationUrl, /^https:\/\/docs\.github\.com\//);
  assert.equal(mars.unlocked, true);
  assert.equal(mars.current, 1);
  assert.equal(mars.nextThreshold, null);
  assert.equal(mars.measurementKind, "confirmed-minimum");
  assert.equal(mars.progressLabel, "reconhecimento histórico confirmado");
  assert.equal(mars.confidenceLabel, "reconhecimento histórico confirmado pelo selo");
  assert.equal(arctic.earningStatus, "historical");
  assert.match(arctic.documentationUrl, /^https:\/\/archiveprogram\.github\.com\//);
  assert.equal(selectClosestMilestone(progress), null);
  assert.equal(achievementCriteriaLabel(mars), "evento histórico com contexto oficial");
});

test("keeps newly released or unknown achievements discoverable", () => {
  const progress = buildAchievementProgress(
    [{ name: "Open Sourcerer", slug: "open-sourcerer", tier: 1 }],
    {},
  );

  const discovered = progress.find((item) => item.slug === "open-sourcerer");
  assert.ok(discovered);
  assert.equal(discovered.catalogStatus, "discovered");
  assert.equal(discovered.earningStatus, "unknown");
  assert.equal(discovered.documentationUrl, null);
  assert.equal(discovered.unlocked, true);
  assert.equal(discovered.current, null);
  assert.equal(discovered.nextThreshold, null);
  assert.equal(discovered.measurementKind, "not-public");
  assert.equal(discovered.progressLabel, "selo público detectado");
  assert.equal(achievementCriteriaLabel(discovered), "critério ainda não catalogado");
});

test("publishes review provenance and an anti-spam guardrail for Galaxy Brain", () => {
  const progress = buildAchievementProgress([], {});
  const galaxyBrain = progress.find((item) => item.slug === "galaxy-brain");
  const pullShark = progress.find((item) => item.slug === "pull-shark");

  assert.equal(ACHIEVEMENT_CATALOG_REVIEWED_AT, "2026-07-31");
  assert.match(GITHUB_ACHIEVEMENTS_REFERENCE_URL, /^https:\/\/docs\.github\.com\//);
  assert.match(GITHUB_COMMUNITY_ACHIEVEMENT_NOTICE_URL, /^https:\/\/github\.com\/orgs\/community\/discussions\//);
  assert.ok(galaxyBrain);
  assert.match(galaxyBrain.nextAction, /Community oficial não concede mais conquistas/);
  assert.equal(galaxyBrain.documentationUrl, GITHUB_COMMUNITY_ACHIEVEMENT_NOTICE_URL);
  assert.ok(pullShark);
  assert.equal(
    achievementCriteriaLabel(pullShark),
    "critério catalogado; recurso do GitHub em prévia pública",
  );
});

test("never presents a count past the next level as progress towards it", () => {
  const progress = buildAchievementProgress(
    [{ name: "Pull Shark", slug: "pull-shark", tier: 1 }],
    { mergedPullRequests: 40 },
  );
  const pullShark = progress.find((item) => item.slug === "pull-shark");

  assert.equal(pullShark.current, 40);
  assert.equal(pullShark.measurementKind, "measured");
  assert.equal(pullShark.nextThreshold, null);
  assert.equal(pullShark.progressLabel, "40 medidos; selo ainda no nível 1");
  assert.equal(achievementMilestoneLabel(pullShark), "Nível 2: a partir de 16");
  assert.equal(isActionableAchievement(pullShark), false);
  assert.equal(selectClosestMilestone(progress), null);
});

test("treats a count exactly at the next level as a badge that has not caught up", () => {
  const [pullShark] = buildAchievementProgress(
    [{ name: "Pull Shark", slug: "pull-shark", tier: 1 }],
    { mergedPullRequests: 16 },
  ).filter((item) => item.slug === "pull-shark");

  assert.equal(pullShark.nextThreshold, null);
  assert.equal(pullShark.progressLabel, "16 medidos; selo ainda no nível 1");
});

test("ignores impossible progress carried by a reading made before this rule", () => {
  const [pullShark] = buildAchievementProgress(
    [{ name: "Pull Shark", slug: "pull-shark", tier: 1 }],
    { mergedPullRequests: 40 },
  ).filter((item) => item.slug === "pull-shark");
  const olderReading = { ...pullShark, nextThreshold: 16, progressLabel: "40 de 16" };

  assert.equal(isActionableAchievement(olderReading), false);
  assert.equal(selectClosestMilestone([olderReading]), null);
  assert.equal(achievementMilestoneLabel(olderReading), "Nível 2: a partir de 16");
});

test("keeps every progress reading below its next level, for every tier and count", () => {
  let readings = 0;
  let trailing = 0;

  for (const definition of achievementDefinitions) {
    const counts = new Set([0, 1, 100_000]);
    for (const threshold of definition.thresholds) {
      for (const offset of [-1, 0, 1]) counts.add(threshold + offset);
    }

    for (let tier = 0; tier <= definition.thresholds.length + 1; tier += 1) {
      for (const count of definition.metric ? counts : [undefined]) {
        for (const achievementScanAvailable of tier === 0 ? [true, false] : [true]) {
          const progress = buildAchievementProgress(
            tier === 0 ? [] : [{ name: definition.name, slug: definition.slug, tier }],
            count === undefined ? {} : { [definition.metric]: count },
            { achievementScanAvailable },
          );
          const item = progress.find((candidate) => candidate.slug === definition.slug);
          const context = `${definition.slug}, tier ${tier}, count ${count}`;

          const fraction = item.progressLabel.match(/([\d.]+) de ([\d.]+)$/);
          if (fraction) {
            const [reached, wanted] = fraction.slice(1).map((value) => Number(value.replaceAll(".", "")));
            assert.ok(reached < wanted, `${context}: ${item.progressLabel}`);
          }
          if (item.current !== null && item.nextThreshold !== null) {
            assert.ok(item.current < item.nextThreshold, `${context}: ${item.current}/${item.nextThreshold}`);
          }
          if (isActionableAchievement(item)) {
            const percent = milestonePercent(item);
            assert.ok(percent >= 0 && percent < 100, `${context}: ${percent}%`);
            readings += 1;
          }
          if (badgeTrailsCount(item)) {
            assert.match(item.progressLabel, /^[\d.]+ medidos; selo ainda no nível \d+$/);
            assert.equal(isActionableAchievement(item), false, context);
            trailing += 1;
          }
        }
      }
    }
  }

  assert.ok(readings > 0);
  assert.ok(trailing > 0);
});

test("rounds milestone progress down so that only a reached level reads as complete", () => {
  const [pullShark] = buildAchievementProgress(
    [{ name: "Pull Shark", slug: "pull-shark", tier: 3 }],
    { mergedPullRequests: 1023 },
  ).filter((item) => item.slug === "pull-shark");

  assert.equal(pullShark.progressLabel, "1.023 de 1.024");
  assert.equal(milestonePercent(pullShark), 99);
});
