// Members module of the super admin console (spec module 1) for one brand at a time (req.adminOrigin). Ported from
// the MFR backend (Project/api/app/admin/members.js) with the same answers for search, member page, points ledger and
// unmask, plus status and segment changes.
import mongoose from "mongoose";
import { User, Response, Answers, Option, SupportTicket, Rewards as Reward, OTP, Tombstone, PartnerSurvey, ProfilePrompt, EventThemePref } from "../model/index.js";
import { maskEmail, maskPhone, birthYear, ageYears } from "./mask.js";
import { forget as forgetSocialRewards } from "../member/socialRewards.js";
import { forget as forgetConnect } from "../member/connect.js";
import { forget as forgetMails } from "../member/sentMail.js";
import { AdminError } from "./http.js";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { openHolds, holdKey } from "../utils/pointsHolds.js";
import { takenBy, mailKey, phoneKey } from "../utils/signupGuard.js";
import { syncAnswers } from "../member/accountEdits.js";
import { deviceView, deviceFilter } from "../member/device.js";

export const PAGE_SIZE = 50;
export const GENDERS = ["Male", "Female", "Other"];
export const STATUSES = ["active", "suspended", "banned", "archived", "closed", "deleted"];
/** A deleted member can be restored for this many days (contract 1.3.0, admin.members.delete). */
export const RESTORE_DAYS = 30;
const DAY = 864e5;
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

/**
 * List row. E-mail and phone are masked unless `full` is set: MADP sets it only for admins who hold pii.view and logs
 * every such read (Kunal, 30 Nov 2026; same as the MFR backend).
 */
export function row(u, full = false) {
    const a0 = u.address?.[0] || {};
    return {
        id: String(u._id),
        memberId: u.respondentID || null,
        name: [u.name?.first, u.name?.last ? `${String(u.name.last).slice(0, 1)}.` : ""].filter(Boolean).join(" "),
        email: full ? u.mail || "" : maskEmail(u.mail),
        phone: full ? u.phone || "" : maskPhone(u.phone),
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
        device: deviceView(u),
        profileCheckedAt: u.profileCheckedAt || null,
        archivedAt: u.archivedAt || null,
        ...(statusOf(u) === "deleted" ? { deletedAt: u.deletedAt || null, restoreUntil: u.deletedAt ? new Date(new Date(u.deletedAt).getTime() + RESTORE_DAYS * DAY) : null, statusReason: u.statusReason || null } : {}),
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
    device: "device.kind",
    os: "device.os",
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
    // Deleted members are hidden unless asked for (MADP's Archive page lists them with status=deleted).
    if (q.status) f.memberStatus = q.status === "active" ? { $in: [null, "active"] } : String(q.status);
    else f.memberStatus = { $ne: "deleted" };
    if (q.country) f["address.0.country"] = String(q.country).toLowerCase();
    if (q.from || q.to) f.createdAt = { ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lte: new Date(q.to) } : {}) };
    if (q.qualityMin != null || q.qualityMax != null)
        f.qualityScore = { ...(q.qualityMin != null ? { $gte: Number(q.qualityMin) } : {}), ...(q.qualityMax != null ? { $lte: Number(q.qualityMax) } : {}) };
    if (q.inactiveSince) f.$and = [...(f.$and || []), { $or: [{ lastActivityAt: null }, { lastActivityAt: { $lt: new Date(q.inactiveSince) } }] }];
    if (GENDERS.includes(q.gender)) f.gender = q.gender;
    deviceFilter(q, f);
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
    const full = q.full === "1" || q.full === 1 || q.full === true;
    const rows = items.map((u) => (keys.length ? { ...row(u, full), types: types.get(String(u._id)) || {} } : row(u, full)));
    return { items: rows, total, page, pageSize: PAGE_SIZE, sort: by ? { by, dir: dir === 1 ? "asc" : "desc" } : null };
}

async function load(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Member not found", 404);
    const u = await User.collection.findOne({ _id: oid(id), origin, isDeleted: { $ne: true } });
    if (!u) throw new AdminError("not_found", "Member not found", 404);
    return u;
}

/**
 * Points ledger: credited rewards and completed surveys, newest first. An entry with an open admin hold
 * (utils/pointsHolds.js) is "on_hold" with the member's note, so it is left out of the available balance.
 */
export async function ledgerEntries(u, origin) {
    const [rewards, responses, held] = await Promise.all([
        Reward.collection.find({ user: u._id, origin, isDeleted: { $ne: true } }).sort({ createdAt: -1 }).limit(1000).toArray(),
        Response.collection.find({ user: u._id, origin, status: "complete", isDeleted: { $ne: true } }).sort({ createdAt: -1 }).limit(1000).toArray(),
        openHolds(u._id, origin),
    ]);
    const list = [
        ...rewards.map((r) => ({ id: String(r._id), source: "reward", type: String(r.category || "bonus").toLowerCase(), name: r.title || r.name || "", ref: r.remarks || "", points: Number(r.points) || 0, at: r.createdAt || null, status: Number(r.points) < 0 ? "spent" : "cleared" })),
        ...responses.filter((r) => Number(r.points)).map((r) => ({ id: String(r._id), source: "survey", type: "survey", name: r?.survey?.name || r?.survey?.slug || "", ref: r?.survey?.slug || "", points: Number(r.points) || 0, at: r.updatedAt || r.createdAt || null, status: "cleared" })),
    ];
    for (const e of list) {
        const h = e.points > 0 && held.get(holdKey(e.source, e.id));
        if (h) Object.assign(e, { status: "on_hold", note: h.memberNote || "", clearsAt: h.expectedBy || null, hold: String(h._id) });
    }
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
export async function detail(origin, id, { full } = {}) {
    const u = await load(origin, id);
    const [list, surveys, answers, tickets] = await Promise.all([
        ledgerEntries(u, origin).catch(() => []),
        Response.aggregate([{ $match: { user: u._id, origin, isDeleted: { $ne: true } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
        Answers.countDocuments({ user: String(u._id), origin, isDeleted: { $ne: true } }),
        u.mail ? SupportTicket.countDocuments({ origin, "issueRaisedBy.email": u.mail, isDeleted: { $ne: true } }).catch(() => 0) : 0,
    ]);
    const a0 = u.address?.[0] || {};
    return {
        ...row(u, full === "1" || full === true),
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
        segmentChanges: (u.segmentChanges || []).slice().reverse().map((c) => ({ from: c.from, to: c.to, reason: c.reason, actor: c.actor, at: c.at })),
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

// ---- contact details on the member's request (MADP Panel API Contract 1.9.0, admin.members.contact) ----------------
// MADP checks the admin's permissions (members.edit and pii.view), the reason and writes the audit entry; this panel
// checks the values again. A changed e-mail or phone is set to "unverified", so the member confirms it again; they still
// sign in with the new e-mail and their password. The answer carries masked values only.
export const CONTACT_FIELDS = ["email", "phone", "dob", "address"];
const ADDRESS_PARTS = ["house", "street", "city", "state", "country", "zipcode"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sameDay = (a, b) => a && b && new Date(a).toISOString().slice(0, 10) === new Date(b).toISOString().slice(0, 10);
const maskAddress = (a) => (a ? { city: a.city || null, country: a.country || null } : null);

/** E.164 (+919876543210) from what the admin typed (+91 98765 43210, 919876543210...), or null when not a valid number. */
export function normalPhone(v) {
    const digits = String(v || "").replace(/[\s().-]/g, "");
    if (!/^\+?\d{6,15}$/.test(digits)) return null;
    const p = parsePhoneNumberFromString(digits.startsWith("+") ? digits : `+${digits}`);
    return p && p.isValid() ? p.format("E.164") : null;
}

/**
 * How the panel keeps a phone: country code and number as digits, without "+" (919876543210), as sign-up and the
 * member's own edit save it. The User model's validator and the panel screens put the "+" in front themselves, so a
 * stored "+" showed as "++91..." and failed "is not a valid phone number" on the member's next save.
 */
export const storedPhone = (e164) => String(e164 || "").replace(/^\+/, "");

export async function updateContact(origin, id, body = {}) {
    if (String(body.reason ?? "").trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const unknown = Object.keys(body).filter((k) => !["reason", "ticket_no", ...CONTACT_FIELDS].includes(k));
    if (unknown.length) throw new AdminError("field_not_editable", `${unknown.join(", ")} cannot be edited here`);
    if (!CONTACT_FIELDS.some((k) => body[k] !== undefined)) throw new AdminError("no_fields", `Send one of: ${CONTACT_FIELDS.join(", ")}`);
    const u = await load(origin, id);
    const set = {};
    const before = {};
    const after = {};

    if (body.email !== undefined) {
        const mail = String(body.email ?? "").trim().toLowerCase();
        if (!EMAIL_RE.test(mail) || mail.length > 254) throw new AdminError("invalid_value", "Invalid value for email");
        if (mail !== u.mail) {
            // taken in any brand, however typed (+tags, Gmail dots): utils/signupGuard.js
            if ((await takenBy(User.collection, { mail, exceptId: u._id })).mail)
                throw new AdminError("email_in_use", "Another member already uses this e-mail (in this or another panel)", 409);
            set.mail = mail;
            set.mailKey = mailKey(mail);
            set["isVerified.email"] = "unverified";
            before.email = maskEmail(u.mail);
            after.email = maskEmail(mail);
            after["isVerified.email"] = "unverified";
        }
    }
    if (body.phone !== undefined) {
        const raw = String(body.phone ?? "").trim();
        const e164 = raw === "" ? "" : normalPhone(raw);
        if (e164 === null) throw new AdminError("invalid_value", "Invalid value for phone: give the number with its country code");
        const phone = storedPhone(e164);
        const was = String(u.phone || "");
        if (phone && phone !== was && storedPhone(was) === phone) {
            // the same number, saved with a "+" by an earlier build: only the format is put right
            set.phone = phone;
            set.phoneKey = phoneKey(phone);
        } else if (phone !== was) {
            // a Teen's optional phone is often a parent's, so it is not compared (as at sign-up)
            if (phone && !/minor|teen/i.test(String(u.category || "")) && (await takenBy(User.collection, { phone, exceptId: u._id })).phone)
                throw new AdminError("phone_in_use", "Another member already uses this phone number (in this or another panel)", 409);
            set.phone = phone;
            set.phoneKey = phone ? phoneKey(phone) : null;
            set["isVerified.phone"] = "unverified";
            before.phone = maskPhone(was && !was.startsWith("+") ? `+${was}` : was);
            after.phone = maskPhone(e164);
            after["isVerified.phone"] = "unverified";
        }
    }
    if (body.dob !== undefined) {
        const s = String(body.dob ?? "");
        const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00.000Z`) : null;
        const age = d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? ageYears(d) : null;
        if (age === null || age < 13 || age > 120) throw new AdminError("invalid_value", "Invalid value for dob: a date like 1990-04-21, age 13 to 120");
        if (!sameDay(d, u.dob)) {
            const wasTeen = u.dob ? ageYears(u.dob) < 18 : memberType(u) === "teen";
            if (wasTeen !== age < 18)
                throw new AdminError("dob_changes_age_group", "This date of birth moves the member across 18: use the teen path for that", 409);
            set.dob = d;
            before.birthYear = birthYear(u.dob);
            after.birthYear = birthYear(d);
        }
    }
    if (body.address !== undefined) {
        const a = body.address;
        if (!a || typeof a !== "object" || Array.isArray(a)) throw new AdminError("invalid_value", "Invalid value for address");
        const extra = Object.keys(a).filter((k) => !ADDRESS_PARTS.includes(k));
        if (extra.length) throw new AdminError("invalid_value", `Invalid address part: ${extra.join(", ")}`);
        const a0 = Array.isArray(u.address) && u.address[0] ? u.address[0] : null;
        const next = { ...(a0 || {}), tag: a0?.tag || "home" };
        let changed = false;
        for (const k of ADDRESS_PARTS) {
            if (a[k] === undefined) continue;
            const v = String(a[k] ?? "").trim().toLowerCase();
            if (v.length > (k === "zipcode" ? 20 : 120)) throw new AdminError("invalid_value", `Invalid value for address ${k}`);
            if (v !== String(a0?.[k] ?? "")) {
                next[k] = v;
                changed = true;
            }
        }
        if (changed) {
            if (a0) set["address.0"] = next;
            else set.address = [next];
            before.address = maskAddress(a0);
            after.address = maskAddress(next);
        }
    }
    if (Object.keys(set).length) await User.updateOne({ _id: u._id, origin }, { $set: set });
    // the Basic profile keeps its own copy of the mobile: move it too, also when the account already had this number
    if (body.phone !== undefined) await syncAnswers(String(u._id), origin, { phone: set.phone ?? u.phone });
    return { changed: Object.keys(after).filter((k) => !k.startsWith("isVerified.")).map((k) => (k === "birthYear" ? "dob" : k)), before, after };
}

// ---- delete, restore and permanent delete (MADP Panel API Contract 1.3.0, admin.members.delete) -------------------
// Ported from the MFR backend. MADP checks the admin's permissions, asks for a reason and writes the audit entry.
const needReason = (reason) => {
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    return String(reason).trim().slice(0, 500);
};

/**
 * Soft delete: the member is hidden from MADP's lists, audiences and mailings and cannot sign in (the member API
 * refuses them at once). Nothing is erased or moved: points, answers and history stay, and undelete puts back the old
 * status.
 */
export async function remove(origin, id, reason, actor = null) {
    const why = needReason(reason);
    const u = await load(origin, id);
    const from = statusOf(u);
    if (from === "deleted") throw new AdminError("already_deleted", "This member is already deleted", 409);
    const now = new Date();
    const r = await User.collection.updateOne(
        { _id: u._id, origin, memberStatus: u.memberStatus ?? null },
        { $set: { memberStatus: "deleted", deletedFrom: from, deletedAt: now, deletedBy: actor ? String(actor).slice(0, 80) : null, statusReason: why, statusChangedAt: now } },
    );
    if (!r.matchedCount) throw new AdminError("conflict", "The member changed just now. Reload and try again.", 409);
    await OTP.collection.deleteMany({ origin, user: { $in: [u._id, String(u._id)] } }); // no sign-in or reset codes left
    return { before: { status: from }, after: { status: "deleted", restoreUntil: new Date(now.getTime() + RESTORE_DAYS * DAY) } };
}

// Suspend, ban, reactivate, archive or restore (POST admin/members/{id}/status), as on the MFR backend. MADP's Data
// requests page uses suspend for Hold and Deactivate and reactivate when the days are over (9 Dec 2026). Suspended,
// banned and closed members cannot sign in or use the member API (controller/User.js, utils/isAuthenticated.js).
const MOVES = {
    suspend: { from: ["active"], to: "suspended" },
    ban: { from: ["active", "suspended", "archived"], to: "banned" },
    reactivate: { from: ["suspended", "banned"], to: "active" },
    archive: { from: ["active"], to: "archived" },
    restore: { from: ["archived"], to: "active" },
};
export const ACTIONS = Object.keys(MOVES);

export async function setStatus(origin, id, action, reason) {
    const move = MOVES[action];
    if (!move) throw new AdminError("bad_action", "Unknown action");
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const u = await load(origin, id);
    const from = statusOf(u);
    if (!move.from.includes(from)) throw new AdminError("bad_transition", `Cannot ${action} a member who is ${from}`, 409);
    const r = await User.updateOne(
        { _id: u._id, origin, memberStatus: u.memberStatus ?? null },
        { $set: { memberStatus: move.to, statusReason: String(reason).trim().slice(0, 500), statusChangedAt: new Date() } },
    );
    if (!r.matchedCount) throw new AdminError("conflict", "The member changed just now. Reload and try again.", 409);
    if (move.to !== "active") await mongoose.connection.db.collection("OTP").deleteMany({ origin, user: u._id }); // no sign-in codes left
    return { before: { status: from }, after: { status: move.to } };
}

/** The adult segments a member can be moved between: Consumer and Professional. */
export const ADULT_SEGMENTS = ["b2c", "b2b"];
const SEGMENT_CHANGES_MAX = 50;

/**
 * Move a member who joined in the wrong segment to the other adult one (Kunal, 22 Dec 2026). Only the category
 * changes: answers, points and survey history stay. A Teen's move to an adult account follows the guardian path, never
 * this route. The change is kept on the member (User.segmentChanges) for the member page.
 */
export async function changeSegment(origin, id, category, reason, actor = null) {
    const why = needReason(reason);
    const to = String(category || "").trim().toLowerCase();
    if (!ADULT_SEGMENTS.includes(to)) throw new AdminError("bad_segment", "A member can only be moved to Consumer (b2c) or Professional (b2b)");
    const u = await load(origin, id);
    const age = ageYears(u.dob);
    if (memberType(u) === "teen" || (age !== null && age < 18)) throw new AdminError("teen_member", "A Teen account can't be moved to an adult segment here", 409);
    const from = u.category || "b2c";
    if (!ADULT_SEGMENTS.includes(from)) throw new AdminError("bad_segment", `A member in ${from} can't be moved here`, 409);
    if (["deleted", "closed"].includes(statusOf(u))) throw new AdminError("bad_transition", `Cannot move a member who is ${statusOf(u)}`, 409);
    if (from === to) return { before: { category: from }, after: { category: to } };
    const at = new Date();
    const r = await User.updateOne(
        { _id: u._id, origin, category: u.category ?? null },
        { $set: { category: to }, $push: { segmentChanges: { $each: [{ from, to, reason: why, actor: actor ? String(actor) : null, at }], $slice: -SEGMENT_CHANGES_MAX } } },
    );
    if (!r.matchedCount) throw new AdminError("conflict", "The member changed just now. Reload and try again.", 409);
    return { before: { category: from }, after: { category: to } };
}

/** Undo a delete within RESTORE_DAYS: the member gets back the status they had before. */
export async function undelete(origin, id, reason) {
    const why = needReason(reason);
    const u = await load(origin, id);
    if (statusOf(u) !== "deleted") throw new AdminError("not_deleted", "This member is not deleted", 409);
    const at = u.deletedAt ? new Date(u.deletedAt).getTime() : 0;
    if (!at || Date.now() - at > RESTORE_DAYS * DAY) throw new AdminError("restore_window_over", `A delete can only be undone within ${RESTORE_DAYS} days`, 409);
    const to = STATUSES.includes(u.deletedFrom) && u.deletedFrom !== "deleted" ? u.deletedFrom : "active";
    const r = await User.collection.updateOne(
        { _id: u._id, origin, memberStatus: "deleted" },
        { $set: { memberStatus: to, statusReason: `Restored: ${why}`.slice(0, 500), statusChangedAt: new Date() }, $unset: { deletedAt: "", deletedFrom: "", deletedBy: "" } },
    );
    if (!r.matchedCount) throw new AdminError("conflict", "The member changed just now. Reload and try again.", 409);
    return { before: { status: "deleted" }, after: { status: to } };
}

/**
 * Permanent delete from MADP's Archive: only a member who is already deleted, and only by another admin than the one
 * who deleted them (four eyes). The member record, profile answers and sign-in codes are removed for good; rewards and
 * survey responses keep only the member id, for accounting. Support tickets lose the name and e-mail (a placeholder
 * address stays, as tickets need one). Tombstones tell
 * MADP's changes feed to drop its copy. This cannot be undone.
 */
export async function purge(origin, id, reason, actor = null) {
    needReason(reason);
    const u = await load(origin, id);
    if (statusOf(u) !== "deleted") throw new AdminError("not_deleted", "Delete the member first; only deleted members can be removed for good", 409);
    if (actor && u.deletedBy && String(actor) === String(u.deletedBy))
        throw new AdminError("four_eyes", "A second admin must confirm a permanent delete", 409);
    const r = await User.collection.deleteOne({ _id: u._id, origin, memberStatus: "deleted" });
    if (!r.deletedCount) throw new AdminError("conflict", "The member changed just now. Reload and try again.", 409);
    const ids = [u._id, String(u._id)];
    const [answers] = await Promise.all([
        Answers.collection.deleteMany({ origin, user: { $in: ids } }),
        OTP.collection.deleteMany({ origin, user: { $in: ids } }),
        PartnerSurvey.collection.deleteMany({ origin, user: u._id }), // the member's personal survey links
        ProfilePrompt.deleteMany({ origin, user: String(u._id) }), // what they did with the profile pop-up
        forgetSocialRewards(origin, u._id), // posts and screenshots sent for Social Media Rewards
        EventThemePref.deleteMany({ origin, user: String(u._id) }), // which special-day themes they wanted
        forgetConnect(origin, u._id), // answers about Connect
        forgetMails(origin, u.mail), // what the e-mails to them looked like
        u.mail ? SupportTicket.collection.updateMany({ origin, "issueRaisedBy.email": u.mail }, { $set: { "issueRaisedBy.name": "Deleted member", "issueRaisedBy.email": "deleted.member@deleted.invalid" } }) : null,
    ]);
    await Tombstone.create([{ kind: "member", user: String(u._id), origin }, { kind: "answers", user: String(u._id), origin }]);
    return { before: { status: "deleted" }, after: { status: "purged" }, removed: { answers: answers.deletedCount } };
}
