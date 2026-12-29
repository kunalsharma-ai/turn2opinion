// Social follow verification from MADP (MADP Panel API Contract 1.11.0, admin.social_follows).
//
// Members send the handle they follow T2O with and a screenshot (POST /api/v1/follow-social/verify,
// routes/api/FollowSocial.js), saved as FollowSocial rows: `user` is the member's handle, `created.By` the member.
// Before this, nothing could approve them (the panel's /admin/socials page called a PUT that did not exist), so every
// request stayed pending and no points were paid. MADP now lists them, shows the screenshot and approves or rejects each
// with a reason; the panel's own admin page uses the same decide() (routes/api/FollowSocial.js PUT /verify/:id).
// Approving credits the page's points once as a Rewards row (category "social", remarks = the request id), so the
// member's balance and MADP's ledger both show it. An approved request is final.
import mongoose from "mongoose";
import { FollowSocial, Rewards as Reward, User } from "../model/index.js";
import { shotForMadp } from "../utils/socialShots.js";
import { AdminError } from "./http.js";
import { maskEmail } from "./mask.js";

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const STATUSES = ["pending", "approved", "rejected"];
const live = { isDeleted: { $ne: true } };
const short = (u) => [u?.name?.first, u?.name?.last ? `${String(u.name.last)[0]}.` : ""].filter(Boolean).join(" ") || "Member";
const memberOf = (f) => f?.created?.By;
const col = () => FollowSocial.collection;

function view(f, u) {
    const m = memberOf(f);
    return {
        id: String(f._id),
        member: u ? { id: String(u._id), name: short(u), email: maskEmail(u.mail) } : { id: m ? String(m) : "", name: "Member", email: "" },
        platform: String(f.platform || "").toLowerCase(),
        handle: f.user || "",
        status: f.status,
        points: Number(f.points) || 0,
        hasScreenshot: !!f.screenshot,
        createdAt: f.createdAt,
        decidedAt: f.decidedAt || null,
        decidedBy: f.decidedBy || null,
        reason: f.reason || "",
    };
}

/** One page of requests. status: pending (default, oldest first), approved, rejected or all (newest first). */
export async function list(origin, q = {}) {
    const status = String(q.status || "pending");
    if (status !== "all" && !STATUSES.includes(status)) throw new AdminError("invalid_value", `status is ${STATUSES.join(", ")} or all`);
    const page = Math.max(1, Math.floor(Number(q.page)) || 1);
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(q.limit)) || 50));
    const base = { origin, ...live };
    if (q.member !== undefined && q.member !== "") {
        if (!isId(q.member)) throw new AdminError("invalid_value", "member is a member id");
        base["created.By"] = oid(q.member);
    }
    const plat = q.platform ? String(q.platform).trim() : "";
    const f = { ...base, ...(status === "all" ? {} : { status }), ...(plat ? { platform: new RegExp(`^${plat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") } : {}) };
    const [rows, total, counts, platforms] = await Promise.all([
        col().find(f).sort({ createdAt: status === "pending" ? 1 : -1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize).toArray(),
        col().countDocuments(f),
        col().aggregate([{ $match: base }, { $group: { _id: "$status", n: { $sum: 1 } } }]).toArray(),
        col().distinct("platform", base),
    ]);
    const ids = rows.map(memberOf).filter(Boolean);
    const users = await User.find({ _id: { $in: ids }, origin }).select("name mail").lean();
    const by = new Map(users.map((u) => [String(u._id), u]));
    return {
        total, page, pageSize,
        counts: Object.fromEntries(STATUSES.map((s) => [s, counts.find((c) => c._id === s)?.n || 0])),
        platforms: [...new Set(platforms.filter(Boolean).map((p) => String(p).toLowerCase()))].sort(),
        items: rows.map((r) => view(r, by.get(String(memberOf(r))))),
    };
}

/** One request with its screenshot (base64), for MADP to show next to the decision. */
export async function get(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    const f = await col().findOne({ _id: oid(id), origin, ...live });
    if (!f) throw new AdminError("not_found", "Not found", 404);
    const u = memberOf(f) ? await User.findOne({ _id: memberOf(f), origin }).select("name mail").lean() : null;
    return { ...view(f, u), screenshot: f.screenshot ? await shotForMadp(f.screenshot) : null };
}

/** The credited Rewards row an approved request becomes (once per request). */
async function credit(f, origin) {
    const user = memberOf(f);
    if (!user || !(Number(f.points) > 0)) return false;
    const r = await Reward.collection.updateOne(
        { user: oid(user), origin, category: "social", remarks: String(f._id) },
        { $setOnInsert: { user: oid(user), origin, category: "social", remarks: String(f._id), title: `Social follow: ${f.platform}`, points: Number(f.points), status: "credited", isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() } },
        { upsert: true },
    );
    return r.upsertedCount > 0;
}

/**
 * Approve (credits the points once) or reject, with a reason. An approved request can't be changed. `by` is who decided:
 * "madp:<admin id>" from MADP, "panel:<member id>" from the panel's own admin page.
 */
export async function decide(origin, id, { decision, reason } = {}, by) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    const want = String(decision || "").toLowerCase();
    const status = want === "approve" || want === "approved" ? "approved" : want === "reject" || want === "rejected" ? "rejected" : "";
    if (!status) throw new AdminError("invalid_value", "decision is approve or reject");
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const f = await col().findOne({ _id: oid(id), origin, ...live });
    if (!f) throw new AdminError("not_found", "Not found", 404);
    if (f.status === "approved") throw new AdminError("bad_transition", "This request was already approved and its points credited", 409);
    if (f.status === status) throw new AdminError("bad_transition", `Already ${status}`, 409);
    const upd = await col().updateOne(
        { _id: f._id, origin, status: f.status },
        { $set: { status, decidedAt: new Date(), decidedBy: String(by || "madp").slice(0, 120), reason: String(reason).trim().slice(0, 500), updatedAt: new Date() } },
    );
    if (!upd.modifiedCount) throw new AdminError("conflict", "Someone else changed this request; reload it", 409);
    const credited = status === "approved" ? await credit(f, origin) : false;
    return { id: String(f._id), member: memberOf(f) ? String(memberOf(f)) : "", before: { status: f.status }, after: { status }, points: Number(f.points) || 0, credited };
}
