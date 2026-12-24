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
import { DEFAULT_LOGIN, FEATURED_LOGINS } from "@/lib/featured";
import { readSky, skyFailureMessage } from "@/lib/profile-reading";
import { sitePath } from "@/lib/site";
import type { SkyData, SkyRepository } from "@/lib/sky-data";
import { SKY_INKS, repositoryUrl, starGlyph, type SkyTheme } from "@/lib/sky-draw";
import { SKY_FORMATS, skyFilename, skyPng, skyReadmeSnippet, type SkyFormat } from "@/lib/sky-export";
import { layoutLanguages, starSize } from "@/lib/sky-layout";
import { skyCount, skyDate, skyElapsed, skyWords } from "@/lib/sky-text";
import { SkyChart } from "./sky-chart";

const LOCALE = "pt-BR";
const words = skyWords(LOCALE);
const amount = (value: number) => skyCount(value, LOCALE);
const day = (iso: string) => skyDate(iso, LOCALE);
const NOTHING_YET: SkyData = { login: "", repositories: [], total: 0, readAt: "1970-01-01T00:00:00.000Z" };

type SkyReading = { login: string; request: string | null; data: SkyData | null; error: string };

/** Reads the chart of one login; `request` changes when the person asks for a new reading. */
function useSky(login: string, request: string | null) {
  const [reading, setReading] = useState<SkyReading>({ login: "", request: null, data: null, error: "" });

  useEffect(() => {
    let current = true;
    readSky(login, { refresh: request }).then(
      (data) => { if (current) setReading({ login, request, data, error: "" }); },
      (error) => {
        if (!current) return;
        setReading((before) => ({
          login,
          request,
          // A failed refresh keeps the chart that is already on the page.
          data: before.login === login ? before.data : null,
          error: skyFailureMessage(error),
        }));
      },
    );
    return () => { current = false; };
  }, [login, request]);

  const settled = reading.login === login && reading.request === request;
  return {
    data: reading.login === login ? reading.data : null,
    error: settled ? reading.error : "",
    loading: !settled,
  };
}

function since(iso: string, readAt: string) {
  const days = (Date.parse(readAt) - Date.parse(iso)) / 86_400_000;
  return days < 1 ? "nas 24 horas antes da leitura" : `${skyElapsed(days, LOCALE)} antes da leitura`;
}

function StarReading({ data, repository }: { data: SkyData; repository: SkyRepository }) {
  return (
    <>
      <p className="sky-reading-kind">
        {repository.language ?? words.noLanguage}{repository.archived ? ` · ${words.archived}` : ""}
      </p>
      <h2>
        <a href={repositoryUrl(data.login, repository.name)} target="_blank" rel="noreferrer">
          {repository.name} <span aria-hidden="true">↗</span>
        </a>
      </h2>
      {repository.description ? <p className="sky-reading-text">{repository.description}</p> : null}
      <dl>
        <div><dt>estrelas</dt><dd>{amount(repository.stars)}</dd></div>
        <div><dt>criado</dt><dd>{day(repository.createdAt)}</dd></div>
        <div>
          <dt>último push</dt>
          <dd>{day(repository.pushedAt)} <small>{since(repository.pushedAt, data.readAt)}</small></dd>
        </div>
      </dl>
    </>
  );
}

function ProfileReading({ data, headingRef }: {
  data: SkyData;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const stars = data.repositories.reduce((sum, repository) => sum + repository.stars, 0);
  const count = data.repositories.length;
  return (
    <>
      <p className="sky-reading-kind">lido em {day(data.readAt)}</p>
      <h2 className="audit-focus-target" ref={headingRef} tabIndex={-1}>@{data.login}</h2>
      <p className="sky-reading-text">
        {count === 0
          ? "Nenhum repositório público próprio. Forks não entram no mapa."
          : data.total > count
            ? `No mapa estão ${words.truncated(amount(count), amount(data.total))}. Forks não entram.`
            : `${words.repositories(amount(count), count === 1)} e ${words.stars(amount(stars), stars === 1)}. Forks não entram.`}
      </p>
      {count ? (
        <p className="sky-reading-hint">
          <span className="for-pointer">Aponte para uma estrela, ou use as setas do teclado no mapa.</span>
          <span className="for-touch">Toque em uma estrela para ler o repositório.</span>
        </p>
      ) : null}
    </>
  );
}

const LEGEND_STARS = [0, 10, 100, 1000, 10_000, 100_000];

function Legend({ data, theme, glyph }: { data: SkyData; theme: SkyTheme; glyph: number }) {
  const ink = SKY_INKS[theme];
  const languages = useMemo(() => layoutLanguages(data.repositories), [data]);
  return (
    <div className="sky-legend" role="group" aria-label="Legenda do mapa">
      <div>
        <h3>{words.legendStars}</h3>
        <ul className="sky-legend-stars">
          {LEGEND_STARS.map((stars) => {
            const size = starSize(stars, glyph, data.repositories.length);
            const [shape] = starGlyph({ x: 26, y: 26 }, size, stars, ink.ink, false, ink.sheet, glyph);
            return (
              <li key={stars}>
                <svg viewBox="0 0 52 52" width="52" height="52" aria-hidden="true">
                  {shape.tag === "circle"
                    ? <circle cx={26} cy={26} r={size} fill={ink.ink} />
                    : <path d={String(shape.attrs?.d)} fill={ink.ink} />}
                </svg>
                {stars >= 1000 ? `${stars / 1000}k` : stars}
              </li>
            );
          })}
        </ul>
      </div>
      <div>
        <h3>{words.legendLanguages}</h3>
        <ul className="sky-legend-languages">
          {languages.map((language) => (
            <li key={language.name ?? "-"}>
              <i style={{ background: ink.hues[language.hue] }} aria-hidden="true" />
              {language.name ?? words.otherLanguages} <span>{amount(language.count)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3>{words.legendReading}</h3>
        <dl>
          {words.reading.map(({ term, meaning }) => (
            <div key={term}><dt>{term}</dt><dd>{meaning}</dd></div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function RepositoryTable({ data }: { data: SkyData }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="sky-table" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Ver o mapa em tabela</summary>
      {open ? (
        <div className="sky-table-wrap" tabIndex={0} role="region" aria-label={`Repositórios de @${data.login}`}>
          <table>
            <caption>Os mesmos repositórios do mapa, do que tem mais estrelas ao que tem menos.</caption>
            <thead>
              <tr>
                <th scope="col">Repositório</th>
                <th scope="col">Estrelas</th>
                <th scope="col">Linguagem</th>
                <th scope="col">Criado</th>
                <th scope="col">Último push</th>
              </tr>
            </thead>
            <tbody>
              {data.repositories.map((repository) => (
                <tr key={repository.name}>
                  <th scope="row">
                    <a href={repositoryUrl(data.login, repository.name)} target="_blank" rel="noreferrer">{repository.name}</a>
                    {repository.archived ? <small> {words.archived}</small> : null}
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
  const [format, setFormat] = useState<SkyFormat>("poster");
  const [readme, setReadme] = useState(false);
  const [status, setStatus] = useState("");
  const { width, height } = SKY_FORMATS[format];
  const readmeFile = skyFilename(data.login, "wide", theme, "svg");
  const snippet = skyReadmeSnippet(data.login, readmeFile, LOCALE);

  // The drawing of the sheet carries its fonts, so it is loaded only when someone wants a file.
  async function draw(shape: SkyFormat, motion: boolean) {
    const { renderSky } = await import("@/lib/sky");
    return renderSky(data, { ...SKY_FORMATS[shape], theme, locale: LOCALE, motion });
  }

  async function saveSvg(shape: SkyFormat) {
    const filename = skyFilename(data.login, shape, theme, "svg");
    downloadTextFile(await draw(shape, true), "image/svg+xml", filename);
    setStatus(`${filename} baixado.`);
  }

  async function savePng() {
    const filename = skyFilename(data.login, format, theme, "png");
    try {
      downloadBlob(await skyPng(await draw(format, false), width, height), filename);
      setStatus(`${filename} baixado, com ${width * 2} × ${height * 2} px.`);
    } catch {
      setStatus("Este navegador não conseguiu gerar o PNG. O SVG continua disponível.");
    }
  }

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(snippet);
      setStatus("Trecho copiado.");
    } catch {
      setStatus("Este navegador não permitiu copiar. Selecione o trecho e copie à mão.");
    }
  }

  return (
    <div className="sky-export">
      <div className="sky-export-row">
        <Choice
          legend="Folha"
          value={theme}
          onChange={onTheme}
          options={[{ value: "night", label: "Noite" }, { value: "paper", label: "Papel" }]}
        />
        <Choice
          legend="Formato"
          value={format}
          onChange={setFormat}
          options={[{ value: "poster", label: "Pôster" }, { value: "wide", label: "Largo" }]}
        />
        <div className="sky-export-actions">
          <button type="button" onClick={() => saveSvg(format)}>Baixar SVG</button>
          <button type="button" onClick={savePng}>Baixar PNG</button>
          <button type="button" aria-expanded={readme} aria-controls="sky-readme" onClick={() => setReadme(!readme)}>
            Usar no README
          </button>
        </div>
      </div>
      <p className="sky-export-status" role="status">{status}</p>
      {readme ? (
        <div className="sky-readme" id="sky-readme">
          <ol>
            <li>
              <button type="button" onClick={() => saveSvg("wide")}>Baixe {readmeFile}</button> e coloque ao lado do
              README do seu perfil.
            </li>
            <li>
              Cole este trecho no README:
              <pre tabIndex={0}><code>{snippet}</code></pre>
              <button type="button" onClick={copySnippet}>Copiar trecho</button>
            </li>
          </ol>
          <p>O arquivo é um retrato de {day(data.readAt)}. Para atualizar, baixe de novo.</p>
        </div>
      ) : null}
    </div>
  );
}

export type SkySectionProps = {
  login: string;
  request?: string | null;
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
  return (
    <section className="sky" id="top" data-theme={theme} aria-labelledby="main-content">
      {nav}
      <div className="sky-stage">
        <div className="sky-side">
          <h1 id="main-content" tabIndex={-1}>Cada repositório, uma estrela.</h1>
          <p className="sky-lede">
            O mapa do céu de qualquer perfil do GitHub. No centro está o que recebeu push hoje;
            perto da borda, o que ficou parado.
          </p>
          {search}
          <nav className="sky-examples" aria-label="Perfis de exemplo">
            <span>Ou veja um exemplo</span>
            {FEATURED_LOGINS.map((login) => (
              <Link key={login} href={`/?login=${login}`} scroll={false} prefetch={false}>{login}</Link>
            ))}
          </nav>
        </div>
        {chart ?? (
          <SkyChart
            data={NOTHING_YET}
            theme={theme}
            locale={LOCALE}
            waiting
            active={null}
            onActive={() => undefined}
            label="Mapa do céu ainda sem dados"
          />
        )}
        <div className="sky-reading">{reading}</div>
      </div>
      {children}
    </section>
  );
}

export function SkySection({ login, request = null, pendingFocusRef, nav, search }: SkySectionProps) {
  const { data, error, loading } = useSky(login, request);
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
            <p className="sky-reading-text" role="status">Lendo os repositórios de @{login} no GitHub…</p>
          ) : null}
          {error ? (
            <div className="sky-error audit-focus-target" role="alert" ref={errorRef} tabIndex={-1}>
              <p>{error}</p>
              {data ? <p>O mapa abaixo é a leitura anterior.</p> : (
                <p><a href={sitePath(`/?login=${DEFAULT_LOGIN}`)}>Ver o céu de @{DEFAULT_LOGIN}</a></p>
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
          locale={LOCALE}
          active={active}
          onActive={onActive}
          onGlyph={setGlyph}
          label={`${words.description(data.login, data.repositories.length, data.total)} Use as setas para percorrer e Enter para abrir.`}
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
