import express from "express";
import alertsRoute from "./api/Alerts.js";
import ansRouter from "./api/Answers.js";
import authRouter from "./api/Auth.js";
import batchRouter from "./api/Batch.js"
import categoryRouter from "./api/Category.js";
import feasibilityRouter from "./api/Feasibility.js";
import forgotPassword from "./api/forgotPassword.js";
import questionRouter from "./api/Question.js";
import optionRouter from "./api/Option.js";
import optionsRouter from "./api/options.js";
import surveyRouter from "./api/Survey.js";
import profileRouter from "./api/Profile.js";
import userRouter from "./api/User.js";
import projectRouter from "./api/ProjectLaunch.js";
import supportRouter from "./api/Support.js";
import helpdeskRouter from "./api/Helpdesk.js";
import enquiryRouter from "./api/Enquiry.js";
import messagesRouter from "./api/Messages.js";
import meResponse from "./api/Response.js";
import llmRouter from "./api/llm.js"
import integrationRoutes from "./api/integrationRoutes.js";
import validationRoutes from "./api/Validation.js";
import emailValidatorRouter from "./api/EmailValidator.js";
import socialsRouter from "./api/Socials.js";
import cpiRouter from "./api/CPI.js";
import { parentPage } from "../member/connect.js";
import { workerFile } from "../member/connectWorker.js";
import { isAuthenticated } from "../utils/index.js";
import followSocialRouter from "./api/FollowSocial.js";
import testimonialRouter from "./api/Testimonials.js";
import memberTestimonialRouter from "./api/MemberTestimonial.js";
import meRouter from "./api/Me.js";
import changeEmail from "./api/changeEmail.js"
import contentRouter from "./api/Content.js";
import changesRouter from "./api/Changes.js";
import contractRouter from "./api/Contract.js";
import adminRouter from "../admin/routes.js";
import { requireAdmin } from "../utils/access.js";
import { bindRequest } from "../utils/requestContext.js";
import { securityHeaders, sanitizeInput } from "../utils/security.js";
import { clearMemo } from "../utils/memo.js";

// The question bank (questions, options, profiles) is cached for a few minutes (utils/memo.js "bank:" keys).
// Any change to it through this server (the MADP admin API, or an admin PUT/PATCH/DELETE on the bank routes)
// clears that cache once the change is answered, so edits show straight away. Member POSTs on these routes are reads.
const BANK_ROUTES = /^\/api\/v1\/(question|option|options|profile|category|survey)(\/|$)/;
function clearBankOnWrite(req, res, next) {
    const m = req.method;
    const write = m !== "GET" && m !== "HEAD" && m !== "OPTIONS";
    const path = req.originalUrl.split("?")[0];
    if (write && (path.startsWith("/api/v1/admin/") || (m !== "POST" && BANK_ROUTES.test(path)))) {
        res.once("finish", () => clearMemo("bank:"));
    }
    next();
}
const router = express.Router();
router
    // every answer gets the browser security headers; member routes run in their own request context (so two
    // requests can't swap brands or members while they wait for the database) and never see code-running Mongo
    // operators
    .use(securityHeaders)
    .use("/api/v1", bindRequest, sanitizeInput, clearBankOnWrite)
    // the page behind the link in the mail to a teen's parent (no sign-in, one-parent token)
    .get("/api/v1/connect-parent", parentPage)
    .post("/api/v1/connect-parent", parentPage)
    // SampConnect's notifications in the browser: a worker and its picture, nothing of a member
    .get("/api/v1/connect-push/:file", workerFile)
    // members rate T2O from the About section (saved waiting, approved in MADP, contract 1.12.0); the CRUD router
    // behind it keeps the admin's add/change/remove by id
    .use("/api/v1/testimonial", memberTestimonialRouter, testimonialRouter)
    .use("/api/v1/llm", llmRouter)
    .use("/api/v1/newsletter", (r, s) => {
        console.log(r);
        const { body, files } = r;
        // console.log({ body, files })
        return s.json({
            status: "error",
            message: "under development"
        })
    })
    .use("/api/v1/alerts", alertsRoute)
    .use("/api/v1/auth", authRouter)
    .use("/api/v1/answers", ansRouter)
    .use("/api/v1/category", categoryRouter)
    .use("/api/v1/survey", surveyRouter)
    .use("/api/v1/question", questionRouter)
    .use("/api/v1/option", optionRouter)
    .use("/api/v1/options", optionsRouter)
    .use("/api/v1/validation", validationRoutes)
    // "can this e-mail be used to join?" for the sign-up and change-of-e-mail forms (temporary inbox, mail server)
    .use("/api/v1/validator", emailValidatorRouter)
    .use("/api/v1/content", contentRouter)
    .use("/api/v1/user", userRouter)
    .use("/api/v1/profile", profileRouter)
    .use("/api/v1/forgot-password", forgotPassword)
    .use("/api/v1/change-email", changeEmail)
    .use("/api/v1/feasibility", feasibilityRouter)
    .use("/api/v1/filtered-users", feasibilityRouter)
    .use("/api/v1/cpi", cpiRouter)
    // projects, scheduled e-mail batches and the survey-tool answer import are admin tools (project-dev and
    // integration had no sign-in at all; any member could create projects or schedule e-mails from the brand)
    .use("/api/v1/project-dev", requireAdmin, projectRouter)
    .use("/api/v1/me", isAuthenticated, meRouter)
    .use("/api/v1/response", isAuthenticated, meResponse)
    .use("/api/v1/support", isAuthenticated, supportRouter)
    // public Live help / Contact page messages become support tickets (issue #93); /api/enquiry was the old default path
    .use("/api/v1/enquiry", enquiryRouter)
    .use("/api/enquiry", enquiryRouter)
    // Help desk answered by MADP's automated support (member/helpdesk.js); off until MADP links it over the panel token
    .use("/api/v1/helpdesk", isAuthenticated, helpdeskRouter)
    // Member Messages: chats answered from MADP's Ticket desk, plus portal messages MADP sent (member/messages.js)
    .use("/api/v1/messages", isAuthenticated, messagesRouter)
    .use("/api/v1/project", requireAdmin, projectRouter)
    .use("/api/v1/batch", requireAdmin, batchRouter)
    .use("/api/v1/integration", requireAdmin, integrationRoutes)
    .use("/api/v1/changes", changesRouter)
    // MADP Panel API Contract discovery: which contract version and capabilities this backend serves
    .use("/api/v1/contract", contractRouter)
    // MADP super admin console: members, question bank and profiles of this brand (admin/routes.js). Admin or app token.
    .use("/api/v1/admin", adminRouter)
    .use("/api/v1/socials", socialsRouter)
    .use("/api/v1/follow-social", isAuthenticated, followSocialRouter)
// router
//     .use("/api/v1/respondent",respondentRouter)
export default router;



function responseTimeout(timeout = 30_000) {
    return (req, res, next) => {
        console.log("Setting up timer for 30 sec")
        let finished = false;

        const clock = setInterval(() => {
            console.log((new Date).toISOString());
        }, 1000)
        const timer = setTimeout(() => {
            if (finished) return;
            console.log("stopping clock")
            clearInterval(clock);
            finished = true;

            const error = new Error(
                `Request timeout after ${timeout / 1000} seconds`
            );
            console.log("Timeout")
            error.status = 504;
            error.code = 'REQUEST_TIMEOUT';

            next(error);
        }, timeout);

        const cleanup = () => {
            if (finished) return;
            console.log("cleaing clock")
            clearInterval(clock)
            finished = true;
            clearTimeout(timer);
        };

        res.once('finish', cleanup);
        res.once('close', cleanup);

        next();
    };
}