import localforage from "localforage";

/**
 * Session-scoped storage for converted output blobs.
 *
 * IndexedDB, never localStorage: localStorage is synchronous, capped around
 * 5MB and string-only, so putting file blobs in it would both block the main
 * thread and fail on the first real photo.
 *
 * "Session-scoped" is enforced explicitly. IndexedDB survives a tab close,
 * which would leave a user's converted files sitting on disk long after they
 * stopped using the app — the opposite of the privacy promise. A marker in
 * sessionStorage (which genuinely dies with the tab) tells us on startup
 * whether this is a fresh session, and if so we wipe the store.
 */

const SESSION_MARKER = "omniconvert:session";

const store = localforage.createInstance({
  name: "omniconvert",
  storeName: "outputs",
  description: "Converted files for the current session only",
});

let readyPromise: Promise<void> | undefined;

/** Clears anything left behind by a previous session. Safe to call repeatedly. */
export function ensureSessionStore(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();

  if (!readyPromise) {
    readyPromise = (async () => {
      const isContinuingSession =
        window.sessionStorage.getItem(SESSION_MARKER) === "1";

      if (!isContinuingSession) {
        await store.clear();
        window.sessionStorage.setItem(SESSION_MARKER, "1");
      }
    })().catch(() => {
      // Private-browsing modes can reject IndexedDB entirely. Conversions
      // still work fully in memory, so this must never be fatal.
    });
  }

  return readyPromise;
}

export async function putOutput(key: string, blob: Blob): Promise<void> {
  await ensureSessionStore();
  try {
    await store.setItem(key, blob);
  } catch {
    // Quota exceeded on a big batch — the in-memory copy is still usable.
  }
}

export async function getOutput(key: string): Promise<Blob | null> {
  await ensureSessionStore();
  try {
    return await store.getItem<Blob>(key);
  } catch {
    return null;
  }
}

export async function removeOutputs(keys: string[]): Promise<void> {
  await ensureSessionStore();
  await Promise.all(keys.map((key) => store.removeItem(key).catch(() => {})));
}

export async function clearOutputs(): Promise<void> {
  await ensureSessionStore();
  await store.clear().catch(() => {});
}
