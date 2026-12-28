// Member Messages (/api/v1/messages): one inbox for the signed-in member with
//   - conversations: the member's own support tickets (SupportTicket + SupportComment), the same records MADP's
//     Ticket desk answers (admin/tickets.js, POST /api/v1/admin/tickets/:id/reply). A reply from MADP shows here as a
//     message from the team; an internal note (type "note") never does.
//   - announcements: portal messages MADP sent to this member (AdminMessage + MessageReceipt, admin/messages.js).
// A member only ever sees their own tickets (matched by e-mail, as /api/v1/support does) and their own receipts.
// Nothing here changes the old /api/v1/support routes; tickets started here have department "messages".
import mongoose from "mongoose";
import { SupportTicket, SupportComment, SupportActions, AdminMessage, MessageReceipt, User } from "../model/index.js";
import { STAFF_ROLES, teamRecipients } from "../utils/supportAccess.js";

export class MessagesError extends Error {
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const TICKET_NO = /^[A-Za-z0-9_-]{1,40}$/;
export const LIMITS = { subject: [3, 120], message: [2, 2000], perDay: 5 };
export const TOPICS = ["general", "surveys", "rewards", "profile", "account", "technical", "other"];
const OPEN = ["new", "open", "pending"];

/** The signed-in member: id, e-mail, name. Staff and app tokens use the console, not this inbox. */
async function member(req) {
    const u = req.user;
    if (!u || u.isApp || !isId(u._id)) throw new MessagesError(403, "forbidden", "Members only");
    const doc = await User.collection.findOne({ _id: oid(u._id), origin: req.origin, isDeleted: { $ne: true } }, { projection: { mail: 1, name: 1, fullName: 1, role: 1 } });
    if (!doc || !doc.mail) throw new MessagesError(403, "forbidden", "Members only");
    return { id: String(doc._id), email: String(doc.mail).toLowerCase(), name: [doc.name?.first, doc.name?.last].filter(Boolean).join(" ") || doc.fullName || "", staff: STAFF_ROLES.includes(String(doc.role || "").toLowerCase()) };
}

const clean = (v, [min, max], field) => {
    const s = String(v ?? "").replace(/\r\n/g, "\n").trim();
    if (s.length < min) throw new MessagesError(422, "validation", `${field} needs at least ${min} characters`);
    if (s.length > max) throw new MessagesError(422, "validation", `${field} is at most ${max} characters`);
    return s;
};
const strip = (s) => String(s || "").replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").trim();

/** What the member sees for a ticket's state. MADP moves a ticket to "pending" when it replies. */
export function stateOf(status) {
    const s = String(status || "new").toLowerCase();
    if (s === "pending") return "replied";
    if (s === "resolved") return "resolved";
    if (s === "closed") return "closed";
    return "waiting";
}

/** True when a comment came from the team (MADP agent, or an old staff reply), not from the member. */
export function fromTeam(c, memberId) {
    if (c.author?.kind === "agent") return true;
    if (c.author?.kind === "member") return false;
    const by = c.created?.By;
    return Boolean(by) && String(by?._id || by) !== String(memberId);
}

async function ownTicket(origin, who, no) {
    if (!TICKET_NO.test(String(no || ""))) throw new MessagesError(404, "not_found", "Conversation not found");
    const t = await SupportTicket.findOne({ origin, ticketNo: String(no), "issueRaisedBy.email": who.email, isDeleted: { $ne: true } }).lean();
    // the same answer for "missing" and "not yours"
    if (!t) throw new MessagesError(404, "not_found", "Conversation not found");
    return t;
}

const commentsOf = (origin, ticketNos) =>
    SupportComment.find({ origin, ticketNo: { $in: ticketNos }, type: { $ne: "note" }, isDeleted: { $ne: true } })
        .select("+created.By ticketNo type message author createdAt")
        .sort({ createdAt: 1 })
        .lean();

function conversationRow(t, comments, memberId) {
    const team = comments.filter((c) => fromTeam(c, memberId));
    const seen = t.memberReadAt ? new Date(t.memberReadAt).getTime() : 0;
    const last = comments[comments.length - 1];
    const lastAt = last?.createdAt || t.createdAt;
    return {
        id: String(t._id),
        no: t.ticketNo,
        subject: t.subject || "",
        topic: t.category || "",
        status: String(t.status || "new").toLowerCase(),
        state: stateOf(t.status),
        preview: strip(last?.message ?? t.description).slice(0, 160),
        lastFrom: last ? (fromTeam(last, memberId) ? "team" : "member") : "member",
        unread: team.filter((c) => new Date(c.createdAt).getTime() > seen).length,
        replies: team.length,
        createdAt: t.createdAt,
        updatedAt: lastAt,
    };
}

async function conversations(origin, who) {
    const tickets = await SupportTicket.find({ origin, "issueRaisedBy.email": who.email, isDeleted: { $ne: true } }).sort({ createdAt: -1 }).limit(100).lean();
    const comments = await commentsOf(origin, tickets.map((t) => t.ticketNo));
    const by = new Map();
    for (const c of comments) by.set(c.ticketNo, [...(by.get(c.ticketNo) || []), c]);
    return tickets.map((t) => conversationRow(t, by.get(t.ticketNo) || [], who.id)).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

async function announcements(origin, who) {
    const receipts = await MessageReceipt.find({ origin, user: oid(who.id) }).sort({ createdAt: -1 }).limit(100).lean();
    if (!receipts.length) return [];
    const msgs = await AdminMessage.find({ origin, _id: { $in: receipts.map((r) => r.message) }, status: "sent", isDeleted: { $ne: true } }).lean();
    const byId = new Map(msgs.map((m) => [String(m._id), m]));
    return receipts
        .filter((r) => byId.has(String(r.message)))
        .map((r) => {
            const m = byId.get(String(r.message));
            return { id: String(m._id), title: m.title, subtitle: m.subtitle || "", body: m.body, cta: m.cta || "", ctaLabel: m.ctaLabel || "", style: m.style || "normal", sentAt: m.sentAt || r.createdAt, read: Boolean(r.readAt) };
        });
}

/** GET /api/v1/messages: the whole inbox. */
export async function inbox(req) {
    const who = await member(req);
    const [conv, ann] = await Promise.all([conversations(req.origin, who), announcements(req.origin, who)]);
    const unreadConversations = conv.reduce((n, c) => n + (c.unread ? 1 : 0), 0);
    const unreadAnnouncements = ann.filter((a) => !a.read).length;
    return {
        conversations: conv,
        announcements: ann,
        unread: { conversations: unreadConversations, announcements: unreadAnnouncements, total: unreadConversations + unreadAnnouncements },
        topics: TOPICS,
        limits: { subject: LIMITS.subject[1], message: LIMITS.message[1] },
    };
}

/** GET /api/v1/messages/unread: the counts only (for the menu badge). */
export async function unread(req) {
    return (await inbox(req)).unread;
}

/** GET /api/v1/messages/conversations/:no: the chat, oldest first. Opening it marks the team's replies as read. */
export async function thread(req) {
    const who = await member(req);
    const t = await ownTicket(req.origin, who, req.params.no);
    const comments = await commentsOf(req.origin, [t.ticketNo]);
    const now = new Date();
    await SupportTicket.updateOne({ _id: t._id, origin: req.origin }, { $set: { memberReadAt: now } });
    const first = { id: `${t._id}-start`, from: "member", name: who.name || "You", body: strip(t.description), at: t.createdAt };
    const messages = [
        first,
        ...comments.map((c) => {
            const team = fromTeam(c, who.id);
            return { id: String(c._id), from: team ? "team" : "member", name: team ? c.author?.name || "Turn2Opinion team" : who.name || "You", body: String(c.message || ""), at: c.createdAt };
        }),
    ];
    const row = conversationRow({ ...t, memberReadAt: now }, comments, who.id);
    return { conversation: { ...row, canReply: row.status !== "closed" }, messages };
}

/** Best-effort e-mail to the team that a member wrote; never blocks or fails the member's message. */
function tellTeam(origin, subject, text) {
    (async () => {
        const team = await User.find({ origin, role: { $in: ["superadmin", "root", "admin", "agent"] }, isDeleted: { $ne: true } }).select("mail").lean();
        const to = teamRecipients(team);
        if (!to.length) return;
        const { default: sendMail } = await import("../utils/sendMail.js");
        const html = `<p>${String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]).replace(/\n/g, "<br>")}</p><p>Reply from the MADP Ticket desk.</p>`;
        for (const addr of to) await sendMail({ origin, "content-type": "application/json" }, addr, subject, html);
    })().catch(() => {});
}

/** POST /api/v1/messages/conversations: start a conversation with the team. */
export async function start(req) {
    const who = await member(req);
    const b = req.body || {};
    const subject = clean(b.subject, LIMITS.subject, "Subject");
    const message = clean(b.message, LIMITS.message, "Message");
    const topic = TOPICS.includes(String(b.topic || "").toLowerCase()) ? String(b.topic).toLowerCase() : "general";
    const since = new Date(Date.now() - 864e5);
    const today = await SupportTicket.countDocuments({ origin: req.origin, "issueRaisedBy.email": who.email, department: "messages", createdAt: { $gte: since } });
    if (today >= LIMITS.perDay) throw new MessagesError(429, "too_many", "You have started several conversations today. Please add to an open one, or try again tomorrow.");
    const t = await SupportTicket.create({
        origin: req.origin,
        subject,
        description: message,
        category: topic,
        department: "messages",
        priority: "normal",
        tags: ["messages"],
        status: "new",
        issueRaisedBy: { name: who.name, email: who.email },
        memberReadAt: new Date(),
        created: { By: oid(who.id), From: "member-messages" },
    });
    await SupportActions.create({ origin: req.origin, ticketNo: t.ticketNo, action: "member:start", createdBy: who.email }).catch(() => {});
    tellTeam(req.origin, `New member message ${t.ticketNo}: ${subject}`, `${who.name || who.email} wrote:\n\n${message}`);
    req.params = { ...(req.params || {}), no: t.ticketNo };
    return thread(req);
}

/** POST /api/v1/messages/conversations/:no/reply: the member answers. Reopens a ticket MADP replied to or resolved. */
export async function reply(req) {
    const who = await member(req);
    const t = await ownTicket(req.origin, who, req.params.no);
    const status = String(t.status || "new").toLowerCase();
    if (status === "closed") throw new MessagesError(409, "closed", "This conversation is closed. Please start a new one.");
    const message = clean(req.body?.message, LIMITS.message, "Message");
    await SupportComment.create({ origin: req.origin, ticketNo: t.ticketNo, type: "reply", message, author: { kind: "member", name: who.name || "Member" }, created: { By: oid(who.id), From: "member-messages" } });
    // back to the team's queue: MADP's "pending" (waiting on the member) and "resolved" become "open" again
    const set = { memberReadAt: new Date() };
    const update = { $set: set };
    if (["pending", "resolved"].includes(status)) {
        set.status = "open";
        update.$push = { updateTimeline: { status: "open", updatedBy: who.email, updatedAt: new Date() } };
    }
    await SupportTicket.updateOne({ _id: t._id, origin: req.origin }, update);
    await SupportActions.create({ origin: req.origin, ticketNo: t.ticketNo, action: "member:reply", createdBy: who.email }).catch(() => {});
    tellTeam(req.origin, `Member replied on ${t.ticketNo}: ${t.subject || ""}`, `${who.name || who.email} wrote:\n\n${message}`);
    return thread(req);
}

/** POST /api/v1/messages/announcements/:id/read, or "all". */
export async function readAnnouncement(req) {
    const who = await member(req);
    const id = String(req.params.id || "");
    const q = { origin: req.origin, user: oid(who.id), readAt: null };
    if (id !== "all") {
        if (!isId(id)) throw new MessagesError(404, "not_found", "Message not found");
        q.message = oid(id);
    }
    const r = await MessageReceipt.updateMany(q, { $set: { readAt: new Date() } });
    return { marked: r.modifiedCount || 0 };
}

export const OPEN_STATUSES = OPEN;
