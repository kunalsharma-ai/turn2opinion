// Opt-in pagination for list endpoints. Without ?limit= a list is answered whole, exactly as before, so every
// existing caller keeps working. With it:
//   ?limit=50        at most 50 rows (1 to 1000)
//   &page=2          the second page of 50 (from 1), or &skip=50
//   &q=del           only rows whose label (or value / name) contains "del", any case (option lists)
// The number of rows before paging is sent in the X-Total-Count header.
export const MAX_LIMIT = 1000;

const int = (v) => {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) ? n : null;
};

/** { limit, skip, q } from a query string, or null when the caller did not ask for a page. */
export function pageParams(query = {}) {
    const limit = int(query.limit);
    if (limit == null || limit < 1) return null;
    const size = Math.min(limit, MAX_LIMIT);
    const page = int(query.page);
    const skip = page != null && page > 0 ? (page - 1) * size : Math.max(0, int(query.skip) ?? 0);
    const q = typeof query.q === "string" ? query.q.trim().toLowerCase() : "";
    return { limit: size, skip, q };
}

const text = (row) => (row && typeof row === "object" ? [row.label, row.value, row.name].filter((x) => x != null).join(" ") : String(row ?? ""));

/** One page of list for this request (the whole list when the request asks for no page). */
export function paginate(req, list) {
    const p = pageParams(req?.query);
    if (!p || !Array.isArray(list)) return list;
    const rows = p.q ? list.filter((row) => text(row).toLowerCase().includes(p.q)) : list;
    try {
        req.res?.set?.("X-Total-Count", String(rows.length));
    } catch {
        /* headers already sent: the page still goes out */
    }
    return rows.slice(p.skip, p.skip + p.limit);
}
