import {
  REGION_TRACKING,
  measureMono,
  polar,
  ringTextSize,
  starReach,
  type SkyHue,
  type SkyLayout,
  type SkyPoint,
  type SkyStar,
  type SkyYear,
} from "./sky-layout.ts";
import { skyCount, skyDate, skyWords, type SkyLocale } from "./sky-text.ts";

export type SkyTheme = "night" | "paper";

type SkyInk = {
  sheet: string;
  field: string;
  fieldEdge: string;
  ink: string;
  soft: string;
  mark: string;
  hues: Record<SkyHue, string>;
};

/** Hues checked in pairs for normal and color-deficient vision against the field color. */
export const SKY_INKS: Record<SkyTheme, SkyInk> = {
  night: {
    sheet: "#07131f",
    field: "#10263b",
    fieldEdge: "#0b1b2c",
    ink: "#f4eedd",
    soft: "#a9b3b8",
    mark: "#ff5c35",
    hues: {
      blue: "#5d93e8",
      amber: "#fbcb4d",
      mint: "#3dcf9c",
      coral: "#f2663b",
      pink: "#fca9f2",
      plain: "#f4eedd",
    },
  },
  paper: {
    sheet: "#efe7d3",
    field: "#fbf6e9",
    fieldEdge: "#f5eedd",
    ink: "#16222c",
    soft: "#565f63",
    mark: "#c2350f",
    hues: {
      blue: "#1c59b4",
      amber: "#ac7c32",
      mint: "#006f49",
      coral: "#bf1800",
      pink: "#7b1e7c",
      plain: "#16222c",
    },
  },
};

/** One drawn element. A string serializer and the React component read the same tree. */
export type SkyNode = {
  tag: string;
  attrs?: Record<string, string | number | undefined>;
  children?: (SkyNode | string)[];
};

export const node = (
  tag: string,
  attrs?: SkyNode["attrs"],
  ...children: (SkyNode | string)[]
): SkyNode => ({ tag, attrs, children });

export const fix = (value: number) => Math.round(value * 10) / 10;
const at = ({ x, y }: SkyPoint) => `${fix(x)} ${fix(y)}`;

function arc(center: SkyPoint, radius: number, from: number, to: number) {
  const start = polar(center, from, radius);
  const large = Math.abs(to - from) > Math.PI ? 1 : 0;
  return `M${at(start)}A${fix(radius)} ${fix(radius)} 0 ${large} ${to > from ? 1 : 0} ${at(polar(center, to, radius))}`;
}

/** Points of light with concave sides, the mark of the project. */
function starPath(center: SkyPoint, rays: number[], waist: number) {
  const step = (Math.PI * 2) / rays.length;
  let path = `M${at(polar(center, 0, rays[0]))}`;
  rays.forEach((_, index) => {
    const angle = index * step;
    path += `Q${at(polar(center, angle + step / 2, waist))} ${at(polar(center, angle + step, rays[(index + 1) % rays.length]))}`;
  });
  return `${path}Z`;
}

/** Outline that keeps neighbours apart. Stars inherit it from their group, to keep files small. */
export function starOutline(sheet: string, scale: number) {
  return { stroke: sheet, "stroke-width": fix(Math.max(1, 1.5 * scale) * 0.8) };
}

/** Discs by size, as printed atlases do; four rays from 1,000 stars and eight from 10,000. */
export function starGlyph(
  center: SkyPoint,
  size: number,
  stars: number,
  color: string,
  archived: boolean,
  sheet: string,
  scale: number,
): SkyNode[] {
  const line = Math.max(1, 1.5 * scale);
  const paint = archived
    ? { fill: sheet, stroke: color, "stroke-width": fix(line) }
    : { fill: color };
  if (stars < 1000) {
    const radius = archived ? Math.max(size - line / 2, 1.2) : size;
    return [node("circle", { cx: fix(center.x), cy: fix(center.y), r: fix(radius), ...paint })];
  }
  const reach = starReach(size, stars);
  const rays = stars >= 10_000
    ? Array.from({ length: 8 }, (_, index) => reach * (index % 2 ? 0.6 : 1))
    : Array.from({ length: 4 }, () => reach);
  return [node("path", { d: starPath(center, rays, size * (stars >= 10_000 ? 0.16 : 0.24)), ...paint })];
}

export type SkyDrawing = {
  back: SkyNode[];
  stars: { star: SkyStar; shapes: SkyNode[] }[];
  outline: ReturnType<typeof starOutline>;
  /** The words over the stars: ages, languages and names. */
  front: SkyNode[];
};

/** The chart itself: field, rim, figures and names, without the sheet around it. */
export function drawSky(layout: SkyLayout, theme: SkyTheme, locale: SkyLocale): SkyDrawing {
  const ink = SKY_INKS[theme];
  const words = skyWords(locale);
  const { center, radius, rim, scale, type, glyph, disc } = layout;
  const circle = (distance: number, attrs: SkyNode["attrs"]) =>
    node("circle", { cx: fix(center.x), cy: fix(center.y), r: fix(distance), fill: "none", ...attrs });
  const hair = Math.max(0.6, 0.8 * scale);
  const back: SkyNode[] = [];

  // The field, then the part of it where a repository can be.
  back.push(circle(radius, { fill: ink.fieldEdge }));
  if (layout.horizon.length) {
    const shape = `M${layout.horizon.map(at).join("L")}L${at(center)}Z`;
    back.push(node("path", { d: shape, fill: ink.field }));
    back.push(node("path", {
      d: `M${layout.horizon.map(at).join("L")}`,
      fill: "none",
      stroke: ink.ink,
      "stroke-opacity": 0.5,
      "stroke-width": fix(hair * 1.2),
      "stroke-dasharray": `${fix(5 * scale)} ${fix(4 * scale)}`,
    }));
  }

  const { opening } = layout;
  const turn = Math.PI * 2;
  for (const ring of layout.rings) {
    back.push(node("path", {
      d: arc(center, ring.distance, ring.opening, turn - ring.opening),
      fill: "none",
      stroke: ink.ink,
      "stroke-opacity": 0.26,
      "stroke-width": fix(hair),
      "stroke-dasharray": `${fix(1.2 * scale)} ${fix(4.2 * scale)}`,
      "stroke-linecap": "round",
    }));
  }

  // Graduated rim: one tick per repository, a full line where the year changes.
  const band = rim - radius;
  let ticks = "";
  let tens = "";
  const count = layout.stars.length;
  for (let order = 0; order < count; order += 1) {
    const angle = opening + ((turn - opening * 2) * (order + 0.5)) / count;
    const long = (order + 1) % 10 === 0;
    const mark = `M${at(polar(center, angle, radius))}L${at(polar(center, angle, radius + band * (long ? 0.3 : 0.17)))}`;
    if (long) tens += mark;
    else ticks += mark;
  }
  if (ticks) back.push(node("path", { d: ticks, stroke: ink.ink, "stroke-opacity": 0.6, "stroke-width": fix(hair) }));
  if (tens) back.push(node("path", { d: tens, stroke: ink.ink, "stroke-width": fix(hair * 1.4) }));

  let spokes = "";
  let gates = "";
  const last = layout.years.at(-1);
  for (const angle of [...layout.years.map(({ from }) => from), ...(last ? [last.to] : [])]) {
    gates += `M${at(polar(center, angle, radius))}L${at(polar(center, angle, rim))}`;
    spokes += `M${at(polar(center, angle, layout.hole))}L${at(polar(center, angle, radius))}`;
  }
  if (spokes) back.push(node("path", { d: spokes, stroke: ink.ink, "stroke-opacity": 0.13, "stroke-width": fix(hair) }));
  if (gates) back.push(node("path", { d: gates, stroke: ink.ink, "stroke-width": fix(hair * 1.4) }));
  back.push(circle(radius, { stroke: ink.ink, "stroke-width": fix(hair * 1.9) }));
  back.push(circle(rim, { stroke: ink.ink, "stroke-width": fix(hair) }));
  back.push(circle(rim + 4 * scale, { stroke: ink.ink, "stroke-width": fix(hair * 2.8) }));
  if (last) {
    // The turn starts here and runs clockwise.
    const lane = radius + band * 0.5;
    const half = (band * 0.17) / lane;
    back.push(node("path", {
      d: `M${at(polar(center, -half, lane + band * 0.15))}L${at(polar(center, half, lane))}L${at(polar(center, -half, lane - band * 0.15))}Z`,
      fill: ink.soft,
    }));
  }

  // Dates follow the rim; the lower half reads from the inside so none is upside down.
  const rimText = Math.max(12, 14 * type);
  const taken: [number, number][] = [];
  const rimLabel = (label: string, from: number, to: number, fontSize: number, fill: string) => {
    const middle = (from + to) / 2;
    const lower = middle > Math.PI / 2 && middle < Math.PI * 1.5;
    const distance = radius + band * 0.65 + (lower ? fontSize * 0.36 : -fontSize * 0.36);
    const width = measureMono(label, fontSize, 0.08);
    if ((to - from) * distance < width + 6 * scale) return false;
    const half = (width / 2 + 4 * scale) / distance;
    if (taken.some(([start, end]) => middle - half < end && middle + half > start)) return false;
    const id = `sky-date-${taken.length}`;
    taken.push([middle - half, middle + half]);
    back.push(node("path", {
      id,
      d: lower ? arc(center, distance, middle + half, middle - half) : arc(center, distance, middle - half, middle + half),
      fill: "none",
    }));
    back.push(node(
      "text",
      { class: "mono", "font-size": fix(fontSize), "letter-spacing": "0.08em", fill, "text-anchor": "middle" },
      node("textPath", { href: `#${id}`, startOffset: "50%" }, label),
    ));
    return true;
  };
  const monthsOf = (year: SkyYear) =>
    layout.months.filter(({ from, to }) => from >= year.from && to <= year.to);
  for (const year of layout.years) {
    const label = String(year.year);
    const [first] = monthsOf(year);
    // Among its months a year is written where it begins, as on a ruler.
    if (first && rimLabel(label, first.from, first.to, rimText, ink.ink)) continue;
    // With an apostrophe, or the number would read as a count.
    if (!rimLabel(label, year.from, year.to, rimText, ink.ink)) {
      rimLabel(`’${label.slice(2)}`, year.from, year.to, rimText, ink.ink);
    }
  }
  let monthMarks = "";
  for (const { month, from, to } of layout.months) {
    monthMarks += `M${at(polar(center, from, radius))}L${at(polar(center, from, radius + band * 0.42))}`;
    rimLabel(words.months[month], from, to, Math.max(12, rimText * 0.9), ink.soft);
  }
  if (monthMarks) back.push(node("path", { d: monthMarks, stroke: ink.ink, "stroke-width": fix(hair * 1.2) }));

  for (const { hue, lines } of layout.figures) {
    let path = "";
    for (const { from, to } of lines) {
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const start = from.size + 4 * glyph;
      const end = to.size + 4 * glyph;
      if (length <= start + end + 2 * scale) continue;
      const along = (distance: number) => ({
        x: from.x + ((to.x - from.x) * distance) / length,
        y: from.y + ((to.y - from.y) * distance) / length,
      });
      path += `M${at(along(start))}L${at(along(length - end))}`;
    }
    if (path) {
      back.push(node("path", {
        class: "figure",
        d: path,
        fill: "none",
        stroke: ink.hues[hue],
        "stroke-opacity": 0.72,
        "stroke-width": fix(Math.max(0.8, 1.1 * scale)),
      }));
    }
  }

  // Now, at the centre.
  const mark = 13 * glyph;
  back.push(node("path", {
    d: `M${fix(center.x - mark * 1.7)} ${fix(center.y)}h${fix(mark * 3.4)}M${fix(center.x)} ${fix(center.y - mark * 1.7)}v${fix(mark * 3.4)}`,
    stroke: ink.mark,
    "stroke-width": fix(hair * 1.2),
  }));
  back.push(circle(mark, { stroke: ink.mark, "stroke-width": fix(hair * 1.4) }));
  back.push(circle(mark * 0.34, { fill: ink.mark }));

  // Small discs lie on large ones; stars with rays lie on both, the brightest last.
  const rayed = (star: SkyStar) => star.repository.stars >= 1000;
  const drawn = [...layout.stars].sort((first, second) =>
    Number(rayed(first)) - Number(rayed(second))
    || (second.size - first.size) * (rayed(first) ? -1 : 1)
    || first.order - second.order);
  const stars = drawn.map((star) => ({
    star,
    shapes: starGlyph(
      star,
      star.size,
      star.repository.stars,
      ink.hues[star.hue],
      star.repository.archived,
      ink.field,
      disc,
    ),
  }));

  return { back, stars, outline: starOutline(ink.field, disc), front: drawLettering(layout, theme, locale) };
}

/** The words over the stars. The page draws them again, without the ones that a selected name covers. */
export function drawLettering(layout: SkyLayout, theme: SkyTheme, locale: SkyLocale): SkyNode[] {
  const ink = SKY_INKS[theme];
  const words = skyWords(locale);
  const { center, scale, type } = layout;
  const hair = Math.max(0.6, 0.8 * scale);
  const smallText = ringTextSize(type);
  const front: SkyNode[] = [];
  const halo = {
    stroke: ink.field,
    "stroke-width": fix(3.4 * Math.max(type, 0.8)),
    "stroke-linejoin": "round",
    "paint-order": "stroke",
  };
  for (const ring of layout.rings) {
    front.push(node(
      "text",
      {
        class: "mono",
        x: fix(center.x),
        y: fix(ring.label.y + ring.label.height * 0.8),
        "font-size": fix(smallText),
        "text-anchor": "middle",
        fill: ink.soft,
      },
      words.age(ring.days),
    ));
  }
  for (const name of layout.regionNames) {
    front.push(node(
      "text",
      {
        class: "sans region",
        x: fix(name.x),
        y: fix(name.baseline),
        "font-size": fix(name.fontSize),
        "letter-spacing": `${REGION_TRACKING}em`,
        fill: ink.hues[name.hue],
        ...halo,
      },
      name.text,
    ));
  }
  const leaders = layout.labels.map(({ leader }) => (leader ? `M${at(leader.from)}L${at(leader.to)}` : "")).join("");
  if (leaders) front.push(node("path", { class: "name", d: leaders, stroke: ink.ink, "stroke-opacity": 0.75, "stroke-width": fix(hair) }));
  for (const label of layout.labels) {
    front.push(node(
      "text",
      {
        class: "sans name",
        x: fix(label.textX),
        y: fix(label.baseline),
        "font-size": fix(label.fontSize),
        "text-anchor": label.anchor === "start" ? undefined : label.anchor,
        fill: ink.ink,
        ...halo,
      },
      label.text,
    ));
  }
  return front;
}

/** Milliseconds a star waits: the oldest repository leaves first. */
export function starDelay(star: SkyStar, count: number) {
  return Math.round((star.order / Math.max(1, count)) * 700);
}

/** Characters XML 1.0 forbids even when escaped, and halves of a pair that stand alone. */
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export function printable(value: string) {
  return value.replace(FORBIDDEN, "");
}

export function repositoryUrl(login: string, name: string) {
  return `https://github.com/${encodeURIComponent(printable(login))}/${encodeURIComponent(printable(name))}`;
}

export function starTitle(login: string, star: SkyStar, locale: SkyLocale) {
  const words = skyWords(locale);
  const { repository } = star;
  return [
    `${login}/${repository.name}`,
    words.stars(skyCount(repository.stars, locale), repository.stars === 1),
    repository.language ?? words.noLanguage,
    `${words.pushed} ${skyDate(repository.pushedAt, locale)}`,
    ...(repository.archived ? [words.archived] : []),
  ].join(" · ");
}
