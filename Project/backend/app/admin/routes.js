// Panel admin API for the MADP super admin console (/api/v1/admin), ported from the MFR backend's app/admin so MADP's
// Members, Question bank and Profiles screens work on this panel too. Token sign-in only (auth.js). MADP checks the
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

// Capabilities of the MADP Panel API Contract served here (added to this backend's contract discovery).
export const ADMIN_CAPABILITIES = ["admin.members", "admin.question_bank", "admin.profiles", "admin.token"];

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

// The token MADP calls with: its lifetime, and renewing it (admin.token)
router.get("/token", handle((req) => token.info(req)));
router.post("/token/renew", handle((req) => token.renew(req)));

router.use((req, res) => res.status(404).json({ status: "error", code: "not_found", message: "Not a route of this panel's admin API" }));

export default router;
