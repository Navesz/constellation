import {
  GitHubRequestError,
  completeSearch,
  fetchGitHubWithTimeout,
  githubFailureFromResponse,
} from "./github-request.ts";

/** One star: the public facts of a repository that the chart uses. */
export type SkyRepository = {
  name: string;
  description: string | null;
  stars: number;
  language: string | null;
  createdAt: string;
  pushedAt: string;
  archived: boolean;
};

export type SkyData = {
  login: string;
  /** Repositories on the chart, brightest first. Forks are never included. */
  repositories: SkyRepository[];
  /** Every public repository that is not a fork, including those left out. */
  total: number;
  /** When GitHub was read. Ages on the chart are measured from this moment. */
  readAt: string;
};

export const SKY_PAGE_SIZE = 100;
export const SKY_MAX_PAGES = 3;
export const SKY_MAX_REPOSITORIES = SKY_PAGE_SIZE * SKY_MAX_PAGES;

type GitHubRepositoryRow = {
  name?: unknown;
  description?: unknown;
  stargazers_count?: unknown;
  language?: unknown;
  created_at?: unknown;
  pushed_at?: unknown;
  archived?: unknown;
  fork?: unknown;
  private?: unknown;
};

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
const isoDate = (value: unknown) => {
  const date = typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
};

function skyRepository(row: GitHubRepositoryRow): SkyRepository | null {
  const name = text(row.name);
  const createdAt = isoDate(row.created_at);
  // A token can see more than the public does. Only what GitHub marks as public is drawn.
  if (!name || !createdAt || row.private !== false || row.fork !== false) return null;

  const pushedAt = isoDate(row.pushed_at);
  return {
    name,
    description: text(row.description),
    stars: typeof row.stargazers_count === "number" ? Math.max(0, row.stargazers_count) : 0,
    language: text(row.language),
    createdAt,
    // Empty repositories have no push, and imported history can predate the repository.
    pushedAt: pushedAt && pushedAt > createdAt ? pushedAt : createdAt,
    archived: row.archived === true,
  };
}

const byName = (first: SkyRepository, second: SkyRepository) =>
  first.name < second.name ? -1 : first.name > second.name ? 1 : 0;

export function brightestFirst(first: SkyRepository, second: SkyRepository) {
  return second.stars - first.stars
    || (first.pushedAt < second.pushedAt ? 1 : first.pushedAt > second.pushedAt ? -1 : 0)
    || byName(first, second);
}

export function skyRepositories(rows: unknown): SkyRepository[] {
  if (!Array.isArray(rows)) throw new GitHubRequestError("invalid-response");
  const unique = new Map<string, SkyRepository>();
  for (const row of rows) {
    const repository = row && typeof row === "object" ? skyRepository(row) : null;
    if (repository) unique.set(repository.name.toLowerCase(), repository);
  }
  return [...unique.values()].sort(brightestFirst);
}

/** The account name as its owner writes it, taken from the repositories themselves. */
function ownerLogin(rows: unknown[], login: string) {
  const owner = (rows[0] as { owner?: { login?: unknown } } | undefined)?.owner?.login;
  return typeof owner === "string" && owner.toLowerCase() === login.toLowerCase() ? owner : login;
}

function lastPage(response: Response) {
  const page = response.headers.get("link")?.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/)?.[1];
  return page ? Number(page) : 1;
}

export type SkyReadOptions = {
  fetcher?: typeof fetch;
  headers?: Record<string, string>;
  now?: () => Date;
};

/**
 * Reads the repositories of one account.
 *
 * Up to 300 public repositories come from the plain listing, which has a larger
 * anonymous quota. Beyond that the search keeps the 300 with most stars, because
 * the listing cannot sort by stars.
 */
export async function readSkyData(login: string, options: SkyReadOptions = {}): Promise<SkyData> {
  const { fetcher = fetch, headers = {}, now = () => new Date() } = options;

  async function read(url: string) {
    const response = await fetchGitHubWithTimeout(url, { headers }, undefined, fetcher);
    if (!response.ok) throw githubFailureFromResponse(response);
    try {
      return { response, body: await response.json() as unknown };
    } catch (error) {
      throw new GitHubRequestError("invalid-response", response.status, { cause: error });
    }
  }

  const user = encodeURIComponent(login);
  const listing = (page: number) =>
    `https://api.github.com/users/${user}/repos?sort=pushed&per_page=${SKY_PAGE_SIZE}&page=${page}`;
  const first = await read(listing(1));
  const pages = lastPage(first.response);
  const readAt = now().toISOString();

  if (pages <= SKY_MAX_PAGES) {
    const rest = await Promise.all(
      Array.from({ length: pages - 1 }, (_, index) => read(listing(index + 2))),
    );
    const bodies = [first, ...rest].map(({ body }) => body);
    if (!bodies.every(Array.isArray)) throw new GitHubRequestError("invalid-response");
    const rows = bodies.flat();
    const repositories = skyRepositories(rows);
    return { login: ownerLogin(rows, login), repositories, total: repositories.length, readAt };
  }

  const search = (page: number) => `https://api.github.com/search/repositories?q=${
    encodeURIComponent(`user:${login} fork:false`)
  }&sort=stars&order=desc&per_page=${SKY_PAGE_SIZE}&page=${page}`;
  const rows: unknown[] = [];
  let total = 0;
  for (let page = 1; page <= SKY_MAX_PAGES; page += 1) {
    const { body } = await read(search(page));
    const result = body as { total_count?: unknown; items?: unknown } | null;
    if (typeof result?.total_count !== "number" || !Array.isArray(result.items)) {
      throw new GitHubRequestError("invalid-response");
    }
    completeSearch(result);
    total = result.total_count;
    rows.push(...result.items);
    if (rows.length >= total || result.items.length < SKY_PAGE_SIZE) break;
  }
  const repositories = skyRepositories(rows);
  return {
    login: ownerLogin(rows, login),
    repositories,
    total: Math.max(total, repositories.length),
    readAt,
  };
}
