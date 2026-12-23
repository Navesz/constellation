import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8")
  .replaceAll("\r\n", "\n");

function ruleBody(selector) {
  const start = css.indexOf(`\n${selector} {\n`);
  assert.ok(start >= 0, `${selector} must exist`);
  return css.slice(start, css.indexOf("\n}", start));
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
    [...css.matchAll(/--([a-z0-9-]+)\s*:/g)].map((match) => match[1]),
  );
  const external = new Set(["font-geist-sans", "font-geist-mono"]);
  const used = new Set(
    [...css.matchAll(/var\(--([a-z0-9-]+)/g)].map((match) => match[1]),
  );
  const missing = [...used].filter((name) => !defined.has(name) && !external.has(name)).sort();

  assert.deepEqual(missing, []);
});

test("preserves essential visual states in forced-colors mode", () => {
  const start = css.indexOf("@media (forced-colors: active)");
  const end = css.indexOf("@media (max-width: 860px)", start);

  assert.ok(start >= 0);
  assert.ok(end > start);
  const forcedColors = css.slice(start, end);

  assert.match(forcedColors, /outline-color:\s*Highlight/);
  assert.match(forcedColors, /\.recent-orbits a\.is-current/);
  assert.match(forcedColors, /button\[aria-pressed="true"\]/);
  assert.match(forcedColors, /\.progress\s*\{[\s\S]*border:\s*1px solid CanvasText/);
  assert.match(forcedColors, /\.progress\.is-indeterminate\s*\{[\s\S]*border-style:\s*dashed/);
  assert.match(forcedColors, /li\.is-unavailable \.evidence-status i\s*\{[\s\S]*border-style:\s*dashed/);
});

test("honors an explicit request for more contrast", () => {
  const start = css.indexOf("@media (prefers-contrast: more)");
  const end = css.indexOf("@media (forced-colors: active)", start);

  assert.ok(start >= 0);
  assert.ok(end > start);
  assert.equal(css.includes("@media (prefers-contrast)"), false);
  const increasedContrast = css.slice(start, end);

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

  const sizes = [...css.matchAll(/font-size:\s*([^;]+);/g)].map((match) => match[1]);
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
  assert.match(ruleBody(".profile-strip"), /grid-template-columns:\s*minmax\(0, 1fr\) auto;/);
  assert.match(ruleBody(".identity"), /grid-template-columns:\s*auto minmax\(0, 1fr\);/);
  assert.match(ruleBody(".identity h2"), /overflow-wrap:\s*anywhere/);
  assert.match(ruleBody(".profile-bio"), /overflow-wrap:\s*anywhere/);
  assert.match(ruleBody(".profile-actions"), /grid-column:\s*1 \/ -1/);
});
