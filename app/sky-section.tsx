"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { downloadBlob, downloadTextFile } from "@/lib/browser-download";
import type { AuditRefreshRequest } from "@/lib/audit-request";
import { FEATURED_LOGINS } from "@/lib/featured";
import type { Say } from "@/lib/i18n/words";
import { readPreviousSky, readSky, skyFailureMessage } from "@/lib/profile-reading";
import { sitePath } from "@/lib/site";
import type { SkyData, SkyRepository } from "@/lib/sky-data";
import { SKY_INKS, repositoryUrl, starGlyph, type SkyTheme } from "@/lib/sky-draw";
import {
  README_FOLDER,
  SKY_FORMATS,
  skyFilename,
  skyPng,
  skyReadmePicture,
  type SkyFormat,
} from "@/lib/sky-export";
import { layoutLanguages, magnitudeScale, starSize } from "@/lib/sky-layout";
import { skyCount, skyDate, skyElapsed, skyMagnitude, skyWords } from "@/lib/sky-text";
import { useLanguage } from "./language";
import { SkyChart } from "./sky-chart";

const NOTHING_YET: SkyData = { login: "", repositories: [], total: 0, readAt: "1970-01-01T00:00:00.000Z" };

type SkyReading = {
  login: string;
  request: AuditRefreshRequest | null;
  data: SkyData | null;
  error: Say | null;
};

/** The words of the page around the chart, the words inside it, and how it writes numbers. */
function useSkyWords() {
  const { locale, words } = useLanguage();
  return {
    locale,
    page: words.sky,
    chart: skyWords(locale),
    amount: (value: number) => skyCount(value, locale),
    day: (iso: string) => skyDate(iso, locale),
  };
}

/** Reads the chart of one login; every press of the refresh button brings another `request`. */
function useSky(login: string, request: AuditRefreshRequest | null) {
  const [reading, setReading] = useState<SkyReading>({ login: "", request: null, data: null, error: null });

  useEffect(() => {
    let current = true;
    readSky(login, { refresh: request?.token }).then(
      (data) => { if (current) setReading({ login, request, data, error: null }); },
      async (error) => {
        const older = await readPreviousSky(login);
        if (!current) return;
        setReading((before) => ({
          login,
          request,
          // A failed refresh keeps the chart that is already on the page, or the stored one.
          data: (before.login === login ? before.data : null) ?? older,
          error: skyFailureMessage(error),
        }));
      },
    );
    return () => { current = false; };
  }, [login, request]);

  const settled = reading.login === login && reading.request === request;
  return {
    data: reading.login === login ? reading.data : null,
    error: settled ? reading.error : null,
    loading: !settled,
  };
}

function StarReading({ data, repository }: { data: SkyData; repository: SkyRepository }) {
  const { locale, page, chart, amount, day } = useSkyWords();
  const daysSincePush = (Date.parse(data.readAt) - Date.parse(repository.pushedAt)) / 86_400_000;
  return (
    <>
      <p className="sky-reading-kind">
        {repository.language ?? chart.noLanguage}{repository.archived ? ` · ${chart.archived}` : ""}
      </p>
      <h2>
        <a href={repositoryUrl(data.login, repository.name)} target="_blank" rel="noreferrer">
          {repository.name} <span aria-hidden="true">↗</span>
        </a>
      </h2>
      {repository.description ? <p className="sky-reading-text">{repository.description}</p> : null}
      <dl>
        <div><dt>{page.stars}</dt><dd>{amount(repository.stars)}</dd></div>
        <div><dt>{page.created}</dt><dd>{day(repository.createdAt)}</dd></div>
        <div>
          <dt>{page.lastPush}</dt>
          <dd>
            {day(repository.pushedAt)}{" "}
            <small>
              {daysSincePush < 1 ? page.withinADay : page.beforeReading(skyElapsed(daysSincePush, locale))}
            </small>
          </dd>
        </div>
      </dl>
    </>
  );
}

function ProfileReading({ data, headingRef }: {
  data: SkyData;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const { page, chart, amount, day } = useSkyWords();
  const stars = data.repositories.reduce((sum, repository) => sum + repository.stars, 0);
  const count = data.repositories.length;
  return (
    <>
      <p className="sky-reading-kind">{page.readOn(day(data.readAt))}</p>
      <h2 className="audit-focus-target" ref={headingRef} tabIndex={-1}>@{data.login}</h2>
      <p className="sky-reading-text">
        {count === 0
          ? page.noneOfItsOwn
          : data.total > count
            ? page.truncated(chart.truncated(amount(count), amount(data.total)))
            : page.totals(chart.repositories(amount(count), count === 1), chart.stars(amount(stars), stars === 1))}
      </p>
      {count ? (
        <p className="sky-reading-hint">
          <span className="for-pointer">{page.pointerHint}</span>
          <span className="for-touch">{page.touchHint}</span>
        </p>
      ) : null}
    </>
  );
}

function Legend({ data, theme, glyph }: { data: SkyData; theme: SkyTheme; glyph: number }) {
  const { page, chart, amount } = useSkyWords();
  const ink = SKY_INKS[theme];
  const languages = useMemo(() => layoutLanguages(data.repositories), [data]);
  return (
    <div className="sky-legend" role="group" aria-label={page.legend}>
      <div>
        <h3>{chart.legendStars}</h3>
        <ul className="sky-legend-stars">
          {magnitudeScale(data.repositories).map((stars) => {
            const size = starSize(stars, glyph, data.repositories.length);
            const [shape] = starGlyph({ x: 26, y: 26 }, size, stars, ink.ink, false, ink.sheet, glyph);
            return (
              <li key={stars}>
                <svg viewBox="0 0 52 52" width="52" height="52" aria-hidden="true">
                  {shape.tag === "circle"
                    ? <circle cx={26} cy={26} r={size} fill={ink.ink} />
                    : <path d={String(shape.attrs?.d)} fill={ink.ink} />}
                </svg>
                {skyMagnitude(stars)}
              </li>
            );
          })}
        </ul>
      </div>
      <div>
        <h3>{chart.legendLanguages}</h3>
        <ul className="sky-legend-languages">
          {languages.map((language) => (
            <li key={language.name ?? "-"}>
              <i style={{ background: ink.hues[language.hue] }} aria-hidden="true" />
              {language.name ?? chart.otherLanguages} <span>{amount(language.count)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3>{chart.legendReading}</h3>
        <dl>
          {chart.reading.map(({ term, meaning }) => (
            <div key={term}><dt>{term}</dt><dd>{meaning}</dd></div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function RepositoryTable({ data }: { data: SkyData }) {
  const { page, chart, amount, day } = useSkyWords();
  const { columns } = page;
  const [open, setOpen] = useState(false);
  return (
    <details className="sky-table" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{page.table}</summary>
      {open ? (
        <div className="sky-table-wrap" tabIndex={0} role="region" aria-label={page.tableRegion(data.login)}>
          <table>
            <caption>{page.tableCaption}</caption>
            <thead>
              <tr>
                <th scope="col">{columns.repository}</th>
                <th scope="col">{columns.stars}</th>
                <th scope="col">{columns.language}</th>
                <th scope="col">{columns.created}</th>
                <th scope="col">{columns.lastPush}</th>
              </tr>
            </thead>
            <tbody>
              {data.repositories.map((repository) => (
                <tr key={repository.name}>
                  <th scope="row">
                    <a href={repositoryUrl(data.login, repository.name)} target="_blank" rel="noreferrer">{repository.name}</a>
                    {repository.archived ? <small> {chart.archived}</small> : null}
                  </th>
                  <td>{amount(repository.stars)}</td>
                  <td>{repository.language ?? "—"}</td>
                  <td>{day(repository.createdAt)}</td>
                  <td>{day(repository.pushedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </details>
  );
}

function Choice<Value extends string>({ legend, value, options, onChange }: {
  legend: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
}) {
  return (
    <div className="sky-choice" role="group" aria-label={legend}>
      <span aria-hidden="true">{legend}</span>
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function ExportBar({ data, theme, onTheme }: {
  data: SkyData;
  theme: SkyTheme;
  onTheme: (theme: SkyTheme) => void;
}) {
  const { words } = useLanguage();
  const { locale, page, day } = useSkyWords();
  const [format, setFormat] = useState<SkyFormat>("poster");
  const [readme, setReadme] = useState(false);
  const [status, setStatus] = useState<{ say: Say } | null>(null);
  const report = (say: Say) => setStatus({ say });
  const { width, height } = SKY_FORMATS[format];
  const archive = `sky-${data.login.toLowerCase()}.zip`;
  const snippet = skyReadmePicture(data, README_FOLDER, locale);

  // The drawing of the sheet carries its fonts, so it is loaded only when someone wants a file.
  async function draw(motion: boolean) {
    const { renderSky } = await import("@/lib/sky");
    return renderSky(data, { ...SKY_FORMATS[format], theme, locale, motion });
  }

  async function saveSvg() {
    const filename = skyFilename(data.login, format, theme, "svg");
    downloadTextFile(await draw(true), "image/svg+xml", filename);
    report(({ sky }) => sky.downloaded(filename));
  }

  /** The same four files, in the same folder, that `npm run sky -- <login> --readme` writes. */
  async function saveReadmeSheets() {
    const [{ readmeSheets }, { zipFiles }] = await Promise.all([import("@/lib/sky"), import("@/lib/zip")]);
    const sheets = [...readmeSheets(data, { locale })].map(([name, svg]) => [`${README_FOLDER}/${name}`, svg] as const);
    downloadBlob(zipFiles(new Map(sheets), new Date(data.readAt)), archive);
    report(({ sky }) => sky.downloaded(archive));
  }

  async function savePng() {
    const filename = skyFilename(data.login, format, theme, "png");
    try {
      downloadBlob(await skyPng(await draw(false), width, height), filename);
      report(({ sky }) => sky.downloadedPng(filename, width * 2, height * 2));
    } catch {
      report(({ sky }) => sky.pngFailed);
    }
  }

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(snippet);
      report(({ sky }) => sky.snippetCopied);
    } catch {
      report(({ sky }) => sky.copyFailed);
    }
  }

  return (
    <div className="sky-export">
      <div className="sky-export-row">
        <Choice
          legend={page.sheet}
          value={theme}
          onChange={onTheme}
          options={[{ value: "night", label: page.night }, { value: "paper", label: page.paper }]}
        />
        <Choice
          legend={page.format}
          value={format}
          onChange={setFormat}
          options={[{ value: "poster", label: page.poster }, { value: "wide", label: page.wide }]}
        />
        <div className="sky-export-actions">
          <button type="button" onClick={saveSvg}>{page.downloadSvg}</button>
          <button type="button" onClick={savePng}>{page.downloadPng}</button>
          <button type="button" aria-expanded={readme} aria-controls="sky-readme" onClick={() => setReadme(!readme)}>
            {page.useInReadme}
          </button>
        </div>
      </div>
      <p className="sky-export-status" role="status">{status?.say(words)}</p>
      {readme ? (
        <div className="sky-readme" id="sky-readme">
          <ol>
            <li>
              <button type="button" onClick={saveReadmeSheets}>{page.downloadFile(archive)}</button>{" "}
              {page.placeFile(README_FOLDER)}
            </li>
            <li>
              {page.pasteSnippet}
              <pre tabIndex={0}><code>{snippet}</code></pre>
              <button type="button" onClick={copySnippet}>{page.copySnippet}</button>
            </li>
          </ol>
          <p>{page.snapshot(day(data.readAt))}</p>
        </div>
      ) : null}
    </div>
  );
}

export type SkySectionProps = {
  login: string;
  request?: AuditRefreshRequest | null;
  /** A login typed in the search form: the reading takes the focus when it arrives. */
  pendingFocusRef: RefObject<string | null>;
  /** The search form and the main menu belong to the page. */
  nav: ReactNode;
  search: ReactNode;
};

/** What the page shows before the browser takes over, and while the address is being read. */
export function SkyShell({ nav, search, theme = "night", chart, reading, children }: {
  nav: ReactNode;
  search: ReactNode;
  theme?: SkyTheme;
  chart?: ReactNode;
  reading?: ReactNode;
  children?: ReactNode;
}) {
  const { locale, page } = useSkyWords();
  return (
    <section className="sky" id="top" data-theme={theme} aria-labelledby="main-content">
      {nav}
      <div className="sky-stage">
        <div className="sky-side">
          <h1 id="main-content" tabIndex={-1}>{page.title}</h1>
          <p className="sky-lede">{page.lede}</p>
          {search}
          <nav className="sky-examples" aria-label={page.exampleProfiles}>
            <span>{page.examples}</span>
            {FEATURED_LOGINS.map((login) => (
              <Link key={login} href={`/?login=${login}`} scroll={false} prefetch={false}>{login}</Link>
            ))}
          </nav>
        </div>
        {chart ?? (
          <SkyChart
            data={NOTHING_YET}
            theme={theme}
            locale={locale}
            waiting
            active={null}
            onActive={() => undefined}
            label={page.empty}
          />
        )}
        <div className="sky-reading">{reading}</div>
      </div>
      {children}
    </section>
  );
}

export function SkySection({ login, request = null, pendingFocusRef, nav, search }: SkySectionProps) {
  const { words } = useLanguage();
  const { locale, page, chart } = useSkyWords();
  const { data, error, loading } = useSky(login, request);
  const example = FEATURED_LOGINS.find((name) => name.toLowerCase() !== login.toLowerCase()) ?? login;
  const [theme, setTheme] = useState<SkyTheme>("night");
  const [choice, setChoice] = useState<{ login: string; name: string | null }>({ login, name: null });
  const active = choice.login === login ? choice.name : null;
  const onActive = useCallback((name: string | null) => setChoice({ login, name }), [login]);
  const repository = data?.repositories.find(({ name }) => name === active) ?? null;
  const [glyph, setGlyph] = useState(0.8);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (loading || pendingFocusRef.current?.toLowerCase() !== login.toLowerCase()) return;
    pendingFocusRef.current = null;
    (error ? errorRef : headingRef).current?.focus();
  }, [error, loading, login, pendingFocusRef]);

  return (
    <SkyShell
      nav={nav}
      search={search}
      theme={theme}
      reading={(
        <>
          {loading && !data ? (
            <p className="sky-reading-text" role="status">{page.loading(login)}</p>
          ) : null}
          {error ? (
            <div className="sky-error audit-focus-target" role="alert" ref={errorRef} tabIndex={-1}>
              <p>{error(words)}</p>
              {data ? <p>{page.previousChart}</p> : (
                <p><a href={sitePath(`/?login=${example}`)}>{page.seeExample(example)}</a></p>
              )}
            </div>
          ) : null}
          {data ? (repository
            ? <StarReading data={data} repository={repository} />
            : <ProfileReading data={data} headingRef={headingRef} />) : null}
        </>
      )}
      chart={data ? (
        <SkyChart
          data={data}
          theme={theme}
          locale={locale}
          active={active}
          onActive={onActive}
          onGlyph={setGlyph}
          label={`${chart.description(data.login, data.repositories.length, data.total)} ${page.howToMove}`}
        />
      ) : undefined}
    >
      {data?.repositories.length ? (
        <div className="sky-below">
          <Legend data={data} theme={theme} glyph={glyph} />
          <ExportBar key={data.login} data={data} theme={theme} onTheme={setTheme} />
          <RepositoryTable key={`${data.login}-table`} data={data} />
        </div>
      ) : null}
    </SkyShell>
  );
}
