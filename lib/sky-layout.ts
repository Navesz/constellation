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
  /** Hairline to the star, when the name had to move away to leave its neighbours in sight. */
  leader: { from: SkyPoint; to: SkyPoint } | null;
};

export type SkyFigure = {
  language: string;
  hue: SkyHue;
  lines: { from: SkyStar; to: SkyStar }[];
};

export type SkyRegionName = SkyBox & { text: string; hue: SkyHue; fontSize: number; baseline: number };
/** The ring is open for its label, by the same angle on both sides of the top. */
export type SkyRing = { days: number; distance: number; opening: number; label: SkyBox };
export type SkyYear = { year: number; from: number; to: number };
export type SkyMonth = { month: number; from: number; to: number };
export type SkyLanguage = { name: string | null; count: number; hue: SkyHue };

export type SkyLayout = {
  center: SkyPoint;
  /** Radius of the chart field; the graduated rim starts here. */
  radius: number;
  rim: number;
  /** Where the centre ends and the ages begin. */
  hole: number;
  /** Line weights follow the scale, lettering the type, and marks sit between the two. */
  scale: number;
  type: number;
  glyph: number;
  /** Scale of the stars: the one of the marks, or less where the stars would hide each other. */
  disc: number;
  stars: SkyStar[];
  labels: SkyLabel[];
  figures: SkyFigure[];
  regionNames: SkyRegionName[];
  rings: SkyRing[];
  /** Half of the angle kept free at the top, where the oldest and the newest repository meet. */
  opening: number;
  years: SkyYear[];
  /** Months of a year that takes a third of the turn or more. */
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
  /** Sizes of those names before `type` enlarges them: the brightest three, and the others. */
  nameSizes?: readonly [large: number, small: number];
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
export function shorten(text: string, fontSize: number, limit: number) {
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

function linesCross(first: { from: SkyPoint; to: SkyPoint }, second: { from: SkyPoint; to: SkyPoint }) {
  const side = ({ from, to }: typeof first, point: SkyPoint) =>
    Math.sign((to.x - from.x) * (point.y - from.y) - (to.y - from.y) * (point.x - from.x));
  return side(first, second.from) !== side(first, second.to) && side(second, first.from) !== side(second, first.to);
}

/** How much room there is between a box and the drawing of a star; negative when they touch. */
export function clearOfStar(box: SkyBox, star: SkyStar) {
  const across = Math.max(box.x - star.x, 0, star.x - box.x - box.width);
  const down = Math.max(box.y - star.y, 0, star.y - box.y - box.height);
  const reach = starReach(star.size, star.repository.stars);
  // The sides of a star with rays are hollow, so a diamond holds it better than a circle.
  return reach > star.size ? (across + down - reach) * Math.SQRT1_2 : Math.hypot(across, down) - reach;
}

function lineToPoint(from: SkyPoint, to: SkyPoint, point: SkyPoint) {
  const [x, y] = [to.x - from.x, to.y - from.y];
  const along = ((point.x - from.x) * x + (point.y - from.y) * y) / (x * x + y * y || 1);
  const nearest = Math.min(1, Math.max(0, along));
  return Math.hypot(from.x + x * nearest - point.x, from.y + y * nearest - point.y);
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

/** Room of a name and of what ties it to its star: a hairline passing there would cut them apart. */
function claim({ x, y, width, height, leader }: SkyBox & Pick<SkyLabel, "leader">, star: SkyPoint): SkyBox {
  if (leader) return { x, y, width, height };
  const [left, top] = [Math.min(x, star.x), Math.min(y, star.y)];
  return {
    x: left,
    y: top,
    width: Math.max(x + width, star.x) - left,
    height: Math.max(y + height, star.y) - top,
  };
}

type Spot = SkyBox & Pick<SkyLabel, "anchor" | "leader"> & { cost: number };

/** How far out a name may stand; the long hairlines are for a chart with almost no free place. */
const HAIRLINES = { usual: [16, 30, 46, 64, 84], long: [16, 30, 46, 64, 84, 110, 140, 175, 215] };

/** Places for a name: beside its star first, then further out on a hairline. */
function spotsAround(star: SkyStar, width: number, height: number, glyph: number, hairlines: readonly number[]): Spot[] {
  const reach = starReach(star.size, star.repository.stars);
  const gap = reach + 5 * glyph;
  const slant = star.size * 0.74 + 4 * glyph;
  const middle = star.y - height / 2;
  const [above, below] = [star.y - slant - height * 0.72, star.y + slant - height * 0.28];
  const beside: [number, number, Spot["anchor"], number][] = [
    [star.x + gap, middle, "start", 0],
    [star.x - gap - width, middle, "end", 1],
    [star.x + slant, above, "start", 1],
    [star.x + slant, below, "start", 1.5],
    [star.x - slant - width, above, "end", 2],
    [star.x - slant - width, below, "end", 2],
    [star.x - width / 2, star.y - gap - height, "middle", 2.5],
    [star.x - width / 2, star.y + gap, "middle", 2.5],
  ];
  const spots = beside.map(([x, y, anchor, cost]): Spot => ({ x, y, width, height, anchor, cost, leader: null }));

  for (const length of hairlines) {
    for (let step = 0; step < 16; step += 1) {
      const angle = (TURN * step) / 16;
      const side = Math.sin(angle);
      const from = polar(star, angle, reach + 3 * glyph);
      const to = polar(star, angle, reach + length * glyph);
      const anchor = side > 0.3 ? "start" : side < -0.3 ? "end" : "middle";
      spots.push({
        x: anchor === "start" ? to.x + 4 * glyph : anchor === "end" ? to.x - 4 * glyph - width : to.x - width / 2,
        y: anchor !== "middle" ? to.y - height / 2 : to.y < star.y ? to.y - 2 * glyph - height : to.y + 2 * glyph,
        width,
        height,
        anchor,
        cost: 9 + length / 5,
        leader: { from, to },
      });
    }
  }
  return spots;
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

const MAGNITUDES = [0, 10, 100, 1000, 10_000, 100_000];

/** Steps of the legend, up to the first one above the brightest star of the chart. */
export function magnitudeScale(repositories: SkyRepository[]) {
  const brightest = Math.max(0, ...repositories.map(({ stars }) => stars));
  return MAGNITUDES.filter((value, index) => value === 0 || MAGNITUDES[index - 1] < brightest);
}

/** How far a star reaches from its middle: from 1,000 stars on it has rays. */
export function starReach(size: number, stars: number) {
  return stars >= 1000 ? size * 1.62 : size;
}

/** The most of the field that the stars cover together. Past it they stop being points of light. */
const CROWDED = 0.07;

/** One size for all, so that a brighter star is still the larger one and the legend still holds. */
function discScale(repositories: SkyRepository[], glyph: number, radius: number) {
  const covered = repositories.reduce((sum, { stars }) => {
    const reach = starReach(starSize(stars, glyph, repositories.length), stars);
    // The sides of a star with rays are hollow: it covers less than half of its circle.
    return sum + reach * reach * (stars >= 1000 ? 0.4 : 1);
  }, 0) / (radius * radius);
  return glyph * Math.min(1, Math.sqrt(CROWDED / Math.max(covered, 1e-9)));
}

/** So many repositories pushed in the last days find no room in the middle of a common chart. */
const BUSY = { pushes: 60, days: 7 };

export function layoutSky(data: SkyData, options: SkyLayoutOptions): SkyLayout {
  const { center, radius, ringLabel, nameSizes = [19, 15.5] } = options;
  const scale = radius / 470;
  const type = scale * (options.type ?? 1);
  const glyph = Math.sqrt(scale * type);
  const count = data.repositories.length;
  const disc = discScale(data.repositories, glyph, radius);
  const languages = layoutLanguages(data.repositories);
  const hues = new Map(languages.map(({ name, hue }) => [name, hue]));

  const sinceCreation = (repository: SkyRepository) => days(repository.createdAt, data.readAt);
  const sincePush = (repository: SkyRepository) => days(repository.pushedAt, data.readAt);
  const oldestPush = Math.max(30, ...data.repositories.map(sincePush));
  // The scale of ages is logarithmic and counts from a day. On a busy account it counts from an
  // hour, around a wider centre, which spreads the last days out; the printed ages move along.
  const busy = data.repositories.filter((repository) => sincePush(repository) < BUSY.days).length >= BUSY.pushes;
  const perDay = busy ? 24 : 1;
  const hole = busy ? 0.17 : 0.075;
  const edge = 0.965;
  const distance = (age: number) =>
    radius * (hole + (edge - hole) * Math.min(1, Math.log1p(age * perDay) / Math.log1p(oldestPush * perDay)));

  // The scale of ages is printed at the top. The turn stays open there, so that
  // its labels cover no star and the first and the last repository do not meet.
  const smallText = ringTextSize(type);
  const ages = RING_DAYS.filter((age) => age < oldestPush)
    .map((age) => ({ days: age, distance: distance(age), width: measureMono(ringLabel(age), smallText) }));
  const widest = Math.max(0, ...ages.map(({ width }) => width)) / 2 + 7 * scale;
  const opening = count ? Math.min(0.24, Math.asin(widest / (radius * 0.62))) : 0;
  const turn = TURN - opening * 2;

  const created = [...data.repositories].sort((first, second) =>
    first.createdAt < second.createdAt ? -1
      : first.createdAt > second.createdAt ? 1
        : first.name < second.name ? -1 : 1);
  const angleOf = (order: number) => opening + (turn * (order + 0.5)) / Math.max(1, count);

  const stars = created.map((repository, order): SkyStar => {
    const angle = angleOf(order);
    const away = distance(sincePush(repository));
    return {
      ...polar(center, angle, away),
      repository,
      order,
      angle,
      distance: away,
      size: starSize(repository.stars, disc, count),
      hue: hues.get(repository.language) ?? "plain",
    };
  });
  const bright = [...stars].sort((first, second) => brightestFirst(first.repository, second.repository));

  const horizon: SkyPoint[] = [];
  if (count) {
    const steps = 240;
    const ages = created.map(sinceCreation);
    for (let step = 0; step <= steps; step += 1) {
      const angle = opening + (turn * step) / steps;
      const slot = Math.min(count - 1, Math.max(0, (step / steps) * count - 0.5));
      const low = Math.floor(slot);
      const high = Math.min(count - 1, low + 1);
      const from = distance(ages[low]);
      const to = distance(ages[high]);
      horizon.push(polar(center, angle, from + (to - from) * (slot - low)));
    }
  }

  const years: SkyYear[] = [];
  const everyMonth: SkyMonth[] = [];
  created.forEach((repository, order) => {
    const from = opening + (turn * order) / count;
    const to = opening + (turn * (order + 1)) / count;
    const date = new Date(repository.createdAt);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const currentYear = years.at(-1);
    const sameYear = currentYear?.year === year;
    if (sameYear) currentYear.to = to;
    else years.push({ year, from, to });
    const currentMonth = everyMonth.at(-1);
    if (sameYear && currentMonth?.month === month) currentMonth.to = to;
    else everyMonth.push({ month, from, to });
  });
  const months = everyMonth.filter((month) =>
    years.some((year) => year.to - year.from >= TURN / 3 && month.from >= year.from && month.to <= year.to));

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

  const inOpening = (box: SkyBox) => {
    const half = Math.tan(opening) * Math.max(0, center.y - box.y) + 2 * scale;
    return box.y < center.y && box.x < center.x + half && box.x + box.width > center.x - half;
  };
  const touchesStar = (box: SkyBox, gap: number) => stars.some((star) => clearOfStar(box, star) < gap);

  const nowMark = busy ? radius * hole * 1.4 : 26 * glyph;
  const reserved: SkyBox[] = [
    { x: center.x - nowMark / 2, y: center.y - nowMark / 2, width: nowMark, height: nowMark },
  ];
  const rings: SkyRing[] = [];
  let lastRing = radius * hole;
  for (const { days: age, distance: away, width } of ages) {
    if (away - lastRing < smallText * 2.2 || radius - away < smallText * 0.9) continue;
    const label = {
      x: center.x - width / 2,
      y: center.y - away - smallText * 0.55,
      width,
      height: smallText * 1.1,
    };
    // Near the centre the opening is narrow. Where a star is in the way, the next age is tried.
    if (touchesStar(label, scale)) continue;
    const half = Math.asin(Math.min(1, (width / 2 + 5 * scale) / away));
    rings.push({ days: age, distance: away, opening: Math.max(opening, half), label });
    reserved.push(label);
    lastRing = away;
  }

  const allLines = figures.flatMap(({ lines }) => lines);

  const labels: SkyLabel[] = [];
  const wanted = Math.min(options.names ?? 12, count);
  // Only the brighter stars may be named: a faint one with room around it is not a landmark.
  const few = Math.min(4, wanted);
  // A crowded chart keeps a few names: where the usual lettering finds no place, smaller letters
  // further away may, also for stars that come a little later in the list.
  for (const { star, tight } of [
    ...bright.slice(0, wanted * 3).map((star) => ({ star, tight: false })),
    ...bright.slice(0, wanted * 6).map((star) => ({ star, tight: true })),
  ]) {
    if (labels.length >= (tight ? few : wanted)) continue;
    if (tight && labels.some((label) => label.star === star)) continue;
    // Under a brighter star there is nothing to point at.
    if (stars.some((other) => other.repository.stars > star.repository.stars
      && Math.hypot(other.x - star.x, other.y - star.y) < other.size)) continue;
    // Large lettering is for bright stars, not for the first names of a faint sky.
    const large = labels.length < 3 && star.repository.stars >= 10;
    const fontSize = tight ? Math.max(12, 0.8 * nameSizes[1] * type) : Math.max(12, nameSizes[large ? 0 : 1] * type);
    const text = shorten(star.repository.name, fontSize, radius * 0.8);
    const width = measureText(text, fontSize, 500);
    const height = fontSize * 1.08;

    let chosen: Spot | null = null;
    let lowest = Infinity;
    for (const spot of spotsAround(star, width, height, glyph, tight ? HAIRLINES.long : HAIRLINES.usual)) {
      const { leader } = spot;
      if (spot.cost >= lowest || !insideField(spot, center, radius - 3 * scale)) continue;
      if (inOpening(spot) || reserved.some((other) => boxesOverlap(spot, other, 2 * scale))) continue;
      if (leader && reserved.some((other) => lineCrossesBox(leader.from, leader.to, other))) continue;
      if (labels.some((other) => boxesOverlap(spot, other, 5 * scale)
        || (other.leader && lineCrossesBox(other.leader.from, other.leader.to, claim(spot, star)))
        || (leader && lineCrossesBox(leader.from, leader.to, claim(other, other.star)))
        || (leader && other.leader
          && linesCross({ from: star, to: leader.to }, { from: other.star, to: other.leader.to })))) continue;

      let cost = spot.cost;
      for (const other of stars) {
        const clear = clearOfStar(spot, other);
        // A name never covers a star, its own included.
        if (clear < (other === star ? 0.5 : 1.5) * glyph) {
          cost = Infinity;
          break;
        }
        if (other === star) continue;
        // Beside another star a name could seem to belong to it, above all if that one is as bright.
        if (clear < 9 * glyph) cost += (leader ? 3 : 5) + (other.size >= star.size * 0.7 ? 5 : 0);
        if (leader && lineToPoint(leader.from, leader.to, other) < other.size + 1.5 * glyph) cost += 12;
      }
      for (const line of allLines) if (lineCrossesBox(line.from, line.to, spot)) cost += 5;
      if (cost < lowest) {
        lowest = cost;
        chosen = spot;
      }
    }
    if (!chosen || lowest > (tight ? 180 : 60)) continue;
    const { x, y, anchor, leader } = chosen;
    labels.push({
      star,
      text,
      fontSize,
      x,
      y,
      width,
      height,
      anchor,
      leader,
      textX: anchor === "start" ? x : anchor === "end" ? x + width : x + width / 2,
      baseline: y + height * 0.79,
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
    for (let step = 0; step < 420; step += 1) {
      const spread = 9 * scale * Math.sqrt(step);
      const angle = step * 2.399963;
      const box = {
        x: middle.x + Math.cos(angle) * spread - width / 2,
        y: middle.y + Math.sin(angle) * spread * 0.8 - height / 2,
        width,
        height,
      };
      if (!insideField(box, center, radius - 6 * scale)) continue;
      if ([...reserved, ...labels, ...regionNames].some((other) => boxesOverlap(box, other, 9 * glyph))) continue;
      if (labels.some(({ leader }) => leader && lineCrossesBox(leader.from, leader.to, box))) continue;
      if (inOpening(box) || touchesStar(box, 2 * glyph)) continue;
      let cost = spread / (9 * scale);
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
    hole: radius * hole,
    scale,
    type,
    glyph,
    disc,
    stars,
    labels,
    figures,
    regionNames,
    rings,
    opening,
    years,
    months,
    horizon,
    languages,
  };
}
