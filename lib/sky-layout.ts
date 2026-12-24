import { SKY_ADVANCE_WIDTHS, SKY_MONO_ADVANCE } from "./sky-metrics.ts";
import { brightestFirst, type SkyData, type SkyRepository } from "./sky-data.ts";

export const REGION_TRACKING = 0.3;

const DAY = 86_400_000;
const TURN = Math.PI * 2;

/** Colour slots of the chart, in the order a language falls back to when its own is taken. */
export const SKY_HUES = ["blue", "amber", "mint", "coral", "pink"] as const;
export type SkyHue = (typeof SKY_HUES)[number] | "plain";

/** A language keeps its hue from chart to chart unless a more used one already holds it. */
const LANGUAGE_HUES: Record<string, SkyHue> = {
  TypeScript: "blue",
  JavaScript: "amber",
  Python: "mint",
  Rust: "coral",
  C: "blue",
  "C++": "pink",
  "C#": "mint",
  Go: "blue",
  Ruby: "coral",
  Swift: "coral",
  Vue: "mint",
  Svelte: "coral",
  Java: "coral",
  Kotlin: "pink",
  PHP: "pink",
  HTML: "coral",
  CSS: "pink",
  Shell: "mint",
  Dart: "blue",
  Lua: "blue",
  Elixir: "pink",
  Haskell: "pink",
  Zig: "amber",
  Nix: "blue",
};

export type SkyBox = { x: number; y: number; width: number; height: number };
export type SkyPoint = { x: number; y: number };

export type SkyStar = SkyPoint & {
  repository: SkyRepository;
  /** Position in creation order, from 0. */
  order: number;
  angle: number;
  distance: number;
  /** Radius of the disc in chart units. */
  size: number;
  hue: SkyHue;
};

export type SkyLabel = SkyBox & {
  star: SkyStar;
  text: string;
  fontSize: number;
  anchor: "start" | "middle" | "end";
  textX: number;
  baseline: number;
};

export type SkyFigure = {
  language: string;
  hue: SkyHue;
  lines: { from: SkyStar; to: SkyStar }[];
};

export type SkyRegionName = SkyBox & { text: string; hue: SkyHue; fontSize: number; baseline: number };
export type SkyRing = { days: number; distance: number; label: SkyBox };
export type SkyYear = { year: number; from: number; to: number };
export type SkyMonth = { month: number; from: number; to: number };
export type SkyLanguage = { name: string | null; count: number; hue: SkyHue };

export type SkyLayout = {
  center: SkyPoint;
  /** Radius of the chart field; the graduated rim starts here. */
  radius: number;
  rim: number;
  /** Line weights follow the scale, lettering the type, and stars sit between the two. */
  scale: number;
  type: number;
  glyph: number;
  stars: SkyStar[];
  labels: SkyLabel[];
  figures: SkyFigure[];
  regionNames: SkyRegionName[];
  rings: SkyRing[];
  years: SkyYear[];
  months: SkyMonth[];
  /** Outer limit of the possible: created on that date and never pushed again. */
  horizon: SkyPoint[];
  languages: SkyLanguage[];
};

export type SkyLayoutOptions = {
  center: SkyPoint;
  radius: number;
  /** Enlarges the lettering alone, for a chart that will be shown reduced. */
  type?: number;
  /** Most names to print beside stars. */
  names?: number;
  ringLabel: (days: number) => string;
};

export function polar(center: SkyPoint, angle: number, distance: number): SkyPoint {
  return {
    x: center.x + Math.sin(angle) * distance,
    y: center.y - Math.cos(angle) * distance,
  };
}

export function measureText(text: string, fontSize: number, weight: 500 | 800, tracking = 0) {
  const widths = SKY_ADVANCE_WIDTHS[weight];
  let total = 0;
  for (const character of text) total += widths[character] ?? 700;
  return (total / 1000 + tracking * [...text].length) * fontSize;
}

export function measureMono(text: string, fontSize: number, tracking = 0) {
  return [...text].length * (SKY_MONO_ADVANCE / 1000 + tracking) * fontSize;
}

/** Cuts a name that would cross the chart; the whole name stays in the title of the star. */
function shorten(text: string, fontSize: number, limit: number) {
  if (measureText(text, fontSize, 500) <= limit) return text;
  let kept = text;
  while (kept.length > 1 && measureText(`${kept}…`, fontSize, 500) > limit) kept = kept.slice(0, -1);
  return `${kept}…`;
}

export function boxesOverlap(first: SkyBox, second: SkyBox, gap = 0) {
  return first.x < second.x + second.width + gap
    && second.x < first.x + first.width + gap
    && first.y < second.y + second.height + gap
    && second.y < first.y + first.height + gap;
}

function overlapArea(first: SkyBox, second: SkyBox) {
  const width = Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x);
  const height = Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y);
  return width > 0 && height > 0 ? width * height : 0;
}

function lineCrossesBox(from: SkyPoint, to: SkyPoint, box: SkyBox) {
  let start = 0;
  let end = 1;
  for (const [origin, delta, low, high] of [
    [from.x, to.x - from.x, box.x, box.x + box.width],
    [from.y, to.y - from.y, box.y, box.y + box.height],
  ]) {
    if (Math.abs(delta) < 1e-9) {
      if (origin < low || origin > high) return false;
      continue;
    }
    const first = (low - origin) / delta;
    const second = (high - origin) / delta;
    start = Math.max(start, Math.min(first, second));
    end = Math.min(end, Math.max(first, second));
    if (start > end) return false;
  }
  return true;
}

/** A label stays inside the field, whose edge is a circle. */
function insideField(box: SkyBox, center: SkyPoint, radius: number) {
  return [box.x, box.x + box.width].every((x) =>
    [box.y, box.y + box.height].every((y) => Math.hypot(x - center.x, y - center.y) < radius));
}

export function ringTextSize(type: number) {
  return Math.max(12, 13 * type);
}

const RING_DAYS = [1, 7, 30, 91, 182, 365, 730, 1826, 3652, 5479, 7305];

function days(from: string, to: string) {
  return Math.max(0, (Date.parse(to) - Date.parse(from)) / DAY);
}

export function layoutLanguages(repositories: SkyRepository[]): SkyLanguage[] {
  const counts = new Map<string | null, number>();
  for (const { language } of repositories) counts.set(language, (counts.get(language) ?? 0) + 1);

  const ranked = [...counts]
    .filter((entry): entry is [string, number] => entry[0] !== null)
    .sort((first, second) => second[1] - first[1] || (first[0] < second[0] ? -1 : 1));
  const taken = new Set<SkyHue>();
  const named = ranked.slice(0, SKY_HUES.length).map(([name, count]) => {
    const own = LANGUAGE_HUES[name];
    const hue = own && !taken.has(own) ? own : SKY_HUES.find((slot) => !taken.has(slot)) ?? "plain";
    taken.add(hue);
    return { name, count, hue };
  });
  const others = repositories.length - named.reduce((sum, { count }) => sum + count, 0);
  return others > 0 ? [...named, { name: null, count: others, hue: "plain" }] : named;
}

/** Shortest set of lines that joins the points, without the long jumps. */
function joinNeighbours(stars: SkyStar[], reach: number) {
  const lines: { from: SkyStar; to: SkyStar }[] = [];
  const waiting = new Set(stars.slice(1));
  const best = new Map(stars.slice(1).map((star) => [star, stars[0]]));
  const length = (first: SkyPoint, second: SkyPoint) =>
    Math.hypot(first.x - second.x, first.y - second.y);

  while (waiting.size) {
    let next: SkyStar | null = null;
    let shortest = Infinity;
    for (const star of waiting) {
      const distance = length(star, best.get(star) as SkyStar);
      if (distance < shortest) {
        shortest = distance;
        next = star;
      }
    }
    if (!next) break;
    waiting.delete(next);
    if (shortest <= reach) lines.push({ from: best.get(next) as SkyStar, to: next });
    for (const star of waiting) {
      if (length(star, next) < length(star, best.get(star) as SkyStar)) best.set(star, next);
    }
  }
  return lines;
}

/** The connected part of a figure with most stars: its name stands there. */
function largestGroup(lines: SkyFigure["lines"]) {
  const groups: Set<SkyStar>[] = [];
  for (const { from, to } of lines) {
    const touching = groups.filter((group) => group.has(from) || group.has(to));
    const merged = new Set([from, to, ...touching.flatMap((group) => [...group])]);
    for (const group of touching) groups.splice(groups.indexOf(group), 1);
    groups.push(merged);
  }
  return [...groups.sort((first, second) => second.size - first.size)[0]];
}

/** Radius of a disc: each factor of ten in stars makes it about 1.6 times larger. */
export function starSize(stars: number, scale: number, count: number) {
  // A sparse chart is a plate of a small region: its faintest stars are easier to see.
  const faintest = count <= 40 ? 3.5 : count <= 120 ? 2.4 : 1.6;
  return Math.max(1.1, scale * (faintest + 1.7 * (1.6 ** Math.log10(stars + 1) - 1)));
}

/** How far a star reaches from its middle: from 1,000 stars on it has rays. */
export function starReach(size: number, stars: number) {
  return stars >= 1000 ? size * 1.62 : size;
}

export function layoutSky(data: SkyData, options: SkyLayoutOptions): SkyLayout {
  const { center, radius, ringLabel } = options;
  const scale = radius / 470;
  const type = scale * (options.type ?? 1);
  const glyph = Math.sqrt(scale * type);
  const count = data.repositories.length;
  const languages = layoutLanguages(data.repositories);
  const hues = new Map(languages.map(({ name, hue }) => [name, hue]));

  const sinceCreation = (repository: SkyRepository) => days(repository.createdAt, data.readAt);
  const sincePush = (repository: SkyRepository) => days(repository.pushedAt, data.readAt);
  const oldestPush = Math.max(30, ...data.repositories.map(sincePush));
  const hole = 0.075;
  const edge = 0.965;
  const distance = (age: number) =>
    radius * (hole + (edge - hole) * Math.min(1, Math.log1p(age) / Math.log1p(oldestPush)));

  const created = [...data.repositories].sort((first, second) =>
    first.createdAt < second.createdAt ? -1
      : first.createdAt > second.createdAt ? 1
        : first.name < second.name ? -1 : 1);
  const angleOf = (order: number) => (TURN * (order + 0.5)) / Math.max(1, count);

  const stars = created.map((repository, order): SkyStar => {
    const angle = angleOf(order);
    const away = distance(sincePush(repository));
    return {
      ...polar(center, angle, away),
      repository,
      order,
      angle,
      distance: away,
      size: starSize(repository.stars, glyph, count),
      hue: hues.get(repository.language) ?? "plain",
    };
  });
  const bright = [...stars].sort((first, second) => brightestFirst(first.repository, second.repository));

  const horizon: SkyPoint[] = [];
  if (count) {
    const steps = 240;
    const ages = created.map(sinceCreation);
    for (let step = 0; step <= steps; step += 1) {
      const angle = (TURN * step) / steps;
      const slot = Math.min(count - 1, Math.max(0, (angle / TURN) * count - 0.5));
      const low = Math.floor(slot);
      const high = Math.min(count - 1, low + 1);
      const from = distance(ages[low]);
      const to = distance(ages[high]);
      horizon.push(polar(center, angle, from + (to - from) * (slot - low)));
    }
  }

  const years: SkyYear[] = [];
  const months: SkyMonth[] = [];
  created.forEach((repository, order) => {
    const from = (TURN * order) / count;
    const to = (TURN * (order + 1)) / count;
    const date = new Date(repository.createdAt);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const currentYear = years.at(-1);
    const sameYear = currentYear?.year === year;
    if (sameYear) currentYear.to = to;
    else years.push({ year, from, to });
    const currentMonth = months.at(-1);
    if (sameYear && currentMonth?.month === month) currentMonth.to = to;
    else months.push({ month, from, to });
  });

  // Lines join the brighter repositories; the rest stay as field stars.
  const figureStars = bright.slice(0, count <= 40 ? count : Math.min(110, Math.ceil(count * 0.55)));
  const reach = radius * (count <= 12 ? 1.7 : count <= 40 ? 0.62 : count <= 120 ? 0.36 : 0.25);
  const figures: SkyFigure[] = [];
  for (const { name, hue } of languages) {
    if (name === null) continue;
    const members = figureStars.filter((star) => star.repository.language === name);
    if (members.length < 2) continue;
    const lines = joinNeighbours(members, reach);
    if (lines.length) figures.push({ language: name, hue, lines });
  }

  const starBox = (star: SkyStar): SkyBox => ({
    x: star.x - star.size,
    y: star.y - star.size,
    width: star.size * 2,
    height: star.size * 2,
  });
  const starBoxes = stars.map((star) => ({ star, box: starBox(star) }));

  // Ring labels stand beside the seam between the newest and the oldest
  // repository, on the side where they cover less.
  const smallText = ringTextSize(type);
  const reserved: SkyBox[] = [];
  const kept: { days: number; distance: number; width: number }[] = [];
  let lastRing = radius * hole;
  for (const ringDays of RING_DAYS) {
    if (ringDays >= oldestPush) break;
    const away = distance(ringDays);
    if (away - lastRing < smallText * 2.2 || radius - away < smallText * 0.9) continue;
    kept.push({ days: ringDays, distance: away, width: measureMono(ringLabel(ringDays), smallText) });
    lastRing = away;
  }
  const ringLabels = (side: -1 | 1) => kept.map(({ distance: away, width }): SkyBox => ({
    x: side < 0 ? center.x - width - 6 * scale : center.x + 6 * scale,
    y: center.y - away - smallText * 0.62,
    width,
    height: smallText * 1.24,
  }));
  const covered = (boxes: SkyBox[]) => boxes.reduce((sum, box) =>
    sum + starBoxes.reduce((area, other) => area + (boxesOverlap(box, other.box) ? 1 + other.star.size : 0), 0), 0);
  const ringSide: -1 | 1 = covered(ringLabels(1)) < covered(ringLabels(-1)) ? 1 : -1;
  const ringBoxes = ringLabels(ringSide);
  reserved.push(...ringBoxes);
  const rings = kept.map((ring, index): SkyRing => ({
    days: ring.days,
    distance: ring.distance,
    label: ringBoxes[index],
  }));
  const nowMark = 26 * glyph;
  reserved.push({ x: center.x - nowMark / 2, y: center.y - nowMark / 2, width: nowMark, height: nowMark });

  const allLines = figures.flatMap(({ lines }) => lines);

  const labels: SkyLabel[] = [];
  const wanted = Math.min(options.names ?? 12, count);
  for (const star of bright) {
    if (labels.length >= wanted) break;
    const rank = labels.length;
    const fontSize = Math.max(12, (rank < 3 ? 19 : 15.5) * type);
    const text = shorten(star.repository.name, fontSize, radius * 0.8);
    const width = measureText(text, fontSize, 500);
    const height = fontSize * 1.08;
    const gap = starReach(star.size, star.repository.stars) + 5 * glyph;
    const slant = star.size * 0.74 + 4 * glyph;
    const middle = star.y - height / 2;
    const candidates: { x: number; y: number; anchor: SkyLabel["anchor"]; cost: number }[] = [
      { x: star.x + gap, y: middle, anchor: "start", cost: 0 },
      { x: star.x - gap - width, y: middle, anchor: "end", cost: 1 },
      { x: star.x + slant, y: star.y - slant - height * 0.72, anchor: "start", cost: 1 },
      { x: star.x + slant, y: star.y + slant - height * 0.28, anchor: "start", cost: 1.5 },
      { x: star.x - slant - width, y: star.y - slant - height * 0.72, anchor: "end", cost: 2 },
      { x: star.x - slant - width, y: star.y + slant - height * 0.28, anchor: "end", cost: 2 },
      { x: star.x - width / 2, y: star.y - gap - height, anchor: "middle", cost: 2.5 },
      { x: star.x - width / 2, y: star.y + gap, anchor: "middle", cost: 2.5 },
    ];

    let chosen: (typeof candidates)[number] | null = null;
    let lowest = Infinity;
    for (const candidate of candidates) {
      const box = { x: candidate.x, y: candidate.y, width, height };
      if (!insideField(box, center, radius - 3 * scale)) continue;
      if (reserved.some((other) => boxesOverlap(box, other, 2 * scale))) continue;
      if (labels.some((other) => boxesOverlap(box, other, 5 * scale))) continue;
      let cost = candidate.cost;
      for (const other of starBoxes) {
        if (other.star === star) continue;
        const large = other.star.size > 4.5 * glyph;
        const area = overlapArea(box, other.box);
        if (area) cost += 3 + area / (4 * glyph * glyph) + (large ? 40 : 0);
        // Beside another bright star, a name would seem to belong to it.
        else if (large && boxesOverlap(box, other.box, 7 * glyph)) cost += 12;
      }
      for (const line of allLines) {
        if (lineCrossesBox(line.from, line.to, box)) cost += 5;
      }
      if (cost < lowest) {
        lowest = cost;
        chosen = candidate;
      }
    }
    // A name that would sit on other stars is left out: the chart stays readable.
    if (!chosen || lowest > 60) continue;
    labels.push({
      star,
      text,
      fontSize,
      x: chosen.x,
      y: chosen.y,
      width,
      height,
      anchor: chosen.anchor,
      textX: chosen.anchor === "start" ? chosen.x : chosen.anchor === "end" ? chosen.x + width : star.x,
      baseline: chosen.y + height * 0.79,
    });
  }

  const regionNames: SkyRegionName[] = [];
  // On a small chart the names of repositories need the room; the legend has the languages.
  for (const figure of radius < 200 ? [] : figures) {
    // A lone letter beside the stars reads as a label of one of them.
    if (figure.language.length < 2) continue;
    const text = figure.language.toUpperCase();
    const fontSize = Math.max(12, 15 * type);
    const width = measureText(text, fontSize, 500, REGION_TRACKING);
    const height = fontSize;
    const nodes = largestGroup(figure.lines);
    const middle = {
      x: nodes.reduce((sum, { x }) => sum + x, 0) / nodes.length,
      y: nodes.reduce((sum, { y }) => sum + y, 0) / nodes.length,
    };
    let chosen: SkyBox | null = null;
    let lowest = Infinity;
    for (let turn = 0; turn < 420; turn += 1) {
      const spread = 9 * scale * Math.sqrt(turn);
      const angle = turn * 2.399963;
      const box = {
        x: middle.x + Math.cos(angle) * spread - width / 2,
        y: middle.y + Math.sin(angle) * spread * 0.8 - height / 2,
        width,
        height,
      };
      if (!insideField(box, center, radius - 6 * scale)) continue;
      if ([...reserved, ...labels, ...regionNames].some((other) => boxesOverlap(box, other, 8 * scale))) continue;
      let cost = spread / (9 * scale);
      for (const other of starBoxes) if (boxesOverlap(box, other.box, 1.5 * scale)) cost += 5 + other.star.size / scale;
      for (const line of allLines) if (lineCrossesBox(line.from, line.to, box)) cost += 16;
      if (cost < lowest) {
        lowest = cost;
        chosen = box;
      }
    }
    if (chosen) {
      regionNames.push({ ...chosen, text, hue: figure.hue, fontSize, baseline: chosen.y + height * 0.86 });
    }
  }

  return {
    center,
    radius,
    rim: radius + Math.max(22, 40 * Math.sqrt(scale * type)),
    scale,
    type,
    glyph,
    stars,
    labels,
    figures,
    regionNames,
    rings,
    years,
    months,
    horizon,
    languages,
  };
}

