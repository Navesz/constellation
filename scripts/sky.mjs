// Draws the sky of one GitHub account as an SVG file.
// Needs Node.js 22.13 or later and nothing else: no install, no account, no server.
// usage: npm run sky -- <login> <out.svg> [--wide | --phone] [--paper] [--still] [--lang en|pt-BR]
//        npm run sky -- <login> --readme <path of a README> [--still] [--lang en|pt-BR]
// The second form writes the four drawings a README needs into sky/, next to that file,
// and prints the lines to paste. The README itself is not touched.
// GITHUB_TOKEN is optional and raises the hourly quota. Only public repositories are drawn.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { GITHUB_API_HEADERS } from "../lib/github-audit.ts";
import { normalizeGitHubLogin } from "../lib/github-profile.ts";
import { wordsFor } from "../lib/i18n/words.ts";
import { skyFailureMessage } from "../lib/profile-reading.ts";
import { readSkyData } from "../lib/sky-data.ts";
import { README_SHEETS, SKY_FORMATS, skyFilename, skyReadmePicture } from "../lib/sky-export.ts";
import { renderSky } from "../lib/sky.ts";

const USAGE = `usage: npm run sky -- <login> <out.svg> [--wide | --phone] [--paper] [--still] [--lang en|pt-BR]
       npm run sky -- <login> --readme <path of a README> [--still] [--lang en|pt-BR]`;

/** The drawings of a README by file name: wide and narrow, for the dark and the light theme. */
export function readmeSheets(data, { locale = "en", motion = true } = {}) {
  return new Map(README_SHEETS.map(({ format, theme }) => [
    skyFilename(data.login, format, theme, "svg"),
    renderSky(data, { ...SKY_FORMATS[format], theme, locale, motion }),
  ]));
}

function readArguments() {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        wide: { type: "boolean", default: false },
        phone: { type: "boolean", default: false },
        paper: { type: "boolean", default: false },
        still: { type: "boolean", default: false },
        readme: { type: "string" },
        lang: { type: "string", default: "en" },
      },
    });
    const [requested, output, ...rest] = positionals;
    const login = normalizeGitHubLogin(requested);
    const { wide, phone, paper, readme, lang } = values;
    // A README always gets the four sheets, so a choice of one of them would be lost.
    const oneTask = readme ? !output && !wide && !phone && !paper : output && !(wide && phone);
    if (!login || !oneTask || rest.length || !["en", "pt-BR"].includes(lang)) return null;
    return { login, output, readme, paper, format: wide ? "wide" : phone ? "phone" : "poster", locale: lang, motion: !values.still };
  } catch {
    return null;
  }
}

async function main() {
  const task = readArguments();
  if (!task) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const { login, output, readme, paper, format, locale, motion } = task;
  const token = process.env.GITHUB_TOKEN;
  let data;
  try {
    data = await readSkyData(login, {
      headers: {
        ...GITHUB_API_HEADERS,
        "User-Agent": "constellation-profile-observatory",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch (error) {
    console.error(`@${login}: ${skyFailureMessage(error)(wordsFor(locale))}`);
    process.exitCode = 1;
    return;
  }

  console.error(`@${data.login}: ${data.repositories.length} of ${data.total} repositories`);
  const save = (path, svg) => {
    mkdirSync(dirname(resolve(path)), { recursive: true });
    writeFileSync(path, svg);
    console.error(`${path.replaceAll("\\", "/")}: ${Math.ceil(Buffer.byteLength(svg) / 1000)} KB`);
  };
  if (!readme) {
    save(output, renderSky(data, { ...SKY_FORMATS[format], theme: paper ? "paper" : "night", locale, motion }));
    return;
  }
  for (const [name, svg] of readmeSheets(data, { locale, motion })) save(join(dirname(readme), "sky", name), svg);
  console.error(`\nPaste these lines into ${readme}:\n`);
  console.log(skyReadmePicture(data, "sky", locale));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
