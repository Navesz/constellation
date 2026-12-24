import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { SKY_FORMATS } from "../lib/sky-export.ts";
import { SKY_FONT_FACES } from "../lib/sky-fonts.ts";
import { SKY_INKS } from "../lib/sky-draw.ts";
import {
  SKY_HUES,
  boxesOverlap,
  clearOfStar,
  layoutLanguages,
  layoutSky,
  magnitudeScale,
  measureMono,
  starReach,
  starSize,
} from "../lib/sky-layout.ts";
import { layoutForScreen, selectStar } from "../lib/sky-screen.ts";
import { skyCount, skyDate, skyElapsed, skyMagnitude, skyWords } from "../lib/sky-text.ts";
import { escapeXml, renderSky } from "../lib/sky.ts";
import { READ_AT, busySky, featuredSkies, findAll, inventedSky, parseXml } from "./sky-fixtures.mjs";

const COUNTS = [0, 1, 3, 19, 57, 300];
const skies = [...COUNTS.map((count) => inventedSky(count)), busySky(), ...featuredSkies];
const label = (sky) => `${sky.login} with ${sky.repositories.length}`;

/** The shapes that are really drawn: the three files and the page of a phone. */
const CHARTS = [
  { name: "poster", radius: 470, type: 1, names: 20 },
  { name: "wide", radius: 336, type: 1.62, names: 8 },
  { name: "phone", radius: 158, type: 2.56, names: 6 },
  { name: "phone sheet", radius: 256, type: (1.76 * 470) / 256, names: 9, nameSizes: [13.7, 12.5] },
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

test("stays well formed, self-contained and small at every size", () => {
  for (const sky of skies) {
    for (const size of Object.values(SKY_FORMATS)) {
      for (const theme of Object.keys(SKY_INKS)) {
        for (const locale of ["pt-BR", "en"]) {
          const svg = renderSky(sky, { ...size, theme, locale, motion: true });
          // The rays of 300 well-known repositories take more room than discs.
          const limit = sky.login === "busy" ? 180_000 : 150_000;
          assert.ok(Buffer.byteLength(svg) < limit, `${label(sky)}: ${Buffer.byteLength(svg)} bytes`);
          assert.doesNotMatch(svg, /NaN|undefined|Infinity|\[object/, label(sky));

          const root = parseXml(svg.trimEnd());
          assert.equal(root.tag, "svg");
          assert.equal(root.attrs.viewBox, `0 0 ${size.width} ${size.height}`);
          assert.equal(findAll(root, ({ tag }) => ["script", "foreignObject", "image", "use"].includes(tag)).length, 0);
          for (const { attrs } of findAll(root, ({ attrs }) => "href" in attrs)) {
            assert.match(attrs.href, /^(?:https:\/\/github\.com\/[\w-]+\/[\w.%-]+|#sky-date-\d+)$/);
          }
          const style = findAll(root, ({ tag }) => tag === "style")[0].text;
          for (const [, address] of style.matchAll(/url\(([^)]+)\)/g)) assert.match(address, /^data:font\/woff2;base64,/);
        }
      }
    }
  }
});

test("stays under 230 KB with 300 of the longest names that GitHub allows", () => {
  const sky = busySky();
  sky.repositories.forEach((repository, index) => { repository.name = `${index}-`.padEnd(100, "n"); });
  for (const size of Object.values(SKY_FORMATS)) {
    const bytes = Buffer.byteLength(renderSky(sky, { ...size, locale: "en", motion: true }));
    assert.ok(bytes < 230_000, `${bytes} bytes`);
  }
});

test("spreads a crowded chart out until its stars can be told apart", () => {
  for (const chart of CHARTS) {
    const { stars, radius, labels, disc, glyph } = layout(busySky(), chart);
    const covered = stars.reduce((sum, { size, repository }) => sum + 0.4 * starReach(size, repository.stars) ** 2, 0);
    assert.ok(covered <= 0.0701 * radius ** 2, `${chart.name}: the stars cover ${covered / radius ** 2} of the field`);
    assert.ok(disc < glyph);

    const hidden = stars.filter((star) => stars.some((other) => other !== star
      && Math.hypot(other.x - star.x, other.y - star.y) < Math.max(other.size, star.size)));
    assert.ok(hidden.length < stars.length * 0.2, `${chart.name}: ${hidden.length} stars lie on another`);
    assert.ok(labels.length >= 4, `${chart.name}: only ${labels.length} names`);
    // What was pushed in the last hours stands around the centre, not on its mark.
    assert.ok(Math.min(...stars.map(({ distance }) => distance)) > radius * 0.16);
  }
  // A chart with room keeps the plain scale and the full size of its stars.
  const { disc, glyph, hole, radius } = layout(inventedSky(57), CHARTS[0]);
  assert.equal(disc, glyph);
  assert.equal(hole, radius * 0.075);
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

test("never covers a star with a name, an age or a language", () => {
  for (const sky of skies) {
    for (const chart of CHARTS) {
      const drawn = layout(sky, chart);
      const words = [
        ...drawn.labels.map((box) => ({ box, what: box.text })),
        ...drawn.rings.map((ring) => ({ box: ring.label, what: `ring ${ring.days}` })),
        ...drawn.regionNames.map((box) => ({ box, what: box.text })),
      ];
      for (const { box, what } of words) {
        for (const star of drawn.stars) {
          assert.ok(clearOfStar(box, star) > 0, `${label(sky)}, ${chart.name}: ${what} covers ${star.repository.name}`);
        }
      }
    }
  }
});

/** Points along a hairline, close enough to notice anything it runs over. */
const along = ({ from, to }) => Array.from({ length: 41 }, (_, step) => ({
  x: from.x + ((to.x - from.x) * step) / 40,
  y: from.y + ((to.y - from.y) * step) / 40,
}));
const holds = (box, { x, y }) => x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;
const turns = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const crosses = (first, second) =>
  turns(first.from, first.to, second.from) !== turns(first.from, first.to, second.to)
  && turns(second.from, second.to, first.from) !== turns(second.from, second.to, first.to);

test("ties a name that stands away from its star to that star, and to no other", () => {
  let away = 0;
  // In these three the shortest hairline of a name would run over an age.
  const tight = [12, 56, 165].map((count) => inventedSky(count));
  for (const sky of [...skies, ...tight]) {
    for (const chart of CHARTS) {
      const drawn = layout(sky, chart);
      for (const { star, leader, text } of drawn.labels) {
        const covered = drawn.stars.some((other) => other.repository.stars > star.repository.stars
          && Math.hypot(other.x - star.x, other.y - star.y) < other.size);
        assert.equal(covered, false, `${label(sky)}, ${chart.name}: ${text} is under another star`);
        if (!leader) continue;
        away += 1;
        const ahead = Math.hypot(leader.to.x - star.x, leader.to.y - star.y);
        const start = Math.hypot(leader.from.x - star.x, leader.from.y - star.y);
        assert.ok(start < ahead && start < star.size * 2 + 12, `${text}: the line starts far from its star`);
        for (const other of drawn.labels) {
          if (other.star === star) continue;
          const where = `${label(sky)}, ${chart.name}: the line of ${text} crosses`;
          assert.ok(!along(leader).some((point) => holds(other, point)), `${where} ${other.text}`);
          if (other.leader) {
            const [own, theirs] = [{ from: star, to: leader.to }, { from: other.star, to: other.leader.to }];
            assert.ok(!crosses(own, theirs), `${where} the line of ${other.text}`);
          }
        }
        for (const ring of drawn.rings) {
          assert.ok(!along(leader).some((point) => holds(ring.label, point)), `${text}: the line crosses an age`);
        }
      }
    }
  }
  assert.ok(away > 0);
});

test("keeps the top of the turn free for the scale of ages", () => {
  for (const sky of skies.filter(({ repositories }) => repositories.length)) {
    for (const chart of CHARTS) {
      const { stars, opening, rings, labels } = layout(sky, chart);
      assert.ok(opening > 0);
      for (const { angle } of stars) assert.ok(angle > opening && angle < Math.PI * 2 - opening);
      if (sky.repositories.length > 1) assert.ok(rings.length > 0, `${label(sky)}, ${chart.name}: no ages`);
      for (const { label: box } of rings) assert.ok(Math.abs(box.x + box.width / 2 - 600) < 1e-9);
      for (const { x, y, width, text } of labels) {
        const crosses = y < 600 && x < 600 && x + width > 600;
        assert.equal(crosses, false, `${label(sky)}, ${chart.name}: ${text} stands in the opening`);
      }
    }
  }
});

test("letters only the brightest stars large, and none in a faint sky", () => {
  const faint = inventedSky(19);
  for (const repository of faint.repositories) repository.stars %= 10;
  assert.equal(new Set(layout(faint, CHARTS[0]).labels.map(({ fontSize }) => fontSize)).size, 1);

  for (const sky of skies) {
    const { labels } = layout(sky, CHARTS[0]);
    const smallest = Math.min(...labels.map(({ fontSize }) => fontSize));
    const large = labels.filter(({ fontSize }) => fontSize > smallest);
    assert.ok(large.length <= 3);
    for (const { star } of large) assert.ok(star.repository.stars >= 10);
  }
});

test("shortens a year that has little room instead of leaving it out", () => {
  const [one] = inventedSky(1).repositories;
  const sky = {
    ...inventedSky(0),
    total: 80,
    repositories: Array.from({ length: 80 }, (_, index) => {
      const date = new Date(Date.UTC(index ? 2020 : 2019, 1, 1, index)).toISOString();
      return { ...one, name: `repo-${index}`, createdAt: date, pushedAt: date };
    }),
  };
  const printed = findAll(parseXml(renderSky(sky).trimEnd()), ({ tag }) => tag === "textPath").map(({ text }) => text);
  // With an apostrophe: a bare 19 between two years would read as a count.
  assert.deepEqual(printed, ["’19", "2020"]);
});

test("keeps the languages of the legend apart and never cuts a count", () => {
  const legend = (languages, size) => {
    const names = languages.flatMap(([name, count]) => Array.from({ length: count }, () => name));
    const sky = inventedSky(names.length);
    sky.repositories.forEach((repository, index) => { repository.language = names[index]; });
    const texts = findAll(parseXml(renderSky(sky, { ...size, locale: "en" }).trimEnd()), ({ tag }) => tag === "text")
      .map(({ text, attrs }) => ({ text, x: Number(attrs.x), y: Number(attrs.y), size: Number(attrs["font-size"]) }));
    const items = texts.slice(texts.findIndex(({ text }) => text === "LANGUAGE") + 1).slice(0, languages.length);
    const boxes = items.map(({ text, x, y, size: fontSize }) => ({
      // From the dot of an item to the end of its count.
      text, x: x - fontSize * 1.4, y: y - fontSize, width: fontSize * 1.4 + measureMono(text, fontSize), height: fontSize * 1.2,
    }));
    const reading = texts.find(({ text }) => text === "HOW TO READ IT");
    return { boxes, items, edge: reading && reading.x > boxes[0].x ? reading.x : size.width - 25 };
  };
  const common = [["Jupyter Notebook", 169], ["Python", 73], ["CSS", 30], ["HTML", 13], ["Shell", 5]];
  const longest = [["Mathematical Programming System", 120], ["Common Workflow Language", 100], ["Game Maker Language", 40],
    ["Visual Basic .NET", 25], ["Protocol Buffer Text Format", 15]];
  for (const size of Object.values(SKY_FORMATS)) {
    for (const languages of [common, longest]) {
      const { boxes, items, edge } = legend(languages, size);
      boxes.forEach((first, index) => {
        const where = `${size.width}: ${first.text}`;
        for (const second of boxes.slice(index + 1)) assert.equal(boxesOverlap(first, second), false, `${where} over ${second.text}`);
        assert.ok(first.x + first.width < edge, `${where} leaves its place`);
        assert.ok(first.text.endsWith(` ${languages[index][1]}`), where);
      });
      if (languages === common) assert.deepEqual(items.map(({ text }) => text), common.map((entry) => entry.join(" ")));
    }
  }
});

test("reads any star of the page without writing its name over another word", () => {
  let moved = 0;
  for (const sky of [inventedSky(57), busySky(), ...featuredSkies]) {
    // A phone, the column of a laptop and a wide screen.
    for (const size of [344, 632, 960]) {
      const chart = layoutForScreen(sky, size, "en");
      for (const star of chart.stars) {
        const { name, layout: left } = selectStar(chart, star);
        if (!name) {
          assert.ok(chart.labels.some((printed) => printed.star === star));
          continue;
        }
        const where = `${label(sky)} at ${size}: ${name.text}`;
        for (const word of [...left.labels, ...left.regionNames, ...left.rings.map((ring) => ring.label)]) {
          assert.equal(boxesOverlap(name, word), false, `${where} covers ${word.text ?? "an age"}`);
        }
        assert.ok(name.x >= 0 && name.x + name.width <= size, `${where} leaves the chart`);
        assert.ok(star.repository.name.startsWith(name.text.replace("…", "")));
        // What is hidden comes back: the chart itself is not touched.
        const hidden = chart.labels.length - left.labels.length;
        assert.ok(hidden >= 0 && hidden <= 3, `${where} hides ${hidden} names`);
        if (hidden) moved += 1;
      }
    }
  }
  assert.ok(moved > 0);
});

test("prints the months of a year that takes a third of the chart, and of no other", () => {
  const repository = (name, createdAt) => ({ ...inventedSky(1).repositories[0], name, createdAt, pushedAt: createdAt });
  const sky = {
    ...inventedSky(0),
    total: 6,
    repositories: [
      repository("a", "2020-03-01T00:00:00.000Z"),
      repository("b", "2024-02-01T00:00:00.000Z"),
      repository("c", "2024-02-09T00:00:00.000Z"),
      repository("d", "2024-07-01T00:00:00.000Z"),
      repository("e", "2024-11-01T00:00:00.000Z"),
      repository("f", "2025-01-01T00:00:00.000Z"),
    ],
  };
  assert.deepEqual(layout(sky, CHARTS[0]).months.map(({ month }) => month), [1, 6, 10]);
  // The year stands where it begins, in place of its first month.
  const printed = findAll(parseXml(renderSky(sky, { locale: "en" }).trimEnd()), ({ tag }) => tag === "textPath")
    .map(({ text }) => text);
  assert.deepEqual(printed, ["2020", "2024", "2025", "Jul", "Nov"]);
  assert.deepEqual(layout(featuredSkies.find(({ login }) => login === "sindresorhus"), CHARTS[0]).months, []);
});

test("reads around the chart as creation order and outward as time since the last push", () => {
  for (const sky of skies.filter(({ repositories }) => repositories.length)) {
    const { stars, center, radius, horizon, years, opening } = layout(sky, CHARTS[0]);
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
      const step = ((angle - opening) / (Math.PI * 2 - opening * 2)) * (horizon.length - 1);
      const near = [Math.floor(step), Math.ceil(step)].map((at) =>
        Math.hypot(horizon[at].x - center.x, horizon[at].y - center.y));
      return Math.max(...near);
    };
    for (const star of stars) assert.ok(star.distance <= limit(star.angle) + 3, `${label(sky)}: ${star.repository.name}`);
    assert.equal(years[0].from, opening);
    assert.ok(Math.abs(years.at(-1).to - (Math.PI * 2 - opening)) < 1e-9);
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

test("ends the magnitude scale one step above the brightest star", () => {
  const scale = (stars) => magnitudeScale([{ ...inventedSky(1).repositories[0], stars }]).map(skyMagnitude);
  assert.deepEqual(scale(0), ["0"]);
  assert.deepEqual(scale(2), ["0", "10"]);
  assert.deepEqual(scale(10), ["0", "10"]);
  assert.deepEqual(scale(6279), ["0", "10", "100", "1k", "10k"]);
  assert.deepEqual(scale(400_000), ["0", "10", "100", "1k", "10k", "100k"]);
});

test("keeps the hues apart, also for people who confuse red and green", () => {
  // Machado, Oliveira and Fernandes (2009), severity 1, then distance in OKLab times 100.
  const vision = {
    full: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  };
  const times = (matrix, vector) => matrix.map((row) => row.reduce((sum, value, index) => sum + value * vector[index], 0));
  const lab = (hex, matrix) => {
    const linear = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255)
      .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    const seen = times(matrix, linear).map((value) => Math.min(1, Math.max(0, value)));
    const cones = times([
      [0.4122214708, 0.5363325363, 0.0514459929],
      [0.2119034982, 0.6806995451, 0.1073969566],
      [0.0883024619, 0.2817188376, 0.6299787005],
    ], seen).map(Math.cbrt);
    return times([
      [0.2104542553, 0.793617785, -0.0040720468],
      [1.9779984951, -2.428592205, 0.4505937099],
      [0.0259040371, 0.7827717662, -0.808675766],
    ], cones);
  };
  for (const [theme, { hues }] of Object.entries(SKY_INKS)) {
    const names = [...SKY_HUES, "plain"];
    for (const [kind, matrix] of Object.entries(vision)) {
      names.forEach((first, index) => {
        for (const second of names.slice(index + 1)) {
          const [one, other] = [lab(hues[first], matrix), lab(hues[second], matrix)];
          const distance = Math.hypot(...one.map((value, axis) => value - other[axis])) * 100;
          assert.ok(distance >= (kind === "full" ? 15 : 9), `${theme}, ${kind}: ${first} and ${second} are ${distance.toFixed(1)} apart`);
        }
      });
    }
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
  assert.match(renderSky(cut, { locale: "pt-BR" }), />os 300 com mais estrelas, de 1\.149 repositórios</);
  assert.doesNotMatch(renderSky(inventedSky(300), { locale: "en" }), /most starred of/);
  assert.match(renderSky(inventedSky(300), { locale: "en" }), />300 repositories</);
  assert.match(renderSky(inventedSky(1), { locale: "en" }), />1 repository</);
  assert.match(renderSky(inventedSky(0), { locale: "pt-BR" }), />nenhum repositório público próprio</);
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

test("shows the finished chart in the first frame, and only then lets the hand turn", () => {
  const root = parseXml(renderSky(inventedSky(57), { motion: true }).trimEnd());
  const style = findAll(root, ({ tag }) => tag === "style")[0].text;
  const rule = (selector) => style.match(new RegExp(`\\${selector}\\{([^}]*)\\}`, "g"));

  // Without a fill mode a star that still waits for the hand stays as it was drawn.
  assert.doesNotMatch(rule(".star")[0], /backwards|both/);
  for (const [, frames] of style.matchAll(/@keyframes pass[\w-]*\{0%\{([^}]*)\}/g)) assert.equal(frames, "transform:none");
  assert.match(style.slice(0, style.indexOf("@media")), /\.hand\{display:none\}/);
  assert.match(style, /@keyframes turn\{0%,[\d.]+%\{[^}]*opacity:0\}/);

  // The hand reaches the repositories in the order they were created.
  const delays = new Map(findAll(root, ({ attrs }) => attrs.class?.startsWith("star"))
    .map(({ attrs }) => [attrs.href.split("/").at(-1), Number(attrs.style.match(/^animation-delay:([\d.]+)s$/)[1])]));
  const inOrder = [...inventedSky(57).repositories]
    .sort((first, second) => (first.createdAt < second.createdAt ? -1 : 1))
    .map(({ name }) => delays.get(name));
  assert.equal(inOrder.length, 57);
  inOrder.forEach((delay, index) => assert.ok(delay > (inOrder[index - 1] ?? 1), `star ${index} waits ${delay}s`));
  const [cycle] = rule(".star")[0].match(/(?<=pass )\d+(?=s)/);
  assert.ok(inOrder.at(-1) < Number(cycle));
});

test("letters the phone sheet large enough for a README 324 px wide", () => {
  const { width } = SKY_FORMATS.phone;
  for (const sky of skies.filter(({ repositories }) => repositories.length)) {
    for (const locale of ["en", "pt-BR"]) {
      const root = parseXml(renderSky(sky, { ...SKY_FORMATS.phone, locale }).trimEnd());
      const sizes = findAll(root, ({ tag }) => tag === "text").map(({ attrs }) => (Number(attrs["font-size"]) * 324) / width);
      // One Portuguese sentence, the one of a sky that was cut, is longer than the rest.
      const floor = locale === "pt-BR" && sky.total > sky.repositories.length ? 10 : 11;
      assert.ok(Math.min(...sizes) >= floor, `${label(sky)}, ${locale}: ${Math.min(...sizes)} px`);
    }
  }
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
