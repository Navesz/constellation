import assert from "node:assert/strict";
import test from "node:test";
import { README_SHEETS, skyFilename, skyReadmePicture } from "../lib/sky-export.ts";
import { readmeSheets } from "../lib/sky.ts";
import { inventedSky, parseXml } from "./sky-fixtures.mjs";

test("names each file after the account, the format and the sheet", () => {
  assert.equal(skyFilename("Navesz", "poster", "night", "svg"), "sky-navesz.svg");
  assert.equal(skyFilename("Navesz", "wide", "paper", "png"), "sky-navesz-wide-paper.png");
  assert.equal(skyFilename("Navesz", "phone", "night", "svg"), "sky-navesz-phone.svg");
});

test("writes the picture of a README with a sheet for each theme and width", () => {
  const html = skyReadmePicture(inventedSky(3, { login: "octocat", total: 3 }), "sky", "en");
  const link = parseXml(html.replaceAll(/>\s+</g, "><").replaceAll(/(<(?:source|img)[^>]*)>/g, "$1/>"));
  assert.equal(link.attrs.href, "https://navesz.github.io/constellation/?login=octocat");
  const [picture] = link.children;
  assert.deepEqual(picture.children.map(({ tag, attrs }) => [tag, attrs.srcset ?? attrs.src]), [
    ["source", "sky/sky-octocat-phone.svg"],
    ["source", "sky/sky-octocat-phone-paper.svg"],
    ["source", "sky/sky-octocat-wide.svg"],
    ["img", "sky/sky-octocat-wide-paper.svg"],
  ]);
  // The files that travel with these lines, from the page and from the terminal, have the same names.
  const sheets = readmeSheets(inventedSky(3, { login: "octocat", total: 3 }), { locale: "en" });
  assert.deepEqual(
    [...sheets.keys()].map((name) => `sky/${name}`),
    picture.children.map(({ attrs }) => attrs.srcset ?? attrs.src),
  );
  assert.match(picture.children.at(-1).attrs.alt, /^Star chart with 3 of 3 public repositories of @octocat/);
});

test("gives a computer the wide sheet also when the reader fixed the theme of GitHub", () => {
  // What github.com does to the sources (its themed-picture element, read on 24 Dec 2026):
  // "auto" leaves them alone; a fixed theme rewrites the whole media of those it recognizes.
  const onGitHub = (fixed) => README_SHEETS.map((sheet) => {
    const theme = ["light", "dark"].find((name) => sheet.media?.match(`(prefers-color-scheme: ${name})`));
    if (fixed === "auto" || !theme) return sheet;
    return { ...sheet, media: theme === fixed ? "(prefers-color-scheme: light),(prefers-color-scheme: dark)" : "not all" };
  });
  const holds = (media, width, system) => media.split(",").some((query) => query.split(" and ").every((part) => {
    if (part === "not all") return false;
    const [, name, value] = part.match(/^\((max-width|prefers-color-scheme): ?(\w+)\)$/);
    return name === "max-width" ? width <= Number.parseInt(value, 10) : value === system;
  }));
  const chosen = (fixed, width, system) => {
    const { format, theme } = onGitHub(fixed).find(({ media }) => !media || holds(media, width, system));
    return `${format} ${theme}`;
  };

  for (const system of ["light", "dark"]) {
    const sheet = system === "dark" ? "night" : "paper";
    assert.equal(chosen("auto", 1440, system), `wide ${sheet}`);
    assert.equal(chosen("auto", 390, system), `phone ${sheet}`);
    assert.equal(chosen("dark", 1440, system), "wide night");
    assert.equal(chosen("light", 1440, system), "wide paper");
    // A phone keeps its sheet and follows the theme of the system.
    assert.equal(chosen("dark", 390, system), `phone ${sheet}`);
    assert.equal(chosen("light", 390, system), `phone ${sheet}`);
  }
});
