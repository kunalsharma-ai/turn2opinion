// What Social Media Rewards (socialRewards.js) needs from this panel: its official accounts, its points ledger, the
// screenshot store it shares with the older follow requests, and whether a teen may take part.
import mongoose from "mongoose";
import { FollowSocial, Rewards } from "../model/index.js";
import { platformOf } from "./socialLinks.js";
export { removeShot, shotForMadp, storeShot } from "../utils/socialShots.js";

// the pages linked on the website; MADP can change them
export const ACCOUNTS = [
    { platform: "instagram", url: "https://www.instagram.com/turn2opinion" },
    { platform: "facebook", url: "https://www.facebook.com/tryturn2opinion" },
    { platform: "linkedin", url: "https://www.linkedin.com/company/turn2opinionpanel" },
    { platform: "youtube", url: "https://www.youtube.com/@Turn2Opinion" },
    { platform: "x", url: "https://x.com/TurnToOpinion" },
];

const oid = (v) => new mongoose.Types.ObjectId(String(v));

/** A teen takes part only with the guardian's consent. */
export const guardianAgreed = async ({ user }) => (user?.parent?.consent === true || user?.parent?.consentStatus === "approved") && user?.parent?.consentStatus !== "withdrawn";

/** Whether the member already claimed this page on the older "follow us" card. */
export async function legacyFollow(origin, user, platform) {
    const rows = await FollowSocial.collection.find({ origin, "created.By": oid(user), status: { $in: ["pending", "approved"] }, isDeleted: { $ne: true } }).project({ platform: 1 }).toArray();
    return rows.some((r) => platformOf(r.platform) === platform);
}

/** One credited line per transaction id (unique index in model/Rewards.js). false = it was already there. */
export async function creditPoints({ origin, user, txId, points, title }) {
    const key = { origin, category: "social_reward", remarks: txId };
    const now = new Date();
    try {
        const r = await Rewards.collection.updateOne(key, { $setOnInsert: { ...key, user: oid(user), title, points, status: "credited", isActive: true, isDeleted: false, createdAt: now, updatedAt: now } }, { upsert: true });
        return r.upsertedCount > 0;
    } catch (e) {
        if (e?.code === 11000) return false; // a second call at the same moment
        throw e;
    }
}
