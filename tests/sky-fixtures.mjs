import { readFileSync } from "node:fs";
import { FEATURED_LOGINS } from "../lib/featured.ts";

export const READ_AT = "2026-12-24T00:00:00.000Z";
const LANGUAGES = ["TypeScript", "JavaScript", "Python", "Rust", null, "Go", "Shell", "C++"];
const DAY = 86_400_000;

/** Repositories made up by a formula, with crowded and lonely regions and very long names. */
export function inventedSky(count, changes = {}) {
  const end = Date.parse(READ_AT);
  const repositories = Array.from({ length: count }, (_, index) => {
    const spread = ((index * 7919) % 997) / 997;
    const created = end - (1 + ((index * 131) % Math.max(1, count)) * (4200 / Math.max(1, count))) * DAY;
    const pushed = Math.min(end, created + (end - created) * (index % 3 ? spread : 0));
    return {
      name: index % 9 === 0 ? `a-rather-long-repository-name-number-${index}` : `repo-${index}`,
      description: null,
      stars: Math.floor(10 ** (spread * 5.5)) - 1,
      language: LANGUAGES[(index * index) % LANGUAGES.length],
      createdAt: new Date(created).toISOString(),
      pushedAt: new Date(pushed).toISOString(),
      archived: index % 11 === 0,
    };
  });
  return { login: "invented", repositories, total: count, readAt: READ_AT, ...changes };
}

/** A large organization: every repository well known, and nearly half of them pushed in the last day. */
export function busySky(count = 300) {
  const sky = inventedSky(count, { login: "busy", total: 8359 });
  const end = Date.parse(READ_AT);
  sky.repositories.forEach((repository, index) => {
    const spread = ((index * 7919) % 997) / 997;
    repository.name = `library-${index}`;
    repository.stars = Math.floor(10 ** (3 + spread * 2.4));
    repository.archived = index % 5 === 0;
    if (index % 11 < 5) {
      const age = Math.min(spread * spread * 1.5 * DAY, end - Date.parse(repository.createdAt));
      repository.pushedAt = new Date(end - age).toISOString();
    }
  });
  return sky;
}

export const featuredSkies = FEATURED_LOGINS.map((login) =>
  JSON.parse(readFileSync(new URL(`../public/featured/${login}.json`, import.meta.url), "utf8")).sky);

/** Reads SVG as strictly as an XML parser would, for the parts of XML the chart uses. */
export function parseXml(source) {
  const root = { tag: "#root", attrs: {}, children: [], text: "" };
  const open = [root];
  const token = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[A-Za-z][\w:-]*="[^"<]*")*)\s*(\/?)>|([^<]+)/gy;
  let position = 0;
  while (position < source.length) {
    token.lastIndex = position;
    const match = token.exec(source);
    if (!match) throw new Error(`not well formed at ${position}: ${source.slice(position, position + 80)}`);
    position = token.lastIndex;
    const [, closing, tag, attributes, empty, text] = match;
    if (text !== undefined) {
      if (/&(?!(?:amp|lt|gt|quot|#39);)/.test(text)) throw new Error(`bare ampersand in ${text.slice(0, 80)}`);
      open.at(-1).text += text;
      continue;
    }
    if (closing) {
      const last = open.pop();
      if (last.tag !== tag) throw new Error(`</${tag}> closes <${last.tag}>`);
      continue;
    }
    const attrs = {};
    for (const [, name, value] of attributes.matchAll(/([A-Za-z][\w:-]*)="([^"]*)"/g)) {
      if (name in attrs) throw new Error(`repeated ${name}`);
      if (/&(?!(?:amp|lt|gt|quot|#39);)/.test(value)) throw new Error(`bare ampersand in ${name}`);
      attrs[name] = value;
    }
    const element = { tag, attrs, children: [], text: "" };
    open.at(-1).children.push(element);
    if (!empty) open.push(element);
  }
  if (open.length !== 1) throw new Error(`<${open.at(-1).tag}> stays open`);
  return root.children[0];
}

export function findAll(element, test, found = []) {
  if (test(element)) found.push(element);
  for (const child of element.children) findAll(child, test, found);
  return found;
}
