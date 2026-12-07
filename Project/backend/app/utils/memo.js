// A small in-process cache for hot read-only lookups (question bank, option lists).
// - memo(key, ttlMs, fn): the value fn() resolved to, kept for ttlMs. Calls for the same key while fn() is still
//   running share its promise, so a burst of identical requests runs the database query once.
// - A failed fn() is not kept: the next call asks again.
// - clearMemo(prefix): forget every key starting with prefix (all keys without one). Writes to the question bank
//   call it (routes/index.js), so an admin edit shows straight away on this server.
// - keep(value) (optional) decides whether a value is kept; a value it refuses is handed back but not stored.
// - At most MAX keys are kept; the oldest is dropped first. Values are shared: callers must not change them.

const MAX = 2000;
const store = new Map(); // key -> { at, ttl, value?, promise? }

export function memo(key, ttlMs, fn, { keep } = {}) {
    const now = Date.now();
    const hit = store.get(key);
    if (hit) {
        if (hit.promise) return hit.promise;
        if (now - hit.at < hit.ttl) return Promise.resolve(hit.value);
        store.delete(key);
    }
    const entry = { at: now, ttl: ttlMs };
    entry.promise = Promise.resolve()
        .then(fn)
        .then(
            (value) => {
                // a clearMemo() while fn() ran removed this entry: hand the value back without keeping it
                if (store.get(key) === entry && keep && !keep(value)) store.delete(key);
                else if (store.get(key) === entry) {
                    entry.value = value;
                    entry.at = Date.now();
                    delete entry.promise;
                }
                return value;
            },
            (error) => {
                if (store.get(key) === entry) store.delete(key);
                throw error;
            }
        );
    store.set(key, entry);
    while (store.size > MAX) store.delete(store.keys().next().value);
    return entry.promise;
}

export function clearMemo(prefix = "") {
    if (!prefix) return store.clear();
    for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key);
}

/** For tests: how many keys are kept. */
export const memoSize = () => store.size;
