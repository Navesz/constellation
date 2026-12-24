import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { PAGES_SITE_URL } from "../lib/site.ts";
import { skyReadmePicture } from "../lib/sky-export.ts";
import { measureText } from "../lib/sky-layout.ts";
import { skyDate } from "../lib/sky-text.ts";
import { CARD, GALLERY, HERO, shareCard, skyPictures } from "../scripts/pictures.mjs";
import { findAll, parseXml } from "./sky-fixtures.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n");
const storedSky = (login) => JSON.parse(read(`public/featured/${login}.json`)).sky;
const english = read("README.md");
const portuguese = read("README.pt-BR.md");
const documents = new Map(readdirSync(root).filter((name) => name.endsWith(".md")).map((name) => [name, read(name)]));

test("keeps the pictures of the README in step with the drawing and the stored readings", () => {
  const drawings = skyPictures();
  const stored = readdirSync(new URL("docs/sky/", root), { recursive: true })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => name.endsWith(".svg"));
  assert.deepEqual(stored.sort(), [...drawings.keys()].sort());
  for (const [name, svg] of drawings) {
    assert.ok(read(`docs/sky/${name}`) === svg, `docs/sky/${name} is old: run npm run pictures`);
  }
});

test("opens each README with the picture that the command prints", () => {
  assert.ok(english.includes(skyReadmePicture(storedSky(HERO), "docs/sky", "en")));
  const inPortuguese = skyReadmePicture(storedSky(HERO), "docs/sky/pt-BR", "pt-BR");
  assert.ok(portuguese.includes(inPortuguese.replace(`?login=${HERO}`, `?login=${HERO}&amp;lang=pt`)));
  for (const login of GALLERY) assert.ok(english.includes(`"${PAGES_SITE_URL}/?login=${login}"`), login);
});

test("points only to files that exist", () => {
  assert.ok(documents.size >= 4);
  for (const [name, text] of documents) {
    const addresses = [
      ...[...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]),
      ...[...text.matchAll(/\s(?:href|src|srcset)="([^"]+)"/g)].map((match) => match[1]),
    ].filter((address) => !/^(?:https?:|#)/.test(address));
    for (const address of addresses) assert.ok(existsSync(new URL(address, root)), `${name} points to ${address}`);
  }
  assert.ok(english.includes("(README.pt-BR.md)") && portuguese.includes("(README.md)"));
});

test("names only commands that exist", () => {
  const { scripts, engines } = JSON.parse(read("package.json"));
  for (const [name, text] of documents) {
    for (const [, command] of text.matchAll(/\bnpm run ([\w:-]+)/g)) assert.ok(command in scripts, `${name}: npm run ${command}`);
  }
  const least = engines.node.match(/\d+\.\d+/)[0];
  assert.ok(english.includes(`Node.js ${least}`) && portuguese.includes(`Node.js ${least}`));
});

test("says about the example skies only what their readings show", () => {
  const [sindre, torvalds, navesz] = GALLERY.map(storedSky);
  const byDay = Map.groupBy(sindre.repositories, ({ pushedAt }) => pushedAt.slice(0, 10));
  const [day, pushed] = [...byDay].sort((first, second) => second[1].length - first[1].length)[0];
  assert.ok(english.includes(
    `${pushed.length} of these ${sindre.repositories.length} repositories were last pushed on ${skyDate(day, "en")}.`,
  ));

  const linux = torvalds.repositories.find(({ name }) => name === "linux");
  const days = (iso) => Math.floor(Date.parse(iso) / 86_400_000);
  assert.equal(days(torvalds.readAt) - days(linux.pushedAt), 1, "linux, pushed the day before the reading");
  assert.equal(torvalds.repositories.filter(({ archived }) => archived).length, 1);

  const recent = navesz.repositories.filter(({ createdAt }) => createdAt.startsWith("2026")).length;
  assert.ok(english.includes(`${recent} of ${navesz.repositories.length} repositories were created in 2026`));
});

test("pins the actions of its workflow to the commits this repository uses", () => {
  const pins = (text) => [...text.matchAll(/uses: (actions\/[\w-]+@[0-9a-f]{40} # v[\d.]+)$/gm)].map((match) => match[1]);
  const own = new Set(pins(read(".github/workflows/ci.yml")));
  const shown = pins(english);
  assert.equal(shown.length, [...english.matchAll(/uses:/g)].length);
  assert.ok(shown.length > 0);
  for (const pin of shown) assert.ok(own.has(pin), pin);
});

test("keeps the credit of the people who helped", () => {
  assert.match(english, /\[@ElssoM\]\(https:\/\/github\.com\/ElssoM\)/);
  assert.match(documents.get("CONTRIBUTORS.md"), /@ElssoM/);
});

test("draws the share card from the real chart, with nothing over its headline", () => {
  const card = parseXml(shareCard());
  assert.deepEqual([card.attrs.width, card.attrs.height], [CARD.width, CARD.height].map(String));
  const words = findAll(card, ({ tag }) => tag === "text").map(({ text }) => text);
  for (const line of ["Every", "repository,", "a star.", "navesz.github.io/constellation"]) assert.ok(words.includes(line), line);
  assert.ok(words.includes("eslint-config"));

  const [longest] = findAll(card, ({ text }) => text === "repository,");
  const size = Number(longest.attrs["font-size"]);
  const end = Number(longest.attrs.x) + measureText(longest.text, size, 800, -0.045);
  const rim = findAll(card, ({ tag }) => tag === "circle")
    .map(({ attrs }) => Number(attrs.cx) - Number(attrs.r))
    .reduce((first, second) => Math.min(first, second));
  assert.ok(end + 24 < rim, `the headline ends at ${end} and the chart starts at ${rim}`);
});
