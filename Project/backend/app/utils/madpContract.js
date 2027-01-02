// MADP Panel API Contract discovery (contract 1.0.0, docs/PANEL_API_CONTRACT.md in kunalsharma-ai/MADP).
// GET /api/v1/contract tells MADP which contract version this backend speaks and which capabilities it serves, so
// MADP only calls those. It holds no personal data. Admin token only, like the changes feeds.
export const CONTRACT = "madp-panel-api";
export const CONTRACT_VERSION = "1.28.0";

// What this backend serves for every tenant (routes/api/Question.js, Option.js, Profile.js, User.js, Changes.js).
export const CAPABILITIES = [
    "contract.discovery",
    "questions.read",
    "options.read",
    "questionnaires.read",
    "members.read",
    "answers.read",
    "changes.members",
    "changes.answers",
    "changes.deletions",
    "changes.rewards",
    "changes.responses",
    // MADP super admin console (app/admin/routes.js): members, question bank and profiles, and (MADP issue #134)
    // segments and audiences, surveys and invitations, points, quality and referrals, the ticket desk and the Teen Panel
    "admin.members",
    "admin.question_bank",
    "admin.profiles",
    "admin.segments",
    "admin.audiences",
    "admin.surveys",
    "admin.points",
    "admin.quality",
    "admin.tickets",
    "admin.teens",
    // members' delete / deactivate requests (app/admin/datarequests.js, filed by POST /api/v1/auth/delete)
    "admin.data_requests",
    // Help centre, site and legal pages, portal messages, expert verification, feature switches and auto reminders
    // (app/admin/help.js, content.js, messages.js, experts.js, switches.js, reminders.js)
    "admin.help",
    "admin.content",
    "admin.messages",
    "admin.experts",
    "admin.switches",
    "admin.reminders",
    // the token MADP calls with: lifetime and renew (app/admin/token.js)
    "admin.token",
    // automated support tickets (app/admin/support.js): member snapshot and approved actions, contract 1.6.0
    "admin.support.status",
    "admin.support.actions",
    // quality score settings from MADP's Quality thresholds screen (app/admin/quality.js), contract 1.7.0
    "admin.quality_settings",
    // where the member help desk sends tickets, set by MADP over this token (app/admin/supportLink.js), contract 1.8.0
    "admin.support.link",
    // e-mail, phone, date of birth and address on the member's request (app/admin/members.js updateContact), 1.9.0
    "admin.members.contact",
    // delete members (soft, restore within 30 days, permanent delete by a second admin) and the Archive of console
    // content (app/admin/members.js remove/undelete/purge, app/admin/trash.js), contract 1.3.0
    "admin.members.delete",
    // duplicate accounts: find, merge (dry run first) and undo (app/admin/merge.js), contract 1.0.0
    "admin.members.duplicates",
    "admin.trash",
    // a new profile, created switched off and empty (app/admin/qb.js createProfile), contract 1.10.0
    "admin.profiles.create",
    // add, change or retire one answer of a question (app/admin/qb.js addOption/updateOption/retireOption), 1.10.0
    "admin.question_bank.option",
    // members' social follow requests: list, screenshot, approve/reject (app/admin/socialfollows.js), contract 1.11.0
    "admin.social_follows",
    // members' ratings from the About section: list, approve/reject (app/admin/ratings.js), contract 1.12.0
    "admin.ratings",
    // the parent or guardian's e-mail on a teen registration still waiting for them (app/admin/guardianEmail.js), 1.14.0
    "admin.teens.guardian_address",
    // partner surveys (Supply360): one card with a personal link per member (app/admin/partnerSurveys.js), contract 1.15.0
    "admin.partner_surveys",
    // the "please finish your profile" pop-up of the member area (app/member/profilePrompt.js), contract 1.16.0
    "admin.profile_prompt",
    // a portal message can carry a celebration look (New Year, Festival, Thank you), contract 1.17.0
    "admin.messages.styles",
    // Social Media Rewards: settings, submissions, decision and one-time credit (app/member/socialRewards.js), 1.18.0
    "admin.social_rewards",
    // special-event themes of the member dashboards, sent by MADP (app/member/eventThemes.js), contract 1.19.0
    "admin.event_themes",
    // Connect: SampConnect in the dashboards, switched on by MADP (app/member/connect.js), 1.20.0; who may use it, 1.21.0; new surveys
    // and profiles in the bell and in SampConnect, 1.22.0; when a teen last had the parent asked, 1.23.0
    "admin.connect",
    // the team asks the parents of teens about SampConnect from MADP (adminAskParents in the same file), 1.26.0
    "admin.connect.guardian_asks",
    // what the panel's own e-mails to a member looked like (member/sentMail.js), contract 1.27.0
    "admin.members.outbox",
    // the parents of teens with an active permission (admin/teens.js), contract 1.24.0; their own answer about surveys, 1.25.0
    "admin.teens.parents",
    // a partner survey for a teen: only with teen: true and an active permission (admin/partnerSurveys.js), 1.24.0
    "admin.partner_surveys.teens",
    // phone, tablet or computer, and its system, in the member list and the changes feed (member/device.js), 1.24.0
    "admin.members.device",
    // student questions: the switch, and the answers typed under "Other" (app/student/service.js), contract 1.28.0
    "admin.students"
];

const list = (v) => String(v || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
// Tenants whose answers include health data (MHO). MADP treats MHO as special-category whatever is declared.
const specialOrigins = () =>
    list(process.env.MADP_SPECIAL_CATEGORY_ORIGINS ?? "www.myhealthopinions.com,myhealthopinions.com");

/** The discovery answer for one tenant (the request's Host, as everywhere else on this backend). */
export function discoveryFor(origin, env = process.env) {
    const host = String(origin || "").toLowerCase();
    const capabilities = [...CAPABILITIES];
    if (specialOrigins().includes(host)) capabilities.push("special_category");
    return {
        contract: CONTRACT,
        version: CONTRACT_VERSION,
        implementation: { name: "t2o-backend", version: env.GIT_SHA || "unknown" },
        brands: [{ origin: host }],
        capabilities,
        limits: { maxPageSize: 500 }
    };
}
