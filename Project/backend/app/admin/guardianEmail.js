// The parent or guardian's e-mail on a teen registration still waiting for them (MADP Panel API Contract 1.14.0,
// admin.teens.guardian_address). For when the teen typed the address wrong: support checks the right one with the
// family and changes it from MADP, with a reason.
//
//   PUT /api/v1/admin/teens/registrations/:id/guardian-email   {email, reason, ticket_no?}
//
// This panel keeps the registration on the teen's User record (User.parent), so :id is the teen's member id, the same
// id the registration pipeline lists. Only before anybody answered the invitation (pending_guardian_approval or
// expired): once someone said yes or no from the old address, that answer can't move to another person, so it is
// 409 bad_state. The old link stops working at once (its one-time code is deleted), and a fresh invitation goes to the
// new address while the brand's "Console e-mails to one member" switch (email_admin_actions) is on. With the switch off
// the address still changes; the guardian page's "Email me a new link" (or MADP's guardian reminder) sends it later.
import mongoose from "mongoose";
import { User, OTP } from "../model/index.js";
import { AdminError } from "./http.js";
import { statusOf } from "./teens.js";
import { isOn } from "./switches.js";
import { MINOR_CATEGORIES } from "../utils/goLiveSetup.js";
import { linkFor, guardianLinks, teenMail, teenMailData, maskEmail, registrationRef, brand } from "../utils/teen.js";

const TEEN_LINK_MS = 7 * 24 * 60 * 60 * 1000; // as routes/api/User.js: a guardian link lasts seven days
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const GUARDIAN_EMAIL_STAGES = ["pending_guardian_approval", "expired"];

export async function changeGuardianEmail(origin, id, body = {}, actor) {
    const why = String(body.reason || "").trim().slice(0, 500);
    if (why.length < 5) throw new AdminError("reason_required", "Give a reason of at least 5 characters");
    if (!/^[a-f0-9]{24}$/i.test(String(id || ""))) throw new AdminError("not_found", "Registration not found", 404);
    const _id = new mongoose.Types.ObjectId(String(id));
    const u = await User.collection.findOne({ _id, origin, category: { $in: MINOR_CATEGORIES }, isDeleted: { $ne: true } });
    if (!u) throw new AdminError("not_found", "Registration not found", 404);
    const status = statusOf(u);
    if (!GUARDIAN_EMAIL_STAGES.includes(status))
        throw new AdminError("bad_state", `Only a registration still waiting for the guardian's first answer can get a new guardian e-mail (now ${status}). Cancel it instead.`, 409);
    const email = String(body.email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) throw new AdminError("invalid_email", "Enter a valid e-mail address", 422);
    if (email === String(u.parent?.email || "").toLowerCase())
        throw new AdminError("unchanged", "That is already the guardian's e-mail. Use Remind to send the link again.", 409);
    if (email === String(u.mail || "").toLowerCase()) throw new AdminError("guardian_own_email", "The guardian needs their own e-mail address, not the teen's", 422);
    if (await User.collection.findOne({ mail: email, origin, category: { $in: MINOR_CATEGORIES } }, { projection: { _id: 1 } }))
        throw new AdminError("guardian_is_teen", "That e-mail belongs to a teen account of this panel", 422);

    const before = maskEmail(u.parent?.email);
    const ticket = String(body.ticket_no || "").trim().slice(0, 40);
    const now = new Date();
    // the old link dies with its one-time code
    await OTP.deleteMany({ user: _id, channel: "parent-consent" });
    const mailOn = await isOn(origin, "email_admin_actions");
    const set = { "parent.email": email, "parent.remindersSent": 0, updatedAt: now };
    // a fresh invitation makes an expired request open again, as the guardian page's "Email me a new link" does
    if (mailOn) Object.assign(set, { "parent.consentStatus": "pending", "parent.linkRenewedAt": now });
    await User.collection.updateOne({ _id, origin }, {
        $set: set,
        // the first link may have been opened by whoever owns the wrong inbox
        $unset: { "parent.onboardingOpenedAt": "", "parent.lastReminderAt": "" },
        $push: { "parent.emailChanges": { at: now, from: before, to: maskEmail(email), reason: why, ...(ticket ? { ticketNo: ticket } : {}), by: `madp:${actor || "admin"}` } },
    });

    let linkSent = false;
    let linkReason = mailOn ? null : "email_off";
    if (mailOn) {
        const fresh = await User.findById(_id).lean();
        const req = { origin };
        const otp = await new OTP().generateOTP(_id, "parent-consent", origin, TEEN_LINK_MS);
        const link = linkFor(_id, "parent-consent", otp);
        linkSent = await teenMail(req, email, "minor",
            `${fresh?.name?.first || "Your teen"} would like to join the ${brand()} Teen panel: your decision`,
            teenMailData(req, fresh, { otp: link, links: guardianLinks(req, fresh, link) }));
        if (!linkSent) linkReason = "send_failed";
    }
    const after = await User.collection.findOne({ _id }, { projection: { parent: 1, isVerified: 1, registrationClosedAt: 1 } });
    return {
        id: String(id),
        reference: registrationRef(u),
        status: statusOf(after),
        before: { email: before },
        after: { email: maskEmail(email) },
        linkSent,
        linkReason,
    };
}

