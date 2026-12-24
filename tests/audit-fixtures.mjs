import { auditProfile } from "../lib/github-audit.ts";
import { GitHubRequestError } from "../lib/github-request.ts";

/**
 * Invented accounts that, between them, make the audit say every kind of
 * sentence it knows: measured, minimum, private, historical, discovered and lost.
 */
export const ACCOUNTS = {
  "polar-lights": {
    user: {
      name: "Aurora Polaris",
      bio: "Small tools for long nights.",
      followers: 18_400,
      following: 9,
      public_repos: 31,
    },
    merged: 40,
    repository: { name: "night-sky", description: "Star charts | for the terminal", stars: 2_700, forks: 3_100 },
    badges: [
      { name: "Pull Shark", slug: "pull-shark", tier: 1 },
      { name: "Quickdraw", slug: "quickdraw", tier: 1 },
      { name: "Galaxy Brain", slug: "galaxy-brain", tier: 1 },
      { name: "Arctic Code Vault Contributor", slug: "arctic-code-vault-contributor", tier: 1 },
      { name: "Heart On Your Sleeve", slug: "heart-on-your-sleeve", tier: 2 },
    ],
  },
  "quiet-comet": {
    user: { name: null, bio: null, followers: 1, following: 0, public_repos: 0 },
    merged: 5_000,
    repository: null,
    badges: [],
  },
  "lost-signal": {
    user: { name: "Lost Signal", bio: "Two of three sources fail.", followers: 13, following: 10, public_repos: 2 },
    merged: "limited",
    repository: "broken",
    badges: "timeout",
  },
};

export const AUDITED_AT = "2026-12-24T03:04:05.000Z";

/** What api.github.com would say about an invented account. */
export function githubAnswer(login, account, url) {
  if (url.includes("/search/repositories")) {
    if (account.repository === "broken") return new Response("broken", { status: 503 });
    const { name, description, stars, forks } = account.repository ?? {};
    return Response.json({
      total_count: account.repository ? 1 : 0,
      items: account.repository
        ? [{
            name,
            description,
            stargazers_count: stars,
            forks_count: forks,
            html_url: `https://github.com/${login}/${name}`,
          }]
        : [],
    });
  }
  if (url.includes("/search/issues")) {
    return account.merged === "limited"
      ? new Response("limited", { status: 403, headers: { "x-ratelimit-reset": "2208988800" } })
      : Response.json({ total_count: account.merged });
  }
  return Response.json({
    login,
    avatar_url: "https://avatars.githubusercontent.com/u/583231",
    html_url: `https://github.com/${login}`,
    ...account.user,
  });
}

/** Runs the real audit over an invented account; nothing leaves the test. */
export function auditAccount(login, options = {}) {
  const account = ACCOUNTS[login];
  return auditProfile(login, {
    fetcher: async (input) => githubAnswer(login, account, String(input)),
    readAchievements: async () => {
      if (account.badges === "timeout") throw new GitHubRequestError("timeout");
      return account.badges;
    },
    now: () => new Date(AUDITED_AT),
    ...options,
  });
}
