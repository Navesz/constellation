import assert from "node:assert/strict";
import test from "node:test";
import { skyFilename, skyReadmeSnippet } from "../lib/sky-export.ts";

test("names each file after the account, the format and the sheet", () => {
  assert.equal(skyFilename("Navesz", "poster", "night", "svg"), "sky-navesz.svg");
  assert.equal(skyFilename("Navesz", "wide", "paper", "png"), "sky-navesz-wide-paper.png");
});

test("writes a README line that shows the file and opens the live chart", () => {
  assert.equal(
    skyReadmeSnippet("antfu", "sky-antfu-wide.svg", "pt-BR"),
    "[![O céu de @antfu](./sky-antfu-wide.svg)](https://navesz.github.io/constellation/?login=antfu)",
  );
  assert.match(skyReadmeSnippet("antfu", "x.svg", "en"), /^\[!\[The sky of @antfu\]/);
});
