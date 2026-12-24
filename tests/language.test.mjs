import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { achievementDefinitions } from "../lib/achievements.ts";
import { isAuditResponse } from "../lib/audit-contract.ts";
import { buildAuditHtml } from "../lib/audit-html-report.ts";
import { localizeAudit } from "../lib/audit-language.ts";
import { buildAuditMarkdown } from "../lib/audit-report.ts";
import { GITHUB_REQUEST_TIMEOUT_MS } from "../lib/github-request.ts";
import { LANGUAGE_BOOT_SCRIPT } from "../lib/i18n/boot.ts";
import { formatChange, formatCompact, formatCount, formatDay, formatMoment } from "../lib/i18n/format.ts";
import { LANGUAGE_STORAGE_KEY, LOCALES, chooseLocale, parseLocale, withLanguage } from "../lib/i18n/locale.ts";
import { recognize, wordsFor } from "../lib/i18n/words.ts";
import { compareProfiles, serializeProfileComparisonCsv } from "../lib/profile-comparison.ts";
import { ACCOUNTS, auditAccount } from "./audit-fixtures.mjs";
import { foreignTo, sentences, watched } from "./dictionary.mjs";

const golden = (name) =>
  readFileSync(new URL(`./golden/${name}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const shareUrl = "https://navesz.github.io/constellation/?login=polar-lights&compare=lost-signal";
const audits = (locale) => Promise.all(Object.keys(ACCOUNTS).map((login) => auditAccount(login, { locale })));

async function files(locale) {
  const [first, quiet, lost] = await audits(locale);
  const report = { audit: first, comparison: lost, shareUrl, locale };
  return {
    "report.md": buildAuditMarkdown(report),
    "report.html": buildAuditHtml(report),
    "comparison.csv": serializeProfileComparisonCsv(
      "polar-lights", "quiet-comet", compareProfiles(first, quiet, locale), locale,
    ).replaceAll("\r\n", "\n"),
  };
}

/** The fields of an audit that hold sentences; the others are data and codes. */
function auditText({ achievements, sourceDiagnostics, warnings }) {
  return [
    ...achievements.flatMap(({ description, nextAction, progressLabel, confidenceLabel }) =>
      [description, nextAction, progressLabel, confidenceLabel]),
    ...Object.values(sourceDiagnostics).map((diagnostic) => diagnostic?.message ?? ""),
    ...warnings,
  ];
}

/** The keys of a dictionary, and how many arguments each of its sentences waits for. */
function shape(value) {
  if (typeof value === "function") return `function/${value.length}`;
  if (Array.isArray(value)) return value.map(shape);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner)]));
  }
  return typeof value;
}

test("says the same things in both languages, with the same arguments", () => {
  assert.deepEqual(shape(wordsFor("pt-BR")), shape(wordsFor("en")));
  for (const locale of LOCALES) assert.equal(wordsFor(locale).locale, locale);
});

test("translates every sentence instead of copying it", () => {
  const portuguese = new Map(sentences(wordsFor("pt-BR")));
  const copied = sentences(wordsFor("en")).filter(([path, text]) => portuguese.get(path) === text).map(([path]) => path);
  // Names, formats and codes are the same word in both languages.
  assert.deepEqual(copied.filter((path) => !/^docs\.responses\.states\.\d\.0$/.test(path)), [
    "site.project",
    "memory.short.mergedPullRequests",
    "memory.columns.pullRequests",
    "report.forks",
    "report.delta",
    "docs.card.base",
    "docs.card.formatValue",
    "docs.card.cors",
    "docs.responses.columns.http",
  ]);
});

test("has a sentence for each badge of the catalog, and for no other", () => {
  const slugs = achievementDefinitions.map(({ slug }) => slug).sort();
  for (const locale of LOCALES) {
    assert.deepEqual(Object.keys(wordsFor(locale).achievements.catalog).sort(), slugs);
    assert.match(wordsFor(locale).diagnostics.timeout, new RegExp(`\\b${GITHUB_REQUEST_TIMEOUT_MS / 1000}\\b`));
  }
});

test("counts one thing and many things with different words", () => {
  const [english, portuguese] = LOCALES.map(wordsFor);
  assert.equal(english.evidence.profile.result(1, 1), "1 follower · 1 repository");
  assert.equal(english.evidence.profile.result(1234, 0), "1,234 followers · 0 repositories");
  assert.equal(portuguese.evidence.profile.result(1, 1), "1 seguidor · 1 repositório");
  assert.equal(portuguese.evidence.profile.result(1234, 0), "1.234 seguidores · 0 repositórios");
  assert.equal(english.memory.kept(1, 1), "1 reading of 1 profile");
  assert.equal(portuguese.memory.kept(3, 2), "3 leituras de 2 perfis");
});

test("writes numbers and dates the way each language reads them", () => {
  assert.equal(formatCount(18_400, "en"), "18,400");
  assert.equal(formatCount(18_400, "pt-BR"), "18.400");
  assert.equal(formatCompact(84_900, "en"), "85K");
  assert.equal(formatCompact(84_900, "pt-BR").replace(/\s/, " "), "85 mil");
  assert.equal(formatChange(-1_200, "en"), "−1,200");
  assert.equal(formatChange(3, "pt-BR"), "+3");
  assert.equal(formatChange(0, "en"), "0");
  // The month is a word in English, because 04/05 is two different days around the world.
  assert.match(formatMoment("2026-05-04T12:00:00.000Z", "en"), /^May \d, 2026/);
  assert.match(formatMoment("2026-05-04T12:00:00.000Z", "pt-BR"), /^\d{2}\/05\/2026/);
  assert.equal(formatDay("2026-07-31", "en"), "Jul 31, 2026");
  assert.equal(formatDay("2026-07-31", "pt-BR"), "31 de jul. de 2026");
});

test("keeps the Portuguese files exactly as they were before the English version", async () => {
  assert.deepEqual(
    await Promise.all(["polar-lights", "lost-signal", "quiet-comet"]
      .map((login) => auditAccount(login, { locale: "pt-BR" }))),
    JSON.parse(golden("audits-pt-BR.json")),
  );
  const written = await files("pt-BR");
  for (const [name, contents] of Object.entries(written)) {
    assert.equal(contents, golden(name.replace(".", "-pt-BR.")), name);
  }
});

test("leaves no sentence of one language in the files of the other", async () => {
  for (const locale of LOCALES) {
    assert.ok(watched(locale) > 300);
    const texts = { ...await files(locale), "audit.json": (await audits(locale)).flatMap(auditText).join("\n") };
    for (const [name, file] of Object.entries(texts)) {
      // Markup and the addresses of GitHub are in English for everybody.
      const contents = file
        .replaceAll(/<style>[\s\S]*?<\/style>|<[^>]+>/g, " ")
        .replaceAll(/https:\/\/[^\s")]+/g, "");
      assert.deepEqual(foreignTo(locale, contents), [], `${name} in ${locale}`);
      if (locale === "en") assert.doesNotMatch(contents, /[ãõçáéíóúâêô]/i, name);
    }
    assert.match(texts["report.html"], new RegExp(`<html lang="${locale}">`));
  }
});

test("says an audit again in another language without losing or changing a fact", async () => {
  const [english, portuguese] = [await audits("en"), await audits("pt-BR")];
  for (const [index, audit] of english.entries()) {
    const translated = localizeAudit(audit, "pt-BR");
    assert.ok(isAuditResponse(translated));
    assert.deepEqual(translated, portuguese[index]);
    assert.deepEqual(localizeAudit(translated, "en"), audit);
    assert.deepEqual(localizeAudit(audit, "en"), audit);
  }
});

test("keeps a warning or a diagnostic that this app did not write", async () => {
  const audit = await auditAccount("lost-signal", { locale: "en" });
  audit.warnings.push("Uma frase de outro lugar.");
  audit.sourceDiagnostics.repositories.message = "written by hand";
  const translated = localizeAudit(audit, "pt-BR");
  assert.equal(translated.warnings.at(-1), "Uma frase de outro lugar.");
  assert.equal(translated.sourceDiagnostics.repositories.message, "written by hand");
  assert.match(translated.warnings[1], /^A busca de pull requests não respondeu/);
});

test("is not misled by a badge whose name is a word of the language itself", () => {
  const facts = { ...achievementDefinitions[0], slug: "constructor", catalogStatus: "modeled" };
  const audit = {
    sourceDiagnostics: { achievements: null, mergedPullRequests: null, repositories: null },
    warnings: [],
    achievements: [{ ...facts, unlocked: false, tier: 0, current: null, measurementKind: "not-public" }],
  };
  const [achievement] = localizeAudit(audit, "en").achievements;
  assert.equal(achievement.description, wordsFor("en").achievements.uncataloged.description);
});

test("recognizes its own sentences in any language and nothing else", () => {
  const section = (words) => words.failures;
  const say = recognize("Perfil não encontrado no GitHub.", section);
  assert.equal(say(wordsFor("en")), "Profile not found on GitHub.");
  assert.equal(recognize("Something else.", section), null);
});

test("reads a language from an address, a storage or a browser", () => {
  for (const value of ["pt", "PT", "pt-BR", "pt-PT", "pt_BR", " pt "]) assert.equal(parseLocale(value), "pt-BR", value);
  for (const value of ["en", "en-GB", "EN_us"]) assert.equal(parseLocale(value), "en", value);
  for (const value of ["", "fr", "ptx", "english", null, undefined]) assert.equal(parseLocale(value), null);

  assert.equal(chooseLocale([]), "en");
  assert.equal(chooseLocale(["fr", "de"]), "en");
  assert.equal(chooseLocale([null, "es", "pt-PT", "en"]), "pt-BR");
  assert.equal(chooseLocale(["en", "pt-BR"]), "en");
  assert.equal(withLanguage("login=antfu&compare=matz", "pt-BR"), "?login=antfu&compare=matz&lang=pt");
  assert.equal(withLanguage("?lang=pt&login=antfu", "en"), "?lang=en&login=antfu");
});

/** Runs the script of the page head in a stand-in for a browser. */
function boot({ search = "", session = null, local = null, languages = ["en-US"], blocked = false }) {
  const storage = (value) => ({
    getItem(key) {
      if (blocked) throw new Error("blocked");
      return key === LANGUAGE_STORAGE_KEY ? value : null;
    },
  });
  const root = { lang: "en", dataset: {} };
  const timers = [];
  vm.runInNewContext(LANGUAGE_BOOT_SCRIPT, {
    URLSearchParams,
    location: { search },
    navigator: { languages },
    sessionStorage: storage(session),
    localStorage: storage(local),
    document: { documentElement: root },
    setTimeout: (callback, delay) => timers.push({ callback, delay }),
  });
  return { root, timers };
}

test("chooses the language before the first paint exactly as the page does after it", () => {
  const values = [null, "pt", "pt-BR", "en", "fr", " PT-pt", "ptx"];
  for (const asked of values) {
    for (const session of values) {
      for (const local of [null, "pt-BR", "en"]) {
        for (const languages of [["en-US"], ["pt-BR", "en"], ["es", "pt"], ["ja"], []]) {
          const search = asked === null ? "" : `?lang=${encodeURIComponent(asked)}`;
          const { root } = boot({ search, session, local, languages });
          const expected = chooseLocale([asked, session, local, ...languages]);
          assert.equal(root.lang, expected, JSON.stringify({ asked, session, local, languages }));
        }
      }
    }
  }
  assert.equal(boot({ session: "pt-BR", blocked: true }).root.lang, "en");
});

test("holds the words back only while the other language is on its way", () => {
  assert.equal("translating" in boot({}).root.dataset, false);
  const { root, timers } = boot({ search: "?lang=pt" });
  assert.equal("translating" in root.dataset, true);
  assert.equal(timers.length, 1);
  assert.ok(timers[0].delay <= 3000);
  timers[0].callback();
  assert.equal("translating" in root.dataset, false);
});
