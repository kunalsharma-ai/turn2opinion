// Members module of the super admin console (spec module 1) for one brand at a time (req.adminOrigin). Ported from
// the MFR backend (Project/api/app/admin/members.js) with the same answers for search, member page, points ledger and
// unmask. Status and segment changes need this panel's sign-in to honour them first, so they answer 501 here.
import mongoose from "mongoose";
import { User, Response, Answers, Option, SupportTicket, Rewards as Reward } from "../model/index.js";
import { maskEmail, maskPhone, birthYear, ageYears } from "./mask.js";
import { AdminError } from "./http.js";

export const PAGE_SIZE = 50;
export const GENDERS = ["Male", "Female", "Other"];
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const escape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const statusOf = (u) => u.memberStatus || "active";
const PROFESSIONAL = ["hcp", "healthcare professional", "doctor", "physician"];

/** consumer, professional (B2B, healthcare professionals) or teen, from the member's category */
export function memberType(user) {
    const c = String(user?.category || "").trim().toLowerCase();
    if (c.includes("minor")) return "teen";
    if (c.startsWith("b2b") || PROFESSIONAL.includes(c)) return "professional";
    return "consumer";
}

const marketingView = (u) => {
    const m = u.marketingOptIn;
    if (!m || typeof m !== "object" || m.granted === undefined) return null;
    return { granted: m.granted === true, at: m.at || m.updatedAt || null, source: m.source || null };
};

/** List row: no unmasked personal data. */
export function row(u) {
    const a0 = u.address?.[0] || {};
    return {
        id: String(u._id),
        memberId: u.respondentID || null,
        name: [u.name?.first, u.name?.last ? `${String(u.name.last).slice(0, 1)}.` : ""].filter(Boolean).join(" "),
        email: maskEmail(u.mail),
        phone: maskPhone(u.phone),
        category: u.category,
        segment: memberType(u),
        status: statusOf(u),
        country: a0.country || null,
        birthYear: birthYear(u.dob),
        gender: GENDERS.includes(u.gender) ? u.gender : null,
        age: ageYears(u.dob),
        qualityScore: u.qualityScore ?? 100,
        emailVerified: u.isVerified?.email || "unverified",
        phoneVerified: u.isVerified?.phone || "unverified",
        registrationStatus: u.registrationStatus || "active",
        signedUpAt: u.createdAt,
        lastActivityAt: u.lastActivityAt || null,
        profileCheckedAt: u.profileCheckedAt || null,
        archivedAt: u.archivedAt || null,
        marketingOptIn: marketingView(u),
    };
}

export const SORTS = {
    name: "name.first",
    memberId: "respondentID",
    email: "mail",
    phone: "phone",
    segment: "category",
    country: "address.0.country",
    born: "dob",
    gender: "gender",
    quality: "qualityScore",
    status: "memberStatus",
    marketing: "marketingOptIn.granted",
    signedUp: "createdAt",
    lastActivity: "lastActivityAt",
};
const TEXT_SORTS = new Set(["name", "memberId", "email", "segment", "country", "status", "gender"]);
const MAX_TYPE_QUESTIONS = 8;
const typeKeys = (v) => [...new Set(String(v || "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => /^[\w.:-]{1,80}$/.test(s)))].slice(0, MAX_TYPE_QUESTIONS);

async function typeAnswers(origin, users, keys) {
    if (!keys.length || !users.length) return new Map();
    const ids = users.map((u) => String(u._id));
    const [answers, options] = await Promise.all([
        Answers.find({ origin, user: { $in: ids }, question: { $in: keys }, isDeleted: { $ne: true } }).select("+answer user question").lean(),
        Option.find({ origin, question: { $in: keys }, isDeleted: { $ne: true } }).select("question value label").lean(),
    ]);
    const label = new Map(options.map((o) => [`${o.question}\u0000${o.value}`, o.label || o.value]));
    const out = new Map();
    for (const a of answers) {
        const vals = (Array.isArray(a.answer) ? a.answer : [a.answer]).filter((x) => x != null && String(x).trim() !== "");
        if (!vals.length) continue;
        const m = out.get(a.user) || {};
        m[a.question] = vals.map((v) => label.get(`${a.question}\u0000${v}`) ?? String(v)).slice(0, 10);
        out.set(a.user, m);
    }
    return out;
}

/** Search (spec: email, phone, member ID, name, country, segment, status, sign-up date, quality, activity). */
export async function search(origin, q = {}) {
    const f = { origin, isDeleted: { $ne: true } };
    const term = String(q.q || "").trim().slice(0, 100);
    if (term) {
        if (isId(term)) f._id = oid(term);
        else if (term.includes("@")) f.mail = term.toLowerCase();
        else if (/^\+?\d[\d\s-]{5,}$/.test(term)) f.phone = { $regex: `${escape(term.replace(/[\s-]/g, "").replace(/^\+/, ""))}$` };
        else {
            const r = { $regex: `^${escape(term)}`, $options: "i" };
            f.$or = [{ respondentID: term }, { "name.first": r }, { "name.last": r }];
        }
    }
    if (q.category) f.category = String(q.category);
    if (q.segment === "teen") f.category = { $regex: "minor" };
    if (q.noTeens) f.$and = [...(f.$and || []), { category: { $not: /minor/ } }];
    if (q.marketing === "granted") f["marketingOptIn.granted"] = true;
    else if (q.marketing === "withdrawn") f["marketingOptIn.granted"] = false;
    else if (q.marketing === "unset") f["marketingOptIn.granted"] = { $exists: false };
    if (q.status) f.memberStatus = q.status === "active" ? { $in: [null, "active"] } : String(q.status);
    if (q.country) f["address.0.country"] = String(q.country).toLowerCase();
    if (q.from || q.to) f.createdAt = { ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lte: new Date(q.to) } : {}) };
    if (q.qualityMin != null || q.qualityMax != null)
        f.qualityScore = { ...(q.qualityMin != null ? { $gte: Number(q.qualityMin) } : {}), ...(q.qualityMax != null ? { $lte: Number(q.qualityMax) } : {}) };
    if (q.inactiveSince) f.$and = [...(f.$and || []), { $or: [{ lastActivityAt: null }, { lastActivityAt: { $lt: new Date(q.inactiveSince) } }] }];
    if (GENDERS.includes(q.gender)) f.gender = q.gender;
    const years = (v) => (/^\d{1,3}$/.test(String(v ?? "")) ? Number(v) : null);
    const ageMin = years(q.ageMin), ageMax = years(q.ageMax);
    if (ageMin != null || ageMax != null) {
        const now = new Date();
        const back = (n) => new Date(Date.UTC(now.getUTCFullYear() - n, now.getUTCMonth(), now.getUTCDate()));
        f.$and = [...(f.$and || []), { dob: { ...(ageMin != null ? { $lte: back(ageMin) } : {}), ...(ageMax != null ? { $gt: back(ageMax + 1) } : {}) } }];
    }
    const yr = (v) => (/^\d{4}$/.test(String(v ?? "")) ? Number(v) : null);
    const bornFrom = yr(q.bornFrom), bornTo = yr(q.bornTo);
    if (bornFrom != null || bornTo != null)
        f.dob = { ...(bornFrom != null ? { $gte: new Date(Date.UTC(bornFrom, 0, 1)) } : {}), ...(bornTo != null ? { $lt: new Date(Date.UTC(bornTo + 1, 0, 1)) } : {}) };
    const page = Math.max(1, Math.min(10000, Number(q.page) || 1));
    const by = Object.hasOwn(SORTS, q.sort) ? q.sort : null;
    const dir = q.dir === "asc" ? 1 : -1;
    const order = by ? { [SORTS[by]]: dir, _id: dir } : { createdAt: -1, _id: -1 };
    // Read through the collection: the User schema may hide fields (select: false) that the list shows masked.
    const cursor = User.collection.find(f, TEXT_SORTS.has(by) ? { collation: { locale: "en", strength: 2 } } : {});
    const [items, total] = await Promise.all([
        cursor.sort(order).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).toArray(),
        User.collection.countDocuments(f),
    ]);
    const keys = typeKeys(q.typeQuestions);
    const types = await typeAnswers(origin, items, keys);
    const rows = items.map((u) => (keys.length ? { ...row(u), types: types.get(String(u._id)) || {} } : row(u)));
    return { items: rows, total, page, pageSize: PAGE_SIZE, sort: by ? { by, dir: dir === 1 ? "asc" : "desc" } : null };
}

async function load(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Member not found", 404);
    const u = await User.collection.findOne({ _id: oid(id), origin, isDeleted: { $ne: true } });
    if (!u) throw new AdminError("not_found", "Member not found", 404);
    return u;
}

/** Points ledger: credited rewards and completed surveys, newest first (this panel has no holds: all are cleared). */
export async function ledgerEntries(u, origin) {
    const [rewards, responses] = await Promise.all([
        Reward.collection.find({ user: u._id, origin, isDeleted: { $ne: true } }).sort({ createdAt: -1 }).limit(1000).toArray(),
        Response.collection.find({ user: u._id, origin, status: "complete", isDeleted: { $ne: true } }).sort({ createdAt: -1 }).limit(1000).toArray(),
    ]);
    const list = [
        ...rewards.map((r) => ({ id: String(r._id), source: "reward", type: String(r.category || "bonus").toLowerCase(), name: r.title || r.name || "", ref: r.remarks || "", points: Number(r.points) || 0, at: r.createdAt || null, status: Number(r.points) < 0 ? "spent" : "cleared" })),
        ...responses.filter((r) => Number(r.points)).map((r) => ({ id: String(r._id), source: "survey", type: "survey", name: r?.survey?.name || r?.survey?.slug || "", ref: r?.survey?.slug || "", points: Number(r.points) || 0, at: r.updatedAt || r.createdAt || null, status: "cleared" })),
    ];
    return list.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
}

export function balances(list) {
    const b = { earned: 0, cleared: 0, pending: 0, onHold: 0, spent: 0, available: 0 };
    for (const e of list) {
        if (e.points < 0) { b.spent += -e.points; continue; }
        b.earned += e.points;
        if (e.status === "cleared") b.cleared += e.points;
        else if (e.status === "pending") b.pending += e.points;
        else if (e.status === "on_hold") b.onHold += e.points;
    }
    b.available = Math.max(0, b.cleared - b.spent);
    return b;
}

/** Member page, overview tab plus the counts for the other tabs. */
export async function detail(origin, id) {
    const u = await load(origin, id);
    const [list, surveys, answers, tickets] = await Promise.all([
        ledgerEntries(u, origin).catch(() => []),
        Response.aggregate([{ $match: { user: u._id, origin, isDeleted: { $ne: true } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
        Answers.countDocuments({ user: String(u._id), origin, isDeleted: { $ne: true } }),
        u.mail ? SupportTicket.countDocuments({ origin, "issueRaisedBy.email": u.mail, isDeleted: { $ne: true } }).catch(() => 0) : 0,
    ]);
    const a0 = u.address?.[0] || {};
    return {
        ...row(u),
        fullName: [u.name?.first, u.name?.middle, u.name?.last].filter(Boolean).join(" "),
        gender: u.gender,
        timezone: u.timezone,
        city: a0.city || null,
        state: a0.state || null,
        statusReason: u.statusReason || null,
        statusChangedAt: u.statusChangedAt || null,
        terms: u.terms || [],
        consent: u.consent || {},
        guardian: u.parent?.email ? { email: maskEmail(u.parent.email), relation: u.parent.relation || null, consent: u.parent.consent ?? null, consentVersion: u.parent.consentVersion || null, consentAt: u.parent.consentAt || null } : null,
        teen: null,
        points: balances(list),
        counts: {
            surveys: Object.fromEntries(surveys.map((s) => [s._id || "unknown", s.n])),
            answers,
            redemptions: 0,
            tickets,
            ledgerEntries: list.length,
        },
        marketingOptInHistory: (u.marketingOptInHistory || []).slice(-20).reverse(),
        segmentChanges: [],
    };
}

/** Ledger tab: every point movement, newest first. */
export async function ledger(origin, id) {
    const u = await load(origin, id);
    const list = await ledgerEntries(u, origin);
    return { entries: list.slice(0, 500), balances: balances(list) };
}

const EDITABLE = {
    "name.first": (v) => typeof v === "string" && v.trim().length >= 1 && v.length <= 80,
    "name.middle": (v) => typeof v === "string" && v.length <= 80,
    "name.last": (v) => typeof v === "string" && v.length <= 80,
    gender: (v) => ["Male", "Female", "Other"].includes(v),
    timezone: (v) => typeof v === "string" && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(v),
    "isVerified.email": (v) => ["unverified", "verified", "rejected"].includes(v),
    "isVerified.phone": (v) => ["unverified", "verified", "rejected"].includes(v),
};

/** Edit allowed fields only; returns old and new values for MADP's audit entry. */
export async function update(origin, id, patch = {}) {
    const u = await load(origin, id);
    const set = {};
    const before = {};
    for (const [k, v] of Object.entries(patch)) {
        if (!EDITABLE[k]) throw new AdminError("field_not_editable", `${k} cannot be edited here`);
        if (!EDITABLE[k](v)) throw new AdminError("invalid_value", `Invalid value for ${k}`);
        const old = k.split(".").reduce((o, p) => (o == null ? o : o[p]), u);
        if (old !== v) {
            set[k] = typeof v === "string" ? v.trim() : v;
            before[k] = old ?? null;
        }
    }
    if (Object.keys(set).length) await User.updateOne({ _id: u._id, origin }, { $set: set });
    return { before, after: set };
}

export const UNMASKABLE = ["email", "phone", "dob", "address", "payment", "guardianEmail"];
export async function unmask(origin, id, fields = []) {
    const want = [...new Set(fields)].filter((f) => UNMASKABLE.includes(f));
    if (!want.length) throw new AdminError("no_fields", `Ask for one of: ${UNMASKABLE.join(", ")}`);
    const u = await load(origin, id);
    const out = {};
    if (want.includes("email")) out.email = u.mail || null;
    if (want.includes("phone")) out.phone = u.phone || null;
    if (want.includes("dob")) out.dob = u.dob || null;
    if (want.includes("address")) out.address = u.address || [];
    if (want.includes("payment")) out.payment = u.paymentMethod || null;
    if (want.includes("guardianEmail")) out.guardianEmail = u.parent?.email || null;
    return { fields: want, values: out };
}
