const PREFIX = "constellation:";

/** Anonymous GitHub quota is small, so a reading is reused for a few minutes in the same tab. */
export const SESSION_CACHE_MS = 5 * 60_000;

type SessionStore = Pick<Storage, "getItem" | "setItem">;

export function readSessionCache<T>(
  store: SessionStore | null,
  key: string,
  nowMs = Date.now(),
): T | null {
  try {
    const entry = JSON.parse(store?.getItem(PREFIX + key) ?? "null") as { at?: unknown; value?: T } | null;
    if (typeof entry?.at !== "number" || entry.value === undefined) return null;
    const age = nowMs - entry.at;
    return age >= 0 && age < SESSION_CACHE_MS ? entry.value : null;
  } catch {
    return null;
  }
}

export function writeSessionCache(
  store: SessionStore | null,
  key: string,
  value: unknown,
  nowMs = Date.now(),
) {
  try {
    store?.setItem(PREFIX + key, JSON.stringify({ at: nowMs, value }));
  } catch {
    // A full or blocked storage only means that the next visit reads GitHub again.
  }
}

export function sessionStore() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
