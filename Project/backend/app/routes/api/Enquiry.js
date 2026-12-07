// Public enquiries (issue #93): the site's Live help "Send your question to our team" card and the Contact page
// post here. They used VITE_API_ENQUIRY_URL, which defaulted to /api/enquiry, a path no backend route served, so
// every message failed and no ticket was made. Each enquiry now becomes a support ticket (the same tickets,
// e-mails and team recipients as a member's Help centre query), so the team sees it in the usual place.
// No sign-in: rate limited per IP, a honeypot field drops bots, and a CAPTCHA is checked when one is sent.
import express from "express";
import { Support as supportController, User } from "../../controller/index.js";
import { expressRoute, getMailer, sendMail } from "../../utils/index.js";
import { teamRecipients } from "../../utils/supportAccess.js";
import { requireCaptcha } from "../../utils/captcha.js";
import { enquiryLimit } from "../../utils/limits.js";
import { enquiryTicket, text } from "../../utils/enquiry.js";

const router = express.Router();
router.post(
    "/",
    enquiryLimit,
    expressRoute(async (req) => {
        const body = req.body || {};
        // honeypot: people never see this field, bots fill it. Answer as if it worked.
        if (text(body.website, 200)) return { message: "Thanks, we received your message.", data: {} };
        if ("captcha" in body || "captchaId" in body) await requireCaptcha(req);
        supportController.request = req;
        User.request = req;
        const ticket = enquiryTicket(body);
        const data = await supportController.create(ticket);
        const who = ticket.issueRaisedBy;
        // e-mails never decide the answer: the ticket exists, and the team also sees it in the console
        try {
            const toUser = await getMailer("support", "ticket-created-user", { user: who, data });
            await sendMail({ origin: req.origin, "content-type": "application/json" }, who.email, `${process.env.PROJECT_NAME}: Support Ticket Created`, toUser.data);
        } catch (e) {
            console.error("enquiry: member e-mail failed", e?.message);
        }
        try {
            const toTeam = await getMailer("support", "ticket-created-team", { user: who, data });
            for (const to of teamRecipients(await User.listTeamMembers()))
                await sendMail({ origin: req.origin, "content-type": "application/json" }, to, `${process.env.PROJECT_NAME}: Support Ticket Created`, toTeam.data);
        } catch (e) {
            console.error("enquiry: team e-mail failed", e?.message);
        }
        return {
            message: "Thanks, your question is with our support team. We’ll reply by email.",
            data: { ticketNo: data.ticketNo || "" }
        };
    }, supportController)
);
export default router;
