// /member/surveys/ in the v6 "Profiles & Surveys" design, on the member's real data:
//   header with earned points -> All new / High reward / Short + search -> card grid
//   (survey invitations, plus every other profile still to finish as a survey card) with "Cards per page"
//   and paging -> Survey Participation History. Every card stays locked until the four primary profiles
//   (Basic, Educational, Financial, Professional) are complete; then all unlock together. A finished
//   profile card moves to /member/profiles/ as a completed profile.
// Starting a survey: PUT /api/v1/me/survey { slug }; partner surveys redirect to their link with $uid
// replaced by the response id; Turn2Opinion-hosted surveys run in the v6 question flow and save once at the end.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HeroHello, HeroStats } from '../components/HeroBits.jsx';
import { useMemberData } from '../data/MemberData.jsx';
import { actions } from '../data/source.js';
import { engageMemo, engageOn } from '../data/engage.js';
import { t as mt, tn, fmt } from '../i18n/t.js';
import { Button, Counter, Modal, cx, useToast } from '../components/ui.jsx';
import { useDash, XEmpty, XError } from '../components/Sections.jsx';
import { useStage, Stage } from '../v6/Stage.jsx';
import Flow from '../v6/components/Flow.jsx';
import { Icon } from '../v6/components/Icon.jsx';
import { profileEmoji } from '../v6/lib/emoji.js';
import { TW } from '../v6/lib/themes.js';
import { themeOf } from '../v6/lib/present.js';
import { t, nf } from '../v6/i18n/index.js';
import { readAnchor, clearAnchor } from './anchor.js';
import ItemCard from '../v6/components/ItemCard.jsx';
import { HIGH_PROFILE_MIN_QUESTIONS } from '../config/memberTypes.js';

const usd = (pts, rate) => {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(pts * rate);
  } catch {
    return `$${(pts * rate).toFixed(2)}`;
  }
};
const isNew = (s) => Date.now() - new Date(s.createdAt || 0) < 2 * 864e5;
// Survey cards are paid survey invitations plus every other profile (not a primary one) still to finish (Kunal,
// 2026-11-30). A profile card with 15+ questions is "High reward" (70 points), a shorter one is "Short" (50 points).
const FILTERS = [
  ['all', () => true],
  ['high', (x) => (x.kind === 'paid' ? x.points > 500 : x.questions >= HIGH_PROFILE_MIN_QUESTIONS)],
  ['short', (x) => (x.kind === 'paid' ? x.loi > 0 && x.loi <= 5 : x.questions < HIGH_PROFILE_MIN_QUESTIONS)]
];
const slugify = (s) => String(s || '').toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** A paid survey invitation drawn as a v6 survey card (open, with its reward). */
function PaidCard({ s, num, onStart, busy, locked }) {
  const cat = slugify(s.category);
  const w = themeOf({ s: cat }) || TW.rewards;
  const [e1, e2, e3] = profileEmoji(cat);
  return (
    <button
      type="button"
      className={`icard k-survey k-paid ${locked ? 's-locked' : 's-open'}${w.dark ? ' wdark' : ''}`}
      style={{ '--ca': w.a, '--cb': w.a2, '--cc': w.a3 }}
      onClick={() => onStart(s)}
      disabled={busy}
      data-snd={locked ? 'lock' : 'open'}
      aria-label={`${s.name}. ${locked ? t('v6_st_locked') : mt('svp.paid')}. ${locked ? t('v6_cta_locked') : t('v6_cta_survey')}`}
    >
      <span className="ic-bg" aria-hidden="true">
        <i className="o1" />
        <i className="o2" />
      </span>
      <span className="ic-num" aria-hidden="true">
        #{nf(num)}
      </span>
      {isNew(s) && (
        <span className="ic-ribbon" aria-hidden="true">
          {mt('sv.new')}
        </span>
      )}
      <span className="ic-orb" aria-hidden="true">
        <span className="ic-e1">{e1}</span>
        <span className="ic-e2">{e2}</span>
        <span className="ic-e3">{e3}</span>
        {locked && (
          <span className="ic-lock">
            <svg viewBox="0 0 24 24">
              <path className="shackle" d="M7 11V8a5 5 0 0 1 10 0v3" />
              <rect x="4.5" y="11" width="15" height="10" rx="2.5" />
              <circle cx="12" cy="16" r="1.6" />
            </svg>
          </span>
        )}
      </span>
      <span className="ic-body">
        <span className="ic-name">{s.name}</span>
        <span className="ic-meta">
          <span>
            <Icon n="clipboard" />
            {s.category || mt('sv.cat.general')}
          </span>
          <span>
            <Icon n="clock" />
            {s.loi ? t('v6_n_min', { n: s.loi }) : '—'}
          </span>
        </span>
        <span className="ic-rw" aria-hidden="true">
          <span className="r-coin">
            <i className="mini-coin" />+{nf(s.points)}
          </span>
        </span>
      </span>
      <span className="ic-foot">
        <span className={`ic-st ${locked ? 'st-locked' : 'st-open'}`}>{locked ? t('v6_st_locked') : mt('svp.paid')}</span>
        <span className="ic-cta">
          {busy ? <span className="spin6" /> : null}
          {locked ? t('v6_cta_locked') : t('v6_cta_survey')}
          <Icon n={locked ? 'lock' : 'arrow-r'} />
        </span>
      </span>
      <span className="ic-shine" aria-hidden="true" />
    </button>
  );
}

export function SurveysPage() {
  const d = useDash();
  const s = useStage(d.allProfiles);
  const { me, state } = s;
  const toast = useToast();
  const { reload, refreshMe } = useMemberData();
  const teen = me.type === 'teen';
  // surveys stay locked until every About-you profile is complete (and while that is unknown)
  const locked = !d.allProfiles || !state.aboutDone;
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [per, setPer] = useState(12);
  const [pg, setPg] = useState(0);
  const [starting, setStarting] = useState(null);
  const [survey, setSurvey] = useState(null);
  const [terms, setTerms] = useState(false);
  const closeTerms = useCallback(() => setTerms(false), []);

  // other profiles still to finish, as survey cards (a finished one moves to the Profiles page)
  const profileCards = s.items
    .filter((x) => x.tier === 'other' && (state.map.get(x.i)?.st || 'locked') !== 'done')
    .map((x) => ({ kind: 'profile', key: `p-${x.slug}`, name: x.p.n, category: '', questions: x.src.questions || 0, points: x.src.points, item: x }));
  const pcKey = profileCards.map((x) => x.key + (state.map.get(x.item.i)?.st || '')).join('|');
  const list = useMemo(() => {
    const paid = (d.surveys || []).map((x) => ({ ...x, kind: 'paid', key: `s-${x.id}` }));
    const f = FILTERS.find(([id]) => id === filter)[1];
    const needle = q.trim().toLowerCase();
    return [...paid, ...profileCards].filter(f).filter((x) => !needle || `${x.name} ${x.category || ''}`.toLowerCase().includes(needle));
  }, [d.surveys, filter, q, pcKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const pages = Math.max(1, Math.ceil(list.length / per));
  const page = Math.min(pg, pages - 1);
  const shown = list.slice(page * per, page * per + per);
  useEffect(() => setPg(0), [filter, q, per]);

  // a locked survey sends the member to the next About-you profile to complete
  const unlock = useCallback(() => {
    const n = s.about.filter((x) => (x.completion || 0) < 100).length;
    toast(t('v6_surveys_banner', { n }), 'info');
    if (state.nextAbout) s.open(state.nextAbout.i);
  }, [s, state.nextAbout, toast]);

  const start = useCallback(
    async (x) => {
      if (locked) return unlock();
      // the existing survey page sends members without accepted terms to the terms page first
      if (!teen && !me.terms?.length) return setTerms(true);
      setStarting(x.slug);
      try {
        const data = await actions.startSurvey(x.slug);
        if (!data) throw new Error('');
        if (data.link) {
          const url = String(data.link).replace(/\$uid/g, data.respID || '');
          if (/example\.com/.test(url)) toast(mt('qz.partner.preview'), 'info');
          else window.location.assign(url);
          return;
        }
        setSurvey({ ...data, name: data.name || x.name, slug: x.slug, points: data.points ?? x.points });
        s.setView({ name: 'survey' });
        window.scrollTo({ top: 0 });
      } catch (e) {
        toast(e?.message && !/request failed/i.test(e.message) ? e.message : mt('svp.taken'), 'error');
      } finally {
        setStarting(null);
      }
    },
    [me.terms, teen, toast, s, locked, unlock]
  );
  const surveyDone = useCallback(() => {
    reload('surveys');
    reload('activity');
    reload('stats');
    reload('points');
    refreshMe?.();
  }, [reload, refreshMe]);

  // deep link from the dashboards: /member/surveys/#start-<slug>
  useEffect(() => {
    if (!d.surveys || !d.allProfiles) return;
    const a = readAnchor();
    if (!a.startsWith('start-')) return;
    clearAnchor();
    const hit = d.surveys.find((x) => x.slug === a.slice(6)) || { slug: a.slice(6), name: '' };
    start(hit);
  }, [d.surveys, d.allProfiles]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = d.points;
  const loading = (!d.surveys && d.sStatus !== 'error') || !d.allProfiles;
  const aboutLeft = s.about.filter((x) => (x.completion || 0) < 100).length;

  return (
    <Stage
      s={s}
      className="xp xp--surveys"
      renderSurvey={() =>
        survey && (
          <Flow
            key={survey.respID || survey.slug}
            kind="survey"
            source={survey}
            onHome={() => {
              setSurvey(null);
              s.home();
            }}
            onDone={surveyDone}
          />
        )
      }
    >
      <div className="dash svp">
        <header className="sv6-head">
          <span className="sv6-orb" aria-hidden="true">
            <span>📋</span>
            <i>💬</i>
            <i>🎁</i>
          </span>
          <div className="sv6-head__t">
            <HeroHello />
            <p className="h6-eyebrow">
              <span aria-hidden="true">🗝️</span>
              {teen ? mt('svp.sub.teen') : mt('svp.sub')}
            </p>
            <h1>{mt('svp.title')}</h1>
            <HeroStats showPayout={false} className="sv6-stats" />
          </div>
          <div className="sv6-earned">
            <p>{mt('svp.earned')}</p>
            <p className="sv6-earned__n">
              <i className="mini-coin" aria-hidden="true" />
              <b>{p ? <Counter value={p.total} duration={1200} /> : '…'}</b>
              <small>{t('v6_pts')}</small>
            </p>
            {!teen && p && <p className="sv6-earned__usd">≈ {usd(p.total, p.rate)} USD</p>}
            <Button to="rewards" size="sm" icon="gift" className="sv6-redeem">
              {teen ? mt('svp.rewards') : mt('svp.redeem')}
            </Button>
          </div>
        </header>

        <section className="sec6 sv6-list" aria-labelledby="svp-list-h">
          <header className="sec6-h">
            <span className="sec6-ic" aria-hidden="true">
              {locked ? '🔒' : '📋'}
            </span>
            <div>
              <h2 id="svp-list-h">{t('v6_surveys_title')}</h2>
              <p>{locked ? t('v6_surveys_sub_locked') : t('v6_surveys_sub_open')}</p>
            </div>
            <span className="sec6-count">{nf(list.length)}</span>
          </header>
          <div className="sv6-tools">
            <div className="sv6-tabs" role="tablist" aria-label={mt('svp.filter')}>
              {FILTERS.map(([id]) => (
                <button key={id} type="button" role="tab" aria-selected={filter === id} className={cx(filter === id && 'on')} onClick={() => setFilter(id)}>
                  {mt(`svp.f.${id}`)}
                  {id === 'all' && <span className="sv6-new">{mt('sv.new')}</span>}
                </button>
              ))}
            </div>
            <label className="sv6-search">
              <Icon n="search" />
              <span className="sr">{mt('svp.search')}</span>
              <input type="search" placeholder={mt('svp.search')} value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
          </div>

          {locked && d.allProfiles && (
            <div className="seal-banner" role="note">
              <span className="sb-lock" aria-hidden="true">
                🔐
              </span>
              <span>{t('v6_surveys_banner', { n: aboutLeft })}</span>
              {state.nextAbout && (
                <button type="button" className="sb-go" onClick={() => s.open(state.nextAbout.i)}>
                  {t('v6_surveys_go', { name: state.nextAbout.p.n })}
                  <Icon n="arrow-r" />
                </button>
              )}
            </div>
          )}

          {d.sStatus === 'error' && !d.surveys && !profileCards.length ? (
            <XError text={mt('sv.err')} onRetry={d.sRetry} />
          ) : loading ? (
            <div className="grid6 g-surveys">
              {[0, 1, 2, 3].map((k) => (
                <span key={k} className="icard skel6 dk" aria-hidden="true" />
              ))}
            </div>
          ) : !list.length ? (
            <XEmpty
              kind="surveys"
              title={q || filter !== 'all' ? mt('svp.none.filter') : mt('sv.empty.t')}
              action={
                filter !== 'all' || q ? (
                  <Button size="sm" variant="secondary" onClick={() => (setFilter('all'), setQ(''))}>
                    {mt('svp.clear')}
                  </Button>
                ) : (
                  <Button to="profiles" size="sm" iconEnd="arrow">
                    {mt('sv.empty.cta')}
                  </Button>
                )
              }
            >
              {!q && filter === 'all' ? mt('sv.empty.p') : null}
            </XEmpty>
          ) : (
            <div className="grid6 g-surveys">
              {shown.map((x, k) =>
                x.kind === 'profile' ? (
                  <ItemCard key={x.key} x={x.item} st={state.map.get(x.item.i) || { st: 'locked', pct: 0 }} onOpen={s.open} onLocked={s.setLocked} />
                ) : (
                  <PaidCard key={x.key} s={x} num={page * per + k + 1} onStart={start} busy={starting === x.slug} locked={locked} />
                )
              )}
            </div>
          )}

          {list.length > 0 && (
            <nav className="svp-pager" aria-label={mt('svp.pages')}>
              <label>
                {mt('svp.per')}
                <select value={per} onChange={(e) => setPer(Number(e.target.value))}>
                  {[12, 24, 48].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <span>{mt('svp.showing', { a: page * per + 1, b: Math.min(list.length, page * per + per), n: list.length })}</span>
              <span className="svp-pager__btns">
                <button type="button" onClick={() => setPg(page - 1)} disabled={page === 0} aria-label={mt('svp.prev')}>
                  <Icon n="arrow-l" />
                </button>
                {Array.from({ length: pages }, (_, i) => (
                  <button key={i} type="button" className={cx(i === page && 'is-on')} aria-current={i === page ? 'page' : undefined} onClick={() => setPg(i)}>
                    {i + 1}
                  </button>
                ))}
                <button type="button" onClick={() => setPg(page + 1)} disabled={page >= pages - 1} aria-label={mt('svp.next')}>
                  <Icon n="arrow-r" />
                </button>
              </span>
            </nav>
          )}
        </section>

        <History d={d} onResume={start} type={me.type} />

        <p className="foot6">
          <Icon n="shield" />
          {t('footer')}
        </p>

        <Modal open={terms} onClose={closeTerms} labelledBy="svp-terms-h">
          <div className="pf-modal">
            <h2 id="svp-terms-h">{mt('svp.terms.t')}</h2>
            <p>{mt('svp.terms.p')}</p>
            <div className="mb-row">
              <Button href={me.category === 'b2b' ? '/user/professionalterms.html' : '/user/consumerterm.html'} iconEnd="arrow">
                {mt('svp.terms.go')}
              </Button>
              <Button variant="ghost" onClick={closeTerms}>
                {mt('qz.close')}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    </Stage>
  );
}

/* ------------------------------------------------------------------ participation history */
// Layout (issue #62): the same history table as the MFR member hub (hub/history.jsx there): header with KPI tiles
// (taken, completed, earned, average length), a date range picker with presets, search, status tabs with counts,
// sortable columns that can be locked to the left, rows per page and a numbered pager; on phones each row becomes
// a card. The data and rules are unchanged: the rows still come from d.activity, profile surveys still show as
// "Profile survey", a Turn2Opinion dropout can still be resumed, feedback is still the gem rating.
const STATUS_E = { complete: '✅', terminate: '⛔', overquota: '📦', dropout: '⏸️' };
const H_STATUS = ['complete', 'terminate', 'overquota', 'dropout'];
const H_DONE = ['complete', 'terminate', 'overquota'];
const H_PRESETS = ['all', 'today', 'yesterday', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth', 'thisYear', 'lastYear'];
const hDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const hEnd = (d) => {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
};
function hRange(k) {
  const n = new Date();
  const sun = n.getDay();
  switch (k) {
    case 'today':
      return [hDay(n), hEnd(n)];
    case 'yesterday': {
      const y = new Date(n);
      y.setDate(n.getDate() - 1);
      return [hDay(y), hEnd(y)];
    }
    case 'thisWeek': {
      const s = new Date(n);
      s.setDate(n.getDate() - sun);
      return [hDay(s), hEnd(n)];
    }
    case 'lastWeek': {
      const s = new Date(n);
      s.setDate(n.getDate() - sun - 7);
      const e = new Date(s);
      e.setDate(s.getDate() + 6);
      return [hDay(s), hEnd(e)];
    }
    case 'thisMonth':
      return [new Date(n.getFullYear(), n.getMonth(), 1), hEnd(n)];
    case 'lastMonth':
      return [new Date(n.getFullYear(), n.getMonth() - 1, 1), hEnd(new Date(n.getFullYear(), n.getMonth(), 0))];
    case 'thisYear':
      return [new Date(n.getFullYear(), 0, 1), hEnd(n)];
    case 'lastYear':
      return [new Date(n.getFullYear() - 1, 0, 1), hEnd(new Date(n.getFullYear() - 1, 11, 31))];
    default:
      return null;
  }
}
const hIso = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const hTime = (r) => new Date(r.start || r.date || 0).getTime();
const H_COLS = [
  { id: 'name', w: 280, lock: true, sort: (r) => String(r.name || '').toLowerCase() },
  { id: 'start', w: 190, lock: true, sort: hTime },
  { id: 'loi', w: 170, lock: true, sort: (r) => Number(r.loi) || 0 },
  { id: 'status', w: 160, lock: true, sort: (r) => H_STATUS.indexOf(r.status) },
  { id: 'rewards', w: 130, lock: false, sort: (r) => Number(r.points) || 0 },
  { id: 'feedback', w: 150, lock: false, sort: () => 0 }
];

function History({ d, onResume, type = 'consumer' }) {
  const [preset, setPreset] = useState('all');
  const [custom, setCustom] = useState(() => {
    const r = hRange('thisMonth');
    return [hIso(r[0]), hIso(r[1])];
  });
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState({ id: 'start', dir: -1 });
  const [locked, setLocked] = useState(['name']);
  const [per, setPer] = useState(10);
  const [pg, setPg] = useState(0);
  const [rate, setRate] = useState(null);
  const pop = useRef(null);
  const closeRate = useCallback(() => setRate(null), []);
  // Survey history (Kunal, 2026-11-30): every survey taken (paid or Turn2Opinion) and every profile finished as a
  // survey card (the non-primary profiles), with its status and points. Primary profiles and referrals are not surveys.
  const all = useMemo(() => {
    const prof = new Map((d.allProfiles || []).map((p) => [p.slug, p]));
    return (d.activity || []).flatMap((r) => {
      if (r.kind === 'survey') return [r];
      if (r.kind !== 'profile') return [];
      const p = prof.get(r.slug);
      if (!p || p.primary) return [];
      return [{ ...r, name: p.name || r.name, status: 'complete', profile: true, start: r.date, loi: p.minutes || 0 }];
    });
  }, [d.activity, d.allProfiles]);
  const range = preset === 'custom' ? custom : preset === 'all' ? ['', ''] : hRange(preset).map(hIso);
  const rangeKey = range.join('|');
  // the rows of the chosen period (the KPIs and status counts are for these)
  const inRange = useMemo(() => {
    const a = range[0] ? new Date(`${range[0]}T00:00:00`).getTime() : -Infinity;
    const b = range[1] ? new Date(`${range[1]}T23:59:59`).getTime() : Infinity;
    return all.filter((r) => {
      const tm = hTime(r);
      return tm >= a && tm <= b;
    });
  }, [all, rangeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const needle = q.trim().toLowerCase();
  const list = inRange.filter((r) => (status === 'all' || r.status === status) && (!needle || String(r.name || '').toLowerCase().includes(needle)));
  const col = H_COLS.find((c) => c.id === sort.id) || H_COLS[1];
  const sorted = [...list].sort((a, b) => {
    const x = col.sort(a);
    const y = col.sort(b);
    return (x > y ? 1 : x < y ? -1 : 0) * sort.dir;
  });
  useEffect(() => setPg(0), [rangeKey, q, status, per]);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => pop.current && !pop.current.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', off);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', off);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const pages = Math.max(1, Math.ceil(sorted.length / per));
  const page = Math.min(pg, pages - 1);
  const shown = sorted.slice(page * per, page * per + per);
  const counts = Object.fromEntries(H_STATUS.map((s) => [s, inRange.filter((r) => r.status === s).length]));
  const earned = inRange.reduce((n, r) => n + (r.status === 'complete' ? Number(r.points) || 0 : 0), 0);
  const lois = inRange.map((r) => Number(r.loi) || 0).filter((x) => x > 0);
  const avg = lois.length ? Math.round(lois.reduce((n, x) => n + x, 0) / lois.length) : 0;
  const done = inRange.length ? Math.round((counts.complete / inRange.length) * 100) : null;
  const loading = !d.activity;
  const fb = engageOn('svfeedback');
  const memo = fb ? engageMemo.get().svFeedback || {} : {};
  const fmtDate = (v) => {
    try {
      return new Date(`${v}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return v;
    }
  };
  const when = (r) => {
    const v = H_DONE.includes(r.status) ? r.start || r.date : null;
    if (!v) return '—';
    try {
      return new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    } catch {
      return '—';
    }
  };
  const rangeLabel = preset === 'custom' ? `${fmtDate(custom[0])} – ${fmtDate(custom[1])}` : mt(`svp.hist.p.${preset}`);
  const filtered = status !== 'all' || !!needle;

  // locked columns first, in the order they were locked; their left offsets keep them in place while the rest scroll
  const cols = [...H_COLS.filter((c) => locked.includes(c.id)).sort((a, b) => locked.indexOf(a.id) - locked.indexOf(b.id)), ...H_COLS.filter((c) => !locked.includes(c.id))];
  let left = 0;
  const lefts = {};
  cols.forEach((c) => {
    if (locked.includes(c.id)) {
      lefts[c.id] = left;
      left += c.w;
    }
  });
  const toggleLock = (id) => setLocked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const toggleSort = (id) => setSort((s) => (s.id === id ? { id, dir: -s.dir } : { id, dir: id === 'name' ? 1 : -1 }));
  const stLabel = (s) => (mt(`svp.st.${s}`) !== `svp.st.${s}` ? mt(`svp.st.${s}`) : s);

  const cell = (c, r) => {
    switch (c.id) {
      case 'name':
        return (
          <span className="shx-name">
            <i className={`shx-dot s-${r.status}`} aria-hidden="true" />
            <b title={r.name}>{r.name}</b>
            {r.profile && <small className="shx-tag">{mt('svp.kind.profile')}</small>}
          </span>
        );
      case 'start':
        return <span className="shx-muted">{when(r)}</span>;
      case 'loi':
        return <span className="shx-muted shx-num">{r.loi ? t('v6_n_min', { n: r.loi }) : '—'}</span>;
      case 'status':
        return r.source === 'internal' && r.status === 'dropout' && r.slug ? (
          <button type="button" className="shx-badge s-resume" onClick={() => onResume({ slug: r.slug, name: r.name })}>
            <Icon n="play" /> {mt('svp.resume')}
          </button>
        ) : (
          <span className={cx('shx-badge', `s-${r.status}`)}>
            <span aria-hidden="true">{STATUS_E[r.status] || '•'}</span> {stLabel(r.status)}
          </span>
        );
      case 'rewards':
        return r.points ? (
          <span className="shx-pts">
            <i className="mini-coin" aria-hidden="true" />+{fmt(r.points)}
          </span>
        ) : (
          <span className="shx-muted">—</span>
        );
      case 'feedback':
        return !fb || r.status !== 'complete' || r.profile ? (
          <span className="shx-muted">—</span>
        ) : memo[r.id] ? (
          <span className="svp-rated" aria-label={mt('svp.rated', { n: memo[r.id] })}>
            {Array.from({ length: 5 }, (_, i) => (
              <i key={i} className={cx('mini-gem', i < memo[r.id] && 'is-on')} />
            ))}
          </span>
        ) : (
          <button type="button" className="lnk6" onClick={() => setRate(r)}>
            {mt('svp.rate')}
          </button>
        );
      default:
        return null;
    }
  };

  return (
    <section className={cx('sec6 svp-hist shx', `shx-${type}`)} aria-labelledby="svp-hist-h">
      <header className="shx-head">
        <span className="shx-head-art" aria-hidden="true">
          📅
        </span>
        <div>
          <h2 id="svp-hist-h">{mt('svp.hist.t')}</h2>
          <p>{loading ? ' ' : tn('svp.hist.n', all.length)}</p>
        </div>
      </header>

      <ul className="shx-kpis" aria-label={mt('svp.hist.kpis')}>
        <li className="k1">
          <small>{mt('svp.hist.k.taken')}</small>
          <b>{loading ? '…' : fmt(inRange.length)}</b>
        </li>
        <li className="k2">
          <small>{mt('svp.hist.k.done')}</small>
          <b>{loading ? '…' : fmt(counts.complete)}</b>
          {!loading && done != null && <em>{mt('svp.hist.k.rate', { n: done })}</em>}
        </li>
        <li className="k3">
          <small>{mt('svp.hist.k.earned')}</small>
          <b>{loading ? '…' : `+${fmt(earned)}`}</b>
        </li>
        <li className="k4">
          <small>{mt('svp.hist.k.avg')}</small>
          <b>{loading ? '…' : avg ? t('v6_n_min', { n: avg }) : '—'}</b>
        </li>
      </ul>

      <div className="shx-tools">
        <div className="shx-range" ref={pop}>
          <button type="button" className="shx-range-btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <Icon n="calendar" /> <span>{rangeLabel}</span>
            {preset !== 'all' && preset !== 'custom' && (
              <small>
                {fmtDate(range[0])} – {fmtDate(range[1])}
              </small>
            )}
            <Icon n="chev" className="shx-caret" />
          </button>
          {open && (
            <div className="shx-pop" role="dialog" aria-label={mt('svp.hist.range')}>
              <div className="shx-presets">
                {H_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={cx(preset === p && 'on')}
                    onClick={() => {
                      setPreset(p);
                      setOpen(false);
                    }}
                  >
                    {mt(`svp.hist.p.${p}`)}
                  </button>
                ))}
                <button type="button" className={cx(preset === 'custom' && 'on')} onClick={() => setPreset('custom')}>
                  {mt('svp.hist.p.custom')}
                </button>
              </div>
              {preset === 'custom' && (
                <div className="shx-custom">
                  <label>
                    <small>{mt('svp.from')}</small>
                    <input type="date" value={custom[0]} max={custom[1]} onChange={(e) => e.target.value && setCustom([e.target.value, custom[1]])} />
                  </label>
                  <label>
                    <small>{mt('svp.to')}</small>
                    <input type="date" value={custom[1]} min={custom[0]} onChange={(e) => e.target.value && setCustom([custom[0], e.target.value])} />
                  </label>
                  <Button onClick={() => setOpen(false)}>{mt('svp.hist.apply')}</Button>
                </div>
              )}
            </div>
          )}
        </div>
        <label className="sv6-search shx-search">
          <Icon n="search" />
          <span className="sr">{mt('svp.hist.search')}</span>
          <input type="search" placeholder={mt('svp.hist.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="shx-status" role="tablist" aria-label={mt('svp.c.status')}>
          <button type="button" role="tab" aria-selected={status === 'all'} className={cx(status === 'all' && 'on')} onClick={() => setStatus('all')}>
            {mt('svp.hist.all')} <span>{inRange.length}</span>
          </button>
          {H_STATUS.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={status === s} className={cx(status === s && 'on')} onClick={() => setStatus(s)}>
              <i className={`shx-dot s-${s}`} aria-hidden="true" />
              {stLabel(s)} <span>{counts[s]}</span>
            </button>
          ))}
        </div>
      </div>

      {d.aStatus === 'error' && !d.activity ? (
        <XError text={mt('ac.err')} onRetry={d.aRetry} />
      ) : (
        <div className="shx-wrap" role="region" aria-labelledby="svp-hist-h" tabIndex={0}>
          <table className="shx-table" style={{ '--lockw': `${left}px` }}>
            <colgroup>
              {cols.map((c) => (
                <col key={c.id} style={{ width: c.w }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {cols.map((c) => {
                  const isL = locked.includes(c.id);
                  const lbl = mt(`svp.c.${c.id}`);
                  return (
                    <th
                      key={c.id}
                      scope="col"
                      className={cx(isL && 'is-lock', sort.id === c.id && 'is-sort')}
                      style={isL ? { left: lefts[c.id] } : undefined}
                      aria-sort={sort.id === c.id ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}
                    >
                      <span className="shx-th">
                        {c.id === 'feedback' ? (
                          <span className="shx-sort is-static">{lbl}</span>
                        ) : (
                          <button type="button" className="shx-sort" onClick={() => toggleSort(c.id)}>
                            {lbl}
                            <i className={cx('shx-arrow', sort.id === c.id && (sort.dir > 0 ? 'up' : 'down'))} aria-hidden="true" />
                          </button>
                        )}
                        {c.lock && (
                          <button
                            type="button"
                            className={cx('shx-lock', isL && 'on')}
                            onClick={() => toggleLock(c.id)}
                            aria-pressed={isL}
                            aria-label={mt(isL ? 'svp.hist.unlock' : 'svp.hist.lock', { c: lbl })}
                            title={mt(isL ? 'svp.hist.unlock' : 'svp.hist.lock', { c: lbl })}
                          >
                            <Icon n="lock" />
                          </button>
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {loading
                ? Array.from({ length: 5 }).map((_, k) => (
                    <tr key={k} className="shx-skel">
                      {cols.map((c) => (
                        <td key={c.id} className={cx(locked.includes(c.id) && 'is-lock')} style={locked.includes(c.id) ? { left: lefts[c.id] } : undefined}>
                          <i />
                        </td>
                      ))}
                    </tr>
                  ))
                : shown.map((r, i) => (
                    <tr key={r.id || i} style={{ '--i': i }}>
                      {cols.map((c) => (
                        <td key={c.id} data-label={mt(`svp.c.${c.id}`)} className={cx(`c-${c.id}`, locked.includes(c.id) && 'is-lock')} style={locked.includes(c.id) ? { left: lefts[c.id] } : undefined}>
                          {cell(c, r)}
                        </td>
                      ))}
                    </tr>
                  ))}
            </tbody>
          </table>
          {!loading && !shown.length && (
            <div className="shx-empty">
              <span className="shx-empty-art" aria-hidden="true">
                <span>{filtered ? '🔎' : '🧭'}</span>
                <i />
                <i />
                <i />
              </span>
              <b>{filtered ? mt('svp.none.filter') : all.length ? mt('svp.hist.none') : mt('svp.hist.empty')}</b>
              <div className="shx-empty-cta">
                {filtered ? (
                  <Button
                    onClick={() => {
                      setQ('');
                      setStatus('all');
                    }}
                  >
                    {mt('svp.hist.clear')}
                  </Button>
                ) : (
                  preset !== 'all' && (
                    <Button variant="ghost" onClick={() => setPreset('all')}>
                      {mt('svp.hist.wider')}
                    </Button>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <footer className="shx-foot">
        <label className="shx-per">
          <span>{mt('svp.hist.per')}</span>
          <select value={per} onChange={(e) => setPer(Number(e.target.value))}>
            {[10, 20, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="shx-showing">{sorted.length ? mt('svp.showing', { a: page * per + 1, b: Math.min(sorted.length, page * per + per), n: sorted.length }) : ' '}</span>
        <nav className="shx-pager" aria-label={mt('svp.pages')}>
          <button type="button" onClick={() => setPg(0)} disabled={page === 0} aria-label={mt('svp.first')}>
            «
          </button>
          <button type="button" onClick={() => setPg(page - 1)} disabled={page === 0} aria-label={mt('svp.prev')}>
            ‹
          </button>
          {Array.from({ length: pages }, (_, k) => k)
            .filter((k) => k === 0 || k === pages - 1 || Math.abs(k - page) <= 1)
            .map((k, i, a) => (
              <Fragment key={k}>
                {i > 0 && k - a[i - 1] > 1 && <span className="shx-gap">…</span>}
                <button type="button" className={cx(k === page && 'on')} aria-current={k === page ? 'page' : undefined} onClick={() => setPg(k)}>
                  {k + 1}
                </button>
              </Fragment>
            ))}
          <button type="button" onClick={() => setPg(page + 1)} disabled={page >= pages - 1} aria-label={mt('svp.next')}>
            ›
          </button>
          <button type="button" onClick={() => setPg(pages - 1)} disabled={page >= pages - 1} aria-label={mt('svp.last')}>
            »
          </button>
        </nav>
      </footer>
      <RateModal row={rate} onClose={closeRate} />
    </section>
  );
}

function RateModal({ row, onClose }) {
  const [n, setN] = useState(0);
  const toast = useToast();
  useEffect(() => setN(0), [row]);
  return (
    <Modal open={!!row} onClose={onClose} labelledBy="svp-rate-h">
      <div className="pf-modal">
        <h2 id="svp-rate-h">{mt('svp.rate.t')}</h2>
        <p>{row?.name}</p>
        <div className="svp-gems" role="radiogroup" aria-label={mt('svp.rate.t')}>
          {[1, 2, 3, 4, 5].map((i) => (
            <button key={i} type="button" role="radio" aria-checked={n === i} aria-label={mt('svp.rated', { n: i })} className={cx(i <= n && 'is-on')} onClick={() => setN(i)}>
              <span aria-hidden="true">💎</span>
            </button>
          ))}
        </div>
        <div className="mb-row">
          <Button
            disabled={!n}
            onClick={() => {
              const m = engageMemo.get().svFeedback || {};
              engageMemo.set({ svFeedback: { ...m, [row.id]: n } });
              toast(mt('svp.rate.thanks'));
              onClose();
            }}
          >
            {mt('svp.rate.send')}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {mt('qz.close')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
