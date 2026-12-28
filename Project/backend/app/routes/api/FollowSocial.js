// "Follow T2O on social media" requests from members, mounted at /api/v1/follow-social behind isAuthenticated.
//
//   POST /verify       member: platform, socialId (their handle), screenshot (JPG, PNG or WebP, up to 5 MB)
//   GET  /verify       member: their own requests; admin: every request of this brand (the /admin/socials page)
//   PUT  /verify/:id   admin: { status: "approved" | "rejected", reason? } (the /admin/socials page). It used to be
//                      missing, so requests stayed pending forever.
//
// MADP decides the same requests over the panel token (admin/socialfollows.js, Panel API Contract 1.11.0); approving
// credits the page's points once. Answers are { status, message, data }.
import Router from "express";
import crypto from "crypto";
import { Socials, FollowSocial as FollowSocialContainer } from "../../controller/index.js";
import { FollowSocial, User } from "../../model/index.js";
import { asyncHandler, HttpError } from "express-web-tools";
import { isAdminRole } from "../../utils/memberAccess.js";
import { storeShot, SHOT_TYPES, SHOT_MAX } from "../../utils/socialShots.js";
import { decide } from "../../admin/socialfollows.js";
import { AdminError } from "../../admin/http.js";
import { replacesFollowCard } from "../../member/socialRewards.js";

const router = Router();
const col = () => FollowSocial.collection;
const live = { isDeleted: { $ne: true } };
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function isAdmin(req) {
    if (req.appClient) return true;
    const u = await User.findById(req.user?._id).select("+role").lean();
    return isAdminRole(u?.role || "");
}

router
    .route("/verify")
    .get(
        asyncHandler(async (req, res) => {
            const admin = await isAdmin(req);
            const q = { origin: req.origin, ...live, ...(admin ? {} : { "created.By": req.user._id }) };
            const rows = await col().find(q).sort({ createdAt: -1 }).limit(2000).toArray();
            const users = await User.find({ _id: { $in: [...new Set(rows.map((r) => String(r.created?.By || "")).filter(Boolean))] } }).select("name mail").lean();
            const by = new Map(users.map((u) => [String(u._id), u]));
            return res.json({
                status: "success",
                message: "",
                data: rows.map((r) => ({ ...r, created: { By: by.get(String(r.created?.By)) || { _id: r.created?.By } } })),
            });
        }),
    )
    .post(
        asyncHandler(async (req, res) => {
            if (await replacesFollowCard(req)) throw new HttpError(409, "This has moved: please use the Social Media Rewards page.");
            const { platform, socialId } = req.body || {};
            const user = String(socialId ?? "").trim();
            const screenshot = req.files?.screenshot;
            Socials.request = req;
            const temp = platform ? await Socials.findOne({ platform }) : null;
            if (!temp) throw new HttpError(422, "Please choose one of our social pages.");
            if (!user || user.length > 200) throw new HttpError(422, "Please enter your username or profile link.");
            if (!screenshot || Array.isArray(screenshot)) throw new HttpError(422, "Please attach one screenshot.");
            const ext = SHOT_TYPES[screenshot.mimetype];
            if (!ext) throw new HttpError(422, "The screenshot must be a JPG, PNG or WebP image.");
            if (screenshot.size > SHOT_MAX || screenshot.data?.length > SHOT_MAX) throw new HttpError(422, "The screenshot is too large. Please keep it under 5 MB.");
            const mine = { origin: req.origin, ...live, "created.By": req.user._id, platform: new RegExp(`^${esc(temp.platform)}$`, "i") };
            const open = await col().findOne({ ...mine, status: { $in: ["pending", "approved"] } });
            if (open?.status === "approved") throw new HttpError(409, "This follow is already verified and rewarded.");
            if (open?.status === "pending") throw new HttpError(409, "Your request for this page is waiting for verification.");
            const name = `${crypto.randomBytes(12).toString("hex")}.${ext}`;
            try {
                await storeShot(name, screenshot);
            } catch (e) {
                console.error("follow-social: the screenshot could not be stored:", e.message);
                throw new HttpError(500, "Your screenshot could not be saved. Please try again in a few minutes.");
            }
            const fields = { platform: temp.platform, points: temp.points ?? 0, user, status: "pending", screenshot: name };
            // a rejected request for the same handle is sent again (the handle is unique per page)
            const again = await col().findOne({ origin: req.origin, platform: temp.platform, user, ...live });
            if (again && String(again.created?.By) !== String(req.user._id)) throw new HttpError(409, "This account was already sent by another member.");
            let data;
            if (again) {
                await col().updateOne({ _id: again._id }, { $set: { ...fields, updatedAt: new Date() }, $unset: { decidedAt: "", decidedBy: "", reason: "" } });
                data = { ...again, ...fields };
            } else {
                FollowSocialContainer.request = req;
                const doc = await FollowSocialContainer.create({ ...fields, created: { By: req.user._id, From: req.clientIP } });
                data = doc.toObject ? doc.toObject() : doc;
            }
            return res.json({ status: "success", message: "Sent for verification. An admin will review it soon.", data });
        }),
    );

// The panel's own /admin/socials page. Same rules as MADP: approving credits the points once; approved is final.
router.put(
    "/verify/:id",
    asyncHandler(async (req, res) => {
        if (!(await isAdmin(req))) throw new HttpError(403, "Forbidden");
        const status = String(req.body?.status || "");
        const reason = String(req.body?.reason || "").trim() || `Set to ${status} on the panel's admin page`;
        try {
            const data = await decide(req.origin, req.params.id, { decision: status, reason }, `panel:${req.user._id}`);
            return res.json({ status: "success", message: data.after.status === "approved" ? "Approved. The points were credited." : "Rejected.", data });
        } catch (e) {
            if (e instanceof AdminError) throw new HttpError(e.status, e.message);
            throw e;
        }
    }),
);
export default router;
