// Reads a finished static site and fails when a visitor would meet a broken address,
// or when something of the machine that built it got inside.
// usage: node scripts/check-pages.mjs <folder>
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "/constellation";
const TEXT = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".map"]);
const PRIVATE = [
  ["a Windows user folder", /[A-Za-z]:[\\/]+Users[\\/]/],
  ["a home folder", /(?<![A-Za-z]:)\/(?:home|Users)\/[\w.-]+\//],
  ["the server build cache", /\.vinext\//],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,})/],
];

export function findPrivateText(text) {
  return PRIVATE.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
}

/** Addresses in an HTML page that start at the root of the host. */
export function rootAddresses(html) {
  return [...html.matchAll(/\s(?:href|src|action)="(\/[^"]*)"/g)].map((match) => match[1].replaceAll("&amp;", "&"));
}

function served(folder, address) {
  const path = decodeURIComponent(address.slice(BASE.length).split(/[?#]/)[0]);
  const file = join(folder, path);
  return existsSync(file) && (statSync(file).isFile() || existsSync(join(file, "index.html")));
}

export function checkSite(folder) {
  const problems = [];
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  for (const file of files) {
    if (!TEXT.has(extname(file))) continue;
    const name = relative(folder, file).split(sep).join("/");
    const text = readFileSync(file, "utf8");
    for (const label of findPrivateText(text)) problems.push(`${name} contains ${label}`);
    if (extname(file) !== ".html") continue;
    for (const address of new Set(rootAddresses(text))) {
      if (!address.startsWith(`${BASE}/`)) problems.push(`${name} leaves the sub-path: ${address}`);
      else if (!served(folder, address)) problems.push(`${name} points to a missing file: ${address}`);
    }
  }
  for (const page of ["index.html", "docs/index.html"]) {
    if (!existsSync(join(folder, page))) problems.push(`${page} is missing`);
  }
  return { files: files.length, problems };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const folder = process.argv[2];
  if (!folder || !existsSync(folder)) {
    console.error("usage: node scripts/check-pages.mjs <folder>");
    process.exit(2);
  }
  const { files, problems } = checkSite(folder);
  for (const problem of problems) console.error(problem);
  console.log(`${files} files, ${problems.length} problem(s)`);
  if (problems.length) process.exit(1);
}
