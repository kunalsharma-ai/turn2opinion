// Teen Panel (super admin spec module 13), read-only, for MADP issue #134.
//
// This panel keeps a teen's registration on the member record itself: the guardian's details, YES/NO, onboarding and
// consent sit in User.parent, the teen's own confirmations in User.teenConsent (see model/User.js registrationStatus).
// MADP's Teen Panel and registration pipeline screens read that here, mapped onto the contract's eleven statuses.
// Guardian e-mails stay masked unless MADP asks for `full` (admins with pii.view; MADP logs it).
//
// The actions the MFR backend offers (approve, cancel, renew, remind, revoke links, move to adult, close) change a
// family's registration and send guardian e-mails; this panel does them in its own flow, so from MADP they answer
// 501 "not available on this panel yet" (routes.js) instead of half-doing them.
import mongoose from "mongoose";
import { User } from "../model/index.js";
import { AdminError } from "./http.js";
import { maskEmail, birthYear } from "./mask.js";
import { MINOR_CATEGORIES } from "../utils/goLiveSetup.js";

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const DAY = 86400000;
const STUCK_DAYS = 7;
const yes = (v) => v === true || v === 1 || v === "1" || v === "true";
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The contract's teen registration statuses (MFR teen/rules.js STATUS). */
export const STATUSES = ["initial_registration", "pending_guardian_approval", "guardian_approved", "pending_onboarding", "pending_consent", "manual_review", "pending_password", "active", "rejected", "expired", "cancelled"];
const FINAL = ["active", "rejected", "cancelled"];

export function ageOn(dob, now = new Date()) {
    const d = new Date(dob);
    if (!dob || isNaN(d)) return null;
    let a = now.getUTCFullYear() - d.getUTCFullYear();
    if (now.getUTCMonth() < d.getUTCMonth() || (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())) a -= 1;
    return a;
}
export function eighteenth(dob) {
    const d = new Date(dob);
    if (!dob || isNaN(d)) return null;
    return new Date(Date.UTC(d.getUTCFullYear() + 18, d.getUTCMonth(), d.getUTCDate()));
}
const short = (u) => [u?.name?.first, u?.name?.last ? `${String(u.name.last)[0]}.` : ""].filter(Boolean).join(" ");
const reference = (u) => `T2O-TN-${String(u._id).slice(-6).toUpperCase()}`;

/** This panel's registration state (User.registrationStatus) as one of the contract's statuses. */
export function statusOf(u) {
    const p = u.parent || {};
    const verified = u.isVerified?.email === "verified";
    if (p.consentStatus === "cancelled") return "cancelled";
    if (p.consentStatus === "expired") return "expired";
    if (p.consentStatus === "withdrawn" || p.consentStatus === "declined" || p.decision === "no") return "rejected";
    if (u.registrationClosedAt) return "cancelled";
    if (p.consent === true || p.consentStatus === "approved") return verified ? "active" : "pending_password";
    if (!p.email) return "initial_registration";
    if (p.decision === "yes") return p.onboardingAt ? "pending_consent" : "pending_onboarding";
    return "pending_guardian_approval";
}

/** Status changes this panel recorded, oldest first. */
function timeline(u) {
    const p = u.parent || {};
    const t = [
        { status: "initial_registration", at: u.createdAt },
        p.submittedAt && { status: "pending_guardian_approval", at: p.submittedAt },
        p.decisionAt && { status: p.decision === "no" ? "rejected" : "guardian_approved", at: p.decisionAt },
        p.onboardingAt && { status: "pending_consent", at: p.onboardingAt },
        p.consentAt && { status: p.consent === true ? "active" : statusOf(u), at: p.consentAt },
        u.registrationClosedAt && { status: "cancelled", at: u.registrationClosedAt, note: u.registrationClosedReason || null },
    ].filter((x) => x && x.at);
    return t.sort((a, b) => new Date(a.at) - new Date(b.at)).map((h) => ({ status: h.status, at: h.at, by: null, note: h.note || null }));
}

const TEEN_FIELDS = "name dob category createdAt updatedAt isVerified parent teenConsent registrationClosedAt registrationClosedReason";

function teenView(u, now, full = false) {
    const t18 = eighteenth(u.dob);
    const p = u.parent || {};
    return {
        id: String(u._id), name: short(u), birthYear: birthYear(u.dob), age: ageOn(u.dob, now), turns18: t18,
        daysTo18: t18 ? Math.ceil((t18 - now) / DAY) : null, memberStatus: u.registrationClosedAt ? "closed" : null,
        adultMove: null,
        registration: { reference: reference(u), status: statusOf(u), activatedAt: p.consentAt || null },
        guardian: p.email ? { relation: p.relation || null, email: full ? p.email : maskEmail(p.email), firstName: p.name?.first || "" } : null,
    };
}

const teenQuery = (origin) => ({ origin, category: { $in: MINOR_CATEGORIES }, isDeleted: { $ne: true } });

/** Teens of the brand. `turning18=<days>` keeps those whose 18th birthday is within that many days (or already past). */
export async function list(origin, q = {}) {
    const now = new Date();
    const f = teenQuery(origin);
    if (q.stage === "turning_adult") return { total: 0, due: 0, items: [] };
    if (q.turning18 !== undefined) {
        const days = Math.min(365, Math.max(0, Number(q.turning18) || 30));
        const limit = new Date(now.getTime() + days * DAY);
        limit.setUTCFullYear(limit.getUTCFullYear() - 18);
        f.dob = { $lte: limit };
    }
    const users = await User.find(f).select(TEEN_FIELDS).sort({ dob: 1 }).limit(500).lean();
    const items = users.map((u) => teenView(u, now));
    return { total: items.length, due: items.filter((x) => x.age !== null && x.age >= 18).length, items };
}

/** One teen: registration history and consent records (versions and dates, never the IP). */
export async function get(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    const u = await User.findOne({ _id: oid(id), ...teenQuery(origin) }).select(TEEN_FIELDS).lean();
    if (!u) throw new AdminError("not_found", "Not found", 404);
    const p = u.parent || {};
    const consents = [
        u.teenConsent?.acceptedAt && { party: "teen", version: u.teenConsent.version || null, acceptedAt: u.teenConsent.acceptedAt, accepted: u.teenConsent.statements || [] },
        p.consentAt && { party: "guardian", version: p.consentVersion || null, acceptedAt: p.consentAt, accepted: p.consentConfirmations || [] },
    ].filter(Boolean);
    return { ...teenView(u, new Date()), history: timeline(u), consents, links: [], rewardsWaitingForGuardian: 0 };
}

/** Registration pipeline: counts for all eleven statuses and the open registrations (or one status). */
export async function pipeline(origin, q = {}) {
    const now = Date.now();
    const f = teenQuery(origin);
    const born = Number(q.birthYear);
    if (born >= 1990 && born <= 2100) f.dob = { $gte: new Date(Date.UTC(born, 0, 1)), $lt: new Date(Date.UTC(born + 1, 0, 1)) };
    const text = String(q.q || "").trim().slice(0, 80);
    if (text) {
        const re = new RegExp(esc(text), "i");
        f.$or = [{ "name.first": re }, { "parent.email": re }];
    }
    const users = await User.find(f).select(TEEN_FIELDS).sort({ updatedAt: -1 }).limit(5000).lean();
    const all = users.map((u) => ({ u, status: statusOf(u) }));
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const r of all) counts[r.status] += 1;
    const stuckAt = (r) => now - new Date(r.u.updatedAt || r.u.createdAt).getTime() >= STUCK_DAYS * DAY;
    const open = all.filter((r) => !FINAL.includes(r.status) && r.status !== "expired");
    let pick;
    if (q.status && STATUSES.includes(String(q.status))) pick = all.filter((r) => r.status === String(q.status));
    else pick = all.filter((r) => !FINAL.includes(r.status));
    const stuck = Number(q.stuckDays);
    if (stuck > 0) pick = pick.filter((r) => r.status !== "expired" && now - new Date(r.u.updatedAt || r.u.createdAt).getTime() >= Math.min(stuck, 365) * DAY);
    // this panel keeps no expiry date on a guardian invitation, so "expiring soon" is always empty
    if (Number(q.expiring) > 0) pick = [];
    const full = yes(q.full);
    return {
        counts,
        todo: { manualReview: 0, expiringSoon: 0, stuck: open.filter(stuckAt).length, expired: counts.expired, stuckDays: STUCK_DAYS, expiringHours: 48 },
        items: pick.slice(0, 200).map(({ u, status }) => {
            const p = u.parent || {};
            const history = timeline(u);
            const last = history[history.length - 1] || {};
            return {
                id: String(u._id), reference: reference(u), status, teenId: String(u._id), teen: short(u), birthYear: birthYear(u.dob),
                guardian: { relation: p.relation || null, email: p.email ? (full ? p.email : maskEmail(p.email)) : "" },
                expiresAt: null, createdAt: u.createdAt, updatedAt: u.updatedAt,
                daysWaiting: Math.max(0, Math.floor((now - new Date(u.updatedAt || u.createdAt).getTime()) / DAY)),
                lastNote: last.note || null, lastBy: null, timeline: history.slice(-15),
                actions: [],
            };
        }),
    };
}

/* ------------------------------------------------------------------------------ parents and teen surveys (1.24.0) */
// Teens who may take a survey today, and the parent who gave the permission (Kunal, 2 Jan 2027). A parent is listed only
// while the permission is active and the teen is 13 to 17; one who said no, withdrew or never answered is never handed
// out. Being listed here is not a yes to surveys of their own: `surveys` is the parent's own answer to that separate,
// optional question on the consent page (since 1.25.0), null when they left it open.
const PARENTS_PAGE = 500;
const teenBorn = (now) => {
    const back = (years) => new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
    return { $gt: back(18), $lte: back(13) };
};
const whole = (v, d, max) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : d; };

/** The parent's own answer about surveys for themselves, as MADP gets it: {answer: yes|no, at} or null. */
const surveysView = (s) => (["yes", "no"].includes(s?.answer) && s.at ? { answer: s.answer, at: s.at } : null);

async function permitted(origin, only = null, now = new Date()) {
    const users = await User.find({
        ...teenQuery(origin), dob: teenBorn(now), isActive: { $ne: false }, memberStatus: { $in: [null, "active"] }, registrationClosedAt: null,
        ...(only ? { _id: { $in: only.filter(isId).map(oid) } } : {}),
    }).select(`${TEEN_FIELDS} address timezone`).sort({ _id: 1 }).lean();
    return users.filter((u) => u.parent?.email && statusOf(u) === "active").map((u) => ({
        teenId: String(u._id), relation: u.parent.relation || null,
        firstName: u.parent.name?.first || "", lastName: u.parent.name?.last || "", email: u.parent.email, memberId: null,
        country: u.address?.[0]?.country || null, timezone: u.timezone || null, permissionAt: u.parent.consentAt || null,
        surveys: surveysView(u.parent.surveys),
    }));
}

/** GET /teens/parents: one row per teen. */
export async function parents(origin, q = {}) {
    const page = whole(q.page, 1, 100000), pageSize = whole(q.limit, 200, PARENTS_PAGE);
    const rows = await permitted(origin);
    return { total: rows.length, page, pageSize, items: rows.slice((page - 1) * pageSize, page * pageSize) };
}

/** Which of these members are teens with an active permission (partnerSurveys.js gives nobody else under 18 a survey). */
export async function teensAllowed(origin, ids) {
    return new Set((await permitted(origin, ids)).map((r) => r.teenId));
}
