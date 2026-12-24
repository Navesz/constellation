import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SKY_INKS } from "../lib/sky-draw.ts";

const read = (name) => readFileSync(new URL(`../app/${name}`, import.meta.url), "utf8")
  .replaceAll("\r\n", "\n");
const css = read("globals.css");
const skyCss = read("sky.css");
const profileCss = read("profile.css");
const allCss = `${css}\n${profileCss}\n${skyCss}`;

function ruleBody(selector) {
  const start = allCss.indexOf(`\n${selector} {\n`);
  assert.ok(start >= 0, `${selector} must exist`);
  return allCss.slice(start, allCss.indexOf("\n}", start));
}

function rootToken(name) {
  const value = ruleBody(":root").match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1];
  assert.ok(value, `--${name} must exist`);
  return value;
}

function relativeLuminance(hex) {
  const [red, green, blue] = [1, 3, 5]
    .map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(first, second) {
  const [darker, lighter] = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

test("defines every application-owned CSS custom property before using it", () => {
  const defined = new Set(
    [...allCss.matchAll(/--([a-z0-9-]+)\s*:/g)].map((match) => match[1]),
  );
  const external = new Set(["font-geist-sans", "font-geist-mono"]);
  const used = new Set(
    [...allCss.matchAll(/var\(--([a-z0-9-]+)/g)].map((match) => match[1]),
  );
  const missing = [...used].filter((name) => !defined.has(name) && !external.has(name)).sort();

  assert.deepEqual(missing, []);
});

/** The same @media block of the page and of the profile below the sky, one after the other. */
function mediaBlocks(condition) {
  return [css, profileCss].map((sheet) => {
    const start = sheet.indexOf(`\n@media ${condition} {\n`);
    assert.ok(start >= 0, `${condition} must exist`);
    return sheet.slice(start, sheet.indexOf("\n}\n", start));
  }).join("\n");
}

test("preserves essential visual states in forced-colors mode", () => {
  const forcedColors = mediaBlocks("(forced-colors: active)");

  assert.match(forcedColors, /outline-color:\s*Highlight/);
  assert.match(forcedColors, /\.recent-orbits a\.is-current/);
  assert.match(forcedColors, /button\[aria-pressed="true"\]/);
  assert.match(forcedColors, /\.progress\s*\{[\s\S]*border:\s*1px solid CanvasText/);
  assert.match(forcedColors, /\.progress\.is-indeterminate\s*\{[\s\S]*border-style:\s*dashed/);
  assert.match(forcedColors, /li\.is-unavailable \.evidence-status i\s*\{[\s\S]*border-style:\s*dashed/);
});

test("honors an explicit request for more contrast", () => {
  assert.equal(allCss.includes("@media (prefers-contrast)"), false);
  const increasedContrast = mediaBlocks("(prefers-contrast: more)");

  assert.match(increasedContrast, /--muted:\s*#3d4541/);
  assert.match(increasedContrast, /--line:\s*rgba\(16, 24, 32, 0\.62\)/);
  assert.match(increasedContrast, /outline-width:\s*4px/);
  assert.match(increasedContrast, /\.progress\s*\{[\s\S]*border:\s*2px solid var\(--ink\)/);
  assert.match(increasedContrast, /li\.is-unavailable \.evidence-status i\s*\{[\s\S]*border:\s*2px dashed currentColor/);
});

test("keeps small text colors at AA contrast on both paper tones", () => {
  for (const text of ["ink", "ink-soft", "muted", "signal-dark", "acid-dark"]) {
    for (const surface of ["paper", "paper-bright"]) {
      const ratio = contrastRatio(rootToken(text), rootToken(surface));
      assert.ok(ratio >= 4.5, `--${text} on --${surface} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test("never sets text below 12 CSS pixels", () => {
  const labelSize = rootToken("label-size");
  assert.ok(Number.parseFloat(labelSize) * 16 >= 12);

  const sizes = [...allCss.matchAll(/font-size:\s*([^;]+);/g)].map((match) => match[1]);
  assert.ok(sizes.length > 100);
  for (const size of sizes) {
    // 0 hides a label whose icon stays visible; em follows a parent checked here.
    if (size === "0" || size === "var(--label-size)" || size.endsWith("em") && !size.endsWith("rem")) continue;
    const minimum = size.match(/^(?:clamp\()?(\d*\.?\d+)(rem|px)\b/);
    assert.ok(minimum, `unexpected font-size: ${size}`);
    const pixels = Number(minimum[1]) * (minimum[2] === "rem" ? 16 : 1);
    assert.ok(pixels >= 12, `font-size: ${size} starts at ${pixels}px`);
  }
});

test("lets the profile name and bio shrink instead of overlapping the numbers", () => {
  assert.match(ruleBody(".profile-strip"), /grid-template-columns:\s*minmax\(0, 1fr\);/);
  assert.match(ruleBody(".identity"), /grid-template-columns:\s*auto minmax\(0, 1fr\);/);
  assert.match(ruleBody(".identity h2"), /overflow-wrap:\s*anywhere/);
  assert.match(ruleBody(".profile-bio"), /overflow-wrap:\s*anywhere/);
  assert.match(ruleBody(".metric-grid"), /grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\);/);
});

test("keeps the words of the first screen at AA contrast on both sheets", () => {
  const blocks = {
    night: skyCss.slice(skyCss.indexOf("\n.sky {\n"), skyCss.indexOf("\n}", skyCss.indexOf("\n.sky {\n"))),
    paper: skyCss.slice(
      skyCss.indexOf('\n.sky[data-theme="paper"] {\n'),
      skyCss.indexOf("\n}", skyCss.indexOf('\n.sky[data-theme="paper"] {\n')),
    ),
  };
  for (const [theme, block] of Object.entries(blocks)) {
    const token = (name) => block.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))[1];
    // The page and the drawing must be the same sheet.
    assert.equal(token("sheet"), SKY_INKS[theme].sheet);
    assert.equal(token("field"), SKY_INKS[theme].field);
    for (const [text, surface] of [
      ["chart-ink", "sheet"], ["chart-ink", "field"],
      ["chart-soft", "sheet"], ["chart-soft", "field"],
      ["mark-text", "sheet"],
    ]) {
      const ratio = contrastRatio(token(text), token(surface));
      assert.ok(ratio >= 4.5, `${theme}: --${text} on --${surface} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test("draws stars and lines that stand out from the field on both sheets", () => {
  for (const [theme, ink] of Object.entries(SKY_INKS)) {
    for (const [hue, color] of Object.entries(ink.hues)) {
      const ratio = contrastRatio(color, ink.field);
      assert.ok(ratio >= 3, `${theme}: ${hue} is ${ratio.toFixed(2)}:1`);
    }
    for (const surface of [ink.field, ink.fieldEdge, ink.sheet]) {
      assert.ok(contrastRatio(ink.ink, surface) >= 7);
      assert.ok(contrastRatio(ink.soft, surface) >= 4.5);
    }
  }
});

test("moves the stars only for people who accept motion", () => {
  const start = skyCss.indexOf("@media (prefers-reduced-motion: no-preference)");
  const end = skyCss.indexOf("\n}\n", start);
  assert.ok(start > 0);
  assert.match(skyCss.slice(start, end), /\.is-entering \.sky-star/);
  assert.doesNotMatch(skyCss.slice(0, start) + skyCss.slice(end), /animation:/);
});

test("shows the four numbers in two rows and one row per achievement on a phone", () => {
  const start = profileCss.indexOf("@media (max-width: 860px)");
  const phone = profileCss.slice(start, profileCss.indexOf("\n}\n", start));
  assert.match(phone, /\.metric-grid \{\n {4}grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(phone, /"glyph status count trust"/);
});

test("tells apart how far a number can be trusted without the colour", () => {
  const looks = ["measured", "confirmed-minimum", "unavailable"].map((kind) =>
    ruleBody(`.trust-${kind} i`).replaceAll(/#[0-9a-f]{6}|var\(--[a-z-]+\)/g, "ink"));
  // "Not public" is the plain ring that the others start from.
  assert.equal(new Set([...looks, ruleBody(".trust i")]).size, 4);
  assert.equal(profileCss.includes(".trust-not-public"), false);
});
