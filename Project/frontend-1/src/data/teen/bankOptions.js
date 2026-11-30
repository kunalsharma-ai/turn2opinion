// Guardian onboarding questions whose options come from the live question bank (issue #63), the way the
// member profiles read them: GET /api/v1/option/<question name> (public, read-only). The question names and
// the stored option values are the bank's sync keys and never change; only the list is refreshed. The options
// built into parentProfiling.js stay as the fallback when the request fails or the bank has none.
import { api } from "../../utils/api.js";

/** Questions read from the bank: employment status of the parent / guardian. */
export const BANK_LIVE = ["teen-s001"];

const cache = new Map();

/** [[label, value]] from /api/v1/option/:name, active ones in the bank's order; [] when there are none. */
export function bankOptions(name) {
  if (!cache.has(name)) {
    const p = api
      .get(`/api/v1/option/${encodeURIComponent(name)}`, { timeoutMs: 10000 })
      .then((r) =>
        (Array.isArray(r?.data) ? r.data : [])
          .filter((o) => o && o.isActive !== false && o.isDeleted !== true)
          .map((o, i) =>
            typeof o === "string"
              ? { label: o, value: o, k: i }
              : {
                  label: o.label ?? o.value,
                  value: o.value ?? o.label,
                  k: Number.isFinite(o.sortOrder) ? o.sortOrder : i,
                },
          )
          .filter((o) => o.value != null && o.value !== "")
          .sort((x, y) => x.k - y.k)
          .map((o) => [String(o.label), String(o.value)]),
      )
      .catch(() => {
        cache.delete(name);
        return [];
      });
    cache.set(name, p);
  }
  return cache.get(name);
}

/**
 * Swap the built-in options of every BANK_LIVE question in `sections` for the bank's list. Resolves true when
 * anything changed, so the page can redraw. Emoji of the built-in options are kept where the value matches.
 */
export async function liveBankOptions(sections) {
  const qs = (sections || [])
    .flatMap((s) => s.qs || [])
    .filter((q) => BANK_LIVE.includes(q.n));
  const lists = await Promise.all(qs.map((q) => bankOptions(q.n)));
  let changed = false;
  qs.forEach((q, i) => {
    const list = lists[i];
    if (!list.length) return;
    const emoji = new Map((q.o || []).map((o) => [o[1], o[2]]));
    q.o = list.map(([l, v]) => (emoji.get(v) ? [l, v, emoji.get(v)] : [l, v]));
    changed = true;
  });
  return changed;
}
