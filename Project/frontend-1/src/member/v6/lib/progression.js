// Profile locking and unlocking (v6 rules), on the member's real profile list. Profiles only: real surveys
// (GET /me/survey) never come through here, they live on /member/surveys/ and are gated there.
//   - PRIMARY profiles (Profile.primary, or the default slugs Basic, Educational, Financial, Professional) come
//     first, in the panel's sort order. Only the first unfinished primary profile is open; the next opens
//     when it is complete.
//   - Every OTHER profile stays locked until every primary profile is complete, then they all open together.
//   - Completed profiles are always open (to update answers).
// Every item is a profile (kind 'profile'); `tier` says which group it is in: 'primary' or 'other'.
// Completion is the API's status (100 = complete). Started = some answers saved.
// The page calls setModel() with the current list on every render; the popups read it back.
let model = { list: [], cat: 'b2c' };

/** profile -> the item shape the v6 components use: { p: { c, s, n, q }, i, slug, kind, tier, n, src } */
export function setModel(primary, others, cat = 'b2c') {
  const mk = (src, tier) => ({ p: { c: cat, s: src.slug, n: src.name, q: src.questions || 0 }, i: 0, slug: src.slug, kind: 'profile', tier, n: 0, src });
  const list = [...primary.map((x) => mk(x, 'primary')), ...others.map((x) => mk(x, 'other'))];
  list.forEach((x, k) => { x.i = k; x.n = k; });
  model = { list, cat };
  return list;
}
export const itemsOf = () => model.list;
export const primaryOf = () => model.list.filter((x) => x.tier === 'primary');
export const othersOf = () => model.list.filter((x) => x.tier === 'other');
export const itemByIndex = (i) => model.list[i] || null;

const statusOf = (x) => {
  const c = x.src.completion || 0;
  if (c >= 100) return { st: 'done', pct: 100 };
  if (x.src.started) return { st: 'prog', pct: Math.max(1, Math.min(99, c)) };
  return { st: 'new', pct: 0 };
};

/** st: 'done' | 'prog' | 'open' | 'locked'; why (locked): { type: 'about' | 'prev', need: item }
 *  aboutDone: every primary profile is complete; nextAbout: the primary profile to do next; nextOther: the first
 *  unfinished other profile (once they are open). */
export function stateOf() {
  const list = model.list, out = new Map();
  let aboutDone = true, firstOpenAbout = null;
  for (const x of list.filter((y) => y.tier === 'primary')) {
    const s = statusOf(x);
    if (s.st === 'done') { out.set(x.i, s); continue; }
    aboutDone = false;
    if (!firstOpenAbout) { firstOpenAbout = x; out.set(x.i, { st: s.st === 'prog' ? 'prog' : 'open', pct: s.pct }); }
    else out.set(x.i, { st: 'locked', pct: 0, why: { type: 'about', need: firstOpenAbout } });
  }
  let prevOpen = null;
  for (const x of list.filter((y) => y.tier === 'other')) {
    const s = statusOf(x);
    if (s.st === 'done') { out.set(x.i, s); continue; }
    if (!aboutDone) { out.set(x.i, { st: 'locked', pct: 0, why: { type: 'about', need: firstOpenAbout } }); continue; }
    // all open at once; prevOpen is the first unfinished one (the "next step" suggestion)
    if (!prevOpen) prevOpen = x;
    out.set(x.i, { st: s.st === 'prog' ? 'prog' : 'open', pct: s.pct });
  }
  return { map: out, aboutDone, nextAbout: firstOpenAbout, nextOther: prevOpen };
}
export function canOpen(i) {
  const st = stateOf().map.get(i);
  return !!st && st.st !== 'locked';
}
export function nextItem() {
  const S = stateOf();
  return S.nextAbout || S.nextOther || null;
}
