# Constellation

Every public repository of a GitHub account, drawn as a star: placed by when it was created and by how long ago it was last pushed.

<a href="https://navesz.github.io/constellation/?login=antfu">
  <picture>
    <source media="(max-width: 640px) and (prefers-color-scheme:dark)" srcset="docs/sky/sky-antfu-phone.svg">
    <source media="(max-width: 640px)" srcset="docs/sky/sky-antfu-phone-paper.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/sky/sky-antfu-wide.svg">
    <img src="docs/sky/sky-antfu-wide-paper.svg" alt="Star chart with 242 of 242 public repositories of @antfu on GitHub. Every star is a repository.">
  </picture>
</a>

**[Draw yours](https://navesz.github.io/constellation/)**: type a GitHub username. It runs in your browser, on public data, with no login.

[Texto em português](README.pt-BR.md)

## How to read the chart

At the center is what was pushed today; near the rim, what has gone quiet.

| On the chart | What it says |
| --- | --- |
| **Around** | The order of creation, clockwise from the top, one step per repository. The rim marks the years. |
| **Outward** | The time since the last push, on a logarithmic scale. The ages are printed at the top. |
| **Size** | Stars on GitHub. From 1,000 a star has four rays; from 10,000, eight. |
| **Color** | The main language. The five most used in the account have a color each. |
| **Line** | Neighbors in the same language. |
| **Hollow** | An archived repository. |
| **Dashes** | Where each repository would be if nobody had pushed to it after its creation. |

The hand passes the repositories in the order they were created. For people who ask their system for less motion there is no hand and nothing moves.

## Three other skies

<p align="center">
  <a href="https://navesz.github.io/constellation/?login=sindresorhus"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/sky/sky-sindresorhus-phone.svg"><img src="docs/sky/sky-sindresorhus-phone-paper.svg" width="270" alt="The sky of @sindresorhus"></picture></a>
  <a href="https://navesz.github.io/constellation/?login=torvalds"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/sky/sky-torvalds-phone.svg"><img src="docs/sky/sky-torvalds-phone-paper.svg" width="270" alt="The sky of @torvalds"></picture></a>
  <a href="https://navesz.github.io/constellation/?login=Navesz"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/sky/sky-navesz-phone.svg"><img src="docs/sky/sky-navesz-phone-paper.svg" width="270" alt="The sky of @Navesz"></picture></a>
</p>

- **@sindresorhus**: the ring is a single day. 87 of these 300 repositories were last pushed on 18 Sep 2026.
- **@torvalds**: `linux`, pushed the day before the reading, beside the center. The hollow star is the one he archived.
- **@Navesz**: 18 of 19 repositories were created in 2026, so one year takes most of the turn and is split into months.

## Put your sky in your README

You get what you see at the top of this page: a sheet for the light theme, one for the dark theme, and narrow ones that can be read on a phone.

**From the page.** Open your chart and choose *Use in a README*. It has a file to unpack next to your README, and the lines to paste.

**From a terminal.** It needs Node.js 22.13 or later and no installation.

```bash
git clone https://github.com/Navesz/constellation.git
cd constellation
npm run sky -- octocat --readme ../octocat/README.md
```

Put your username in place of `octocat`. The command saves four SVG files in `sky/`, next to that README, and prints the lines to paste. It does not change the README.

For a single file, give it a name instead: `npm run sky -- octocat sky.svg`. That is the poster; `--wide` and `--phone` are the other two sheets, `--paper` is the light one, `--still` has no motion, and `--lang pt-BR` writes in Portuguese.

<details>
<summary>Redraw it every week with GitHub Actions</summary>

The drawing is a snapshot, with its date printed on it. This workflow, saved as `.github/workflows/sky.yml` in the repository of your profile, draws it again every Monday:

```yaml
name: Sky

on:
  schedule:
    - cron: "23 5 * * 1"
  workflow_dispatch:

permissions:
  contents: write

jobs:
  draw:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          repository: Navesz/constellation
          path: constellation
      - uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7.0.0
        with:
          node-version: 22
      - run: npm run sky -- "$GITHUB_REPOSITORY_OWNER" --readme ../README.md
        working-directory: constellation
        env:
          GITHUB_TOKEN: ${{ github.token }}
      - run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add sky
          git diff --cached --quiet || git commit -m "Redraw the sky"
          git push
```

It runs the code on the `main` branch of this repository, with permission to write in yours. To run only a version you have read, add `ref:` with its commit under `repository:`.

</details>

## What is measured, and what is not

- The chart is one reading of GitHub's public API, and every age on it counts from that moment.
- Where 60 repositories or more were pushed in the last week, the scale of ages starts at an hour instead of a day, around a wider center. The printed ages move with it.
- On a crowded chart all the stars shrink together, and so do the ones in its legend.
- Forks and private repositories are left out. Above 300 repositories, the chart keeps the 300 with most stars and says so.
- The last push is the date GitHub gives. It counts every branch, not only the main one.
- Nothing on the chart says how good a repository is.

Below the chart, the page reads the rest of the profile: followers, merged pull requests, achievements, and a comparison with another account. Every number says where it comes from:

| Label on the page | What it means |
| --- | --- |
| measured from public data | GitHub's API gave the count. |
| minimum confirmed by the badge | The badge is visible, so the count is at least its threshold. |
| counter is not public | GitHub shows no number, so the page shows none. |
| source unavailable | The reading failed. It is never turned into a zero. |
| not read on this site | The live page never asks for the badges of this account, for the reason below. |

Two limits come from GitHub. It has no API for achievements, and a page on another site cannot read them from the profile, so the live page has the badges of the five example accounts only, from a stored reading with its date. It also answers only 60 requests an hour per network to people without a login.

## Run it

```bash
npm ci
npm run dev
```

Open `http://localhost:3000/?login=octocat`. This version has a small server, so it also reads the badges of any account and offers the same audit as JSON at `/api/audit?login=octocat`.

| Command | What it does |
| --- | --- |
| `npm test` | Builds the app and runs the tests. |
| `npm run build:pages` | Builds the static site of the live page in `.pages/out`. |
| `npm run check:screen` | Opens that site in an installed Chrome, without a window, and checks it in both languages. |
| `npm run pictures` | Draws the pictures of this README and the card of shared links again. |

The API is described in the [guide](https://navesz.github.io/constellation/docs/). The exports, the history kept in the browser and the rest of the behavior are described in Portuguese in [README.pt-BR.md](README.pt-BR.md).

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) has the workflow and the rules for the numbers, in Portuguese. Thanks to [@ElssoM](https://github.com/ElssoM) for the guide to honest co-authorship; everyone is in [CONTRIBUTORS.md](CONTRIBUTORS.md).

Code under [Apache-2.0](LICENSE). The lettering inside the charts is [Geist](https://github.com/vercel/geist-font), under the SIL Open Font License 1.1.
