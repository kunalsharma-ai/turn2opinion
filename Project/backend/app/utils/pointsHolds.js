// Points holds (MADP Points approvals & holds, admin/points.js): which of a member's points are held right now.
//
// A hold names one ledger entry: source "survey" is a completed Response, source "reward" is a Rewards row. While
// it is open (releasedAt not set) the entry's points are left out of the member's balance: MADP's ledger shows the
// entry "on hold", and the member area's GET /me/points and /me/rewards leave its points out of the total and list
// it with the member note only (never the internal reason). Same rules as the MFR backend's engagement ledger.
import mongoose from "mongoose";
import { PointsHold, Response, Rewards } from "../model/index.js";

const oid = (v) => new mongoose.Types.ObjectId(String(v));
export const holdKey = (source, id) => `${source}:${id}`;

/** The member's open holds, keyed by "source:entry". */
export async function openHolds(userId, origin) {
    const rows = await PointsHold.collection.find({ user: oid(userId), origin, releasedAt: null, isDeleted: { $ne: true } }).toArray();
    return new Map(rows.map((h) => [holdKey(h.source, String(h.entry)), h]));
}

/**
 * What the member sees: the held points and, for each hold, its points, the member note and the expected date.
 * Only entries that count in the balance are counted (a completed response; a credited Rewards row).
 */
export async function memberHolds(userId, origin) {
    const held = await openHolds(userId, origin);
    const out = { heldPoints: 0, heldSurveyPoints: 0, heldRewardPoints: 0, holds: [] };
    if (!held.size) return out;
    const ids = (source) => [...held.values()].filter((h) => h.source === source).map((h) => h.entry);
    const [responses, rewards] = await Promise.all([
        Response.collection.find({ _id: { $in: ids("survey") }, user: oid(userId), origin, status: "complete", isDeleted: { $ne: true } }).project({ points: 1 }).toArray(),
        Rewards.collection.find({ _id: { $in: ids("reward") }, user: oid(userId), origin }).project({ points: 1, status: 1, title: 1 }).toArray(),
    ]);
    const counted = [
        ...responses.map((r) => ({ source: "survey", id: String(r._id), points: Number(r.points) || 0 })),
        ...rewards.filter((r) => (r.status || "credited") === "credited").map((r) => ({ source: "reward", id: String(r._id), points: Number(r.points) || 0 })),
    ].filter((e) => e.points > 0);
    for (const e of counted) {
        const h = held.get(holdKey(e.source, e.id));
        out.heldPoints += e.points;
        if (e.source === "survey") out.heldSurveyPoints += e.points;
        else out.heldRewardPoints += e.points;
        out.holds.push({ id: String(h._id), source: e.source, entry: e.id, points: e.points, note: h.memberNote || "", expectedBy: h.expectedBy || null, since: h.createdAt || null });
    }
    return out;
}
