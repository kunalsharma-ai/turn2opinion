// Panel admin API for the MADP super admin console (/api/v1/admin), ported from the MFR backend's app/admin so MADP's
// Members, Question bank, Profiles, Segments, Surveys, Points, Quality, Ticket desk and Teen Panel screens work on this
// panel too (MADP issue #134). Token sign-in only (auth.js). MADP checks the
// admin's permissions and writes the audit trail; this backend only does the data work for one brand at a time.
// Routes of the MADP Panel API Contract that this panel does not serve answer 404, and its contract discovery
// (GET /api/v1/contract) lists only the capabilities below, so MADP hides the rest.
import express from "express";
import { requireMadp } from "./auth.js";
import * as experts from "./experts.js";
import * as help from "./help.js";
import * as content from "./content.js";
import * as rewards from "./rewards.js";
import * as engagement from "./engagement.js";
import * as dataRequests from "./datarequests.js";
import { handle, notHere } from "./http.js";
import * as members from "./members.js";
import * as qb from "./qb.js";
import * as versions from "./versions.js";
import * as token from "./token.js";
import * as audiences from "./audiences.js";
import * as surveys from "./surveys.js";
import * as points from "./points.js";
import * as quality from "./quality.js";
import * as tickets from "./tickets.js";
import * as teens from "./teens.js";

// Capabilities of the MADP Panel API Contract served here (added to this backend's contract discovery).
export const ADMIN_CAPABILITIES = ["admin.members", "admin.question_bank", "admin.profiles", "admin.segments", "admin.audiences", "admin.surveys", "admin.points", "admin.quality", "admin.tickets", "admin.teens", "admin.token"];

const router = express.Router();
// Bank imports can be several MB (the app-wide JSON parser skips /api/v1/admin).
router.use(express.json({ limit: "25mb" }));
router.use(requireMadp);

// Members (admin.members)
router.get("/members", handle((req) => members.search(req.adminOrigin, req.query)));
router.get("/members/:id", handle((req) => members.detail(req.adminOrigin, req.params.id)));
router.get("/members/:id/ledger", handle((req) => members.ledger(req.adminOrigin, req.params.id)));
router.put("/members/:id", handle((req) => members.update(req.adminOrigin, req.params.id, req.body || {})));
router.post("/members/:id/status", handle(notHere("Suspending or closing a member")));
router.post("/members/:id/segment", handle(notHere("Moving a member to another segment")));
router.post("/members/:id/unmask", handle((req) => members.unmask(req.adminOrigin, req.params.id, req.body?.fields || [])));

// Question bank (admin.question_bank)
router.get("/qb/export", handle((req) => qb.exportBank(req.adminOrigin)));
router.post("/qb/import", handle((req) => qb.importBank(req.adminOrigin, req.body || {}, { dryRun: req.query.dryRun !== "0" })));
router.get("/qb/rules/check", handle((req) => qb.checkRules(req.adminOrigin)));
router.get("/questions", handle((req) => qb.listQuestions(req.adminOrigin, req.query)));
router.post("/questions", handle((req) => qb.createQuestion(req.adminOrigin, req.body || {})));
router.get("/questions/:name", handle((req) => qb.getQuestion(req.adminOrigin, req.params.name)));
router.put("/questions/:name", handle((req) => qb.updateQuestion(req.adminOrigin, req.params.name, req.body || {})));
router.put("/questions/:name/options", handle((req) => qb.setOptions(req.adminOrigin, req.params.name, req.body?.options)));
router.get("/qb/versions", handle((req) => versions.listVersions(req.adminOrigin)));
router.post("/qb/versions", handle((req) => versions.createDraft(req.adminOrigin, req.body || {}, req.adminActor)));
router.get("/qb/versions/:number", handle((req) => versions.versionBank(req.adminOrigin, req.params.number)));
router.post("/qb/versions/:number/:action(review|publish|discard)", handle((req) => versions.move(req.adminOrigin, req.params.number, req.params.action, req.adminActor)));
router.put("/questions/:name/translations", handle((req) => versions.setTranslation(req.adminOrigin, req.params.name, req.body || {})));
router.get("/qb/translations/missing", handle((req) => versions.missingTranslations(req.adminOrigin, req.query.lang, req.query)));

// Profiles (admin.profiles)
router.get("/profiles", handle((req) => qb.listProfiles(req.adminOrigin, req.query)));
router.get("/profiles/completion", handle((req) => qb.completionReport(req.adminOrigin, req.query)));
router.put("/profiles/:id", handle((req) => qb.updateProfile(req.adminOrigin, req.params.id, req.body || {})));

// Segments and audiences (admin.segments, admin.audiences)
router.get("/segments", handle((req) => audiences.listSegments(req.adminOrigin)));
router.put("/segments/:name", handle((req) => audiences.updateSegment(req.adminOrigin, req.params.name, req.body || {})));
router.post("/audiences/count", handle((req) => audiences.count(req.adminOrigin, req.body?.filter || {})));
router.get("/audiences", handle((req) => audiences.listAudiences(req.adminOrigin)));
router.post("/audiences", handle((req) => audiences.saveAudience(req.adminOrigin, null, req.body || {}, req.adminActor)));
router.put("/audiences/:id", handle((req) => audiences.saveAudience(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.post("/audiences/:id/count", handle((req) => audiences.audienceCount(req.adminOrigin, req.params.id)));

// Surveys and invitations (admin.surveys). Invitations never send an e-mail.
router.get("/surveys", handle((req) => surveys.listSurveys(req.adminOrigin, req.query)));
router.post("/surveys", handle((req) => surveys.createSurvey(req.adminOrigin, req.body || {})));
router.get("/surveys/:id", handle((req) => surveys.getSurvey(req.adminOrigin, req.params.id)));
router.put("/surveys/:id", handle((req) => surveys.updateSurvey(req.adminOrigin, req.params.id, req.body || {})));
router.post("/surveys/:id/status", handle((req) => surveys.setStatus(req.adminOrigin, req.params.id, req.body?.status)));
router.post("/surveys/:id/feasibility", handle((req) => surveys.feasibility(req.adminOrigin, req.params.id, req.body || {})));
router.post("/surveys/:id/invite", handle((req) => surveys.invite(req.adminOrigin, req.params.id, req.body || {}, { dryRun: req.query.dryRun !== "0" })));
router.get("/surveys/:id/responses", handle((req) => surveys.responses(req.adminOrigin, req.params.id, req.query)));
router.post("/surveys/:id/reconcile", handle((req) => surveys.reconcile(req.adminOrigin, req.params.id, req.body || {})));

// Points (admin.points): adjustments with four eyes. This panel has no points holds.
router.post("/members/:id/points", handle((req) => points.adjust(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.get("/points/approvals", handle((req) => points.approvals(req.adminOrigin, req.query)));
router.post("/points/approvals/:id", handle((req) => points.decide(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.get("/points/holds", handle(() => points.listHolds()));
router.post("/points/holds", handle(notHere("Holding points")));
router.post("/points/holds/:id/release", handle(notHere("Holding points")));

// Quality and referral review (admin.quality)
router.get("/quality/tiers", handle(() => quality.tierList()));
router.get("/quality/review", handle((req) => quality.review(req.adminOrigin, req.query)));
router.get("/members/:id/quality", handle((req) => quality.history(req.adminOrigin, req.params.id)));
router.post("/members/:id/quality", handle((req) => quality.changeScore(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.get("/referrals/fraud", handle((req) => quality.referralFraud(req.adminOrigin, req.query)));

// Ticket desk (admin.tickets). A reply shows in the member's Support page; nothing is e-mailed.
router.get("/tickets", handle((req) => tickets.list(req.adminOrigin, req.query)));
router.get("/tickets/:id", handle((req) => tickets.get(req.adminOrigin, req.params.id, req.query)));
router.post("/tickets/:id/reply", handle((req) => tickets.reply(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.post("/tickets/:id/status", handle((req) => tickets.setStatus(req.adminOrigin, req.params.id, req.body?.status, req.adminActor)));
router.put("/tickets/:id", handle((req) => tickets.update(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));

// Teen Panel (admin.teens), read-only here: registrations are run by this panel's own guardian flow
router.get("/teens/registrations", handle((req) => teens.pipeline(req.adminOrigin, req.query)));
router.post("/teens/registrations/:id/:action(approve|cancel|remind|renew)", handle(notHere("Changing a teen registration from MADP")));
router.get("/teens", handle((req) => teens.list(req.adminOrigin, req.query)));
router.get("/teens/:id", handle((req) => teens.get(req.adminOrigin, req.params.id)));
router.post("/teens/:id/revoke-links", handle(notHere("Revoking guardian links")));
router.post("/teens/:id/graduate", handle(notHere("Moving a teen to adult terms")));
router.post("/teens/:id/close", handle(notHere("Closing a teen account")));

// The token MADP calls with: its lifetime, and renewing it (admin.token)
router.get("/token", handle((req) => token.info(req)));
router.post("/token/renew", handle((req) => token.renew(req)));

// Expert verification, help centre, site and legal pages, rewards, engagement and data requests (ported from the MFR
// backend for MADP): each over this panel's own records. See the comment at the top of each module.
router.get("/experts", handle((req) => experts.list(req.adminOrigin, req.query)));
router.get("/experts/:id", handle((req) => experts.get(req.adminOrigin, req.params.id)));
router.post("/experts/:id/decision", handle((req) => experts.decide(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.get("/content", handle((req) => content.listPages(req.adminOrigin, req.query)));
router.post("/content", handle((req) => content.createPage(req.adminOrigin, req.body || {}, req.adminActor)));
router.get("/content/:id", handle((req) => content.getPage(req.adminOrigin, req.params.id)));
router.put("/content/:id", handle((req) => content.updateDraft(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.post("/content/:id/:action(review|publish|discard)", handle((req) => content.move(req.adminOrigin, req.params.id, req.params.action, req.adminActor)));
router.get("/content/:id/revisions", handle((req) => content.revisions(req.adminOrigin, req.params.id)));
router.get("/content/:id/revisions/:version", handle((req) => content.revision(req.adminOrigin, req.params.id, req.params.version)));
router.post("/content/:id/revisions/:version/restore", handle((req) => content.restore(req.adminOrigin, req.params.id, req.params.version, req.adminActor)));
router.get("/help", handle((req) => help.list(req.adminOrigin, req.query)));
router.post("/help", handle((req) => help.create(req.adminOrigin, req.body || {}, req.adminActor)));
router.get("/help/:id", handle((req) => help.get(req.adminOrigin, req.params.id)));
router.put("/help/:id", handle((req) => help.update(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.post("/help/:id/status", handle((req) => help.setStatus(req.adminOrigin, req.params.id, req.body?.status, req.adminActor)));
router.get("/rewards/catalogue", handle((req) => rewards.listCatalogue(req.adminOrigin)));
router.post("/rewards/catalogue", handle((req) => rewards.createItem(req.adminOrigin, req.body || {})));
router.put("/rewards/catalogue/:key", handle((req) => rewards.updateItem(req.adminOrigin, req.params.key, req.body || {})));
router.get("/redemptions", handle((req) => rewards.listRedemptions(req.adminOrigin, req.query)));
router.get("/redemptions/:id", handle((req) => rewards.getRedemption(req.adminOrigin, req.params.id)));
router.post("/redemptions/:id/decision", handle((req) => rewards.decideRedemption(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.get("/draws", handle((req) => rewards.listDraws(req.adminOrigin)));
router.post("/draws", handle((req) => rewards.createDraw(req.adminOrigin, req.body || {})));
router.post("/draws/:id/run", handle((req) => rewards.runDraw(req.adminOrigin, req.params.id)));
router.post("/draws/:id/cancel", handle((req) => rewards.cancelDraw(req.adminOrigin, req.params.id)));
router.get("/offers", handle((req) => rewards.listOffers(req.adminOrigin)));
router.post("/offers", handle((req) => rewards.createOffer(req.adminOrigin, req.body || {})));
router.post("/offers/:id/end", handle((req) => rewards.endOffer(req.adminOrigin, req.params.id)));
router.get("/engagement/tasks", handle((req) => engagement.listTasks(req.adminOrigin, req.query)));
router.post("/engagement/tasks", handle((req) => engagement.createTask(req.adminOrigin, req.body || {})));
router.put("/engagement/tasks/:id", handle((req) => engagement.updateTask(req.adminOrigin, req.params.id, req.body || {})));
router.get("/engagement/ideas", handle((req) => engagement.ideaQueue(req.adminOrigin, req.query)));
router.post("/engagement/ideas/:id", handle((req) => engagement.moderate(req.adminOrigin, req.params.id, req.body?.status)));
router.get("/engagement/stories", handle((req) => engagement.listStories(req.adminOrigin, req.query)));
router.post("/engagement/stories", handle((req) => engagement.createStory(req.adminOrigin, req.body || {})));
router.put("/engagement/stories/:id", handle((req) => engagement.updateStory(req.adminOrigin, req.params.id, req.body || {})));
router.get("/engagement/streaks", handle((req) => engagement.streakStats(req.adminOrigin, req.query)));
router.get("/data-requests", handle((req) => dataRequests.list(req.adminOrigin, req.query)));
router.get("/data-requests/:id", handle((req) => dataRequests.get(req.adminOrigin, req.params.id)));
router.post("/data-requests/:id/decision", handle((req) => dataRequests.decide(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));

router.use((req, res) => res.status(404).json({ status: "error", code: "not_found", message: "Not a route of this panel's admin API" }));

export default router;
