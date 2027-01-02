// Backend API -> data adapter -> dashboard state.
//
// Every call here is an EXISTING endpoint, used with the same request shape the current member area
// sends (see BACKEND-DEPENDENCIES.md for the list). The adapters turn backend shapes into small,
// stable objects so components never read backend field names directly. If the backend changes a
// field, only this file changes.
import { leaveConnect } from '../connect/push.js';
import { api } from '../../utils/api.js';
import { store } from '../../utils/storage.js';
import { ipCountry } from '../../utils/ipCountry.js';
import { ENV } from '../../config/env.js';
import { memberTypeOf, PRIMARY_SLUGS, SHORT_PROFILE_POINTS, HIGH_PROFILE_POINTS, HIGH_PROFILE_MIN_QUESTIONS } from '../config/memberTypes.js';
import { demoPrefs, demoProfilePrompt, demoSection, demoSendSocialReward, demoSocialPopup, demoSocialRewards, demoSurveyDone } from './demo.js';
import { demoAnswers, demoCreditProfiles, demoLastSurvey, demoOptions, demoQuestion, demoSave, demoStartSurvey } from './demoQuestions.js';
import { announceReward } from './rewardBus.js';

export const CHOICE = ['select', 'multiselect', 'checkbox', 'radio'];

const ok = (r) => r && r.status === 'success';
async function call(fn) {
  const r = await fn();
  if (!ok(r)) {
    const e = new Error((r && r.message) || 'request failed');
    e.code = r?.code;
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
    middleName: name.middle || '',
    // the one-time name + mobile edit (PUT /api/v1/me/identity); null until used
    identityEditedAt: d.identityEditedAt || null,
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
    // (a student's study questions: only the ones that apply to them, counted by the server)
    const study = num(p.studentAsked, 0);
    const questions = new Set(pages.flatMap((pg) => pg.slice(1)).filter((n) => n && n !== 'alternate-phone-whatsapp' && !(study && String(n).startsWith('student-')))).size + study;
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
      // study questions still open for a student whose Education profile already counts as complete (never locks anything)
      studentLeft: num(p.studentLeft, 0),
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
    icon: q.icon || '',
    // student questions: the answers this list hangs on, sent with the request for its options
    needs: Array.isArray(q.needs) ? q.needs : [],
    emoji: q.emoji || '',
    // a work question a student is not asked: { questions: [employment status questions], value: 'student' }
    hideWhen: q.hideWhen && Array.isArray(q.hideWhen.questions) ? q.hideWhen : null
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

// A member's follow request status, as the "Stay connected" card shows it.
const FOLLOW_STATUS = { pending: 'pending', approved: 'rewarded', rejected: 'rejected' };
/**
 * Social pages (GET /api/v1/socials) joined with the member's own follow requests (GET /api/v1/follow-social/verify).
 * Issue #107: /socials has no per-member status, so after a refresh a sent request showed as "Follow" again.
 * The newest request per page decides: pending, rewarded (approved) or rejected (with the reason, sendable again).
 */
export function adaptSocials(list, requests = [], meId = '') {
  const latest = new Map();
  (Array.isArray(requests) ? requests : []).forEach((r) => {
    const by = String(r?.created?.By?._id || r?.created?.By || '');
    if (meId && by && by !== String(meId)) return; // staff accounts get every member's requests
    const key = String(r?.platform || '').toLowerCase();
    const at = new Date(r?.updatedAt || r?.createdAt || 0).getTime() || 0;
    const prev = latest.get(key);
    if (key && (!prev || at > prev.at)) latest.set(key, { at, r });
  });
  return (Array.isArray(list) ? list : []).map((s) => {
    const req = latest.get(String(s.platform || '').toLowerCase())?.r;
    const status = (req && FOLLOW_STATUS[req.status]) || s.status || 'not_started';
    return { platform: s.platform, url: s.url, points: num(s.points), status, handle: req?.user || '', reason: status === 'rejected' ? String(req?.reason || '') : '' };
  });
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
  messages: async () => {
    const inbox = adaptInbox(await call(() => api.get('/api/v1/messages')));
    // help desk tickets (MADP automation and our team) sit next to the chats, newest first
    if (!(await helpdeskOn())) return inbox;
    const hd = await call(() => api.get('/api/v1/helpdesk/tickets')).catch(() => null);
    const extra = (hd?.tickets || []).map(helpdeskConversation).filter((c) => !inbox.conversations.some((x) => x.no === c.no));
    extra.forEach((c) => helpdeskNos.add(c.no));
    if (!extra.length) return inbox;
    const conversations = [...inbox.conversations, ...extra].sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
    const unreadC = conversations.filter((c) => c.unread > 0).length;
    return { ...inbox, conversations, unread: { ...inbox.unread, conversations: unreadC, total: unreadC + inbox.unread.announcements } };
  },
  guardian: async (ctx) => (ctx.me?.type === 'teen' ? adaptGuardian(await call(() => api.get('/api/v1/user/teen-profile'))) : null),
  socials: async (ctx) => {
    // the member's own requests decide each page's status; the pages still show if that list can't load
    const [list, requests] = await Promise.all([
      call(() => api.get('/api/v1/socials')),
      call(() => api.get('/api/v1/follow-social/verify')).catch(() => [])
    ]);
    return adaptSocials(list, requests, ctx?.me?.id);
  },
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
  if (ENV.DEMO_MODE && name === 'messages') return demoInbox();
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

// ---------------- messages (/api/v1/messages: chats answered from MADP + messages the team sent) ----------------
export function adaptConversation(c) {
  return {
    id: c.id || c.no,
    no: c.no || '',
    subject: c.subject || '',
    topic: c.topic || '',
    status: c.status || 'new',
    state: c.state || 'waiting',
    preview: c.preview || '',
    lastFrom: c.lastFrom || 'member',
    unread: num(c.unread),
    replies: num(c.replies),
    canReply: c.canReply !== false && c.status !== 'closed',
    createdAt: c.createdAt || null,
    updatedAt: c.updatedAt || c.createdAt || null,
    helpdesk: c.helpdesk === true
  };
}
/** MADP help desk ticket numbers look like T2O-2612-00001 (panel, year and month, number). */
export const isHelpdeskNo = (no) => /^[A-Z0-9]{2,8}-\d{4}-\d{5}$/.test(String(no || ''));
/** Ticket numbers the Messages page got from the help desk; any other number is a panel chat. */
const helpdeskNos = new Set();
const viaHelpdesk = (no) => helpdeskNos.has(String(no)) || (!helpdeskNos.size && isHelpdeskNo(no));
const HD_STATE = { Sent: 'waiting', 'Our team is on it': 'waiting', Replied: 'replied', 'Waiting for you': 'replied' };
/** A help desk ticket (GET /api/v1/helpdesk/tickets) as a Messages conversation, so its replies show here too. */
export function helpdeskConversation(t) {
  return adaptConversation({
    no: t.ticket_no,
    subject: t.subject || t.topic || 'Your query',
    topic: 'other',
    status: t.solved ? 'resolved' : 'open',
    state: t.solved ? 'resolved' : HD_STATE[t.status_label] || 'waiting',
    preview: t.preview || '',
    lastFrom: 'team',
    unread: t.unread,
    updatedAt: t.updated_at,
    helpdesk: true
  });
}
/** A help desk thread (GET /api/v1/helpdesk/tickets/:no) in the Messages page's shape. */
export function helpdeskThread(d, row = {}) {
  const msgs = Array.isArray(d?.messages) ? d.messages : [];
  return {
    conversation: adaptConversation({
      ...row,
      no: d?.ticket_no || row.no,
      status: d?.solved ? 'resolved' : 'open',
      state: d?.solved ? 'resolved' : HD_STATE[d?.status_label] || row.state || 'waiting',
      replies: msgs.filter((m) => m.from !== 'member').length,
      updatedAt: msgs.length ? msgs[msgs.length - 1].created_at : row.updatedAt,
      helpdesk: true
    }),
    messages: msgs.map((m) => ({ id: m.id, from: m.from === 'member' ? 'member' : 'team', name: m.from === 'member' ? '' : m.author || 'Turn2Opinion Support', body: m.body || '', at: m.created_at || null }))
  };
}
export function adaptInbox(d) {
  const conversations = (Array.isArray(d?.conversations) ? d.conversations : []).map(adaptConversation);
  const announcements = (Array.isArray(d?.announcements) ? d.announcements : []).map((a) => ({ id: a.id, title: a.title || '', subtitle: a.subtitle || '', body: a.body || '', cta: a.cta || '', ctaLabel: a.ctaLabel || '', style: a.style || 'normal', at: a.sentAt || null, read: !!a.read }));
  const unreadC = conversations.filter((c) => c.unread > 0).length;
  const unreadA = announcements.filter((a) => !a.read).length;
  return {
    conversations,
    announcements,
    unread: { conversations: unreadC, announcements: unreadA, total: unreadC + unreadA },
    topics: Array.isArray(d?.topics) && d.topics.length ? d.topics : ['general', 'surveys', 'rewards', 'profile', 'account', 'technical', 'other'],
    limits: { subject: num(d?.limits?.subject, 120), message: num(d?.limits?.message, 2000) }
  };
}
const adaptThread = (d) => ({
  conversation: adaptConversation(d?.conversation || {}),
  messages: (Array.isArray(d?.messages) ? d.messages : []).map((m) => ({ id: m.id, from: m.from === 'team' ? 'team' : 'member', name: m.name || '', body: m.body || '', at: m.at || null }))
});

// Design preview: a small inbox that answers like the server (and "replies" after a moment).
const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();
const demoMsg = {
  conversations: [
    {
      no: 'T2O-3112', subject: 'Points for the coffee habits survey', topic: 'rewards', status: 'pending', createdAt: ago(30),
      thread: [
        { id: 'a1', from: 'member', name: 'You', body: 'I finished the coffee habits survey yesterday but the 120 points are not in my balance yet.', at: ago(30) },
        { id: 'a2', from: 'team', name: 'Asha · Turn2Opinion team', body: 'Thanks for telling us! The study partner confirmed your complete this morning, so 120 points are on their way. They will show in your balance within 24 hours.', at: ago(3) }
      ],
      seen: 0
    },
    {
      no: 'T2O-3087', subject: 'Change my date of birth', topic: 'account', status: 'open', createdAt: ago(70),
      thread: [
        { id: 'b1', from: 'member', name: 'You', body: 'My date of birth was saved wrong when I signed up. Can you fix it?', at: ago(70) },
        { id: 'b2', from: 'team', name: 'Rahul · Turn2Opinion team', body: 'Of course. For your safety, please reply with the correct date and the city you signed up from.', at: ago(52) },
        { id: 'b3', from: 'member', name: 'You', body: '14 March 1994, Pune.', at: ago(50) }
      ],
      seen: 3
    },
    {
      no: 'T2O-2950', subject: 'Survey closed before I finished', topic: 'surveys', status: 'resolved', createdAt: ago(400),
      thread: [
        { id: 'c1', from: 'member', name: 'You', body: 'The grocery survey closed at question 18.', at: ago(400) },
        { id: 'c2', from: 'team', name: 'Turn2Opinion team', body: 'Sorry about that. The study reached its quota while you were answering. We added 25 bonus points for your time.', at: ago(390) }
      ],
      seen: 2
    }
  ],
  announcements: [
    { id: 'm0', title: 'Happy New Year from all of us! 🎉', subtitle: '', body: 'Thank you for being a valued part of our community this year. Your opinions help shape better products and services.\n\nWishing you a happy and prosperous New Year!', cta: '/member/surveys/', ctaLabel: 'See surveys', style: 'new_year', sentAt: ago(2), read: false },
    { id: 'm1', title: 'Three new surveys this week', subtitle: 'Shopping, travel and tech', body: 'We have opened three new surveys that match your profile. Each takes about 10 minutes and pays up to 150 points.', cta: '/member/surveys/', ctaLabel: 'See surveys', sentAt: ago(6), read: false },
    { id: 'm2', title: 'Your quality score now counts more', subtitle: '', body: 'Members with a Very good quality score get invited first. Take your time and answer honestly to keep yours high.', cta: '/member/quality-score/', ctaLabel: 'My quality score', sentAt: ago(120), read: true }
  ]
};
const STATE = { pending: 'replied', resolved: 'resolved', closed: 'closed' };
function demoRow(c) {
  const team = c.thread.filter((m) => m.from === 'team');
  const last = c.thread[c.thread.length - 1];
  return { id: c.no, no: c.no, subject: c.subject, topic: c.topic, status: c.status, state: STATE[c.status] || 'waiting', preview: last.body.slice(0, 160), lastFrom: last.from, unread: c.thread.slice(c.seen).filter((m) => m.from === 'team').length, replies: team.length, canReply: c.status !== 'closed', createdAt: c.createdAt, updatedAt: last.at };
}
async function demoInbox() {
  await new Promise((r) => setTimeout(r, 300));
  const { state } = demoPrefs();
  if (state === 'error') throw new Error('Preview: simulated error');
  if (state === 'empty') return adaptInbox({});
  return adaptInbox({ conversations: demoMsg.conversations.map(demoRow).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)), announcements: demoMsg.announcements });
}
function demoThread(no) {
  const c = demoMsg.conversations.find((x) => x.no === no);
  if (!c) throw new Error('Conversation not found');
  c.seen = c.thread.length;
  return adaptThread({ conversation: demoRow(c), messages: c.thread });
}

// ---------------- actions (writes, all existing endpoints) ----------------
/** A support ticket from /api/v1/support. */
export function adaptTicket(d) {
  if (!d) return null;
  return { id: d._id || d.id || '', no: d.ticketNo || '', subject: d.subject || '', description: d.description || '', topic: d.category || '', status: String(d.status || 'new').toLowerCase(), at: d.createdAt || d.created?.At || null };
}
/**
 * MADP help desk (Kunal, 9 Dec 2026: one ticket flow on T2O, MFR and MHO). While MADP has linked this panel
 * (GET /api/v1/helpdesk/status says enabled), "Raise a query" goes to MADP's automated support: automation answers
 * what it can and hands the rest to the team's Ticket desk. Otherwise the panel's own /api/v1/support ticket is used,
 * as before. Help topics map to MADP's ticket categories; the text decides the exact intent.
 */
export const HELPDESK_CATEGORY = {
  profiles: 'Profile',
  profile: 'Profile',
  surveys: 'Surveys',
  pro: 'Surveys',
  rewards: 'Points',
  account: 'Account',
  settings: 'Account',
  privacy: 'Account'
};
export const helpdeskCategory = (topic) => HELPDESK_CATEGORY[topic] || 'Something else';
/** The member's words for MADP: subject and details, within MADP's 1,000 characters. */
export const helpdeskMessage = (subject, description) => `${String(subject || '').trim()}\n\n${String(description || '').trim()}`.trim().slice(0, 1000);
const HELPDESK_STATUS = { Sent: 'new', Replied: 'open', 'Our team is on it': 'open', 'Waiting for you': 'pending', Solved: 'resolved' };
/** A help desk ticket in the shape the Help page lists; ids start with "hd:" so the thread is read from MADP. */
export function adaptHelpdeskTicket(t) {
  if (!t) return null;
  return {
    id: `hd:${t.ticket_no}`,
    no: t.ticket_no || '',
    subject: t.subject || t.topic || 'Your query',
    description: t.preview || '',
    topic: t.topic || '',
    status: t.solved ? 'resolved' : HELPDESK_STATUS[t.status_label] || 'open',
    at: t.updated_at || null
  };
}
/**
 * Replies from the team on a help desk ticket, newest first like the panel's own replies. The list also carries
 * `ask`: "solved" while MADP waits for "Did this solve it?", "team" after a first "No" (one more "No" hands the
 * ticket to a person on MADP's Ticket desk), otherwise null.
 */
export function adaptHelpdeskThread(d) {
  const list = (d?.messages || [])
    .filter((m) => m.from !== 'member')
    .map((m) => ({ id: m.id, message: m.body || '', by: m.author || 'Turn2Opinion Support', at: m.created_at || null }))
    .reverse();
  list.ask = d?.solved ? null : d?.show_feedback ? 'solved' : d?.clarify_options ? 'team' : null;
  return list;
}
let helpdeskCache = null;
async function helpdeskOn() {
  if (helpdeskCache && Date.now() - helpdeskCache.at < 60_000) return helpdeskCache.on;
  let on = false;
  try {
    const r = await api.get('/api/v1/helpdesk/status');
    on = ok(r) && r.data?.enabled === true;
  } catch {
    on = false;
  }
  helpdeskCache = { at: Date.now(), on };
  return on;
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

// Preview only: account requests kept in sessionStorage. The password "wrong" is refused.
const DEL_STORE = 't2o_demo_account_requests';
function demoAccountRequests() {
  try {
    return JSON.parse(sessionStorage.getItem(DEL_STORE) || '[]');
  } catch {
    return [];
  }
}
async function demoAccountAction(body) {
  await new Promise((r) => setTimeout(r, 450));
  if (!body.password || body.password === 'wrong') throw Object.assign(new Error('That password is not right. Please try again.'), { code: 'password' });
  const a = body.action;
  const kind = a === -1 ? 'hold' : typeof a === 'number' ? 'deactivate' : String(a).toLowerCase();
  const row = { id: Math.random().toString(16).slice(2).padEnd(24, '0'), kind, days: typeof a === 'number' && a > 0 ? a : null, status: 'requested', note: '', at: new Date().toISOString() };
  try {
    sessionStorage.setItem(DEL_STORE, JSON.stringify([row, ...demoAccountRequests()]));
  } catch {
    /* private mode */
  }
  return { requestId: row.id, kind, days: row.days, status: 'requested' };
}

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
  /** One-time name + mobile change: { first, middle, last, phone (digits with dial code), phoneCountry }. */
  async saveIdentity(body) {
    if (ENV.DEMO_MODE) return { first: body.first, middle: body.middle, last: body.last, phone: body.phone, identityEditedAt: new Date().toISOString() };
    const r = await api.put('/api/v1/me/identity', body);
    if (!ok(r)) throw Object.assign(new Error(r?.message || 'error'), { code: r?.error, field: r?.field });
    return r.data;
  },
  /** Account & privacy: the member's own pause / hold / delete / reactivate requests (GET /api/v1/auth/delete). */
  async accountRequests() {
    if (ENV.DEMO_MODE) return demoAccountRequests();
    return call(() => api.get('/api/v1/auth/delete'));
  },
  /** File one: { id, action: 30 | 60 | 90 | -1 | 'Delete' | 'reactivate', password }. The Support Team carries it out. */
  async accountAction(body) {
    if (ENV.DEMO_MODE) return demoAccountAction(body);
    const r = await api.post('/api/v1/auth/delete', body);
    if (!ok(r)) throw Object.assign(new Error(r?.message || 'request failed'), { code: r?.error });
    return r.data;
  },
  /** Home location, any number of times: { country: 'IN', state: 'IN-DL', city, zip }. */
  async saveLocation(body) {
    if (ENV.DEMO_MODE) return { ...body };
    const r = await api.put('/api/v1/me/location', body);
    if (!ok(r)) throw Object.assign(new Error(r?.message || 'error'), { code: r?.error, field: r?.field });
    return r.data;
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
  async options(q, parentValue, needs) {
    if (ENV.DEMO_MODE) return demoOptions(q, parentValue);
    const kind = CHOICE.includes(q.type) ? 'option' : 'validation';
    if (q.parent && (parentValue == null || parentValue === '' || (Array.isArray(parentValue) && !parentValue.length))) return kind === 'option' ? [] : null;
    if (q.needs && q.needs.length) return adaptOptions((await call(() => api.post(`/api/v1/option/${q.name}`, { with: needs || {} }))) || []);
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
    const own = (Array.isArray(list) ? list : []).map(adaptTicket);
    if (!(await helpdeskOn())) return own;
    // help desk tickets next to any older panel tickets, newest first
    const hd = await call(() => api.get('/api/v1/helpdesk/tickets')).catch(() => null);
    const rows = [...(hd?.tickets || []).map(adaptHelpdeskTicket), ...own];
    return rows.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
  },
  async raiseTicket({ topic, subject, description, type }) {
    if (ENV.DEMO_MODE) {
      const tk = { id: `demo-${Date.now()}`, no: `T2O-${String(Math.floor(Math.random() * 9000) + 1000)}`, subject, description, topic, status: 'new', at: new Date().toISOString() };
      demoTicketStore.unshift(tk);
      return { ticket: tk, message: 'Preview: no ticket was sent.' };
    }
    if (await helpdeskOn()) {
      const d = await call(() => api.post('/api/v1/helpdesk/tickets', { category: helpdeskCategory(topic), message: helpdeskMessage(subject, description) }));
      return {
        ticket: { id: `hd:${d.ticket_no}`, no: d.ticket_no, subject, description, topic, status: 'new', at: new Date().toISOString() },
        message: ''
      };
    }
    const r = await api.put('/api/v1/support', { subject, description, category: topic, department: 'member-help', priority: 'normal', tags: ['help-centre', type].filter(Boolean) });
    if (!ok(r)) throw new Error(r?.message || 'error');
    return { ticket: adaptTicket(r.data), message: r.message || '' };
  },
  async ticketThread(id) {
    if (ENV.DEMO_MODE) return demoTicketThread(id);
    if (String(id).startsWith('hd:')) return adaptHelpdeskThread(await call(() => api.get(`/api/v1/helpdesk/tickets/${encodeURIComponent(String(id).slice(3))}`)));
    const list = await call(() => api.get(`/api/v1/support/${encodeURIComponent(id)}/reply`));
    return (Array.isArray(list) ? list : [])
      .map((c) => ({ id: c._id, message: c.message || '', by: c.created?.By?.fullName || c.created?.By?.name?.first || 'Turn2Opinion Support', at: c.createdAt || c.created?.At || null }))
      .reverse();
  },
  /** "Did this solve it?" on a help desk ticket (id "hd:<ticket no>"). */
  async helpdeskFeedback(id, solved) {
    if (ENV.DEMO_MODE) return { ok: true };
    return call(() => api.post(`/api/v1/helpdesk/tickets/${encodeURIComponent(String(id).replace(/^hd:/, ''))}/feedback`, { solved: solved === true }));
  },
  // ---- Messages: chats with the team (answered from MADP's Ticket desk) and messages the team sent ----
  async messageThread(no) {
    if (ENV.DEMO_MODE) return demoThread(no);
    if (viaHelpdesk(no)) return helpdeskThread(await call(() => api.get(`/api/v1/helpdesk/tickets/${encodeURIComponent(no)}`)), { no });
    return adaptThread(await call(() => api.get(`/api/v1/messages/conversations/${encodeURIComponent(no)}`)));
  },
  async startConversation({ subject, message, topic }) {
    if (ENV.DEMO_MODE) {
      const no = `T2O-${3200 + demoMsg.conversations.length}`;
      demoMsg.conversations.unshift({ no, subject, topic, status: 'new', createdAt: new Date().toISOString(), thread: [{ id: `n${Date.now()}`, from: 'member', name: 'You', body: message, at: new Date().toISOString() }], seen: 1 });
      return demoThread(no);
    }
    // Kunal, 10 Dec 2026: "New" on the Messages page wrote the panel's own ticket (THLP…), so MADP's automation never
    // saw it. While MADP's help desk is linked it goes there, like MHO: automation answers what it can, the rest goes
    // to the team's Ticket desk, and the reply shows in this same conversation.
    if (await helpdeskOn()) {
      const d = await call(() => api.post('/api/v1/helpdesk/tickets', { category: helpdeskCategory(topic), message: helpdeskMessage(subject, message) }));
      const no = String(d?.ticket_no || '');
      if (!no) throw new Error('Your message was not sent. Please try again.');
      helpdeskNos.add(no);
      const row = { no, subject, topic, state: 'waiting', updatedAt: new Date().toISOString() };
      const th = await call(() => api.get(`/api/v1/helpdesk/tickets/${encodeURIComponent(no)}`)).catch(() => null);
      return th ? helpdeskThread(th, row) : helpdeskThread({ ticket_no: no, messages: [{ id: 'm1', from: 'member', body: helpdeskMessage(subject, message), created_at: row.updatedAt }] }, row);
    }
    const r = await api.post('/api/v1/messages/conversations', { subject, message, topic });
    if (!ok(r)) throw new Error(r?.message || 'error');
    return adaptThread(r.data);
  },
  async replyConversation(no, message) {
    if (ENV.DEMO_MODE) {
      const c = demoMsg.conversations.find((x) => x.no === no);
      c.thread.push({ id: `r${Date.now()}`, from: 'member', name: 'You', body: message, at: new Date().toISOString() });
      if (['pending', 'resolved'].includes(c.status)) c.status = 'open';
      return demoThread(no);
    }
    if (viaHelpdesk(no)) {
      await call(() => api.post(`/api/v1/helpdesk/tickets/${encodeURIComponent(no)}/messages`, { message: String(message || '').slice(0, 1000) }));
      return helpdeskThread(await call(() => api.get(`/api/v1/helpdesk/tickets/${encodeURIComponent(no)}`)), { no });
    }
    const r = await api.post(`/api/v1/messages/conversations/${encodeURIComponent(no)}/reply`, { message });
    if (!ok(r)) throw new Error(r?.message || 'error');
    return adaptThread(r.data);
  },
  async readAnnouncement(id) {
    if (ENV.DEMO_MODE) {
      demoMsg.announcements.forEach((a) => (id === 'all' || a.id === id) && (a.read = true));
      return true;
    }
    const r = await api.post(`/api/v1/messages/announcements/${encodeURIComponent(id)}/read`, {});
    if (!ok(r)) throw new Error(r?.message || 'error');
    return true;
  },
  async country() {
    if (ENV.DEMO_MODE) return 'in';
    // issue #92: the shared helper reads every answer shape and falls back to the device time zone
    return (await ipCountry()).toLowerCase();
  },
  // ---- the "please complete your profile" pop-up: { show: false } or { show, title, message, button, left, slug } ----
  async profilePrompt() {
    if (ENV.DEMO_MODE) return demoProfilePrompt();
    return call(() => api.get('/api/v1/me/profile-prompt'));
  },
  /** 'shown', 'open' or 'later'. Not worth an error on screen when it can't be saved. */
  async profilePromptEvent(event) {
    if (!ENV.DEMO_MODE) await Promise.resolve(api.post('/api/v1/me/profile-prompt', { event })).catch(() => {});
  },
  /** Phone, tablet or computer, once per visit (components/DeviceReport.jsx). */
  async reportDevice(hints) {
    if (!ENV.DEMO_MODE) await Promise.resolve(api.put('/api/v1/me/device', hints)).catch(() => {});
  },
  // ---- Connect (SampConnect): whether the menu shows it, the member's answers, and the one-use address to open it ----
  async connectState() {
    if (ENV.DEMO_MODE) return { show: false };
    return call(() => api.get('/api/v1/me/connect'));
  },
  async connectNews(fresh) {
    if (ENV.DEMO_MODE) return { items: [] };
    return call(() => api.get(`/api/v1/me/connect/news${fresh ? '?fresh=1' : ''}`));
  },
  /** New surveys and profiles of the panel: which kind and how many, never a name. */
  async connectPanel() {
    if (ENV.DEMO_MODE) return { on: false, panel: null, items: [] };
    return call(() => api.get('/api/v1/me/connect/panel'));
  },
  async connectTerms() {
    if (ENV.DEMO_MODE) return { needed: false };
    return call(() => api.get('/api/v1/me/connect/terms'));
  },
  async connectPush(body) {
    if (ENV.DEMO_MODE) return { available: false, key: null, on: false };
    return call(() => api.post('/api/v1/me/connect/push', body));
  },
  async connect(body) {
    return call(() => api.post('/api/v1/me/connect', body));
  },
  // ---- Social Media Rewards: what is on, for how many points, and the pop-up's words are set in MADP ----
  async socialRewards() {
    if (ENV.DEMO_MODE) return demoSocialRewards();
    return call(() => api.get('/api/v1/me/social-rewards'));
  },
  /** FormData: activity, platform, url, handle, comment, screenshot (and id for a corrected one). */
  async sendSocialReward(form) {
    if (ENV.DEMO_MODE) return demoSendSocialReward(form);
    return call(() => api.post('/api/v1/me/social-rewards', form));
  },
  async socialRewardsPopup() {
    if (ENV.DEMO_MODE) return demoSocialPopup();
    return call(() => api.get('/api/v1/me/social-rewards/popup'));
  },
  /** 'shown', 'open' or 'later'. Not worth an error on screen when it can't be saved. */
  async socialRewardsEvent(event) {
    if (!ENV.DEMO_MODE) await Promise.resolve(api.post('/api/v1/me/social-rewards/popup', { event })).catch(() => {});
  },
  // ---- special-day themes: { on, country, events, prefs: { mode, hidden } } ----
  async eventThemes() {
    if (ENV.DEMO_MODE) return { on: true, country: 'IN', events: (await import('./demo-events.js')).default, prefs: store.get('t2o_demo_event_prefs', null) || { mode: 'all', hidden: [] } };
    return call(() => api.get('/api/v1/me/event-themes'));
  },
  async saveEventThemes(prefs) {
    if (ENV.DEMO_MODE) return store.set('t2o_demo_event_prefs', prefs);
    return call(() => api.put('/api/v1/me/event-themes', prefs));
  },
  async logout() {
    await leaveConnect(); // SampConnect's notifications in this browser end here
    if (!ENV.DEMO_MODE) await api.delete?.('/api/v1/me').catch(() => {});
    try {
      localStorage.removeItem('token');
    } catch {
      /* ignore */
    }
  }
};
