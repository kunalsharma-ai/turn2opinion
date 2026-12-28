// Portal messages for the MADP console (admin.messages), ported from the MFR backend's app/admin/messages.js with the
// same answers for drafts and counts. Sending gives each matching member a MessageReceipt, and the member reads the
// message in the member area's Messages page (member/messages.js, GET /api/v1/messages). Nothing is e-mailed.
// Withdrawing a sent message hides it from every inbox. Teens are only reached when the filter names the teen segment
// explicitly, as on MFR.
import mongoose from "mongoose";
import { AdminMessage, MessageReceipt, User } from "../model/index.js";
import { query as audienceQuery, cleanFilter, audienceFilter } from "./audiences.js";
import { AdminError } from "./http.js";

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const namesTeens = (f) => (f.categories || []).some((c) => /minor/i.test(c));

// How the message looks when a member opens it (contract 1.17.0, admin.messages.styles). "normal" is the plain letter.
export const STYLES = ["normal", "new_year", "festival", "thank_you"];

function clean(b, existing) {
    const out = {};
    const str = (k, max, req) => {
        if (b[k] === undefined) { if (req && !existing) throw new AdminError("invalid_value", `${k} is required`); return; }
        const v = String(b[k] ?? "").trim();
        if (req && !v) throw new AdminError("invalid_value", `${k} is required`);
        if (v.length > max) throw new AdminError("invalid_value", `${k} is at most ${max} characters`);
        out[k] = v;
    };
    str("title", 120, true); str("subtitle", 200); str("body", 4000, true); str("ctaLabel", 60);
    if (b.cta !== undefined) {
        const v = String(b.cta || "").trim();
        // only links inside the member area, so a message can't send members off-site
        if (v && !/^\/member(\/[A-Za-z0-9/_?=&.-]*)?$/.test(v)) throw new AdminError("invalid_value", "cta is a member-area path like /member/surveys");
        out.cta = v;
    }
    if (b.style !== undefined) {
        const v = String(b.style || "normal");
        if (!STYLES.includes(v)) throw new AdminError("invalid_value", `style is one of ${STYLES.join(", ")}`);
        out.style = v;
    }
    if (b.filter !== undefined) out.filter = cleanFilter(b.filter || {});
    return out;
}

const view = (m) => ({
    id: String(m._id), title: m.title, subtitle: m.subtitle || "", body: m.body, cta: m.cta || "", ctaLabel: m.ctaLabel || "", style: m.style || "normal",
    filter: m.filter || {}, status: m.status, recipients: m.recipients || 0, sentAt: m.sentAt || null, withdrawnAt: m.withdrawnAt || null,
    createdBy: m.createdBy, sentBy: m.sentBy || null, createdAt: m.createdAt,
});

async function find(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Message not found", 404);
    const m = await AdminMessage.findOne({ _id: oid(id), origin, isDeleted: { $ne: true } }).lean();
    if (!m) throw new AdminError("not_found", "Message not found", 404);
    return m;
}

export async function list(origin, { status } = {}) {
    const q = { origin, isDeleted: { $ne: true } };
    if (["draft", "sent", "withdrawn"].includes(status)) q.status = status;
    const rows = await AdminMessage.find(q).sort({ createdAt: -1 }).limit(200).lean();
    const reads = await MessageReceipt.aggregate([{ $match: { origin, message: { $in: rows.map((r) => r._id) }, readAt: { $ne: null } } }, { $group: { _id: "$message", n: { $sum: 1 } } }]);
    const byId = new Map(reads.map((r) => [String(r._id), r.n]));
    return rows.map((m) => ({ ...view(m), read: byId.get(String(m._id)) || 0 }));
}

export async function get(origin, id) {
    const m = await find(origin, id);
    const read = await MessageReceipt.countDocuments({ origin, message: m._id, readAt: { $ne: null } });
    return { ...view(m), read };
}

export async function create(origin, b = {}, actor) {
    const doc = clean(b, null);
    const m = await AdminMessage.create({ origin, ...doc, filter: doc.filter || {}, status: "draft", createdBy: actor });
    return { id: String(m._id), before: null, after: view(m.toObject()) };
}

export async function update(origin, id, b = {}) {
    const m = await find(origin, id);
    if (m.status !== "draft") throw new AdminError("bad_transition", "Only a draft can be edited", 409);
    const set = clean(b, m);
    const before = Object.fromEntries(Object.keys(set).map((k) => [k, m[k] ?? null]));
    await AdminMessage.updateOne({ _id: m._id, origin }, { $set: set });
    return { before, after: set };
}

async function recipientQuery(origin, filter) {
    const { q, filter: f } = await audienceQuery(origin, filter || {});
    // teens only when the teen segment is named
    if (!namesTeens(f)) q.$and = [...(q.$and || []), { category: { $not: /minor/i } }];
    return q;
}

/** How many members it would reach now. With audienceId, the saved audience's filter replaces the message's. */
export async function preview(origin, id, { audienceId } = {}) {
    const m = await find(origin, id);
    const filter = audienceId ? await audienceFilter(origin, audienceId) : m.filter;
    const q = await recipientQuery(origin, filter);
    const [count, teens] = await Promise.all([User.countDocuments(q), User.countDocuments({ ...q, category: /minor/i })]);
    return { recipients: count, teens, filter };
}

/**
 * Send a draft: one receipt per matching member, in batches. The draft is claimed first (draft -> sent in one update),
 * so a double click or a retry never sends twice; the unique (message, user) index stops any duplicate receipt.
 * With audienceId, the saved audience's filter is used and kept on the message.
 */
export async function send(origin, id, { audienceId } = {}, actor) {
    const m = await find(origin, id);
    if (m.status !== "draft") throw new AdminError("bad_transition", "Only a draft can be sent", 409);
    const filter = audienceId ? await audienceFilter(origin, audienceId) : m.filter;
    const q = await recipientQuery(origin, filter);
    const claimed = await AdminMessage.updateOne({ _id: m._id, origin, status: "draft" }, { $set: { status: "sent", sentAt: new Date(), sentBy: actor || null, filter: filter || {} } });
    if (!claimed.modifiedCount) throw new AdminError("bad_transition", "Only a draft can be sent", 409);
    let recipients = 0;
    let batch = [];
    const flush = async () => {
        if (!batch.length) return;
        const docs = batch.map((user) => ({ origin, message: m._id, user, readAt: null }));
        batch = [];
        try {
            const r = await MessageReceipt.insertMany(docs, { ordered: false });
            recipients += r.length;
        } catch (e) {
            // duplicates (a receipt already there) are skipped; anything else is a real failure
            if (e?.code !== 11000 && !e?.writeErrors?.every?.((w) => (w.code ?? w.err?.code) === 11000)) throw e;
            recipients += e.insertedDocs?.length ?? e.result?.insertedCount ?? 0;
        }
    };
    for await (const u of User.find(q).select("_id").lean().cursor()) {
        batch.push(u._id);
        if (batch.length >= 1000) await flush();
    }
    await flush();
    await AdminMessage.updateOne({ _id: m._id, origin }, { $set: { recipients } });
    // the same answer as the MFR backend: MADP reads `recipients`
    return { before: { status: "draft" }, after: { status: "sent" }, recipients, emailSent: false };
}

export async function withdraw(origin, id, actor) {
    const m = await find(origin, id);
    if (m.status !== "sent") throw new AdminError("bad_transition", "Only a sent message can be withdrawn", 409);
    await AdminMessage.updateOne({ _id: m._id, origin }, { $set: { status: "withdrawn", withdrawnAt: new Date() } });
    return { before: { status: "sent" }, after: { status: "withdrawn" }, by: actor };
}
