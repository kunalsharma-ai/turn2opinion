// Automated support tickets (MADP Panel API Contract 1.6.0): the member snapshot MADP's rule engine reads
// (admin.support.status) and the approved fixes it may ask for (admin.support.actions). MADP decides with fixed rules,
// checks its own limits and keeps the audit trail; this panel only reads its own records and carries out one action at
// a time, with an idempotency key so a retry never acts twice. Contact details leave masked. Nothing here sends a
// message unless MADP asks for a reset or verification e-mail, and only for adults (teen accounts go to a person).
//
// What this panel has: survey points (completed Responses), Rewards rows, profile completion rewards and marketing
// consent. It has no redemptions, vouchers, fresh survey links or contact-change links, so those actions answer
// { ok: false } with the reason and MADP hands the ticket to a person.
import mongoose from "mongoose";
import { User, Response, Survey, Rewards as Reward, Category, Profile, Answers, OTP, SupportAutoAction } from "../model/index.js";
import { ledgerEntries, balances, memberType } from "./members.js";
import { maskEmail } from "./mask.js";
import { AdminError } from "./http.js";
import { getMailer as realGetMailer, sendMail as realSendMail } from "../utils/index.js";
import { setOptIn } from "../utils/marketing.js";
import { PROFILE_REWARD, profilesToCredit, rewardUpsert, isDuplicate } from "../utils/profileRewards.js";

export const ACTION_CODES = ["RESEND_VOUCHER", "REOPEN_REDEMPTION", "CREDIT_POINTS", "CREDIT_BONUS", "SEND_RESET_LINK", "SEND_CHANGE_CONTACT_LINK", "RESEND_OTP", "SEND_FRESH_SURVEY_LINK", "UNSUBSCRIBE_EMAILS"];
export const SUPPORT_CREDIT = "support";
const DAY = 86_400_000;
const PROFESSIONAL = ["hcp", "healthcare professional", "doctor", "physician"];
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const live = { isDeleted: { $ne: true } };
const iso = (d) => (d ? new Date(d).toISOString() : null);
const clip = (v, n) => (v == null ? null : String(v).slice(0, n));

// Mail is sent through this backend's mailer services; tests swap them.
const mail = { getMailer: realGetMailer, sendMail: realSendMail };
export function setMailer(m) {
    Object.assign(mail, m || { getMailer: realGetMailer, sendMail: realSendMail });
}

/** This panel's response statuses in the words of MADP's rules (complete, screened_out, over_quota, incomplete...). */
export function surveyStatus(s) {
    const v = String(s || "").toLowerCase();
    if (v === "complete" || v === "completed") return "complete";
    if (v === "terminate" || v === "terminated") return "screened_out";
    if (v === "overquota" || v === "over_quota") return "over_quota";
    if (v === "quality" || v === "quality_fail" || v === "rejected") return "quality_fail";
    if (v === "invited") return "invited";
    return "incomplete"; // dropout, "" and anything unknown: started but not finished
}

const isTeen = (u) => memberType(u) === "teen";

async function loadMember(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Member not found", 404);
    const u = await User.collection.findOne({ _id: oid(id), origin, ...live });
    if (!u) throw new AdminError("not_found", "Member not found", 404);
    return u;
}

/** Profile completion from the member's own answers (conservative: a skipped conditional question counts as open). */
async function profileState(u, origin) {
    const profiles = await Profile.find({ origin, category: String(u.category || "").toLowerCase(), ...live }).select("+isActive").lean();
    const active = profiles.filter((p) => p.isActive !== false);
    const names = (p) => [...new Set((p.pages || []).flatMap((pg) => (Array.isArray(pg) ? pg.slice(1) : [])).filter((n) => n && n !== "alternate-phone-whatsapp"))];
    const all = [...new Set(active.flatMap(names))];
    const answered = new Set(
        all.length ? (await Answers.find({ origin, user: String(u._id), question: { $in: all }, ...live }).select("question").lean()).map((a) => a.question) : [],
    );
    const status = {};
    for (const p of active) {
        const n = names(p);
        status[p.slug] = n.length ? Math.floor((n.filter((q) => answered.has(q)).length / n.length) * 100) : 100;
    }
    const credited = await Reward.collection.find({ user: u._id, origin, category: PROFILE_REWARD }).toArray();
    const owed = profilesToCredit(active, status, credited.map((r) => r.remarks));
    return {
        active,
        owed,
        view: {
            completion_pct: all.length ? Math.floor((all.filter((q) => answered.has(q)).length / all.length) * 100) : 100,
            pending_sections: active.filter((p) => status[p.slug] < 100).map((p) => clip(p.name || p.slug, 80)).slice(0, 40),
            bonus_eligible: owed.length > 0,
            bonus_credited: credited.length > 0,
            bonus_points: owed.reduce((a, p) => a + p.points, 0) || (credited.length ? credited.reduce((a, r) => a + (Number(r.points) || 0), 0) : null),
        },
    };
}

/** Points the member already has for one survey: the completed response, plus any support credit for it. */
async function surveyCredited(u, origin, slug, response) {
    const fromResponse = response && surveyStatus(response.status) === "complete" ? Number(response.points) || 0 : 0;
    const extra = await Reward.collection.find({ user: u._id, origin, category: SUPPORT_CREDIT, remarks: `survey:${slug}` }).toArray();
    return fromResponse + extra.reduce((a, r) => a + (Number(r.points) || 0), 0);
}

async function surveyView(u, origin, ref) {
    const slug = String(ref || "").trim().toLowerCase();
    if (!slug) return null;
    const [response, survey] = await Promise.all([
        Response.collection.findOne({ user: u._id, origin, "survey.slug": slug, ...live }),
        Survey.collection.findOne({ origin, slug, ...live }),
    ]);
    if (!response && !survey) return null;
    const now = Date.now();
    const st = String(survey?.status || "").toLowerCase();
    const open = survey ? ["active", "live"].includes(st) && !(survey.active?.to && new Date(survey.active.to).getTime() < now) : false;
    const status = response ? surveyStatus(response.status) : "not_started";
    return {
        survey_ref: clip(slug, 40),
        status,
        open,
        completed_at: status === "complete" ? iso(response.timeline?.end || response.updatedAt) : null,
        points_expected: survey ? Number(survey.points) || 0 : response ? Number(response.points) || 0 : null,
        points_credited: await surveyCredited(u, origin, slug, response),
        // This panel credits survey points as soon as the survey is completed: no validation wait.
        validation_days: 0,
        consolation_points: 0,
        fresh_link_count: null,
    };
}

async function referralView(u, origin) {
    const referees = await User.collection.find({ origin, referredBy: String(u._id), ...live }).sort({ createdAt: -1 }).limit(1).toArray();
    if (!referees.length) return null;
    const done = await Response.collection.countDocuments({ user: referees[0]._id, origin, status: "complete", ...live });
    // This panel pays no referral bonus.
    return { status: "joined", referee_completed: done > 0, bonus_credited: false, bonus_points: null };
}

/** GET /support/members/:id/snapshot?survey_ref=&redemption_ref= */
export async function snapshot(origin, id, q = {}) {
    const u = await loadMember(origin, id);
    const [list, category, survey, profile, referral, otp, invites] = await Promise.all([
        ledgerEntries(u, origin).catch(() => []),
        Category.collection.findOne({ origin, name: String(u.category || "").toLowerCase(), ...live }),
        surveyView(u, origin, q.survey_ref),
        profileState(u, origin),
        referralView(u, origin),
        OTP.collection.findOne({ user: u._id, origin, channel: "email" }),
        Response.collection.countDocuments({ user: u._id, origin, createdAt: { $gte: new Date(Date.now() - 30 * DAY) }, ...live }),
    ]);
    const since = Date.now() - 90 * DAY;
    const status = u.archivedAt ? "closed" : String(u.memberStatus || "active").toLowerCase();
    const threshold = Number(category?.thresholdPoints ?? 15000);
    return {
        member_id: String(u._id),
        first_name: clip(u.name?.first, 80),
        country: clip(u.address?.[0]?.country ? String(u.address[0].country).toUpperCase() : null, 8),
        language: "en",
        account_status: status,
        fraud_flag: ["blocked", "fraud", "banned"].includes(status) || u.fraudFlag === true,
        email_verified: u.isVerified?.email === "verified",
        email_masked: u.mail ? maskEmail(u.mail) : null,
        is_hcp: PROFESSIONAL.includes(String(u.category || "").toLowerCase()),
        points_balance: balances(list).available,
        redeem_threshold: threshold,
        currency: null,
        last_otp_at: iso(otp?.createdAt),
        invitations_30d: invites,
        profile: profile.view,
        survey,
        // No redemptions on this panel.
        redemption: null,
        ledger_90d: list
            .filter((e) => e.at && new Date(e.at).getTime() >= since)
            .slice(0, 100)
            .map((e) => ({ date: iso(e.at), points: e.points, reason_code: clip(e.type || e.source, 60), reason: clip(e.name || null, 200) })),
        referral,
        hcp: null,
        reward_options: [],
        min_redemption: threshold,
    };
}

// ---- actions ---------------------------------------------------------------------------------------------------

const NOT_HERE = {
    RESEND_VOUCHER: "This panel has no vouchers or redemptions",
    REOPEN_REDEMPTION: "This panel has no vouchers or redemptions",
    SEND_FRESH_SURVEY_LINK: "This panel has no fresh survey links: the member opens the survey from the dashboard",
    SEND_CHANGE_CONTACT_LINK: "The member changes their e-mail in Settings on this panel; there is no link to send",
};

async function creditSurvey(u, origin, b) {
    const slug = String(b.ref || "").trim().toLowerCase();
    if (!slug) return { ok: false, detail: "No survey named" };
    const response = await Response.collection.findOne({ user: u._id, origin, "survey.slug": slug, ...live });
    // Only a survey the panel has a completion record for is ever credited.
    if (!response || surveyStatus(response.status) !== "complete") return { ok: false, detail: "The panel has no completion record for this survey" };
    const survey = await Survey.collection.findOne({ origin, slug, ...live });
    const expected = survey ? Number(survey.points) || 0 : 0;
    const owed = expected - (await surveyCredited(u, origin, slug, response));
    const points = Math.min(Number(b.value) || 0, owed);
    if (points <= 0) return { ok: false, detail: "Nothing is owed for this survey" };
    await Reward.collection.insertOne({
        user: u._id, origin, category: SUPPORT_CREDIT, remarks: `survey:${slug}`, title: `Survey points: ${clip(survey?.name || response.survey?.name || slug, 120)}`,
        points, status: "credited", ticketNo: clip(b.ticket_no, 24), isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date(),
    });
    return { ok: true, detail: `Credited ${points} points for survey ${slug}`, value: points };
}

async function creditProfileBonus(u, origin, b) {
    const { owed } = await profileState(u, origin);
    let budget = Number(b.value) || 0;
    let total = 0;
    for (const p of owed) {
        if (p.points > budget) continue;
        const { filter, update, options } = rewardUpsert({ user: u._id, origin, ...p });
        try {
            const r = await Reward.collection.updateOne(filter, { $setOnInsert: { ...update.$setOnInsert, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() } }, options);
            if (r.upsertedCount) { total += p.points; budget -= p.points; }
        } catch (e) {
            if (!isDuplicate(e)) throw e;
        }
    }
    return total > 0 ? { ok: true, detail: `Credited ${total} profile bonus points`, value: total } : { ok: false, detail: "No profile bonus is owed" };
}

async function sendMemberMail(u, origin, kind) {
    if (isTeen(u)) return { ok: false, detail: "Teen account: a person handles this" };
    if (!u.mail) return { ok: false, detail: "The member has no e-mail address" };
    const cooldown = { ok: false, detail: "An e-mail was sent less than a minute ago" };
    if (kind === "verify" && u.isVerified?.email === "verified") return { ok: false, detail: "The e-mail address is already verified" };
    const otp = await new OTP().generateOTP(u._id, "email", origin, DAY);
    if (otp?.cooldown) return cooldown;
    const project = process.env.PROJECT_NAME || "Turn2Opinion";
    const [category, type, subject] = kind === "reset" ? ["register", "forgot-password", `${project}: Forgot Password`] : ["register", "respondent", `${project}: Registration`];
    const m = await mail.getMailer(category, type, { user: u, otp });
    await mail.sendMail({ origin, "content-type": "application/json" }, u.mail, subject, m?.data);
    return { ok: true, detail: kind === "reset" ? "Password reset link sent" : "Verification e-mail sent" };
}

async function unsubscribe(u, origin) {
    await setOptIn(u._id, origin, false, "admin", "madp-support");
    await User.collection.updateOne({ _id: u._id, origin }, { $pull: { terms: "marketing" } });
    return { ok: true, detail: "Marketing e-mails switched off" };
}

async function run(u, origin, b) {
    if (NOT_HERE[b.action_code]) return { ok: false, detail: NOT_HERE[b.action_code] };
    const status = u.archivedAt ? "closed" : String(u.memberStatus || "active").toLowerCase();
    if (b.action_code !== "UNSUBSCRIBE_EMAILS" && status !== "active") return { ok: false, detail: `The account is ${status}` };
    switch (b.action_code) {
        case "CREDIT_POINTS": return creditSurvey(u, origin, b);
        case "CREDIT_BONUS": return creditProfileBonus(u, origin, b);
        case "SEND_RESET_LINK": return sendMemberMail(u, origin, "reset");
        case "RESEND_OTP": return sendMemberMail(u, origin, "verify");
        case "UNSUBSCRIBE_EMAILS": return unsubscribe(u, origin);
        default: return { ok: false, detail: "Unknown action" };
    }
}

/** Checks the body of POST /support/actions; anything outside the approved list is refused. */
export function parseAction(b = {}) {
    if (!ACTION_CODES.includes(b.action_code)) throw new AdminError("invalid_value", `action_code is one of ${ACTION_CODES.join(", ")}`, 422);
    const key = String(b.idempotency_key || "");
    if (!key || key.length > 200) throw new AdminError("invalid_value", "idempotency_key is required", 422);
    if (!isId(b.member_id)) throw new AdminError("not_found", "Member not found", 404);
    const value = b.value == null ? null : Number(b.value);
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 100000)) throw new AdminError("invalid_value", "value is a whole number of points", 422);
    if (["CREDIT_POINTS", "CREDIT_BONUS"].includes(b.action_code) && !value) throw new AdminError("invalid_value", "value is required for a credit", 422);
    return { action_code: b.action_code, member_id: String(b.member_id), ref: clip(b.ref || "", 40), value, reason: clip(b.reason || "", 200), ticket_no: clip(b.ticket_no || "", 24), idempotency_key: key };
}

/** POST /support/actions: one approved action, once per idempotency key (a repeat returns the first result). */
export async function action(origin, body, actor) {
    const b = parseAction(body);
    const u = await loadMember(origin, b.member_id);
    await SupportAutoAction.init(); // the unique key index must exist before the first claim
    const claim = { origin, key: b.idempotency_key, actionCode: b.action_code, user: u._id, ref: b.ref, value: b.value, ticketNo: b.ticket_no, reason: b.reason, actor: String(actor || ""), state: "running" };
    try {
        await SupportAutoAction.collection.insertOne({ ...claim, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });
    } catch (e) {
        if (!isDuplicate(e)) throw e;
        const first = await SupportAutoAction.collection.findOne({ origin, key: b.idempotency_key });
        if (first?.state === "done") return { ...first.result, repeated: true };
        return { ok: false, detail: "This action is still running", repeated: true };
    }
    let result;
    try {
        result = await run(u, origin, b);
    } catch (e) {
        result = { ok: false, detail: clip(`The panel could not do this: ${e?.message || "error"}`, 500) };
    }
    const out = { ok: result.ok === true, detail: clip(result.detail, 500) || undefined, ...(result.value ? { value: result.value } : {}) };
    await SupportAutoAction.collection.updateOne({ origin, key: b.idempotency_key }, { $set: { state: "done", result: out, updatedAt: new Date() } });
    return out;
}
