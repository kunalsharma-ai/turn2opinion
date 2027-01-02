// The v6 question screen on the member area's real questions.
// Layout from the v6 design: one sticky flow bar (Dashboard · item · journey track · Question n of N · +50/+1)
// and ONE question per card on the item's own world background. Opening lands straight on a question:
// a new profile on its first question, a started one on its first unanswered question.
// Data and saving are unchanged from the member area (see ../questions.js):
//   - saved answers load once with POST /api/v1/me
//   - a profile saves page by page with PATCH /api/v1/me/profile, when the member leaves a page's last question
//   - a Turn2Opinion survey saves once at the end with PATCH /api/v1/me/survey { ...answers, respID }; the server keeps
//     them on that survey's own response, apart from profile answers (a survey never changes a profile answer)
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { actions } from '../../data/source.js';
import { useMe } from '../../data/MemberData.jsx';
import { Counter, useToast } from '../../components/ui.jsx';
import { t as mt } from '../../i18n/t.js';
import { Icon } from './Icon.jsx';
import { profileEmoji, qEmoji } from '../lib/emoji.js';
import { finePointer, reducedMotion } from '../lib/fx.js';
import { POINTS_PER_ITEM } from '../lib/rewards.js';
import { sound } from '../lib/uisound.js';
import { themeId, themeOf, kind as fieldKind, EXCL } from '../lib/present.js';
import { Tiles, Binary, Rows, Scale, Levels } from './fields/Choice.jsx';
import { Multi } from './fields/Multi.jsx';
import ComboBox from './fields/ComboBox.jsx';
import MultiCombo from './fields/MultiCombo.jsx';
import TextField from './fields/TextField.jsx';
import { SOCIAL_NETS } from '../lib/validate/social.js';
import { t, nf } from '../i18n/index.js';
import { CHOICE, dateOnly, filled, hiddenNow, loadOptions, loadQuestion, matchOption, maxHint, moneyLabel, needsOf, normalise6, sortMoney, safeHtml, specFor, specifyLabel, validate6, withExtras } from '../questions.js';

const SOCIAL_Q = /^social-media-(instagram|facebook|linkedin|youtube|x)$/;

// Question types that can't be answered on this screen (a file upload): never shown, never saved as answered.
const NEVER_BLANK = ['document', 'file'];

const multi = (q) => q.type === 'multiselect' || q.type === 'checkbox';

/**
 * kind: 'profile' | 'survey'
 * source: profile { slug, name, pages } or opened survey { name, slug, pages, description, thankyou, respID }
 * onHome(): back to the dashboard (answers are already saved page by page)
 * onSaveClose(): a profile was saved part-way with "Save & close" (no points until it is complete)
 * onDone({ first }): a profile was completed (first = it was not complete before)
 */
// The detail fields of each payment method (option values of `payment-method`), as in PaymentMethods.jsx.
const PAY_FIELDS = [
  [/amazon/i, ['payment-method-amazon']],
  [/paypal/i, ['payment-method-paypal']],
  [/upi|unified payment/i, ['payment-method-upi']],
  [/wire|bank/i, ['payment-method-bank-name', 'payment-method-bank-ifsc', 'payment-method-bank-account']]
];
const payFieldFor = (v) => PAY_FIELDS.filter(([re]) => (Array.isArray(v) ? v : [v]).some((x) => re.test(String(x || '')))).flatMap(([, f]) => f);

export default function Flow({ kind, source, wasDone, onHome, onDone, onSaveClose }) {
  const me = useMe();
  const toast = useToast();
  const pages = useMemo(() => (source.pages || []).filter((p) => Array.isArray(p) && p.length > 1), [source.pages]);
  const all = useMemo(() => [...new Set(pages.flatMap((p) => p.slice(1)))], [pages]);
  // issue #75: questions the server still counts as unanswered, although the screen may show an answer (for example a
  // value read from the member's account): asked again, so saving them lets the profile reach 100%
  const pend = useMemo(() => new Set(kind === 'profile' ? source.pending || [] : []), [kind, source.pending]);
  const [values, setValues] = useState({});
  const [saved, setSaved] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [page, setPage] = useState(null);
  const [cur, setCur] = useState(null); // question name, or a marker: '<first>' '<last>' '<open>'
  const [dir, setDir] = useState(1);
  const [qKey, setQKey] = useState(0);
  const [err, setErr] = useState(null);
  const [shake, setShake] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  // profile credits the server returned during this visit (each profile is credited once, server side)
  const credit = useRef([]);
  const [done, setDone] = useState(false);
  const [defs, setDefs] = useState({});
  const [opts, setOpts] = useState({});
  const [notice, setNotice] = useState(null); // v6 "please check this answer" (soft) notice
  const ack = useRef({}); // soft notices the member confirmed: { question: code }
  const raw = useRef({}); // text typed in a dropdown without picking an option
  const lastV = useRef(undefined); // the answer just picked (state updates after the pick handler)
  const [guess, setGuess] = useState('');
  useEffect(() => {
    let live = true;
    actions
      .country()
      .then((c) => live && c && setGuess(String(c).toUpperCase()))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const alive = useRef(true);
  const timer = useRef(0);
  const shownAt = useRef(0);
  // v6 sounds: every answer is voiced in the item's own world (sound.click), sections end with a tick
  const world = themeId({ s: source.slug || '' });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  // saved answers for every question (one call). A survey starts empty: its answers are its own (kept on the
  // survey's response), never copied from the member's profile answers.
  useEffect(() => {
    let live = true;
    if (!all.length || kind === 'survey') {
      setLoaded(true);
      return undefined;
    }
    actions
      .answers(all)
      .then((d) => {
        if (!live) return;
        const v = {};
        all.forEach((n) => {
          // dates come back as a full date-time: keep the "YYYY-MM-DD" the date field works with
          if (d && filled(d[n]) && n !== 'age') v[n] = dateOnly(d[n]);
          if (d && filled(d[`${n}_specify`])) v[`${n}_specify`] = d[`${n}_specify`];
        });
        setValues(v);
        setSaved(d || {});
      })
      .catch(() => {})
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [all, kind]);

  // land on the first page with an unanswered question (a completed profile opens at the start)
  useEffect(() => {
    if (!loaded || page !== null) return;
    // a student whose Education profile is complete but has study questions open lands on those
    const study = wasDone && source.studentLeft > 0;
    const i = wasDone && !study ? -1 : pages.findIndex((pg) => pg.slice(1).some((n) => (study ? n.startsWith('student-') && !filled(saved[n]) : !filled(saved[n]) || pend.has(n))));
    setPage(i < 0 ? 0 : i);
    setCur((wasDone && !study) || i < 0 ? '<first>' : '<open>');
  }, [loaded, page, pages, saved, wasDone]);

  // a question listed twice on a page (it happens in the question bank) is asked once
  const names = useMemo(() => (page != null ? [...new Set(pages[page]?.slice(1) || [])] : []), [page, pages]);

  // every question's definition (cached), so "Question n of N" counts only questions that apply. Asked at once,
  // alongside the saved answers, instead of after them: the first question shows sooner.
  useEffect(() => {
    all.forEach((n) => {
      if (defs[n] !== undefined) return;
      loadQuestion(n).then((q) => alive.current && setDefs((d) => (d[n] !== undefined ? d : { ...d, [n]: q })));
    });
  }, [all]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    names.forEach((n) => {
      if (defs[n] !== undefined) return;
      loadQuestion(n).then((q) => alive.current && setDefs((d) => ({ ...d, [n]: q })));
    });
  }, [names.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  // A question whose parent is answered in ANOTHER profile (e.g. children ← havechild): read that answer once,
  // so the follow-up shows instead of being skipped. Only read here, never saved from this page.
  const askedParents = useRef(new Set());
  useEffect(() => {
    const need = names
      .map((n) => defs[n]?.parent)
      .filter((pn) => pn && !all.includes(pn) && !(pn in values) && !askedParents.current.has(pn));
    if (!need.length) return;
    need.forEach((pn) => askedParents.current.add(pn));
    actions
      .answers(need)
      .then((d) => {
        if (!alive.current || !d) return;
        const v = {};
        need.forEach((pn) => filled(d[pn]) && (v[pn] = d[pn]));
        if (Object.keys(v).length) setValues((prev) => ({ ...v, ...prev }));
      })
      .catch(() => {});
  }, [defs, names.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  // what the v6 validators read: every answer plus the member's country, age group and the saved value
  const ctxFor = (qq) => {
    const A = { ...values };
    const c = A.country || me?.address?.country || '';
    A.country = c ? String(c).toUpperCase() : '';
    A.dob = filled(A.dob) ? dateOnly(A.dob) : me?.dob ? String(me.dob).slice(0, 10) : A.dob;
    // phones are kept as digits; the validators compare E.164 ("+<code><number>")
    Object.values(defs).forEach((d) => d && d.type === 'phone' && filled(A[d.name]) && (A[d.name] = '+' + String(A[d.name]).replace(/\D/g, '')));
    return { A, country: A.country, state: A.state, category: me?.type === 'teen' ? 'minor' : 'b2c', prev: qq ? dateOnly(saved[qq.name]) : undefined, guess };
  };
  const optKey = (q) => `${q.name}::${q.parent ? JSON.stringify(values[q.parent] ?? null) : ''}${q.needs?.length ? JSON.stringify(needsOf(q, values)) : ''}`;
  useEffect(() => {
    names.forEach((n) => {
      const q = defs[n];
      if (!q) return;
      const key = optKey(q);
      if (opts[key] !== undefined) return;
      setOpts((o) => ({ ...o, [key]: 'loading' }));
      loadOptions(q, q.parent ? values[q.parent] : undefined, q.needs?.length ? needsOf(q, values) : undefined)
        .then((r) => alive.current && setOpts((o) => ({ ...o, [key]: r ?? (CHOICE.includes(q.type) ? [] : null) })))
        .catch(() => alive.current && setOpts((o) => ({ ...o, [key]: CHOICE.includes(q.type) ? [] : null })));
    });
  }); // one request per question and parent answer (cached in opts)

  // a saved choice answer written with other capitals than its option ("male" / "Male") is matched to the option,
  // so it shows as picked and passes the check instead of blocking Continue
  useEffect(() => {
    const fix = {};
    names.forEach((n) => {
      const d = defs[n];
      const o = d && CHOICE.includes(d.type) ? opts[optKey(d)] : null;
      if (!Array.isArray(o) || !filled(values[n])) return;
      const mv = matchOption(values[n], withExtras(d, o));
      if (JSON.stringify(mv) !== JSON.stringify(values[n])) fix[n] = mv;
    });
    if (Object.keys(fix).length) setValues((p) => ({ ...p, ...fix }));
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Is a question on this page asked? 'show' | 'hide' | 'wait' (its definition or options are still loading).
  // A question is shown as soon as IT is known: the card no longer waits for every question on the page
  // (Basic has 19, each with its own requests), which kept it on the loading skeleton for a long time.
  const vis = (n, seen) => {
    const q = defs[n];
    if (q === undefined) return 'wait';
    if (!q) return 'hide';
    if (q.name === 'alternate-phone-whatsapp') return 'hide';
    if (q.name === 'alternate-phone' && !filled(values.phone)) return 'hide';
    if (q.parent && !chainOpen(q, seen)) return 'hide';
    if (hiddenNow(q, values)) return 'hide'; // a student is not asked about work
    // payment details: only the fields for the method the member chose (same split as My account)
    if (q.parent === 'payment-method' && !payFieldFor(values['payment-method']).includes(q.name)) return 'hide';
    if (NEVER_BLANK.includes(q.type)) return 'hide';
    if (CHOICE.includes(q.type)) {
      const o = opts[optKey(q)];
      if (o === undefined || o === 'loading') return 'wait';
      return Array.isArray(o) && o.length > 0 ? 'show' : 'hide';
    }
    // every other question (text, email, number, phone, date, textarea, address...) is asked as typed text. Before,
    // types outside a short list (e.g. "email") were hidden, saved empty, and the profile counted as complete
    // without the member seeing them. A text question's validation rule only checks the answer, so it is not
    // waited for here (Continue waits for it when it is still loading).
    return 'show';
  };
  /** A follow-up is asked only while its whole chain is: its parent is answered AND the parent itself is asked.
   *  A parent hidden by its own parent (or with nothing to pick) hides every question below it, so a stale saved
   *  answer of a hidden parent no longer brings its follow-ups back. Parents asked in another profile only need
   *  their answer (their own chain is that profile's business). */
  function chainOpen(q, seen = new Set()) {
    const pn = q.parent;
    if (!pn) return true;
    if (!filled(values[pn])) return false;
    if (seen.has(pn)) return true; // a loop in the bank: stop here
    seen.add(pn);
    const pd = defs[pn];
    if (pd === null) return false; // the parent question does not exist (any more): nothing below it is asked
    if (pd === undefined) return true; // still loading (or asked elsewhere): its own card waits for it
    if (names.includes(pn)) return vis(pn, seen) !== 'hide';
    return chainOpen(pd, seen);
  }
  /** Every question below this one in its chain (children, their children...), from the definitions known. */
  function descendants(name) {
    const out = new Set();
    const walk = (pn) => {
      const d0 = defs[pn];
      const kids = new Set(d0?.children || []);
      Object.values(defs).forEach((d) => d && d.parent === pn && kids.add(d.name));
      kids.forEach((k) => {
        if (out.has(k) || k === name) return;
        out.add(k);
        walk(k);
      });
    };
    walk(name);
    return out;
  }
  const visible = names.filter((n) => vis(n) === 'show').map((n) => defs[n]);
  const pageReady = names.length > 0 && names.every((n) => vis(n) !== 'wait');
  /** The next question to ask from names[from] in direction step: a name, 'wait' (not known yet) or null (none). */
  const scan = (from, step, unanswered) => {
    for (let i = from; i >= 0 && i < names.length; i += step) {
      const st = vis(names[i]);
      if (st === 'wait') {
        // an answered question would be passed over anyway; going back, the earlier questions are already known
        if (step < 0 || (unanswered && filled(values[names[i]]) && !pend.has(names[i]))) continue;
        return 'wait';
      }
      if (st === 'show' && (!unanswered || !filled(values[names[i]]) || pend.has(names[i]))) return names[i];
    }
    return null;
  };

  // resolve the landing markers as soon as the first question to show is known
  useEffect(() => {
    if (!cur || !cur.startsWith('<') || page === null) return;
    let pick = cur === '<last>' ? scan(names.length - 1, -1) : scan(0, 1, cur === '<open>');
    if (pick === 'wait') return;
    // a started page where everything is answered opens on its first question
    if (!pick && cur === '<open>') pick = scan(0, 1);
    if (pick === 'wait' || (!pick && !pageReady)) return;
    if (pick) {
      setCur(pick);
      setQKey((k) => k + 1);
      shownAt.current = Date.now();
      return;
    }
    // nothing to ask on this page (all hidden): record it as answered (so the profile can reach 100%), then
    // move on in the same direction
    if (kind === 'profile' && dir >= 0) {
      const hv = hiddenValues();
      if (Object.keys(hv).length) actions.saveProfile(hv).then(() => alive.current && setSaved((sv) => ({ ...sv, ...hv }))).catch(() => {});
    }
    if (dir < 0 && page > 0) {
      setPage(page - 1);
      setCur('<last>');
    } else if (page < pages.length - 1) {
      setPage(page + 1);
      setCur('<first>');
    } else finish();
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const idx = visible.findIndex((q) => q.name === cur);
  const q = idx >= 0 ? visible[idx] : null;
  // "Question n of N" starts from the same number as the profile's card and only goes DOWN, when a question turns
  // out not to apply. A follow-up whose parent is still to come in this profile counts until that answer skips
  // it (before, the total started lower than the card, e.g. 18 vs 19, and grew as follow-ups appeared). A
  // follow-up of a question asked in another profile that has no answer is never asked, so it never counts.
  const curAt = all.indexOf(cur);
  const applies = (n) => {
    const d = defs[n];
    if (d === undefined) return true;
    if (!d || d.name === 'alternate-phone-whatsapp' || NEVER_BLANK.includes(d.type)) return false;
    const parent = d.parent || (n === 'alternate-phone' ? 'phone' : null); // the second phone follows the first
    if (parent && !filled(values[parent])) {
      const pAt = all.indexOf(parent);
      return pAt >= 0 && (curAt < 0 || pAt >= curAt);
    }
    if (names.includes(n)) return vis(n) !== 'hide';
    // a student question of a page already passed that had nothing to pick was not asked
    return !(d.needs?.length && Array.isArray(opts[optKey(d)]) && !opts[optKey(d)].length);
  };
  const beforeNames = [...new Set(pages.slice(0, page || 0).flatMap((p) => p.slice(1)))].filter((n) => !names.includes(n));
  const total = Math.max(1, all.filter(applies).length);
  const at = names.indexOf(cur);
  const pos = Math.min(total, beforeNames.filter(applies).length + (at > 0 ? names.slice(0, at).filter(applies).length : 0) + 1);
  const pct = done ? 100 : Math.round(((pos - 1) / total) * 100);
  const lastPage = page === pages.length - 1;
  const lastQ = lastPage && q != null && scan(at + 1, 1) === null;

  const show = (name, d) => {
    clearTimeout(timer.current);
    setErr(null);
    setNotice(null);
    lastV.current = undefined;
    setShake(false);
    setDir(d);
    setCur(name);
    setQKey((k) => k + 1);
    shownAt.current = Date.now();
  };

  const setValue = useCallback(
    (qq, v) => {
      if (CHOICE.includes(qq.type)) sound.click(world, Array.isArray(v) ? 'toggle' : 'pick');
      setValues((prev) => {
        const next = { ...prev, [qq.name]: v };
        // a new answer clears every follow-up below it (children and their children), not only the first level
        descendants(qq.name).forEach((n) => {
          if (n in next) next[n] = Array.isArray(next[n]) ? [] : null;
        });
        return next;
      });
      setErr(null);
      setNotice(null);
    },
    [defs, world] // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Questions on this page that are not shown (their parent's answer hides them): saved empty, so the
   *  backend's completion count (answer saved for every applicable question) can reach 100%. */
  function hiddenValues() {
    const out = {};
    names.forEach((n) => {
      if (visible.some((x) => x.name === n)) return;
      // a file upload can't be answered here: never record it as answered-empty (that would complete the profile)
      if (defs[n] && NEVER_BLANK.includes(defs[n].type)) return;
      // a follow-up whose chain is closed (its parent is unanswered or itself hidden) is removed: saved empty
      if (defs[n] && defs[n].parent && !chainOpen(defs[n])) out[n] = multi(defs[n]) ? [] : null;
      else if (n in values) out[n] = values[n];
      else if (filled(saved[n]) && !pend.has(n)) return;
      else out[n] = defs[n] && multi(defs[n]) ? [] : null;
    });
    return out;
  }

  function pageValues() {
    const out = {};
    visible.forEach((x) => {
      out[x.name] = x.name === q?.name ? normalise6(x, values, ctxFor(x)) ?? null : values[x.name] ?? (multi(x) ? [] : null);
      if (filled(values[`${x.name}_specify`])) out[`${x.name}_specify`] = values[`${x.name}_specify`];
    });
    return { ...hiddenValues(), ...out };
  }

  async function finish() {
    if (kind === 'survey') {
      setBusy(true);
      try {
        const allVals = {};
        all.forEach((n) => {
          if (n in values) allVals[n] = values[n];
          if (filled(values[`${n}_specify`])) allVals[`${n}_specify`] = values[`${n}_specify`];
        });
        await actions.saveSurvey(allVals, source.respID, { slug: source.slug, title: source.name, points: source.points });
        if (!alive.current) return;
        setDone(true);
        onDone?.({ first: true, credited: credit.current });
      } catch (e) {
        toast(e?.message && e.message !== 'error' ? e.message : mt('qz.saveErr'), 'error');
      } finally {
        if (alive.current) setBusy(false);
      }
      return;
    }
    onDone?.({ first: !wasDone, credited: credit.current });
  }

  function fail(text) {
    sound.click(world, 'warn');
    setErr(text);
    setShake(false);
    requestAnimationFrame(() => setShake(true));
    document.getElementById('qi')?.focus();
  }

  /** The account's mobile, once saved, is changed on My account or by support, never here. */
  const isLockedPhone = (x) => x.name === 'phone' && filled(saved.phone);

  async function next() {
    if (busy || !q) return;
    clearTimeout(timer.current);
    const o = opts[optKey(q)];
    const ctx = ctxFor(q);
    // a saved phone is locked here, so it never holds the member back: they could not correct it
    const r = isLockedPhone(q) ? null : validate6(q, values, CHOICE.includes(q.type) ? withExtras(q, o) : o, ctx, raw.current[q.name]);
    if (r && r.level === 'block') return fail(r.text);
    if (r && r.level === 'soft' && ack.current[q.name] !== r.code) {
      // unusual but possible: shown once, Continue again (or "Yes, it's correct") accepts it
      sound.click(world, 'warn');
      ack.current[q.name] = r.code;
      return setNotice(r);
    }
    const nv = normalise6(q, values, ctx);
    if (nv !== values[q.name]) setValues((p) => ({ ...p, [q.name]: nv }));
    if (specifyLabel(q, values[q.name], withExtras(q, o)) && !filled(values[`${q.name}_specify`])) return fail(mt('qz.specify.req'));
    // wait for this question's own rule, or for the next question (it may depend on this answer), to be known
    if (waiting()) return setPending(true);
    const nx = scan(at + 1, 1);
    if (nx) {
      // a profile keeps each answer as it goes (the page is also saved in full at its end), so leaving halfway
      // through a long page like Basic no longer loses the answers given so far
      if (kind === 'profile') actions.saveProfile(stepValues(q, nv)).catch(() => {});
      sound.click(world, 'next');
      return show(nx, 1);
    }
    sound.prime();
    // end of the page: a profile saves this page now
    setBusy(true);
    try {
      if (kind === 'profile') {
        const pv = pageValues();
        const got = await actions.saveProfile(pv);
        if (Array.isArray(got)) credit.current.push(...got);
        if (!alive.current) return;
        setSaved((s) => ({ ...s, ...pv }));
      }
      if (lastPage) {
        await finish();
      } else {
        sound.tick();
        setDir(1);
        setErr(null);
        setPage(page + 1);
        setCur('<first>');
      }
    } catch (er) {
      toast(er?.message && er.message !== 'error' ? er.message : mt('qz.saveErr'), 'error');
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  /** Save & close (profiles): keeps every answer given so far on this page, including the one on screen when it
   *  passes its check, then goes back. The profile stays "in progress"; its points are credited by the server only
   *  when it reaches 100 % (once, see backend utils/profileRewards.js), never for a partly filled profile. */
  async function saveClose() {
    if (busy) return;
    clearTimeout(timer.current);
    setBusy(true);
    try {
      const out = { ...hiddenValues() };
      visible.forEach((x) => {
        if (!filled(values[x.name])) return;
        if (x.name === q?.name) {
          const r = validate6(x, values, CHOICE.includes(x.type) ? withExtras(x, opts[optKey(x)]) : opts[optKey(x)], ctxFor(x), raw.current[x.name]);
          if (r && r.level === 'block') return; // an unfinished answer on screen is not kept
          out[x.name] = normalise6(x, values, ctxFor(x));
        } else out[x.name] = values[x.name];
        if (filled(values[`${x.name}_specify`])) out[`${x.name}_specify`] = values[`${x.name}_specify`];
      });
      if (Object.keys(out).length) {
        const got = await actions.saveProfile(out);
        if (Array.isArray(got)) credit.current.push(...got);
      }
      if (!alive.current) return;
      // the answers saved may have finished the profile: then it counts as done, like Finish
      if (credit.current.some((c) => c.slug === source.slug)) return finish();
      (onSaveClose || onHome)();
    } catch (er) {
      toast(er?.message && er.message !== 'error' ? er.message : mt('qz.saveErr'), 'error');
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  /** Continue has to wait: the current question's text rule, or the next question, is still loading. */
  function waiting() {
    if (!q) return false;
    const o = opts[optKey(q)];
    if (!CHOICE.includes(q.type) && (o === undefined || o === 'loading')) return true;
    return scan(at + 1, 1) === 'wait';
  }
  /** One answer to keep now: the answer, its "please specify" text, and follow-ups this answer cleared. */
  function stepValues(qq, v) {
    const out = { [qq.name]: v ?? (multi(qq) ? [] : null) };
    if (filled(values[`${qq.name}_specify`])) out[`${qq.name}_specify`] = values[`${qq.name}_specify`];
    // every follow-up below this answer that it cleared (any depth, any page of this profile) is removed too
    descendants(qq.name).forEach((n) => {
      const d = defs[n];
      if (d && n in values && !filled(values[n])) out[n] = multi(d) ? [] : null;
    });
    return out;
  }
  useEffect(() => {
    if (pending && !waiting()) {
      setPending(false);
      next();
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  function back() {
    clearTimeout(timer.current);
    sound.click(world, 'back');
    const pv = at > 0 ? scan(at - 1, -1) : null;
    if (pv) return show(pv, -1);
    if (page > 0) {
      setDir(-1);
      setErr(null);
      setPage(page - 1);
      setCur('<last>');
      return;
    }
    onHome();
  }

  // a single-choice pick moves on by itself (like the design), unless it asks to specify
  function auto(qq, v, el) {
    clearTimeout(timer.current);
    if (el && !reducedMotion()) {
      document.querySelectorAll('#t2o .adv').forEach((a) => a.remove());
      const sw = document.createElement('span');
      sw.className = 'adv';
      el.append(sw);
    }
    const o = withExtras(qq, opts[optKey(qq)]);
    if (specifyLabel(qq, v, o)) return;
    timer.current = setTimeout(() => alive.current && setPending(true), 420);
  }

  // focus the field (or the question) when it changes; keep the card in view
  useEffect(() => {
    const inp = document.getElementById('qi');
    if (inp && finePointer() && inp.type !== 'date') inp.focus({ preventScroll: true });
    else document.getElementById('qh')?.focus({ preventScroll: true });
    const cd = document.getElementById('cd');
    if (cd) {
      const r = cd.getBoundingClientRect();
      if (r.top < 0 || r.top > innerHeight * 0.6) cd.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  }, [qKey]);

  const [e1, e2, e3] = profileEmoji(source.slug);
  const title = source.name;
  const sec = page != null ? pages[page]?.[0] : '';
  const nextLabel = busy ? t('saving') : lastQ ? (kind === 'profile' ? (wasDone ? t('save_changes') : t('finish')) : t('finish')) : t('continue');

  let card;
  if (done) {
    card = (
      <div className="qcard donecard" id="cd">
        <span className="err-emo" aria-hidden="true">🎉</span>
        <h2 className="qt6" id="qh" tabIndex={-1}>
          {mt('qz.done.survey')}
        </h2>
        {source.points > 0 && (
          <div className="dc-reward" role="status">
            <span className="dc-coin" aria-hidden="true"><i /></span>
            <span className="dc-reward__v">+<Counter value={source.points} duration={1400} /></span>
            <span className="dc-reward__l">{mt('pts.balance')}</span>
            <span className="dc-burst" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ '--a': `${i * 36}deg` }} />)}</span>
          </div>
        )}
        {source.thankyou ? <div className="hint6 html6" dangerouslySetInnerHTML={{ __html: safeHtml(source.thankyou) }} /> : <p className="hint6">{mt('qz.done.surveyP')}</p>}
        <div className="nav6">
          <span />
          <button className="btn6 primary" type="button" onClick={onHome}>
            {mt('qz.backTo', { place: mt('nav.surveys') })}
            <Icon n="arrow-r" />
          </button>
        </div>
      </div>
    );
  } else if (!q) {
    card = (
      <div className="qcard skel6" role="status" aria-label={t('loading')} id="cd">
        <span className="sk w40" />
        <span className="sk h1" />
        <span className="sk row" />
        <span className="sk row" />
        <span className="sk row short" />
      </div>
    );
  } else {
    const o = opts[optKey(q)];
    const list = CHOICE.includes(q.type) ? withExtras(q, q.isMoney ? sortMoney(o) : o).map((x) => (q.isMoney ? { ...x, base: x.label, label: moneyLabel(x.label, values.country || me.address?.country) } : x)) : [];
    const spec = specifyLabel(q, values[q.name], list);
    const ok = !err && !notice && filled(values[q.name]) && !validate6(q, values, CHOICE.includes(q.type) ? list : o, ctxFor(q), raw.current[q.name]);
    const lockedPhone = isLockedPhone(q);
    // issue #92: a locked answer whose saved value no longer passes its check can be corrected here.
    // The member's name is not included: it is read back from the account, and name edits go through
    // the one-time edit on My account.
    const nameQ = q.name === 'firstname' || q.name === 'lastname' || q.name === 'middlename';
    const badSaved = !nameQ && filled(saved[q.name]) && validate6(q, saved, CHOICE.includes(q.type) ? list : o, ctxFor(q))?.level === 'block';
    const disabled = (!q.editable && filled(saved[q.name]) && !badSaved) || lockedPhone;
    card = (
      <div className={'qcard' + (err ? ' bad' : notice ? ' warn' : ok ? ' ok' : '') + (shake ? ' shake' : '')} id="cd">
        <div className={'qb6 ' + (dir > 0 ? 'in-f' : 'in-b')} key={qKey}>
          <div className="qh6">
            <span className="qe6" aria-hidden="true">
              {q.emoji || qEmoji(q.name, q.label, source.slug)}
            </span>
            <span className="qsec">{sec || title}</span>
            {!q.required && <span className="qopt">{t('optional')}</span>}
          </div>
          <h2 className="qt6" id="qh" tabIndex={-1}>
            {q.label}
          </h2>
          {me?.type === 'teen' && /^asked to: parent/i.test(q.description || '') ? <p className="hint6">{mt(/teen/i.test(q.description) ? 'qz.guardian.together' : 'qz.guardian.ask')}</p> : null}
          {kind === 'survey' && page === 0 && idx === 0 && source.description ? <div className="hint6 html6" dangerouslySetInnerHTML={{ __html: safeHtml(source.description) }} /> : null}
          {multi(q) && <p className="hint6">{q.max > 0 ? maxHint(q.max) : t('select_all')}</p>}
          {SOCIAL_Q.test(q.name) && SOCIAL_NETS[q.name.slice(13)] ? (
            <p className="hint6 hint6--social">{mt('qz.social.url', { net: SOCIAL_NETS[q.name.slice(13)].label, ex: SOCIAL_NETS[q.name.slice(13)].ex })}</p>
          ) : q.name === 'social-media-whatsapp' ? (
            <p className="hint6">{mt('qz.social.wa')}</p>
          ) : null}
          <div id="fld" className="fld6">
            <fieldset className="fs6" disabled={disabled}>
              <Field6
                q={q}
                list={list}
                value={values[q.name]}
                invalid={!!err}
                slug={source.slug}
                teen={me?.type === 'teen'}
                ctx={ctxFor(q)}
                raw={raw.current}
                onChange={(v, o2) => {
                  lastV.current = v;
                  if (o2 && o2.raw !== undefined) raw.current[q.name] = o2.raw;
                  setValue(q, v);
                }}
                onPick={(el) => auto(q, lastV.current !== undefined ? lastV.current : values[q.name], el)}
                onEnter={next}
              />
            </fieldset>
            {lockedPhone && <p className="hint6">{mt('qz.phone.locked')}</p>}
          </div>
          {spec && (
            <div className={'other6' + (err ? ' bad' : '')}>
              <label htmlFor="qo">
                <span aria-hidden="true">✍️</span>
                {spec}
              </label>
              <input
                id="qo"
                className="in6"
                type="text"
                value={values[`${q.name}_specify`] || ''}
                maxLength={120}
                autoComplete="off"
                placeholder={t('other_ph')}
                aria-describedby="er"
                onChange={(e) => {
                  setValues((p) => ({ ...p, [`${q.name}_specify`]: e.target.value }));
                  setErr(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    next();
                  }
                }}
              />
            </div>
          )}
          {notice && (
            <div className="soft6" role="alert">
              <p>
                <span aria-hidden="true">🧐</span>
                <span>
                  <b>{t('check_title')}</b> {notice.text}
                </span>
              </p>
              <div className="soft6-acts">
                {notice.suggestion && (
                  <button type="button" className="btn6 ghost sm" onClick={() => setValue(q, notice.suggestion)}>
                    {t('use_suggestion', { s: notice.suggestion })}
                  </button>
                )}
                <button type="button" className="btn6 primary sm" onClick={next}>
                  <Icon n="check" />
                  {t('confirm_continue')}
                </button>
              </div>
            </div>
          )}
          <div className="er6" id="er" role="alert">
            {err && (
              <>
                <Icon n="x" />
                {err}
              </>
            )}
          </div>
          <div className="nav6">
            <button className="btn6 ghost" type="button" onClick={back} disabled={busy}>
              <Icon n="arrow-l" />
              <span>{at > 0 || page > 0 ? t('back') : t('v6_dashboard')}</span>
            </button>
            {kind === 'profile' && !wasDone && (
              <button className="btn6 ghost save-close6" type="button" onClick={saveClose} disabled={busy}>
                <Icon n="check" />
                <span>{mt('qz.saveClose')}</span>
              </button>
            )}
            <button className="btn6 primary" type="button" disabled={busy || pending} onClick={() => Date.now() - shownAt.current > 250 && next()}>
              {busy || pending ? <span className="spin6" /> : null}
              <span>{nextLabel}</span>
              {!busy && <Icon n={lastQ ? 'check' : 'arrow-r'} />}
            </button>
          </div>
          <p className="kbd6">{kind === 'profile' ? `${t('kbd')} · ${mt('qz.autosave')}` : t('kbd')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flow6">
      <div className="world6" aria-hidden="true">
        <span className="w-pat" />
        <span className="w-blob a" />
        <span className="w-blob b" />
        <span className="w-e e1">{e1}</span>
        <span className="w-e e2">{e2}</span>
        <span className="w-e e3">{e3}</span>
      </div>
      <div className="fbar">
        <button type="button" className="fb-back" onClick={onHome}>
          <Icon n="arrow-l" />
          <span>{t('v6_dashboard')}</span>
        </button>
        <div className="fb-mid">
          <p className="fb-name">
            <span aria-hidden="true">{e1}</span>
            <b>{title}</b>
            <small>{kind === 'survey' ? t('v6_survey') : t('v6_profile')}</small>
          </p>
          <div className="fb-track" role="progressbar" aria-label={t('ring_label')} aria-valuemin="0" aria-valuemax="100" aria-valuenow={pct}>
            <i style={{ '--w': pct + '%' }} />
            <span className="fb-me" style={{ '--x': pct + '%' }} aria-hidden="true">
              {e1}
            </span>
            {[25, 50, 75].map((m) => (
              <span key={m} className={'fb-ms' + (pct >= m ? ' on' : '')} style={{ '--x': m + '%' }} aria-hidden="true">
                {m === 25 ? '⭐' : m === 50 ? '🔥' : '💎'}
              </span>
            ))}
            <span className="fb-end" aria-hidden="true">
              🏁
            </span>
          </div>
        </div>
        <div className="fb-r">
          <span className="fb-step">{wasDone ? t('v6_editing') : t('q_of', { n: nf(Math.max(1, pos)), total: nf(total) })}</span>
          {kind === 'profile' && !wasDone && (
            <span className="fb-rw" title={t('v6_earn')}>
              <i className="mini-coin" />+{nf(source.points || POINTS_PER_ITEM)}
            </span>
          )}
        </div>
      </div>
      {card}
    </div>
  );
}

/* ------------------------------------------------------------------ one field (v6 controls) */
// The v6 field components work on [label, value] option pairs and a small engine object (s) with actions
// (act). This adapter gives them the member area's question, options and answers, so the controls, their
// layout rules (lib/present.js kind) and their keyboard behaviour are exactly the v6 ones.
function Field6({ q, list, value, invalid, slug, teen, ctx, raw, onChange, onPick, onEnter }) {
  // v6 picks the control from the English option text (ranges, scales); money labels are shown in the member's currency
  const o = useMemo(() => list.map((x) => [String(x.base ?? x.label), x.value]), [list]);
  const shown = useMemo(() => new Map(list.map((x) => [x.value, String(x.label)])), [list]);
  const ex = useMemo(() => new Set(list.filter((x) => x.exclusive).map((x) => x.value)), [list]);
  const tw = themeOf({ s: slug || '' });
  const s = {
    prof: { s: slug || '', c: teen ? 'minor' : 'b2c' },
    ans: ctx.A,
    raw,
    guess: ctx.guess,
    D: { Q: {}, O: {} },
    opts: (n) => (n === q.name && CHOICE.includes(q.type) ? o : null),
    multi: () => multi(q),
    q: () => q.label,
    ctx: () => ctx,
    spec: () => specFor(q),
    max: () => Number(q.max) || 0,
    isEx: (v, l) => ex.has(v) || EXCL.test(String(l || '')),
    show: (v, l) => shown.get(v) ?? l
  };
  const act = {
    answer: (n, v, opt) => {
      if (q.type === 'phone') return onChange(String(v || '').replace(/\D/g, ''), opt);
      // radio inputs hand back a string: keep the option's own value (numbers stay numbers)
      if (CHOICE.includes(q.type) && !Array.isArray(v) && v !== '') {
        const h = list.find((x) => String(x.value) === String(v));
        if (h) return onChange(h.value, opt);
      }
      return onChange(v === '' ? null : v, opt);
    },
    auto: (n, el) => onPick(el),
    next: onEnter,
    setLive: () => {},
    other: () => {}
  };
  if (!CHOICE.includes(q.type)) {
    const v = q.type === 'phone' ? (filled(value) ? '+' + String(value) : '') : q.type === 'date' && value ? String(value).slice(0, 10) : value;
    return <TextField s={s} n={q.name} value={v} act={act} invalid={invalid} />;
  }
  const p = { s, n: q.name, o, value, act, t: tw };
  switch (fieldKind(q.name, o, multi(q))) {
    case 'bin':
      return <Binary {...p} />;
    case 'levels':
      return <Levels {...p} />;
    case 'scale':
      return <Scale {...p} />;
    case 'tiles':
      return <Tiles {...p} />;
    case 'rows':
      return <Rows {...p} />;
    case 'combo':
      return <ComboBox key={q.name + '|' + JSON.stringify(q.parent ? ctx.A[q.parent] ?? '' : '')} {...p} />;
    case 'mcombo':
      return <MultiCombo key={q.name + '|' + JSON.stringify(q.parent ? ctx.A[q.parent] ?? '' : '')} {...p} />;
    case 'mtiles':
      return <Multi {...p} />;
    default:
      return <Multi {...p} chips />;
  }
}
