import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { SKY_FORMATS } from "../lib/sky-export.ts";
import { SKY_FONT_FACES } from "../lib/sky-fonts.ts";
import { SKY_INKS } from "../lib/sky-draw.ts";
import { boxesOverlap, layoutLanguages, layoutSky, starSize } from "../lib/sky-layout.ts";
import { skyCount, skyDate, skyElapsed, skyWords } from "../lib/sky-text.ts";
import { escapeXml, renderSky } from "../lib/sky.ts";
import { READ_AT, featuredSkies, findAll, inventedSky, parseXml } from "./sky-fixtures.mjs";

const COUNTS = [0, 1, 3, 19, 57, 300];
const skies = [...COUNTS.map((count) => inventedSky(count)), ...featuredSkies];
const label = (sky) => `${sky.login} with ${sky.repositories.length}`;

/** The shapes the site really draws: both files, a desktop page and a phone page. */
const CHARTS = [
  { name: "poster", radius: 470, type: 1, names: 20 },
  { name: "wide", radius: 336, type: 1.62, names: 8 },
  { name: "phone", radius: 158, type: 2.56, names: 6 },
];
const layout = (sky, chart) => layoutSky(sky, {
  center: { x: 600, y: 600 },
  ringLabel: skyWords("pt-BR").age,
  ...chart,
});

test("draws the same bytes for the same data, whatever the order it arrives in", () => {
  const sky = inventedSky(57);
  const shuffled = { ...sky, repositories: [...sky.repositories].reverse() };
  assert.equal(renderSky(sky), renderSky(sky));
  assert.equal(renderSky(shuffled), renderSky(sky));
});

test("matches the stored drawing", () => {
  const golden = new URL("./golden/sky-19.svg", import.meta.url);
  const drawn = renderSky(inventedSky(19), { locale: "en", motion: true })
    .replaceAll(/base64,[^)]+/g, "base64,FONT");
  // To accept a new look on purpose: UPDATE_GOLDEN=1 node --test tests/sky.test.mjs
  if (process.env.UPDATE_GOLDEN) writeFileSync(golden, drawn);
  assert.equal(drawn, readFileSync(golden, "utf8").replaceAll("\r\n", "\n"));
});

test("stays well formed, self-contained and under 150 KB at every size", () => {
  for (const sky of skies) {
    for (const size of Object.values(SKY_FORMATS)) {
      for (const theme of Object.keys(SKY_INKS)) {
        for (const locale of ["pt-BR", "en"]) {
          const svg = renderSky(sky, { ...size, theme, locale, motion: true });
          assert.ok(Buffer.byteLength(svg) < 150_000, `${label(sky)}: ${Buffer.byteLength(svg)} bytes`);
          assert.doesNotMatch(svg, /NaN|undefined|Infinity|\[object/, label(sky));

          const root = parseXml(svg.trimEnd());
          assert.equal(root.tag, "svg");
          assert.equal(root.attrs.viewBox, `0 0 ${size.width} ${size.height}`);
          assert.equal(findAll(root, ({ tag }) => ["script", "foreignObject", "image", "use"].includes(tag)).length, 0);
          for (const { attrs } of findAll(root, ({ attrs }) => "href" in attrs)) {
            assert.match(attrs.href, /^(?:https:\/\/github\.com\/[\w-]+\/[\w.%-]+|#sky-year-\d+)$/);
          }
          const style = findAll(root, ({ tag }) => tag === "style")[0].text;
          for (const [, address] of style.matchAll(/url\(([^)]+)\)/g)) assert.match(address, /^data:font\/woff2;base64,/);
        }
      }
    }
  }
});

test("prints one linked star for every repository", () => {
  for (const sky of skies) {
    const root = parseXml(renderSky(sky).trimEnd());
    const links = findAll(root, ({ tag }) => tag === "a").map(({ attrs }) => attrs.href).sort();
    assert.deepEqual(links, sky.repositories
      .map(({ name }) => `https://github.com/${sky.login}/${name}`)
      .sort());
  }
});

test("never lets names, ring labels or language names touch each other", () => {
  for (const sky of skies) {
    for (const chart of CHARTS) {
      const drawn = layout(sky, chart);
      const boxes = [
        ...drawn.labels.map((box) => ({ box, what: box.text })),
        ...drawn.rings.map((ring) => ({ box: ring.label, what: `ring ${ring.days}` })),
        ...drawn.regionNames.map((box) => ({ box, what: box.text })),
      ];
      boxes.forEach((first, index) => {
        for (const second of boxes.slice(index + 1)) {
          assert.ok(
            !boxesOverlap(first.box, second.box),
            `${label(sky)}, ${chart.name}: ${first.what} touches ${second.what}`,
          );
        }
        for (const x of [first.box.x, first.box.x + first.box.width]) {
          assert.ok(Math.hypot(x - 600, first.box.y - 600) < chart.radius, `${first.what} leaves the field`);
        }
      });
      if (sky.repositories.length) assert.ok(drawn.labels.length > 0, `${label(sky)}, ${chart.name} has no names`);
    }
  }
});

test("reads around the chart as creation order and outward as time since the last push", () => {
  for (const sky of skies.filter(({ repositories }) => repositories.length)) {
    const { stars, center, radius, horizon, years } = layout(sky, CHARTS[0]);
    stars.forEach((star, index) => {
      const before = stars[index - 1];
      if (before) {
        assert.ok(star.angle > before.angle);
        assert.ok(star.repository.createdAt >= before.repository.createdAt);
      }
      assert.ok(star.distance > 0 && star.distance < radius);
      assert.ok(Math.abs(Math.hypot(star.x - center.x, star.y - center.y) - star.distance) < 1e-6);
    });
    const byPush = [...stars].sort((first, second) => (first.repository.pushedAt < second.repository.pushedAt ? -1 : 1));
    byPush.forEach((star, index) => {
      if (index) assert.ok(star.distance <= byPush[index - 1].distance + 1e-9);
    });

    // No repository can have been pushed before it existed.
    const limit = (angle) => {
      const step = (angle / (Math.PI * 2)) * (horizon.length - 1);
      const near = [Math.floor(step), Math.ceil(step)].map((at) =>
        Math.hypot(horizon[at].x - center.x, horizon[at].y - center.y));
      return Math.max(...near);
    };
    for (const star of stars) assert.ok(star.distance <= limit(star.angle) + 3, `${label(sky)}: ${star.repository.name}`);
    assert.equal(years[0].from, 0);
    assert.ok(Math.abs(years.at(-1).to - Math.PI * 2) < 1e-9);
    assert.deepEqual(years.map(({ year }) => year), [...new Set(years.map(({ year }) => year))]);
  }
});

test("measures every age from the moment of the reading, not from the clock", () => {
  const sky = inventedSky(19);
  const later = { ...sky, readAt: "2027-12-24T00:00:00.000Z" };
  assert.notEqual(renderSky(later), renderSky(sky));
  assert.match(renderSky(sky, { locale: "en" }), />GitHub, 24 Dec 2026</);
});

test("joins only repositories of the same language and hides no long jump", () => {
  for (const sky of skies) {
    for (const { language, lines } of layout(sky, CHARTS[0]).figures) {
      assert.ok(lines.length);
      for (const { from, to } of lines) {
        assert.equal(from.repository.language, language);
        assert.equal(to.repository.language, language);
        if (sky.repositories.length > 120) assert.ok(Math.hypot(from.x - to.x, from.y - to.y) <= 470 * 0.25);
      }
    }
  }
});

test("makes a brighter star larger, at every density", () => {
  for (const count of [3, 30, 90, 300]) {
    const sizes = [0, 1, 10, 100, 1000, 10_000, 100_000].map((stars) => starSize(stars, 1, count));
    sizes.forEach((size, index) => assert.ok(index === 0 || size > sizes[index - 1]));
  }
});

test("gives a language its own hue, and never the same hue twice in a chart", () => {
  const sky = inventedSky(57);
  const languages = layoutLanguages(sky.repositories);
  assert.equal(languages.find(({ name }) => name === "TypeScript").hue, "blue");
  assert.equal(new Set(languages.map(({ hue }) => hue)).size, languages.length);
  assert.equal(languages.reduce((sum, { count }) => sum + count, 0), 57);
  assert.equal(languages.at(-1).name, null);
});

test("says when repositories were left out, and only then", () => {
  const cut = inventedSky(300, { total: 1149 });
  assert.match(renderSky(cut, { locale: "en" }), />the 300 most starred of 1,149 repositories</);
  assert.match(renderSky(cut), />os 300 com mais estrelas, de 1\.149 repositórios</);
  assert.doesNotMatch(renderSky(inventedSky(300), { locale: "en" }), /most starred of/);
  assert.match(renderSky(inventedSky(300), { locale: "en" }), />300 repositories</);
  assert.match(renderSky(inventedSky(1), { locale: "en" }), />1 repository</);
  assert.match(renderSky(inventedSky(0)), />nenhum repositório público próprio</);
});

test("treats names from GitHub as text", () => {
  const hostile = `<script>alert("1")</script>&'\u0000\u000b\ud800`;
  const sky = inventedSky(3);
  sky.repositories[0].name = hostile;
  sky.repositories[0].language = `"><image href="https://evil.example/x.png"/>`;
  sky.repositories[0].stars = 5_000_000;
  sky.login = `x"><script>`;
  const svg = renderSky(sky);
  const root = parseXml(svg.trimEnd());

  assert.equal(findAll(root, ({ tag }) => tag === "script" || tag === "image").length, 0);
  assert.match(svg, /&lt;script&gt;alert\(&quot;1&quot;\)&lt;\/script&gt;&amp;&#39;/);
  assert.equal(escapeXml("a\u0000b\u0008c\ufffed"), "abcd");
  assert.equal(escapeXml("\ud83d\ude80 \ud83d"), "\ud83d\ude80 ");
});

test("moves only when asked, and never for people who prefer less motion", () => {
  const still = renderSky(inventedSky(19));
  assert.doesNotMatch(still, /animation|@keyframes/);

  const moving = renderSky(inventedSky(19), { motion: true });
  const style = parseXml(moving.trimEnd()).children.find(({ tag }) => tag === "style").text;
  const guarded = style.slice(style.indexOf("@media (prefers-reduced-motion:no-preference){"));
  assert.match(guarded, /\.star\{[^}]*animation:/);
  assert.doesNotMatch(style.slice(0, style.indexOf("@media")), /animation/);
  // A program that ignores CSS animation still shows every star in its place.
  assert.doesNotMatch(moving, /opacity="0"/);
});

test("carries its lettering inside the file", () => {
  const svg = renderSky(inventedSky(1));
  for (const { woff2 } of SKY_FONT_FACES) {
    assert.equal(Buffer.from(woff2, "base64").subarray(0, 4).toString("latin1"), "wOF2");
    assert.ok(svg.includes(woff2));
  }
});

test("says the same things in both languages", () => {
  const [portuguese, english] = [skyWords("pt-BR"), skyWords("en")];
  assert.deepEqual(Object.keys(portuguese), Object.keys(english));
  assert.equal(portuguese.reading.length, english.reading.length);
  assert.equal(portuguese.months.length, 12);
  assert.equal(english.months.length, 12);
  assert.equal(skyCount(1234567, "en"), "1,234,567");
  assert.equal(skyCount(1234567, "pt-BR"), "1.234.567");
  assert.equal(skyDate(READ_AT, "pt-BR"), "24 dez 2026");
});

test("counts only whole units of time gone by", () => {
  const read = (days) => skyElapsed(days, "en");
  assert.equal(read(0.4), "0 days");
  assert.equal(read(1.9), "1 day");
  assert.equal(read(13.9), "1 week");
  assert.equal(read(29.5), "3 weeks");
  assert.equal(read(59), "1 month");
  assert.equal(read(364), "11 months");
  assert.equal(read(366), "1 year");
  assert.equal(read(2126), "5 years");
});
