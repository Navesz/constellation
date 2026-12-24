// Opens a finished static site in headless Chrome and checks what a reader meets:
// the language, the order and length of the page, and what the browser remembers.
// GitHub is not asked: its answers come from this file and from public/featured.
// usage: node --experimental-strip-types scripts/check-screen.mjs <folder> [folder for pictures]
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { githubAnswer } from "../tests/audit-fixtures.mjs";
import { foreignTo } from "../tests/dictionary.mjs";
import { openChrome } from "./headless-chrome.mjs";

const BASE = "/constellation/";
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
/** The length of the page of Navesz on a phone, with a fresh browser. */
const PHONE_LIMIT = 5500;

const [folder, pictures] = process.argv.slice(2);
if (!folder || !existsSync(join(folder, "index.html"))) {
  console.error("usage: node --experimental-strip-types scripts/check-screen.mjs <folder> [folder for pictures]");
  process.exit(2);
}
if (pictures) mkdirSync(pictures, { recursive: true });

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain",
  ".woff2": "font/woff2",
};
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  let file = join(folder, decodeURIComponent(pathname.slice(BASE.length)));
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  const found = pathname.startsWith(BASE) && existsSync(file);
  response.writeHead(found ? 200 : 404, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  response.end(found ? readFileSync(file) : "");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const site = `http://127.0.0.1:${server.address().port}${BASE}`;

const stored = JSON.parse(readFileSync(join(folder, "featured", "Navesz.json"), "utf8")).sky.repositories;
const rows = (login, repositories) => repositories.map((repository) => ({
  name: repository.name,
  description: repository.description,
  stargazers_count: repository.stars,
  language: repository.language,
  created_at: repository.createdAt,
  pushed_at: repository.pushedAt,
  archived: repository.archived,
  fork: false,
  private: false,
  owner: { login },
}));

const LONG_WORD = "Donaudampfschifffahrtselektrizitaetenhauptbetriebswerk";
const accounts = {
  // The profile that the page opens on.
  antfu: {
    user: { name: "Anthony Fu", bio: null, followers: 40_000, following: 200, public_repos: 400 },
    merged: 5_000,
    repository: { name: "ni", description: null, stars: 8_000, forks: 200 },
  },
  // Read on 2026-12-24.
  Navesz: {
    user: { name: null, bio: null, followers: 13, following: 10, public_repos: 31 },
    merged: 217,
    repository: { name: "rebar", description: "Makes wrong code fail.", stars: 2, forks: 0 },
  },
  "maria-of-the-long-name": {
    user: {
      name: "Maria Fernanda de Albuquerque Cavalcanti e Vasconcelos Montenegro",
      bio: "Maintainer of build tools, terminals and small databases. I write about compilers, typography and slow software, and answer issues on weekends.",
      followers: 84_900,
      following: 1_216,
      public_repos: 1_149,
    },
    merged: 23_610,
    repository: { name: LONG_WORD.toLowerCase(), description: null, stars: 557_449, forks: 12 },
  },
  "one-long-word": {
    user: { name: `${LONG_WORD}_${LONG_WORD}`, bio: `https://example.test/${"nobreak".repeat(18)}`, followers: 1, following: 1, public_repos: 1 },
    merged: 1,
    repository: null,
  },
  "quiet-comet": {
    user: { name: "Quiet Comet", bio: "Mostly reads.", followers: 100, following: 3, public_repos: 19 },
    merged: 12,
    repository: { name: "tail", description: null, stars: 40, forks: 1 },
  },
};
const PIXEL = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'><path fill='#567' d='M0 0h1v1H0z'/></svg>";

async function github(url) {
  if (!url.startsWith("https://api.github.com/")) {
    return new Response(PIXEL, { headers: { "content-type": "image/svg+xml" } });
  }
  const login = Object.keys(accounts).find((name) => new RegExp(`[/:]${name}\\b`, "i").test(decodeURIComponent(url)));
  if (!login) return new Response("{}", { status: 404 });
  if (url.includes("/repos?")) return Response.json(rows(login, stored));
  return githubAnswer(login, accounts[login], url);
}

const chrome = await openChrome();
let failures = 0;

async function check(name, options, steps) {
  const page = await chrome.visit({ respond: github, ...options });
  const picture = (label, how) => (pictures ? page.picture(join(pictures, `${label}.png`), how) : null);
  try {
    const note = await steps({ ...page, picture });
    assert.deepEqual(page.problems, [], "the console must be silent");
    console.log(`ok   ${name}${note ? ` (${note})` : ""}`);
  } catch (error) {
    failures += 1;
    await picture(`failed-${failures}`);
    console.error(`FAIL ${name}\n     ${error.message.replaceAll("\n", "\n     ")}`);
  } finally {
    await page.close();
  }
}

/** Every word of the page that is not data about the profile, hidden parts included. */
const wordsOnPage = () => {
  const attributes = ["aria-label", "alt", "title", "placeholder", "label"];
  const texts = [document.title];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.parentElement.closest("script, style")) texts.push(node.data);
    } else {
      for (const name of attributes) if (node.hasAttribute(name)) texts.push(node.getAttribute(name));
    }
  }
  return texts.join("\n");
};
const arrived = () => Boolean(document.querySelector(".evidence-ledger") && document.querySelector(".sky-reading h2"));
const openEverything = () => {
  for (const details of document.querySelectorAll("details")) details.open = true;
  document.querySelector(".sky-export-actions button:last-child")?.click();
};
/** The switch must be whole on the screen: the page hides whatever leaves its sides. */
const switchInSight = () => {
  const { left, right, top, bottom } = document.querySelector(".nav-actions a[hreflang]").getBoundingClientRect();
  return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight && right > left;
};
const measure = () => ({
  height: document.documentElement.scrollHeight,
  sideways: document.documentElement.scrollWidth - innerWidth,
  lang: document.documentElement.lang,
  main: document.querySelector("main").lang,
});

async function speaks(page, locale) {
  // The names of the repositories are the words of their owner.
  const text = stored.reduce((words, { name }) => words.replaceAll(name, ""), await page.run(wordsOnPage));
  assert.deepEqual(foreignTo(locale, text), [], `these sentences are not in ${locale}`);
  const { lang, main } = await page.run(measure);
  assert.deepEqual([lang, main], [locale, locale]);
  await page.run(() => scrollTo({ top: 0, behavior: "instant" }));
  assert.ok(await page.run(switchInSight), "the language switch must be whole on the first screen");
  return text;
}

try {
  for (const [locale, query] of [["en", ""], ["pt-BR", "&lang=pt"]]) {
    await check(`a phone shows Navesz in ${locale}`, PHONE, async (page) => {
      await page.open(`${site}?login=Navesz${query}`);
      await page.until("the audit", arrived);
      const { height, sideways } = await page.run(measure);
      await page.picture(`phone-${locale}`);
      assert.ok(height < PHONE_LIMIT, `the page is ${height} px long, over ${PHONE_LIMIT}`);
      assert.equal(sideways, 0);
      await page.run(openEverything);
      await page.until("the open tables", () => document.querySelector(".sky-table tbody tr") && document.querySelector(".sky-readme"));
      const text = await speaks(page, locale);
      const accented = text.replace("Português", "").match(/^.*[ãõçáéíóúâêô].*$/gim) ?? [];
      if (locale === "en") assert.deepEqual(accented, []);
      await page.picture(`phone-${locale}-open`);
      assert.equal((await page.run(measure)).sideways, 0, "an open part must not push the page sideways");
      return `${height} px`;
    });

    for (const size of [PHONE, DESKTOP]) await check(`the API guide speaks ${locale} at ${size.width} px`, size, async (page) => {
      await page.open(`${site}docs/${query.replace("&", "?")}`);
      await page.until("the guide", (expected) => document.querySelector("main")?.lang === expected, locale);
      await page.until("its title", (expected) => document.title.startsWith(expected), locale === "en" ? "API guide" : "Guia da API");
      await speaks(page, locale);
      assert.equal((await page.run(measure)).sideways, 0);
      await page.picture(`docs-${locale}-${size.width}`);
    });
  }

  await check("the page goes from the sky to the memory of the browser", DESKTOP, async (page) => {
    await page.open(`${site}?login=Navesz&compare=quiet-comet`);
    await page.until("the comparison", () => document.querySelector(".comparison-table"));
    await page.picture("desktop-compared");
    const tops = await page.run(() => [
      ".search", ".sky-chart", ".metric-grid", ".milestone", ".achievement-list",
      ".comparison-control", ".comparison-table", ".evidence-ledger ol", ".history-panel", "footer",
    ].map((selector) => [selector, Math.round(document.querySelector(selector).getBoundingClientRect().top)]));
    // The search and the chart stand side by side.
    const below = tops.slice(2);
    assert.deepEqual(below, [...below].sort(([, first], [, second]) => first - second));
    assert.equal((await page.run(measure)).sideways, 0);
  });

  for (const width of [390, 768, 1024, 1280, 1440, 1920]) {
    await check(`long names and bios keep their place at ${width} px`, { width, height: 900 }, async (page) => {
      for (const login of ["maria-of-the-long-name", "one-long-word"]) {
        await page.open(`${site}?login=${login}`);
        await page.until(login, (name) => document.querySelector(".identity-line a")?.textContent.includes(name), login);
        const { boxes, sideways } = await page.run(() => ({
          sideways: document.documentElement.scrollWidth - innerWidth,
          boxes: [".identity img", ".identity h2", ".identity-line", ".profile-bio", ".metric-grid", ".profile-actions"]
            .map((selector) => {
              const { left, right, top, bottom } = document.querySelector(selector).getBoundingClientRect();
              return { selector, left, right, top, bottom };
            }),
        }));
        assert.equal(sideways, 0, `${login} pushes the page sideways`);
        for (const [index, first] of boxes.entries()) {
          assert.ok(first.left >= 0 && first.right <= width, `${first.selector} of ${login} leaves the page`);
          for (const second of boxes.slice(index + 1)) {
            const apart = first.right <= second.left || second.right <= first.left
              || first.bottom <= second.top + 0.5 || second.bottom <= first.top + 0.5;
            assert.ok(apart, `${first.selector} and ${second.selector} of ${login} overlap`);
          }
        }
      }
    });
  }

  await check("a search shows its result without scrolling", DESKTOP, async (page) => {
    await page.open(site);
    await page.until("the first sky", () => document.querySelector(".sky-reading h2"));
    await page.type("#github-login", "quiet-comet");
    await page.until("the new sky", () => document.querySelector(".sky-reading h2")?.textContent === "@quiet-comet");
    await page.picture("desktop-search", { full: false });
    const seen = await page.run(() => [".sky-reading h2", ".sky-chart svg"].map((selector) => {
      const { top, bottom } = document.querySelector(selector).getBoundingClientRect();
      return Math.min(bottom, innerHeight) - Math.max(top, 0);
    }));
    assert.equal(await page.run(() => scrollY), 0);
    assert.ok(seen[0] > 20 && seen[1] > 400, `${seen} px of the reading and of the chart are visible`);
  });

  await check("the switch changes the words, asks GitHub nothing and is remembered", DESKTOP, async (page) => {
    await page.open(`${site}?login=Navesz`);
    await page.until("the audit", arrived);
    const asked = () => page.requests.filter((url) => url.startsWith("https://api.github.com/")).length;
    const before = asked();
    assert.ok(before > 0);
    await page.click(".nav-actions a[hreflang='pt-BR']");
    await page.until("Portuguese", () => document.documentElement.lang === "pt-BR");
    await speaks(page, "pt-BR");
    assert.equal(asked(), before, "a change of language must not read GitHub again");
    assert.equal(await page.run(() => location.search), "?login=Navesz&lang=pt");

    await page.type("#github-login", "quiet-comet");
    await page.until("the next profile", () => document.querySelector(".identity h2")?.textContent === "Quiet Comet");
    assert.equal(await page.run(() => location.search), "?login=quiet-comet");
    await speaks(page, "pt-BR");

    await page.open(`${site}docs/`);
    await page.until("the guide in Portuguese", () => document.querySelector("main")?.lang === "pt-BR");
    await page.click(".nav-actions a[hreflang='en']");
    await page.until("the guide in English", () => document.documentElement.lang === "en");
    await speaks(page, "en");
  });

  await check("a comparison keeps the language, takes the focus and can be exported", DESKTOP, async (page) => {
    await page.open(`${site}?login=Navesz&lang=pt`);
    await page.until("the audit", arrived);
    await page.type("#comparison-login", "quiet-comet");
    await page.until("the focus on the result", () => document.activeElement?.id === "comparison-result");
    assert.equal(await page.run(() => location.search), "?login=Navesz&lang=pt&compare=quiet-comet");
    await speaks(page, "pt-BR");
    // A file whose address carried the language would be refused, with an error in the console.
    await page.run(() => document.querySelectorAll(".profile-exports button").forEach((button) => button.click()));
    await page.pause(300);
  });

  await check("a profile that does not exist says so and keeps the memory at hand", PHONE, async (page) => {
    for (const login of ["Navesz", "quiet-comet"]) {
      await page.open(`${site}?login=${login}`);
      await page.until(login, arrived);
    }
    await page.open(`${site}?login=nobody-here`);
    await page.until("the failure", () => document.querySelector(".error-panel"));
    const { panel, kept } = await page.run(() => ({
      panel: document.querySelector(".error-panel p").textContent,
      kept: document.querySelector(".history-panel summary span").textContent,
    }));
    assert.equal(panel, "Profile not found on GitHub.");
    // Only complete readings are kept, and this site cannot read the badges of the second profile.
    assert.equal(kept, "1 reading of 1 profile");
    // GitHub's own 404 is the only thing in the console.
    assert.ok(page.problems.length && page.problems.every((problem) => problem.includes("404")));
    page.problems.length = 0;
  });

  await check("a browser in Portuguese needs no switch", { ...PHONE, languages: "pt-BR,pt,en" }, async (page) => {
    await page.watch(() => {
      window.headings = [];
      const look = () => {
        const heading = document.querySelector("h1");
        if (heading && getComputedStyle(heading).visibility === "visible") window.headings.push(heading.textContent);
        requestAnimationFrame(look);
      };
      look();
    });
    await page.open(`${site}?login=Navesz`);
    await page.until("the audit", arrived);
    await speaks(page, "pt-BR");
    // The file is in English, and its reader must never see that.
    assert.deepEqual(await page.run(() => [...new Set(window.headings)]), ["Cada repositório, uma estrela."]);
    assert.equal(await page.run(() => "translating" in document.documentElement.dataset), false);
    // The address wins over the browser.
    await page.open(`${site}?login=Navesz&lang=en`);
    await page.until("English", () => document.querySelector("main")?.lang === "en" && document.querySelector(".evidence-ledger"));
    await speaks(page, "en");
  });

  await check("the memory of the browser opens by itself once there is a change", PHONE, async (page) => {
    await page.open(`${site}?login=Navesz`);
    await page.until("the first reading", () => document.querySelector(".history-panel"));
    assert.equal(await page.run(() => document.querySelector(".history-panel").open), false);
    accounts.Navesz.user.followers += 1;
    await page.click(".profile-actions button");
    await page.until("the second reading", () => document.querySelectorAll(".history-table tbody tr").length === 2);
    assert.equal(await page.run(() => document.querySelector(".history-panel").open), true);
    accounts.Navesz.user.followers -= 1;
    // Closed by hand, it stays closed when the page is drawn again.
    await page.click(".history-panel summary");
    await page.click(".nav-actions a[hreflang='pt-BR']");
    await page.until("Portuguese", () => document.documentElement.lang === "pt-BR");
    assert.equal(await page.run(() => document.querySelector(".history-panel").open), false);
  });
} finally {
  chrome.close();
  server.close();
}
console.log(failures ? `${failures} check(s) failed` : "every check passed");
process.exit(failures ? 1 : 0);
