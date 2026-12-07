// Backend API -> data adapter -> dashboard state.
//
// Every call here is an EXISTING endpoint, used with the same request shape the current member area
// sends (see BACKEND-DEPENDENCIES.md for the list). The adapters turn backend shapes into small,
// stable objects so components never read backend field names directly. If the backend changes a
// field, only this file changes.
import { api } from '../../utils/api.js';
import { ENV } from '../../config/env.js';
import { memberTypeOf, PRIMARY_SLUGS, SHORT_PROFILE_POINTS, HIGH_PROFILE_POINTS, HIGH_PROFILE_MIN_QUESTIONS } from '../config/memberTypes.js';
import { demoPrefs, demoSection, demoSurveyDone } from './demo.js';
import { demoAnswers, demoCreditProfiles, demoLastSurvey, demoOptions, demoQuestion, demoSave, demoStartSurvey } from './demoQuestions.js';
import { announceReward } from './rewardBus.js';

export const CHOICE = ['select', 'multiselect', 'checkbox', 'radio'];

const ok = (r) => r && r.status === 'success';
async function call(fn) {
  const r = await fn();
  if (!ok(r)) {
    const e = new Error((r && r.message) || 'request failed');
    e.auth = /token|unauthori[sz]ed|login/i.test(e.message);
    throw e;
  }
  return r.data;
}
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const title = (s) => String(s || '').replace(/\b([a-z])/g, (m) => m.toUpperCase());

// ---------------- adapters ----------------
export function adaptMe(d) {
  if (!d) return null;
  const name = d.name || {};
  const addr = (Array.isArray(d.address) ? d.address.find((a) => /home/i.test(a?.tag || '')) || d.address[0] : null) || {};
  return {
    id: d._id || d.id || '',
    memberId: d.respondentID || '',
    type: memberTypeOf(d.category),
    category: d.category || 'b2c',
    firstName: name.first || d.firstname || '',
    lastName: name.last || d.lastname || '',
    salutation: name.salutation || '',
    fullName: [name.first, name.middle, name.last].filter(Boolean).join(' ') || d.fullName || '',
    email: d.mail || d.email || '',
    phone: d.phone || '',
    dob: d.dob || null,
    gender: d.gender || '',
    joinedAt: d.createdAt || null,
    photo: d.profilePicture && !/\/images\/logo\/user\.png$/.test(d.profilePicture) ? d.profilePicture : null,
    address: {
      country: addr.country ? String(addr.country).toUpperCase() : '',
      state: addr.state ? (/^[a-z]{2}-/i.test(addr.state) ? String(addr.state).toUpperCase() : title(addr.state)) : '',
      city: title(addr.city),
      zip: addr.zipcode ? String(addr.zipcode).toUpperCase() : ''
    },
    terms: Array.isArray(d.terms) ? d.terms : [],
    quality: { score: num(d.qualityScore, 100), scale: num(d.qualityScoreTotal, 200) || 200 },
    parent: d.parent || null
  };
}

export function adaptPoints(d) {
  // survey points + profile completion credits (rewardPoints, Round 23 backend)
  const earned = d?.respPoints != null ? num(d.respPoints) + num(d?.rewardPoints) : num(d?.totalPoints);
  const redeemed = num(d?.redeemPoints);
  return {
    total: num(d?.totalPoints, earned - redeemed),
    earned,
    redeemed,
    threshold: num(d?.threshold, 15000) || 15000,
    rate: num(d?.conversionRate, 0.001)
  };
}

export function adaptStats(d) {
  const s = Array.isArray(d) ? d[0] || {} : d || {};
  return {
    total: num(s.total),
    available: num(s.available),
    complete: num(s.complete),
    disqualified: num(s.disqualified),
    abandoned: num(s.abdoned ?? s.abandoned),
    points: num(s.points)
  };
}

export function adaptSurveys(list) {
  return (Array.isArray(list) ? list : [])
    .filter((s) => !s.participationStatus || s.participationStatus === 'invited')
    .map((s) => ({
      id: s._id || s.slug,
      name: s.name || 'Survey',
      slug: s.slug,
      points: num(s.points),
      loi: num(s.loi),
      category: s.surveyCategory || '',
      source: s.source || '',
      createdAt: s.createdAt || null
    }))
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
}

/** The order profiles are shown in: the panel's own Profile.sortOrder (lowest first, set in the super admin),
 *  then the order the API sent them. Never alphabetical. */
const orderOf = (p) => (p?.sortOrder == null || p.sortOrder === '' || !Number.isFinite(Number(p.sortOrder)) ? Infinity : Number(p.sortOrder));
/** Primary profile: the API's Profile.primary flag when it is set, otherwise one of the default primary slugs. */
export const isPrimaryProfile = (p) => (typeof p?.primary === 'boolean' ? p.primary : PRIMARY_SLUGS.includes(String(p?.slug || '').toLowerCase()));

export function adaptProfiles(list) {
  const src = (Array.isArray(list) ? list : []).map((p, i) => [p, i]).sort((a, b) => orderOf(a[0]) - orderOf(b[0]) || a[1] - b[1]).map((x) => x[0]);
  return src.map((p) => {
    // pages: [[pageTitle, questionName, ...], ...] (same shape the existing profile flow reads)
    const pages = (Array.isArray(p.pages) ? p.pages : []).filter((pg) => Array.isArray(pg) && pg.length > 1);
    // each question once (the bank sometimes lists one twice), and never the WhatsApp copy of the phone,
    // which the question flow does not ask: the same count the flow's "Question n of N" starts from
    const questions = new Set(pages.flatMap((pg) => pg.slice(1)).filter((n) => n && n !== 'alternate-phone-whatsapp')).size;
    const primary = isPrimaryProfile(p);
    return {
      slug: p.slug,
      name: title(p.name || p.slug),
      primary,
      sortOrder: orderOf(p),
      completion: Math.min(100, Math.max(0, num(p.status, -1))),
      started: num(p.status, -1) >= 0,
      // issue #75: questions the server still counts as unanswered (the question screen opens on them)
      pending: Array.isArray(p.pending) ? p.pending.filter((n) => typeof n === 'string') : [],
      group: p.group || p.section || '',
      icon: p.icon || '',
      // primary profiles carry their own points; every other one is a survey card: 50 (short) or 70 (15+ questions)
      points: primary ? num(p.points, 50) || 50 : questions >= HIGH_PROFILE_MIN_QUESTIONS ? HIGH_PROFILE_POINTS : SHORT_PROFILE_POINTS,
      pages,
      questions,
      minutes: questions ? Math.max(1, Math.round(questions / 7)) : 0
    };
  });
}

/** A question definition from POST /api/v1/question. */
export function adaptQuestion(q) {
  if (!q || !q.name) return null;
  return {
    name: q.name,
    label: q.label || q.name,
    description: q.description || '',
    type: String(q.type || '').toLowerCase(),
    required: Boolean(q.required ?? q.isRequired),
    // the existing flow sends GET when a question has no parent field at all, POST otherwise
    hasParentField: Object.prototype.hasOwnProperty.call(q, 'parent'),
    parent: q.parent || null,
    children: Array.isArray(q.children) ? q.children : [],
    editable: q.isEditable ?? true,
    size: num(q.size, 6) || 6,
    hasOthers: Boolean(q.hasOthers),
    hasNone: Boolean(q.hasNone),
    hasSkip: Boolean(q.hasSkip),
    max: num(q.maxSelections, 0),
    isMoney: Boolean(q.isMoney),
    icon: q.icon || ''
  };
}

/** Options from /api/v1/option/:name. Strings and objects both occur. */
export function adaptOptions(list) {
  return (Array.isArray(list) ? list : []).map((o) =>
    typeof o === 'string' ? { label: o, value: o } : { label: o.label ?? o.value, value: o.value ?? o.label, img: o.img || '', exclusive: Boolean(o.isExclusive), describe: o.describeLabel || '' }
  );
}

/**
 * The member's activity feed: survey responses, plus finished profiles (GET /me/rewards history, issues #41 and #42)
 * and referral invitations sent (GET /me/invite, issue #41). Every row has a `kind` (survey, profile, reward, referral);
 * rows with points > 0 are what the Rewards history and points cards list.
 */
export function adaptActivity(list, rewards, invites) {
  const surveys = (Array.isArray(list) ? list : [])
    .filter((r) => r.status !== 'invited')
    .map((r) => ({
      id: r._id,
      kind: 'survey',
      status: r.status || 'other',
      name: r.survey?.name || 'Survey',
      slug: r.survey?.slug,
      category: r.survey?.surveyCategory || r.survey?.category || '',
      source: r.source || '',
      points: r.status === 'complete' ? num(r.points) : 0,
      loi: num(r.survey?.loi),
      start: r.timeline?.start || null,
      date: r.timeline?.end || r.updatedAt || r.timeline?.start || r.createdAt
    }));
  const hist = Array.isArray(rewards) ? rewards : Array.isArray(rewards?.history) ? rewards.history : [];
  const credits = hist
    .filter((r) => r && (r.status || 'credited') === 'credited')
    .map((r) => {
      const profile = r.category === 'profile';
      return {
        id: `rw-${r.id || r._id || r.slug}`,
        kind: profile ? 'profile' : 'reward',
        status: profile ? 'profile' : 'reward',
        name: profile ? title(r.title || r.slug || '') : r.title || r.slug || '',
        slug: r.slug || '',
        category: '',
        source: '',
        points: num(r.points),
        loi: 0,
        start: null,
        date: r.at || r.createdAt || null
      };
    });
  const sent = (Array.isArray(invites) ? invites : [])
    .filter((i) => i && i.email)
    .map((i) => ({ id: `rf-${i._id || i.email}`, kind: 'referral', status: 'referral', name: i.email, slug: '', category: '', source: '', points: 0, loi: 0, start: null, date: i.createdAt || null }));
  return [...surveys, ...credits, ...sent].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
}

export function adaptReferrals(invites, joined, me) {
  const inv = Array.isArray(invites) ? invites : [];
  const reg = Array.isArray(joined) ? joined : [];
  const rows = [
    ...inv.map((i) => {
      const r = reg.find((u) => (u.mail || '').toLowerCase() === (i.email || '').toLowerCase());
      return { email: i.email, name: r?.fullName || '', sentAt: i.createdAt, joinedAt: r?.createdAt || null, status: r ? (r.isVerified?.email === 'verified' ? 'verified' : 'joined') : 'invited' };
    }),
    ...reg
      .filter((u) => !inv.some((i) => (i.email || '').toLowerCase() === (u.mail || '').toLowerCase()))
      .map((u) => ({ email: u.mail, name: u.fullName || '', sentAt: null, joinedAt: u.createdAt, status: u.isVerified?.email === 'verified' ? 'verified' : 'joined' }))
  ];
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.turn2opinion.com';
  return {
    // Same link format as the current referral page, so existing tracking keeps working.
    link: me?.id ? `${origin}/?ref=${me.id}&signup` : '',
    rows,
    joined: rows.filter((r) => r.status !== 'invited').length,
    invited: inv.length
  };
}

export function adaptAlerts(list) {
  return (Array.isArray(list) ? list : []).map((a) => ({ id: a._id, title: a.title, body: a.subtitle || '', cta: a.cta || '', date: a.createdAt })).sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
}

// GET /api/v1/user/teen-profile -> { guardian: { relation, name, approvedAt }, consents: [{ who, version, at }] }
// The endpoint only answers for an active Teen, i.e. after the guardian consented.
export function adaptGuardian(d) {
  const g = d?.guardian;
  if (!g) return null;
  const rec = (Array.isArray(d.consents) ? d.consents : []).find((c) => c && c.who === 'guardian');
  return {
    status: rec || g.approvedAt ? 'approved' : 'pending',
    relation: g.relation || '',
    name: [g.name?.first, g.name?.last].filter(Boolean).join(' '),
    date: rec?.at || g.approvedAt || null,
    version: rec?.version || ''
  };
}

export function adaptSocials(list) {
  return (Array.isArray(list) ? list : []).map((s) => ({ platform: s.platform, url: s.url, points: num(s.points), status: s.status || 'not_started' }));
}

// ---------------- loaders (one per dashboard section) ----------------
export const LOADERS = {
  me: async () => adaptMe(await call(() => api.get('/api/v1/me'))),
  points: async () => adaptPoints(await call(() => api.get('/api/v1/me/points'))),
  stats: async () => adaptStats(await call(() => api.get('/api/v1/me/statistics'))),
  surveys: async () => adaptSurveys(await call(() => api.post('/api/v1/me/survey', { status: 'active' }))),
  profiles: async (ctx) => adaptProfiles(await call(() => api.post('/api/v1/profile', { category: ctx.me?.category }))),
  activity: async () => {
    // surveys must load; the profile credits and referral invitations are added when they load
    const [list, rewards, invites] = await Promise.all([
      call(() => api.post('/api/v1/response', { status: { $nin: ['invited'] } })),
      call(() => api.get('/api/v1/me/rewards')).catch(() => null),
      call(() => api.get('/api/v1/me/invite')).catch(() => [])
    ]);
    return adaptActivity(list, rewards, invites);
  },
  referrals: async (ctx) => {
    const [inv, reg] = await Promise.all([call(() => api.get('/api/v1/me/invite')), call(() => api.post('/api/v1/user', { referredBy: ctx.me?.id })).catch(() => [])]);
    return adaptReferrals(inv, reg, ctx.me);
  },
  alerts: async () => adaptAlerts(await call(() => api.get('/api/v1/alerts'))),
  guardian: async (ctx) => (ctx.me?.type === 'teen' ? adaptGuardian(await call(() => api.get('/api/v1/user/teen-profile'))) : null),
  socials: async () => adaptSocials(await call(() => api.get('/api/v1/socials'))),
  answers: async () => {
    // Professional expertise + notification channels, read from saved profile answers.
    const keys = ['communication-methods', 'empstat', 'industry', 'add-seniority', 'orgsize', 'orgdecision', 'jobrole', 'department'];
    const d = await call(() => api.post('/api/v1/me', { questions: keys }));
    const out = {};
    keys.forEach((k) => {
      if (d && d[k] != null) out[k] = d[k];
    });
    return out;
  }
};

/** Load one section. In the design preview (no server) the demo fixtures answer instead. */
export async function loadSection(name, ctx) {
  if (ENV.DEMO_MODE) return demoSection(name, ctx);
  return LOADERS[name](ctx);
}


// ---------------- payment methods ----------------
export const PAY_KEYS = ['payment-method', 'payment-method-bank-ifsc', 'payment-method-bank-account', 'payment-method-bank-name', 'payment-method-amazon', 'payment-method-paypal', 'payment-method-upi', 'payment-method-primary'];
const PAY_DEFAULT = [
  { value: 'wire-transfer', label: 'Bank transfer' },
  { value: 'upi', label: 'UPI' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'amazon-gift-card', label: 'Amazon gift card' }
];
const PAY_STORE = 't2o_member_demo_pay';
function demoPayStore() {
  try {
    return JSON.parse(sessionStorage.getItem(PAY_STORE) || 'null') || { 'payment-method-upi': 'asha@okaxis', 'payment-method-primary': 'upi' };
  } catch {
    return {};
  }
}
async function demoPayments() {
  await new Promise((r) => setTimeout(r, 250));
  return { options: PAY_DEFAULT, values: demoPayStore() };
}
async function demoSavePayment(body) {
  await new Promise((r) => setTimeout(r, 350));
  const next = { ...demoPayStore(), ...body };
  try {
    sessionStorage.setItem(PAY_STORE, JSON.stringify(next));
  } catch {
    /* private mode: keep it for this page only */
  }
  return true;
}

// ---------------- social accounts ----------------
// Same answer keys as the old My account page and the "Social profiles" step of the Additional details profile.
export const SOCIAL_ANSWER_KEYS = ['social-media-whatsapp', 'social-media-instagram', 'social-media-facebook', 'social-media-linkedin', 'social-media-youtube', 'social-media-x'];
const SOC_STORE = 't2o_member_demo_social';
function demoSocialStore() {
  try {
    return JSON.parse(sessionStorage.getItem(SOC_STORE) || 'null') || { 'social-media-instagram': 'https://www.instagram.com/asha.k' };
  } catch {
    return {};
  }
}

// ---------------- actions (writes, all existing endpoints) ----------------
/** A support ticket from /api/v1/support. */
export function adaptTicket(d) {
  if (!d) return null;
  return { id: d._id || d.id || '', no: d.ticketNo || '', subject: d.subject || '', description: d.description || '', topic: d.category || '', status: String(d.status || 'new').toLowerCase(), at: d.createdAt || d.created?.At || null };
}
const demoTicketStore = [
  { id: 'demo-1', no: 'T2O-2087', subject: 'Points for the coffee survey', description: 'I finished the coffee habits survey yesterday but the points are not showing yet.', topic: 'rewards', status: 'closed', at: new Date(Date.now() - 12 * 864e5).toISOString() },
  { id: 'demo-2', no: 'T2O-2141', subject: 'Change my date of birth', description: 'My date of birth was entered wrong at sign-up.', topic: 'account', status: 'open', at: new Date(Date.now() - 2 * 864e5).toISOString() }
];
const demoTickets = () => demoTicketStore.map((x) => ({ ...x }));
const demoTicketThread = (id) =>
  id === 'demo-1'
    ? [{ id: 'r1', message: 'Thanks for waiting. The survey was confirmed complete and 120 points are now in your balance.', by: 'Turn2Opinion Support', at: new Date(Date.now() - 11 * 864e5).toISOString() }]
    : id === 'demo-2'
      ? [{ id: 'r2', message: 'Thanks, we have your request. Our team is checking your sign-up details and will reply here and by email within 2 working days.', by: 'Turn2Opinion Support', at: new Date(Date.now() - 864e5).toISOString() }]
      : [];

export const actions = {
  /** Payment methods: the same option list and profile answers the old My account page used. */
  async paymentMethods() {
    if (ENV.DEMO_MODE) return demoPayments();
    const [opts, d] = await Promise.all([call(() => api.get('/api/v1/option/payment-method')).catch(() => []), call(() => api.post('/api/v1/me', { questions: PAY_KEYS }))]);
    const list = (Array.isArray(opts) ? opts : []).map((o) => ({ value: o.value ?? o.name, label: o.label ?? o.name ?? o.value })).filter((o) => o.value);
    const values = {};
    PAY_KEYS.forEach((k) => d && d[k] != null && (values[k] = d[k]));
    return { options: list.length ? list : PAY_DEFAULT, values };
  },
  /** Saved social accounts: { 'social-media-<net>': value } (POST /api/v1/me with the answer keys). */
  async socials() {
    if (ENV.DEMO_MODE) {
      await new Promise((r) => setTimeout(r, 250));
      return demoSocialStore();
    }
    const d = await call(() => api.post('/api/v1/me', { questions: SOCIAL_ANSWER_KEYS }));
    const values = {};
    SOCIAL_ANSWER_KEYS.forEach((k) => d && d[k] != null && d[k] !== '' && (values[k] = String(d[k])));
    return values;
  },
  /** Save social accounts as profile answers (PATCH /api/v1/me/answer), the same call the old page used. */
  async saveSocials(body) {
    if (ENV.DEMO_MODE) {
      await new Promise((r) => setTimeout(r, 350));
      try {
        sessionStorage.setItem(SOC_STORE, JSON.stringify({ ...demoSocialStore(), ...body }));
      } catch {
        /* private mode */
      }
      return true;
    }
    const r = await api.patch('/api/v1/me/answer', body);
    if (!ok(r)) throw new Error((r && r.message) || 'request failed');
    return true;
  },
  async savePayment(body) {
    if (ENV.DEMO_MODE) return demoSavePayment(body);
    const r = await api.patch('/api/v1/me/answer', body);
    if (!ok(r)) throw new Error((r && r.message) || 'request failed');
    return true;
  },
  async uploadPhoto(file) {
    if (ENV.DEMO_MODE) return demoSection('upload', { file });
    const fd = new FormData();
    fd.append('file', file);
    const r = await api.post('/api/v1/upload/image', fd);
    const url = r?.file?.url || r?.data?.file?.url || r?.data?.url;
    if (!url) throw new Error('upload');
    const s = await api.put('/api/v1/me', { profilePicture: url });
    if (!ok(s)) throw new Error('save');
    return url;
  },
  async removePhoto() {
    if (ENV.DEMO_MODE) return true;
    const s = await api.put('/api/v1/me', { profilePicture: null });
    if (!ok(s)) throw new Error('save');
    return true;
  },
  async invite(emails) {
    if (ENV.DEMO_MODE) return { invited: emails, alreadyRegistered: [] };
    return call(() => api.post('/api/v1/me/invite', { emails }));
  },
  async changePassword(oldPassword, newPassword, cnfPassword) {
    if (ENV.DEMO_MODE) return 'Password changed';
    const r = await api.patch('/api/v1/me', { oldPassword, newPassword, cnfPassword });
    if (!ok(r)) throw new Error(r?.message || 'error');
    return r.message;
  },
  async saveChannels(list) {
    if (ENV.DEMO_MODE) return true;
    const r = await api.patch('/api/v1/me/answer', { 'communication-methods': list });
    if (!ok(r)) throw new Error(r?.message || 'error');
    return true;
  },
  async changeEmail(email) {
    if (ENV.DEMO_MODE) return 'Preview: no email was sent.';
    const r = await api.patch('/api/v1/me/change-email', { email });
    if (!ok(r)) throw new Error(r?.message || 'error');
    return r.message;
  },
  async verifySocial(platform, socialId, screenshot) {
    if (ENV.DEMO_MODE) return 'Preview: submitted.';
    const fd = new FormData();
    fd.append('platform', platform);
    fd.append('socialId', socialId);
    fd.append('screenshot', screenshot);
    const r = await api.post('/api/v1/follow-social/verify', fd);
    if (!ok(r)) throw new Error(r?.message || 'error');
    return r.message;
  },
  // ---- profiles and surveys (the same endpoints the existing member app calls) ----
  async question(name) {
    if (ENV.DEMO_MODE) return demoQuestion(name);
    const d = await call(() => api.post('/api/v1/question', { name }));
    return adaptQuestion(Array.isArray(d) && d.length === 1 ? d[0] : null);
  },
  /** Options (choice questions) or validation (text questions); dependent ones send the parent's answer. */
  async options(q, parentValue) {
    if (ENV.DEMO_MODE) return demoOptions(q, parentValue);
    const kind = CHOICE.includes(q.type) ? 'option' : 'validation';
    if (q.parent && (parentValue == null || parentValue === '' || (Array.isArray(parentValue) && !parentValue.length))) return kind === 'option' ? [] : null;
    const r = q.hasParentField ? await api.post(`/api/v1/${kind}/${q.name}`, { parentValue }) : await api.get(`/api/v1/${kind}/${q.name}`);
    const d = r?.data ?? (kind === 'option' ? [] : null);
    return kind === 'option' ? adaptOptions(d) : d;
  },
  async answers(questions) {
    if (ENV.DEMO_MODE) return demoAnswers(questions);
    return (await call(() => api.post('/api/v1/me', { questions }))) || {};
  },
  /** Saves answers. Resolves to the profiles this save completed and credited ([] when none). */
  async saveProfile(values) {
    let credited = [];
    if (ENV.DEMO_MODE) {
      await demoSave(values);
      credited = await demoCreditProfiles(demoPrefs().as).catch(() => []);
    } else {
      const r = await api.patch('/api/v1/me/profile', values);
      if (!ok(r)) throw new Error(r?.message || 'error');
      credited = Array.isArray(r.data) ? r.data.filter((x) => x && x.slug && x.points > 0) : [];
    }
    credited.forEach((x) => announceReward({ kind: 'profile', slug: x.slug, title: x.name || x.slug, points: x.points }));
    return credited;
  },
  /** Opens a survey for this member: { name, slug, pages, description, thankyou, link, respID }. */
  async startSurvey(slug) {
    if (ENV.DEMO_MODE) return demoStartSurvey(slug);
    return call(() => api.put('/api/v1/me/survey', { slug }));
  },
  /** meta: { slug, title, points } of the survey, for the reward animation once the server confirms. */
  async saveSurvey(values, respID, meta = {}) {
    if (ENV.DEMO_MODE) {
      await demoSave(values);
      demoSurveyDone(demoLastSurvey());
    } else {
      const r = await api.patch('/api/v1/me/survey', { ...values, respID });
      if (!ok(r)) throw new Error(r?.message || 'error');
    }
    announceReward({ kind: 'survey', slug: meta.slug, title: meta.title, points: meta.points });
    return true;
  },
  // ---- Help: support tickets (existing /api/v1/support endpoints, same shapes as the old Support page) ----
  async tickets(email) {
    if (ENV.DEMO_MODE) return demoTickets();
    const list = await call(() => api.post('/api/v1/support', { 'issueRaisedBy.email': email }));
    return (Array.isArray(list) ? list : []).map(adaptTicket);
  },
  async raiseTicket({ topic, subject, description, type }) {
    if (ENV.DEMO_MODE) {
      const tk = { id: `demo-${Date.now()}`, no: `T2O-${String(Math.floor(Math.random() * 9000) + 1000)}`, subject, description, topic, status: 'new', at: new Date().toISOString() };
      demoTicketStore.unshift(tk);
      return { ticket: tk, message: 'Preview: no ticket was sent.' };
    }
    const r = await api.put('/api/v1/support', { subject, description, category: topic, department: 'member-help', priority: 'normal', tags: ['help-centre', type].filter(Boolean) });
    if (!ok(r)) throw new Error(r?.message || 'error');
    return { ticket: adaptTicket(r.data), message: r.message || '' };
  },
  async ticketThread(id) {
    if (ENV.DEMO_MODE) return demoTicketThread(id);
    const list = await call(() => api.get(`/api/v1/support/${encodeURIComponent(id)}/reply`));
    return (Array.isArray(list) ? list : [])
      .map((c) => ({ id: c._id, message: c.message || '', by: c.created?.By?.fullName || c.created?.By?.name?.first || 'Turn2Opinion Support', at: c.createdAt || c.created?.At || null }))
      .reverse();
  },
  async country() {
    if (ENV.DEMO_MODE) return 'in';
    const r = await api.get('/api/v1/get-country').catch(() => null);
    return String(r?.country || r?.data?.country || '').toLowerCase().trim();
  },
  async logout() {
    if (!ENV.DEMO_MODE) await api.delete?.('/api/v1/me').catch(() => {});
    try {
      localStorage.removeItem('token');
    } catch {
      /* ignore */
    }
  }
};
