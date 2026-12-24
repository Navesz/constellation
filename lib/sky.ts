import { DEFAULT_LOCALE } from "./i18n/locale.ts";
import type { SkyData } from "./sky-data.ts";
import { README_SHEETS, SKY_FORMATS, skyFilename } from "./sky-export.ts";
import {
  SKY_INKS,
  drawSky,
  fix,
  node,
  printable,
  repositoryUrl,
  starGlyph,
  starTitle,
  type SkyNode,
  type SkyTheme,
} from "./sky-draw.ts";
import { SKY_FONT_FACES } from "./sky-fonts.ts";
import {
  layoutSky,
  magnitudeScale,
  measureMono,
  measureText,
  starReach,
  starSize,
  type SkyLayout,
  type SkyPoint,
} from "./sky-layout.ts";
import { skyCount, skyDate, skyMagnitude, skyWords, type SkyLocale } from "./sky-text.ts";

export type SkyOptions = {
  width?: number;
  height?: number;
  theme?: SkyTheme;
  locale?: SkyLocale;
  /** A hand turns over the finished chart, again and again. Off for a still picture. */
  motion?: boolean;
};

type Sheet = {
  k: number;
  margin: number;
  /** Lettering of the sheet: list items, notes and headings. */
  text: { item: number; note: number; heading: number; fact: number; brand: number; line: number };
  chart: { center: SkyPoint; radius: number; type: number; names: number; nameSizes?: readonly [number, number] };
  title: { x: number; y: number; size: number; width: number };
  facts: { x: number; y: number; anchor: "start" | "end" };
  brand: { x: number; y: number };
  date: { x: number; y: number };
  magnitude: { x: number; y: number; width: number };
  languages: { x: number; y: number; width: number; column: number };
  /** Left out where the sheet is too narrow for whole sentences. */
  reading?: { x: number; y: number };
};

/**
 * Three sheets: a poster, a wide one for the README of a desktop, and a narrow one
 * for a phone, where a README is about 324 px wide and half of every unit is lost.
 */
function composeSheet(width: number, height: number): Sheet {
  if (width <= height * 0.7) {
    const k = width / 648;
    const margin = 9 * k;
    const side = margin + 25 * k;
    const radius = 256 * k;
    const inner = width - side * 2;
    return {
      k,
      margin,
      text: { item: 22 * k, note: 22 * k, heading: 22 * k, fact: 24 * k, brand: 23.6 * k, line: 29 * k },
      chart: { center: { x: width / 2, y: 546 * k }, radius, type: (1.76 * 470 * k) / radius, names: 9, nameSizes: [13.7, 12.5] },
      title: { x: side - 4 * k, y: 150 * k, size: 90 * k, width: inner },
      facts: { x: side, y: 196 * k, anchor: "start" },
      brand: { x: side, y: 64 * k },
      date: { x: side + inner, y: 64 * k },
      magnitude: { x: side, y: 896 * k, width: inner },
      languages: { x: side, y: 1058 * k, width: inner, column: inner / 2 },
    };
  }
  if (width >= height * 1.2) {
    const k = Math.min(height / 900, width / 1600);
    const margin = 30 * k;
    const left = margin + 46 * k;
    const radius = height / 2 - margin - 84 * k;
    const right = width - margin - 34 * k;
    const column = right - radius * 2 - 160 * k - left;
    return {
      k,
      margin,
      text: { item: 20 * k, note: 19.5 * k, heading: 17 * k, fact: 23 * k, brand: 20 * k, line: 29 * k },
      chart: { center: { x: right - radius - 52 * k, y: height / 2 }, radius, type: 1.62, names: 8 },
      title: { x: left - 6 * k, y: 216 * k, size: 108 * k, width: column },
      facts: { x: left, y: 268 * k, anchor: "start" },
      brand: { x: left, y: 94 * k },
      date: { x: left + column, y: 94 * k },
      magnitude: { x: left, y: 372 * k, width: 440 * k },
      languages: { x: left, y: 530 * k, width: column, column: 258 * k },
      reading: { x: left, y: 690 * k },
    };
  }
  const k = Math.min(width / 1200, height / 1500);
  const margin = 30 * k;
  const side = margin + 44 * k;
  const radius = Math.min(width / 2 - margin - 74 * k, 470 * k);
  const legend = height - margin - 158 * k;
  return {
    k,
    margin,
    text: { item: 14 * k, note: 14.5 * k, heading: 13 * k, fact: 17 * k, brand: 15 * k, line: 23 * k },
    chart: { center: { x: width / 2, y: (210 * k + legend - 26 * k) / 2 }, radius, type: 1, names: 20 },
    title: { x: side - 5 * k, y: 176 * k, size: 100 * k, width: width - side * 2 },
    facts: { x: width - side, y: 148 * k, anchor: "end" },
    brand: { x: side, y: 82 * k },
    date: { x: width - side, y: 82 * k },
    magnitude: { x: side, y: legend, width: 300 * k },
    languages: { x: side + 366 * k, y: legend, width: 354 * k, column: 174 * k },
    reading: { x: side + 744 * k, y: legend },
  };
}

/** The fonts, inside the file, and the classes that use them. */
export const SKY_LETTERING = `${SKY_FONT_FACES.map(({ family, weight, woff2 }) =>
  `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${woff2}) format("woff2")}`).join("")}`
  + `text{font-weight:500}.sans{font-family:"Sky Sans",Geist,"Helvetica Neue",Arial,sans-serif}`
  + `.mono{font-family:"Sky Mono","Geist Mono",Consolas,monospace}.bold{font-weight:800}`;

/** One turn of the hand, in seconds: the finished chart first, the turn, and a pause. */
const TURN = { before: 1.2, sweep: 14, cycle: 18 };

/** Every star is in its place from the first frame on; the motion only passes over it. */
function skyStyle(layout: SkyLayout, motion: boolean) {
  if (!motion) return SKY_LETTERING;

  const percent = (seconds: number) => `${fix((seconds / TURN.cycle) * 100)}%`;
  const degrees = (angle: number) => `rotate(${fix((angle * 180) / Math.PI)}deg)`;
  const [start, end] = [TURN.before, TURN.before + TURN.sweep];
  const [first, last] = [degrees(layout.opening), degrees(Math.PI * 2 - layout.opening)];
  return `${SKY_LETTERING}.hand{display:none}@media (prefers-reduced-motion:no-preference){`
    + `.hand{display:inline;transform-origin:${fix(layout.center.x)}px ${fix(layout.center.y)}px;animation:turn ${TURN.cycle}s linear infinite}`
    + `.star{transform-box:fill-box;transform-origin:center;animation:pass ${TURN.cycle}s ease-out infinite}`
    + `.bright{animation-name:pass-bright}`
    + `@keyframes turn{0%,${percent(start)}{transform:${first};opacity:0}${percent(start + 0.5)}{opacity:1}`
    + `${percent(end - 0.5)}{opacity:1}${percent(end)},to{transform:${last};opacity:0}}`
    + `@keyframes pass{0%{transform:none}1%{transform:scale(2.1)}8%{transform:none}}`
    + `@keyframes pass-bright{0%{transform:none}1.5%{transform:scale(1.4)}10%{transform:none}}}`;
}

/** The hand goes through the repositories in the order they were created. */
function skyHand(layout: SkyLayout, ink: string) {
  const { center, radius, rim, scale, glyph } = layout;
  const from = 22 * glyph;
  return node(
    "g",
    { class: "hand" },
    node("path", {
      d: `M${fix(center.x)} ${fix(center.y - from)}V${fix(center.y - rim)}`,
      stroke: ink,
      "stroke-width": fix(Math.max(1, 1.5 * scale)),
    }),
    node("circle", { cx: fix(center.x), cy: fix(center.y - radius), r: fix(3.4 * glyph), fill: ink }),
  );
}

/** Seconds until the hand reaches a star. */
function passesAt(order: number, count: number) {
  return Math.round((TURN.before + (TURN.sweep * (order + 0.5)) / count) * 100) / 100;
}

/** Where the text of a legend item starts, after its dot, in sizes of its lettering. */
const AFTER_DOT = 1.4;

/**
 * Where the second column of a list starts, and what is printed when a name is too long for
 * its column. The count is never cut: it is the reading, and the name can be guessed.
 */
export function twoColumns(
  items: readonly { name: string; count: string }[],
  size: number,
  { width, column }: { width: number; column: number },
) {
  const gap = size * 1.2;
  const letter = measureMono("0", size);
  const needed = ({ name, count }: { name: string; count: string }) =>
    size * AFTER_DOT + letter * ([...name].length + 1 + count.length);
  const widest = (side: number) => Math.max(0, ...items.filter((_, index) => index % 2 === side).map(needed));

  const right = Math.min(widest(1), Math.max((width - gap) / 2, width - gap - widest(0)));
  const second = Math.min(Math.max(column, widest(0) + gap), width - right);
  const labels = items.map((item, index) => {
    const room = index % 2 ? width - second : second - gap;
    const spare = Math.floor((room - needed(item)) / letter + 1e-6);
    const name = spare < 0 ? `${[...item.name].slice(0, spare - 1).join("")}…` : item.name;
    return `${name} ${item.count}`;
  });
  return { second, labels };
}

/** The whole sheet as a tree: frame, title, chart and legend. */
export function skySheet(data: SkyData, options: SkyOptions = {}): SkyNode {
  const { width = 1200, height = 1500, theme = "night", locale = DEFAULT_LOCALE, motion = false } = options;
  const words = skyWords(locale);
  const ink = SKY_INKS[theme];
  const sheet = composeSheet(width, height);
  const { k, margin, text } = sheet;
  const layout = layoutSky(data, { ...sheet.chart, ringLabel: words.age });
  const drawing = drawSky(layout, theme, locale);
  const count = data.repositories.length;
  const starsTotal = data.repositories.reduce((sum, { stars }) => sum + stars, 0);
  const amount = (value: number) => skyCount(value, locale);

  const print = (
    label: string,
    x: number,
    y: number,
    size: number,
    attrs: SkyNode["attrs"] = {},
  ) => node("text", { class: "mono", x: fix(x), y: fix(y), "font-size": fix(size), fill: ink.ink, ...attrs }, label);

  const frame = [
    node("rect", { width, height, fill: ink.sheet }),
    ...[[0, 2.4], [8, 0.8]].map(([inset, line]) => node("rect", {
      x: fix(margin + inset * k),
      y: fix(margin + inset * k),
      width: fix(width - (margin + inset * k) * 2),
      height: fix(height - (margin + inset * k) * 2),
      fill: "none",
      stroke: ink.ink,
      "stroke-width": fix(Math.max(0.6, line * k)),
    })),
  ];

  const name = `@${data.login}`;
  const tracking = -0.045;
  const natural = measureText(name, 1, 800, tracking);
  const span = layout.years.length
    ? layout.years.length === 1
      ? String(layout.years[0].year)
      : `${layout.years[0].year}–${layout.years.at(-1)?.year}`
    : "";
  const facts = count === 0
    ? [words.noRepositories]
    : [
        data.total > count
          ? words.truncated(amount(count), amount(data.total))
          : words.repositories(amount(count), count === 1),
        [words.stars(amount(starsTotal), starsTotal === 1), span].filter(Boolean).join(" · "),
      ];
  // The name gives way to the facts beside it, never the other way around.
  const factsWidth = Math.max(...facts.map((fact) => measureMono(fact, 1)));
  const factSize = Math.min(text.fact, sheet.title.width / factsWidth);
  const beside = sheet.facts.anchor === "end" ? factsWidth * factSize + 48 * k : 0;
  const titleSize = Math.min(sheet.title.size, (sheet.title.width - beside) / natural);
  const heading = [
    print("CONSTELLATION", sheet.brand.x, sheet.brand.y, text.brand, { "letter-spacing": "0.3em" }),
    print(words.dataFrom(skyDate(data.readAt, locale)), sheet.date.x, sheet.date.y, text.brand * 0.94, {
      fill: ink.soft,
      "text-anchor": "end",
    }),
    node("text", {
      class: "sans bold",
      x: fix(sheet.title.x),
      y: fix(sheet.title.y),
      "font-size": fix(titleSize),
      "letter-spacing": `${tracking}em`,
      fill: ink.ink,
      // Tight letters meet edge to edge; the thin stroke closes the seam between them.
      stroke: ink.ink,
      "stroke-width": fix(titleSize * 0.007),
    }, name),
    ...facts.map((fact, index) => print(fact, sheet.facts.x, sheet.facts.y + index * factSize * 1.42, factSize, {
      "text-anchor": sheet.facts.anchor === "end" ? "end" : undefined,
      fill: index ? ink.soft : ink.ink,
    })),
  ];

  const legendTitle = (label: string, x: number, y: number) =>
    print(label.toUpperCase(), x, y, text.heading, { "letter-spacing": "0.14em", fill: ink.soft });
  const legend: SkyNode[] = [];

  const shown = magnitudeScale(data.repositories);
  const sizes = shown.map((value) => starSize(value, layout.disc, count));
  const slots = shown.map((value, index) => Math.max(
    starReach(sizes[index], value) * 2,
    measureMono(skyMagnitude(value), text.item),
  ));
  const room = sheet.magnitude.width - slots.reduce((sum, slot) => sum + slot, 0);
  const gap = Math.min(36 * k, room / Math.max(1, shown.length - 1));
  let cursor = sheet.magnitude.x;
  legend.push(legendTitle(words.legendStars, sheet.magnitude.x, sheet.magnitude.y));
  shown.forEach((value, index) => {
    const x = cursor + slots[index] / 2;
    legend.push(...starGlyph(
      { x, y: sheet.magnitude.y + 48 * k },
      sizes[index],
      value,
      ink.ink,
      false,
      ink.sheet,
      layout.disc,
    ));
    legend.push(print(skyMagnitude(value), x, sheet.magnitude.y + 90 * k + text.item, text.item, { "text-anchor": "middle" }));
    cursor += slots[index] + gap;
  });

  legend.push(legendTitle(words.legendLanguages, sheet.languages.x, sheet.languages.y));
  const listed = layout.languages.map(({ name, count: used, hue }) =>
    ({ name: name ?? words.otherLanguages, count: amount(used), hue }));
  const columns = twoColumns(listed, text.item, sheet.languages);
  listed.forEach(({ hue }, index) => {
    const x = sheet.languages.x + (index % 2 ? columns.second : 0);
    const y = sheet.languages.y + 9 * k + text.line * (1 + Math.floor(index / 2) * 1.17);
    const dot = text.item * 0.39;
    legend.push(node("circle", { cx: fix(x + dot), cy: fix(y - dot * 0.9), r: fix(dot), fill: ink.hues[hue] }));
    legend.push(print(columns.labels[index], x + text.item * AFTER_DOT, y, text.item));
  });

  const { reading } = sheet;
  if (reading) {
    legend.push(legendTitle(words.legendReading, reading.x, reading.y));
    words.reading.forEach(({ term, meaning }, index) => {
      legend.push(node(
        "text",
        {
          class: "sans",
          x: fix(reading.x),
          y: fix(reading.y + 7 * k + text.line * (index + 1)),
          "font-size": fix(text.note),
          fill: ink.soft,
        },
        node("tspan", { fill: ink.ink }, term),
        ` ${meaning}`,
      ));
    });
  }

  const stars = drawing.stars.map(({ star, shapes }) => node(
    "a",
    {
      href: repositoryUrl(data.login, star.repository.name),
      class: motion && star.repository.stars >= 100 ? "star bright" : "star",
      style: motion ? `animation-delay:${passesAt(star.order, count)}s` : undefined,
    },
    node("title", {}, starTitle(data.login, star, locale)),
    ...shapes,
  ));

  return node(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      role: "img",
      "aria-labelledby": "sky-title sky-description",
    },
    node("title", { id: "sky-title" }, words.title(data.login)),
    node("desc", { id: "sky-description" }, words.description(data.login, count, data.total)),
    node("style", {}, skyStyle(layout, motion)),
    ...frame,
    ...heading,
    ...drawing.back,
    ...(motion && count ? [skyHand(layout, ink.mark)] : []),
    node("g", drawing.outline, ...stars),
    ...drawing.front,
    ...legend,
  );
}

export function escapeXml(value: string) {
  return printable(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function serializeSky({ tag, attrs = {}, children = [] }: SkyNode): string {
  const written = Object.entries(attrs)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => ` ${name}="${escapeXml(String(value))}"`)
    .join("");
  if (!children.length) return `<${tag}${written}/>`;
  const body = children.map((child) => (typeof child === "string" ? escapeXml(child) : serializeSky(child)));
  return `<${tag}${written}>${body.join("")}</${tag}>`;
}

/** Same data and options, same bytes: no clock, no randomness, no locale of the machine. */
export function renderSky(data: SkyData, options: SkyOptions = {}) {
  return `${serializeSky(skySheet(data, options))}\n`;
}

/** The drawings of a README by file name: wide and narrow, for the dark and the light theme. */
export function readmeSheets(data: SkyData, { locale = DEFAULT_LOCALE, motion = true }: SkyOptions = {}) {
  return new Map(README_SHEETS.map(({ format, theme }) => [
    skyFilename(data.login, format, theme, "svg"),
    renderSky(data, { ...SKY_FORMATS[format], theme, locale, motion }),
  ]));
}
