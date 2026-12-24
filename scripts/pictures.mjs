// Draws the pictures of this repository from the stored readings in public/featured:
// the skies of the two READMEs in docs/sky, and the card of a shared link in public/og.png.
// Run it after a change in the drawing. The card needs an installed Chrome; CHROME_PATH names another.
// usage: npm run pictures
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAGES_SITE_URL } from "../lib/site.ts";
import { SKY_INKS, drawSky, node } from "../lib/sky-draw.ts";
import { SKY_FORMATS, skyFilename } from "../lib/sky-export.ts";
import { layoutSky } from "../lib/sky-layout.ts";
import { skyWords } from "../lib/sky-text.ts";
import { SKY_LETTERING, renderSky, serializeSky } from "../lib/sky.ts";
import { openChrome } from "./headless-chrome.mjs";
import { readmeSheets } from "./sky.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
export const HERO = "antfu";
export const GALLERY = ["sindresorhus", "torvalds", "Navesz"];
export const CARD = { width: 1200, height: 630 };

function storedSky(login) {
  return JSON.parse(readFileSync(join(root, "public", "featured", `${login}.json`), "utf8")).sky;
}

/** Every drawing of docs/sky, by path. Only the first one of each README moves. */
export function skyPictures() {
  const files = new Map();
  for (const [folder, locale] of [["", "en"], ["pt-BR/", "pt-BR"]]) {
    for (const [name, svg] of readmeSheets(storedSky(HERO), { locale })) files.set(`${folder}${name}`, svg);
  }
  for (const login of GALLERY) {
    for (const theme of ["night", "paper"]) {
      files.set(
        skyFilename(login, "phone", theme, "svg"),
        renderSky(storedSky(login), { ...SKY_FORMATS.phone, theme, locale: "en" }),
      );
    }
  }
  return files;
}

/** The card: the promise of the page in large letters, and a chart that runs off the edge. */
export function shareCard() {
  const { width, height } = CARD;
  const ink = SKY_INKS.night;
  const sky = storedSky(HERO);
  const layout = layoutSky(sky, {
    center: { x: 884, y: 322 },
    radius: 340,
    type: 1.8,
    names: 6,
    nameSizes: [15.4, 14.4],
    ringLabel: skyWords("en").age,
  });
  const chart = drawSky(layout, "night", "en");
  const line = (text, x, y, size, attrs) => node("text", { x, y, "font-size": size, fill: ink.ink, ...attrs }, text);
  const headline = { class: "sans bold", "letter-spacing": "-0.045em" };
  return serializeSky(node(
    "svg",
    { xmlns: "http://www.w3.org/2000/svg", width, height, viewBox: `0 0 ${width} ${height}` },
    node("style", {}, SKY_LETTERING),
    node("rect", { width, height, fill: ink.sheet }),
    ...chart.back,
    node("g", chart.outline, ...chart.stars.flatMap(({ shapes }) => shapes)),
    ...chart.front,
    line("CONSTELLATION", 62, 90, 21, { class: "mono", "letter-spacing": "0.3em" }),
    line("Every", 58, 264, 82, headline),
    line("repository,", 58, 346, 82, headline),
    line("a star.", 58, 428, 82, headline),
    line(PAGES_SITE_URL.replace("https://", ""), 62, 556, 21, { class: "mono", fill: ink.soft }),
  ));
}

async function photograph(svg, file) {
  const chrome = await openChrome();
  try {
    const page = await chrome.visit({ ...CARD, respond: async () => new Response(null, { status: 404 }) });
    await page.run(async (source) => {
      document.body.style.margin = "0";
      document.body.innerHTML = source;
      await document.fonts.ready;
    }, svg);
    await page.picture(file, { full: false });
  } finally {
    chrome.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const folder = join(root, "docs", "sky");
  const drawings = skyPictures();
  if (existsSync(folder)) {
    for (const entry of readdirSync(folder, { recursive: true })) {
      const name = entry.replaceAll("\\", "/");
      if (name.endsWith(".svg") && !drawings.has(name)) unlinkSync(join(folder, name));
    }
  }
  for (const [name, svg] of drawings) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), svg);
    console.log(`docs/sky/${name}: ${Math.ceil(Buffer.byteLength(svg) / 1000)} KB`);
  }
  const card = join(root, "public", "og.png");
  await photograph(shareCard(), card);
  console.log(`public/og.png: ${Math.ceil(readFileSync(card).byteLength / 1000)} KB`);
}
