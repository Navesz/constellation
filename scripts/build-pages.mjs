// Builds the static site for GitHub Pages next to the server build.
//
// The app is copied into .pages without its API routes, the files in pages/
// take the place of their counterparts, and plain `next build` exports it.
// The contracts and the chart of each example profile are written beside the pages.
// usage: node --experimental-strip-types scripts/build-pages.mjs [--stage-only]
import { spawnSync } from "node:child_process";
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { auditExportJsonSchema, legacyAuditExportJsonSchema } from "../lib/audit-export-schema.ts";
import { auditResponseJsonSchema } from "../lib/audit-schema.ts";
import { FEATURED_LOGINS } from "../lib/featured.ts";
import { openApiDocument } from "../lib/openapi.ts";
import { STATIC_CONTRACT_PATHS } from "../lib/site.ts";
import { SKY_FORMATS, skyFilename } from "../lib/sky-export.ts";
import { renderSky } from "../lib/sky.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const stage = join(root, ".pages");
const SOURCES = ["app", "lib", "public"];
const ROOT_FILES = ["package.json", "postcss.config.mjs", "tsconfig.json"];

const slashes = (path) => path.split(sep).join("/");

function filesUnder(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

/** Maps every staged path to the file it comes from; pages/ wins over the app. */
export function stagePlan() {
  const plan = new Map();
  for (const source of SOURCES) {
    for (const file of filesUnder(join(root, source))) {
      const path = slashes(relative(root, file));
      if (!path.startsWith("app/api/")) plan.set(path, file);
    }
  }
  for (const file of ROOT_FILES) plan.set(file, join(root, file));

  const overlay = join(root, "pages");
  for (const file of filesUnder(overlay)) plan.set(slashes(relative(overlay, file)), file);
  return plan;
}

function writeStage(plan) {
  for (const source of SOURCES) {
    for (const file of filesUnder(join(stage, source))) {
      if (!plan.has(slashes(relative(stage, file)))) unlinkSync(file);
    }
  }
  for (const [path, source] of plan) {
    const target = join(stage, path);
    const unchanged = existsSync(target)
      && statSync(target).size === statSync(source).size
      && readFileSync(target).equals(readFileSync(source));
    if (unchanged) continue;
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
  }
}

/**
 * Next names these files with dots and the browser asks for them that way, but on
 * Windows the export leaves folders instead. Only a local preview needs this.
 */
function flattenSegments(output) {
  for (const file of filesUnder(output)) {
    const path = slashes(file);
    const dotted = path.replace(/(\/__next\.[^/]+)((?:\/[^/]+)+\.txt)$/, (_, start, rest) =>
      start + rest.replaceAll("/", "."));
    if (dotted !== path) copyFileSync(file, dotted);
  }
}

/** Files that are not pages: contracts, and one chart per example, sheet and format. */
export function staticFiles() {
  const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
  const files = new Map([
    [STATIC_CONTRACT_PATHS.openApi.slice(1), json(openApiDocument)],
    [STATIC_CONTRACT_PATHS.auditSchema.slice(1), json(auditResponseJsonSchema)],
    [STATIC_CONTRACT_PATHS.exportSchema.slice(1), json(auditExportJsonSchema)],
    [STATIC_CONTRACT_PATHS.legacyExportSchema.slice(1), json(legacyAuditExportJsonSchema)],
  ]);
  for (const login of FEATURED_LOGINS) {
    const { sky } = JSON.parse(readFileSync(join(root, "public", "featured", `${login}.json`), "utf8"));
    for (const [format, size] of Object.entries(SKY_FORMATS)) {
      for (const theme of ["night", "paper"]) {
        files.set(
          `sky/${skyFilename(login, format, theme, "svg")}`,
          renderSky(sky, { ...size, theme, locale: "en", motion: true }),
        );
      }
    }
  }
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeStage(stagePlan());
  if (!process.argv.includes("--stage-only")) {
    const next = join(root, "node_modules", "next", "dist", "bin", "next");
    const build = spawnSync(process.execPath, [next, "build"], {
      cwd: stage,
      stdio: "inherit",
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
    });
    if (build.status !== 0) process.exit(build.status ?? 1);
    const output = join(stage, "out");
    if (sep !== "/") flattenSegments(output);
    for (const [path, contents] of staticFiles()) {
      mkdirSync(dirname(join(output, path)), { recursive: true });
      writeFileSync(join(output, path), contents);
    }
  }
}
