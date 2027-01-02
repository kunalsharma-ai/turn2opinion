// Panel admin API for the MADP super admin console (/api/v1/admin), ported from the MFR backend's app/admin so MADP's
// Members, Question bank, Profiles, Segments, Surveys, Points, Quality, Ticket desk and Teen Panel screens work on this
// panel too (MADP issue #134), plus Data requests, Help centre, Site & legal pages, Portal messages, Expert
// verification, Feature switches and Auto reminders. Token sign-in only (auth.js). MADP checks the
// admin's permissions and writes the audit trail; this backend only does the data work for one brand at a time.
// Routes of the MADP Panel API Contract that this panel does not serve answer 404, and its contract discovery
// (GET /api/v1/contract) lists only the capabilities below, so MADP hides the rest.
import express from "express";
import { requireMadp } from "./auth.js";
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
import * as guardianEmail from "./guardianEmail.js";
import * as dataRequests from "./datarequests.js";
import * as help from "./help.js";
import * as content from "./content.js";
import * as messages from "./messages.js";
import * as experts from "./experts.js";
import * as switches from "./switches.js";
import * as reminders from "./reminders.js";
import * as support from "./support.js";
import * as supportLink from "./supportLink.js";
import * as trash from "./trash.js";
import * as socialFollows from "./socialfollows.js";
import * as ratings from "./ratings.js";
import * as sentMail from "../member/sentMail.js";
import * as partnerSurveys from "./partnerSurveys.js";
import * as profilePrompt from "../member/profilePrompt.js";
import * as eventThemes from "../member/eventThemes.js";
import * as students from "../student/service.js";
import * as socialRewards from "../member/socialRewards.js";
import * as connect from "../member/connect.js";
import * as merge from "./merge.js";

// Capabilities of the MADP Panel API Contract served here (added to this backend's contract discovery).
export const ADMIN_CAPABILITIES = ["admin.members", "admin.question_bank", "admin.profiles", "admin.segments", "admin.audiences", "admin.surveys", "admin.points", "admin.quality", "admin.tickets", "admin.teens", "admin.data_requests", "admin.help", "admin.content", "admin.messages", "admin.experts", "admin.switches", "admin.reminders", "admin.token", "admin.support.status", "admin.support.actions", "admin.quality_settings", "admin.support.link", "admin.members.contact", "admin.members.delete", "admin.members.duplicates", "admin.trash", "admin.profiles.create", "admin.question_bank.option", "admin.social_follows", "admin.ratings", "admin.teens.guardian_address", "admin.partner_surveys", "admin.profile_prompt", "admin.messages.styles", "admin.social_rewards", "admin.event_themes", "admin.connect", "admin.teens.parents", "admin.partner_surveys.teens", "admin.members.device", "admin.students"];

const router = express.Router();
// Bank imports can be several MB (the app-wide JSON parser skips /api/v1/admin).
router.use(express.json({ limit: "25mb" }));
router.use(requireMadp);

// Members (admin.members)
router.get("/members", handle((req) => members.search(req.adminOrigin, req.query)));
// Duplicate accounts (admin.members.duplicates): find, merge (dry run unless ?dryRun=0), list and undo merges (merge.js).
// Before /members/:id, so "duplicates" and "merges" are never read as a member id.
router.get("/members/duplicates", handle((req) => merge.duplicates(req.adminOrigin, req.query)));
router.post("/members/merge", handle((req) => merge.merge(req.adminOrigin, req.body || {}, { dryRun: req.query.dryRun !== "0", actor: req.adminActor })));
router.get("/members/merges", handle((req) => merge.listMerges(req.adminOrigin, req.query)));
router.post("/members/merges/:id/undo", handle((req) => merge.undo(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.get("/members/:id", handle((req) => members.detail(req.adminOrigin, req.params.id, req.query)));
// The e-mails the panel itself sent to this member or, with ?who=parent, to the teen's parent (member/sentMail.js)
router.get("/members/:id/mails", handle((req) => sentMail.list(req.adminOrigin, req.params.id, req.query)));
router.get("/members/:id/mails/:mailId", handle((req) => sentMail.open(req.adminOrigin, req.params.id, req.params.mailId, req.query)));
router.get("/members/:id/ledger", handle((req) => members.ledger(req.adminOrigin, req.params.id)));
router.put("/members/:id", handle((req) => members.update(req.adminOrigin, req.params.id, req.body || {})));
// E-mail, phone, date of birth and address on the member's request (admin.members.contact, contract 1.9.0)
router.put("/members/:id/contact", handle((req) => members.updateContact(req.adminOrigin, req.params.id, req.body || {})));
router.post("/members/:id/status", handle((req) => members.setStatus(req.adminOrigin, req.params.id, req.body?.action, req.body?.reason)));
router.post("/members/:id/segment", handle((req) => members.changeSegment(req.adminOrigin, req.params.id, req.body?.category, req.body?.reason, req.adminActor)));
// Delete (soft), restore within 30 days, and permanent delete by a second admin (admin.members.delete)
router.post("/members/:id/delete", handle((req) => members.remove(req.adminOrigin, req.params.id, req.body?.reason, req.adminActor)));
router.post("/members/:id/undelete", handle((req) => members.undelete(req.adminOrigin, req.params.id, req.body?.reason)));
router.post("/members/:id/purge", handle((req) => members.purge(req.adminOrigin, req.params.id, req.body?.reason, req.adminActor)));
// Archive of console content: audiences, surveys, portal messages, help articles (admin.trash)
router.get("/trash", handle((req) => trash.list(req.adminOrigin, req.query)));
router.post("/trash/:kind/:id/delete", handle((req) => trash.remove(req.adminOrigin, req.params.kind, req.params.id, req.body?.reason, req.adminActor)));
router.post("/trash/:kind/:id/restore", handle((req) => trash.restore(req.adminOrigin, req.params.kind, req.params.id, req.body?.reason)));
router.post("/trash/:kind/:id/purge", handle((req) => trash.purge(req.adminOrigin, req.params.kind, req.params.id, req.body?.reason, req.adminActor)));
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
// One answer at a time, for lists too long to send whole (admin.question_bank.option, contract 1.10.0)
router.post("/questions/:name/options", handle((req) => qb.addOption(req.adminOrigin, req.params.name, req.body || {})));
router.put("/questions/:name/options/:id", handle((req) => qb.updateOption(req.adminOrigin, req.params.name, req.params.id, req.body || {})));
router.post("/questions/:name/options/:id/retire", handle((req) => qb.retireOption(req.adminOrigin, req.params.name, req.params.id)));
router.get("/qb/versions", handle((req) => versions.listVersions(req.adminOrigin)));
router.post("/qb/versions", handle((req) => versions.createDraft(req.adminOrigin, req.body || {}, req.adminActor)));
router.get("/qb/versions/:number", handle((req) => versions.versionBank(req.adminOrigin, req.params.number)));
router.post("/qb/versions/:number/:action(review|publish|discard)", handle((req) => versions.move(req.adminOrigin, req.params.number, req.params.action, req.adminActor)));
router.put("/questions/:name/translations", handle((req) => versions.setTranslation(req.adminOrigin, req.params.name, req.body || {})));
router.get("/qb/translations/missing", handle((req) => versions.missingTranslations(req.adminOrigin, req.query.lang, req.query)));

// Profiles (admin.profiles)
router.get("/profiles", handle((req) => qb.listProfiles(req.adminOrigin, req.query)));
router.get("/profiles/completion", handle((req) => qb.completionReport(req.adminOrigin, req.query)));
// A new profile, switched off and empty until the builder fills it (admin.profiles.create, contract 1.10.0)
router.post("/profiles", handle((req) => qb.createProfile(req.adminOrigin, req.body || {})));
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

// Points (admin.points): adjustments with four eyes, and holds (same routes as the MFR backend).
router.post("/members/:id/points", handle((req) => points.adjust(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.get("/points/approvals", handle((req) => points.approvals(req.adminOrigin, req.query)));
router.post("/points/approvals/:id", handle((req) => points.decide(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.get("/points/holds", handle((req) => points.listHolds(req.adminOrigin, req.query)));
router.post("/points/holds", handle((req) => points.createHold(req.adminOrigin, req.body || {})));
router.post("/points/holds/:id/release", handle((req) => points.releaseHold(req.adminOrigin, req.params.id)));

// Quality and referral review (admin.quality)
router.get("/quality/tiers", handle((req) => quality.tierList(req.adminOrigin)));
// Quality score settings set from MADP's Quality thresholds screen (admin.quality_settings, contract 1.7.0)
router.get("/quality/settings", handle((req) => quality.settings(req.adminOrigin)));
router.put("/quality/settings", handle((req) => quality.updateSettings(req.adminOrigin, req.body || {}, req.adminActor)));
// The "please finish your profile" pop-up of the member area (admin.profile_prompt, contract 1.16.0): switches per
// segment, the words, the days between two, and how many members saw, opened and finished
router.get("/profile-prompt", handle((req) => profilePrompt.adminGet(req.adminOrigin)));
router.put("/profile-prompt", handle((req) => profilePrompt.adminPut(req.adminOrigin, req.body || {}, req.adminActor)));
// Social Media Rewards (admin.social_rewards, contract 1.18.0): what members can do and earn, their submissions with
// link and screenshot, the decision, and the points once the waiting days are over
router.get("/social-rewards/settings", handle((req) => socialRewards.adminSettings(req.adminOrigin)));
router.put("/social-rewards/settings", handle((req) => socialRewards.adminSave(req.adminOrigin, req.body || {}, req.adminActor)));
router.get("/social-rewards", handle((req) => socialRewards.adminList(req.adminOrigin, req.query)));
router.get("/social-rewards/:id", handle((req) => socialRewards.adminOne(req.adminOrigin, req.params.id)));
router.post("/social-rewards/:id/status", handle((req) => socialRewards.adminAct(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
// Student questions (app/student): the switch, the wording, and the answers members typed under "Other", contract 1.28.0
router.get("/students", handle((req) => students.adminGet(req.adminOrigin)));
router.put("/students", handle((req) => students.adminPut(req.adminOrigin, req.body || {}, req.adminActor)));
router.get("/students/typed", handle((req) => students.adminTyped(req.adminOrigin)));
router.post("/students/typed", handle((req) => students.adminDecide(req.adminOrigin, req.body || {}, req.adminActor)));
router.get("/students/list", handle((req) => students.adminList(req.adminOrigin, req.query)));
// Special-event themes of the member dashboards (member/eventThemes.js), contract 1.19.0
router.get("/event-themes", handle((req) => eventThemes.adminGet(req.adminOrigin)));
router.put("/event-themes", handle((req) => eventThemes.adminPut(req.adminOrigin, req.body || {})));
// Connect (admin.connect, contract 1.20.0): switched on by MADP, and the dates of the members' and parents' answers
// (member/connect.js)
router.get("/connect/settings", handle((req) => connect.adminSettings(req.adminOrigin)));
router.put("/connect/settings", handle((req) => connect.adminSave(req.adminOrigin, req.body || {}, req.adminActor)));
router.post("/connect/guardian-mails", handle((req) => connect.adminAskParents(req.adminOrigin, req.body || {})));
router.get("/connect/members", handle((req) => connect.adminMembers(req.adminOrigin, req.query)));
router.get("/quality/review", handle((req) => quality.review(req.adminOrigin, req.query)));
router.get("/members/:id/quality", handle((req) => quality.history(req.adminOrigin, req.params.id)));
router.post("/members/:id/quality", handle((req) => quality.changeScore(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.get("/referrals/fraud", handle((req) => quality.referralFraud(req.adminOrigin, req.query)));

// Ticket desk (admin.tickets). A reply shows in the member's Messages and Help pages; nothing is e-mailed.
router.get("/tickets", handle((req) => tickets.list(req.adminOrigin, req.query)));
router.get("/tickets/:id", handle((req) => tickets.get(req.adminOrigin, req.params.id, req.query)));
router.post("/tickets/:id/reply", handle((req) => tickets.reply(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.post("/tickets/:id/status", handle((req) => tickets.setStatus(req.adminOrigin, req.params.id, req.body?.status, req.adminActor)));
router.put("/tickets/:id", handle((req) => tickets.update(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));

// Teen Panel (admin.teens), read-only here: registrations are run by this panel's own guardian flow
router.get("/teens/registrations", handle((req) => teens.pipeline(req.adminOrigin, req.query)));
router.post("/teens/registrations/:id/:action(approve|cancel|remind|renew)", handle(notHere("Changing a teen registration from MADP")));
// the guardian's e-mail typed wrong by the teen: a new address and a fresh invitation (admin.teens.guardian_address, 1.14.0)
router.put("/teens/registrations/:id/guardian-email", handle((req) => guardianEmail.changeGuardianEmail(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
// the parents of teens with an active permission (admin.teens.parents, contract 1.24.0); before /teens/:id
router.get("/teens/parents", handle((req) => teens.parents(req.adminOrigin, req.query)));
router.get("/teens", handle((req) => teens.list(req.adminOrigin, req.query)));
router.get("/teens/:id", handle((req) => teens.get(req.adminOrigin, req.params.id)));
router.post("/teens/:id/revoke-links", handle(notHere("Revoking guardian links")));
router.post("/teens/:id/graduate", handle(notHere("Moving a teen to adult terms")));
router.post("/teens/:id/close", handle(notHere("Closing a teen account")));

// Data requests (admin.data_requests): members' delete / deactivate requests. Nothing is deleted here.
router.get("/data-requests", handle((req) => dataRequests.list(req.adminOrigin, req.query)));
router.get("/data-requests/:id", handle((req) => dataRequests.get(req.adminOrigin, req.params.id)));
router.post("/data-requests/:id/decision", handle((req) => dataRequests.decide(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));

// Help centre (admin.help). Kept for MADP only: this panel's member Help centre does not read these entries yet.
router.get("/help", handle((req) => help.list(req.adminOrigin, req.query)));
router.post("/help", handle((req) => help.create(req.adminOrigin, req.body || {}, req.adminActor)));
router.get("/help/:id", handle((req) => help.get(req.adminOrigin, req.params.id)));
router.put("/help/:id", handle((req) => help.update(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.post("/help/:id/status", handle((req) => help.setStatus(req.adminOrigin, req.params.id, req.body?.status, req.adminActor)));

// Site and legal pages (admin.content). Published pages show on the site (GET /api/v1/content/:key). Legal pages
// need a second admin to publish.
router.get("/content", handle((req) => content.listPages(req.adminOrigin, req.query)));
router.post("/content", handle((req) => content.createPage(req.adminOrigin, req.body || {}, req.adminActor)));
router.get("/content/:id", handle((req) => content.getPage(req.adminOrigin, req.params.id)));
router.put("/content/:id", handle((req) => content.updateDraft(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.post("/content/:id/:action(review|publish|discard)", handle((req) => content.move(req.adminOrigin, req.params.id, req.params.action, req.adminActor)));
router.get("/content/:id/revisions", handle((req) => content.revisions(req.adminOrigin, req.params.id)));
router.get("/content/:id/revisions/:version", handle((req) => content.revision(req.adminOrigin, req.params.id, req.params.version)));
router.post("/content/:id/revisions/:version/restore", handle((req) => content.restore(req.adminOrigin, req.params.id, req.params.version, req.adminActor)));

// Portal messages (admin.messages): drafts, counts and sending. A sent message shows in the member's Messages page.
router.get("/messages", handle((req) => messages.list(req.adminOrigin, req.query)));
router.post("/messages", handle((req) => messages.create(req.adminOrigin, req.body || {}, req.adminActor)));
router.get("/messages/:id", handle((req) => messages.get(req.adminOrigin, req.params.id)));
router.put("/messages/:id", handle((req) => messages.update(req.adminOrigin, req.params.id, req.body || {})));
router.post("/messages/:id/preview", handle((req) => messages.preview(req.adminOrigin, req.params.id, req.body || {})));
router.post("/messages/:id/send", handle((req) => messages.send(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));
router.post("/messages/:id/withdraw", handle((req) => messages.withdraw(req.adminOrigin, req.params.id, req.adminActor)));

// Expert verification (admin.experts). Empty until this panel's members can file a request.
router.get("/experts", handle((req) => experts.list(req.adminOrigin, req.query)));
router.get("/experts/:id", handle((req) => experts.get(req.adminOrigin, req.params.id)));
router.post("/experts/:id/decision", handle((req) => experts.decide(req.adminOrigin, req.params.id, req.body || {}, req.adminActor)));

// Feature switches (admin.switches). Saved with a reason; this panel's features do not read them yet.
router.get("/switches", handle((req) => switches.boardFor(req.adminOrigin, req.query)));
router.put("/switches/:key", handle((req) => switches.set(req.adminOrigin, req.params.key, req.body || {}, req.adminActor)));

// Auto reminders (admin.reminders). Settings are saved; this panel has no reminder job, so nothing is sent.
router.get("/reminders", handle((req) => reminders.get(req.adminOrigin)));
router.put("/reminders", handle((req) => reminders.save(req.adminOrigin, req.body || {}, req.adminActor)));
router.post("/reminders/preview", handle(reminders.preview));
router.get("/channels", handle(() => reminders.channels()));
router.put("/channels/:channel", handle(reminders.channelNotHere));
router.post("/channels/:channel/check", handle(reminders.channelNotHere));
router.post("/channels/:channel/remove", handle(reminders.channelNotHere));

// Automated support tickets (admin.support.status, admin.support.actions, contract 1.6.0): the member snapshot MADP's
// rules read, and one approved fix at a time with an idempotency key.
router.get("/support/members/:id/snapshot", handle((req) => support.snapshot(req.adminOrigin, req.params.id, req.query)));
router.post("/support/actions", handle((req) => support.action(req.adminOrigin, req.body || {}, req.adminActor)));
// Where the member help desk sends tickets (admin.support.link, contract 1.8.0): set by MADP over this same token, so
// the server needs no MADP_SUPPORT_* environment values.
router.get("/support/link", handle((req) => supportLink.get(req.adminOrigin)));
router.put("/support/link", handle((req) => supportLink.put(req.adminOrigin, req.body || {}, req.adminActor)));

// The token MADP calls with: its lifetime, and renewing it (admin.token)
router.get("/token", handle((req) => token.info(req)));
router.post("/token/renew", handle((req) => token.renew(req)));

// Member ratings (admin.ratings, contract 1.12.0): ratings from the About section of the site; approve shows one on
// the site, reject hides it.
router.get("/ratings", handle((req) => ratings.list(req.adminOrigin, req.query)));
router.get("/ratings/:id", handle((req) => ratings.get(req.adminOrigin, req.params.id)));
router.post("/ratings/:id/decision", handle((req) => ratings.decide(req.adminOrigin, req.params.id, req.body || {}, `madp:${req.adminActor}`)));

// Partner survey cards (admin.partner_surveys, contract 1.15.0): one member, one personal link; MADP says how it ended
router.post("/partner-surveys", handle((req) => partnerSurveys.upsert(req.adminOrigin, req.body || {})));

// Social follow verification (admin.social_follows, contract 1.11.0): members' "I follow T2O" requests with a
// screenshot; approving credits the page's points once.
router.get("/social-follows", handle((req) => socialFollows.list(req.adminOrigin, req.query)));
router.get("/social-follows/:id", handle((req) => socialFollows.get(req.adminOrigin, req.params.id)));
router.post("/social-follows/:id/decision", handle((req) => socialFollows.decide(req.adminOrigin, req.params.id, req.body || {}, `madp:${req.adminActor}`)));

router.use((req, res) => res.status(404).json({ status: "error", code: "not_found", message: "Not a route of this panel's admin API" }));

export default router;
