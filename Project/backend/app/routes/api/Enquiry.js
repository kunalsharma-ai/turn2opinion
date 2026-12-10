// Public enquiries (issue #93): the site's Live help "Send your question to our team" card and the Contact page
// post here. They used VITE_API_ENQUIRY_URL, which defaulted to /api/enquiry, a path no backend route served, so
// every message failed and no ticket was made. Each enquiry now becomes a support ticket (the same tickets,
// e-mails and team recipients as a member's Help centre query), so the team sees it in the usual place.
// No sign-in: rate limited per IP, a honeypot field drops bots, and a CAPTCHA is checked when one is sent.
import express from "express";
import { Support as supportController, User } from "../../controller/index.js";
import { expressRoute } from "../../utils/index.js";
import { sendTicketMailLater } from "../../utils/ticketMail.js";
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
        // e-mails never decide the answer: the ticket exists, and the team also sees it in the console. They go out
        // after the answer (issue #119: waiting for them made Live help say "The server took too long").
        let team = [];
        try {
            team = await User.listTeamMembers();
        } catch (e) {
            console.error("enquiry: team list failed", e?.message);
        }
        const subject = `${process.env.PROJECT_NAME}: Support Ticket Created`;
        sendTicketMailLater(req.origin, "ticket-created", subject, subject, { user: who, data }, who.email, team);
        return {
            message: "Thanks, your question is with our support team. We’ll reply by email.",
            data: { ticketNo: data.ticketNo || "" }
        };
    }, supportController)
);
export default router;
