// What SampConnect (connect.js) needs from this panel: its name, whether a teen's guardian agreed to the panel at all, who
// that guardian is, and its mail service.
import { sendMail as send } from "../utils/index.js";
import { User } from "../model/index.js";
// signUp: where a parent without an account creates one. page: where a click on a notification opens SampConnect. alertsName: how an alert about a new survey names this panel
export const BRAND = { name: "Turn2Opinion", color: "#1546d6", light: "#8fb4ff", privacy: "/privacy", logo: () => process.env.MAIL_LOGO_T2O || "https://mailer.frequentresearch.com/mailer/v7/brand/t2o-mark.png", page: "/member/dashboard/?page=connect&o=", signUp: "/join/", alertsName: "Turn2Opinion" };
export { guardianAgreed } from "./socialRewardsPanel.js";

/** The parent of a signed-in teen: { email, name }, or null. */
export async function parentOf(req) {
    const u = await User.findById(req.user._id).select("parent").lean();
    return u?.parent?.email ? { email: u.parent.email, name: u.parent.name?.first || "" } : null;
}

/** The member account with this e-mail address, or null. */
export const accountOf = (origin, email) => User.findOne({ origin, mail: String(email || "").trim().toLowerCase(), isDeleted: { $ne: true } }).lean();

/** True only when the mail service took it; its client answers with a status instead of throwing. */
export async function sendMail(req, to, subject, html) {
    try {
        const r = await send({ origin: req.origin, "content-type": "application/json" }, to, subject, html);
        return r?.status >= 200 && r.status < 300 && r.data?.status !== "error" && !r.data?.error;
    } catch (e) {
        console.error("connect mail not sent:", e.message);
        return false;
    }
}
