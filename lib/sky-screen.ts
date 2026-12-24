import type { SkyData } from "./sky-data.ts";
import {
  boxesOverlap,
  layoutSky,
  measureText,
  shorten,
  starReach,
  type SkyBox,
  type SkyLayout,
  type SkyStar,
} from "./sky-layout.ts";
import { skyWords, type SkyLocale } from "./sky-text.ts";

/** Lettering has a floor in screen pixels, so the chart itself adapts instead of shrinking. */
export function layoutForScreen(data: SkyData, size: number, locale: SkyLocale) {
  const type = Math.max(1, 0.86 / ((size * 0.44) / 470));
  const guess = (size * 0.44) / 470;
  const band = Math.max(22, 40 * Math.sqrt(guess * guess * type));
  return layoutSky(data, {
    center: { x: size / 2, y: size / 2 },
    radius: size / 2 - band - 4 * guess - 2,
    type,
    names: size < 480 ? 6 : size < 700 ? 10 : 16,
    ringLabel: skyWords(locale).age,
  });
}

export type SkySelection = {
  star: SkyStar;
  /** Radius of the circle around the star. */
  halo: number;
  /** Its name, unless the chart prints it already. */
  name: (SkyBox & { text: string; fontSize: number; anchor: "start" | "end"; textX: number; baseline: number }) | null;
  /** The chart without the words that this name would cover. */
  layout: SkyLayout;
};

/** What the chart shows around the star that is being read. */
export function selectStar(layout: SkyLayout, star: SkyStar): SkySelection {
  const { center, rim, radius, type, labels, regionNames, rings } = layout;
  const reach = starReach(star.size, star.repository.stars);
  // A printed name starts 5 units from its star, so the circle stays inside that gap.
  if (labels.some((label) => label.star.order === star.order)) {
    return { star, halo: reach + 2.4 * layout.glyph, name: null, layout };
  }

  const halo = Math.max(9, reach + 5);
  const fontSize = Math.max(13, 16 * type);
  const covers = (box: SkyBox) => (word: SkyBox) => boxesOverlap(box, word, 2);
  const words = [...labels, ...regionNames, ...rings.map(({ label }) => label)];
  const [best] = (["start", "end"] as const).map((anchor) => {
    const side = anchor === "start" ? 1 : -1;
    const textX = star.x + side * (halo + 6);
    const text = shorten(star.repository.name, fontSize, rim - side * (textX - center.x));
    const width = measureText(text, fontSize, 500);
    const box = { x: anchor === "start" ? textX : textX - width, y: star.y - fontSize * 0.55, width, height: fontSize * 1.1 };
    const outside = side * (textX + side * width - center.x) > radius;
    return {
      name: { ...box, text, fontSize, anchor, textX, baseline: star.y + fontSize * 0.34 },
      // A whole name first, then one inside the field, then the one that covers the least.
      cost: Number(text !== star.repository.name) * 1000 + Number(outside) * 100 + words.filter(covers(box)).length,
    };
  }).sort((first, second) => first.cost - second.cost);

  const covered = covers(best.name);
  return {
    star,
    halo,
    name: best.name,
    layout: {
      ...layout,
      labels: labels.filter((label) => !covered(label)),
      regionNames: regionNames.filter((name) => !covered(name)),
      rings: rings.filter(({ label }) => !covered(label)),
    },
  };
}
