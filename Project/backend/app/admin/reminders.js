// Auto reminders and message channels for the MADP console (admin.reminders), ported from the MFR backend
// (app/engagement/reminders.js and app/admin/reminders.js) with the same answers for the settings.
//   GET  /reminders                 the settings for every case, the switches and the channel set-up
//   PUT  /reminders                 save cases { key: { enabled, everyDays, max } } and minGapDays
//   POST /reminders/preview         501: this panel has no reminder job yet, so there is nothing to preview
//   GET  /channels                  WhatsApp and SMS providers (none can be set up on this panel yet)
//   PUT  /channels/:channel, POST /channels/:channel/check, POST /channels/:channel/remove   501
// This panel has no reminder job: the settings are saved (with who, why and history) so they are ready when it has
// one, and nothing is ever sent from here.
import { ReminderSetting } from "../model/index.js";
import { isOn } from "./switches.js";
import { AdminError } from "./http.js";

export const CASES = [
    { key: "password", group: "signup", label: "Signed up but never set a password", kind: "account", def: { enabled: false, everyDays: 2, max: 5 } },
    { key: "terms", group: "signup", label: "Set a password but did not accept the terms", kind: "account", def: { enabled: false, everyDays: 2, max: 5 } },
    { key: "no_profiles", group: "profile", label: "Has not filled in any profile yet", kind: "marketing", def: { enabled: false, everyDays: 3, max: 8 } },
    { key: "partial", group: "profile", label: "Some profiles still open", kind: "marketing", def: { enabled: false, everyDays: 7, max: 8 } },
    { key: "surveys", group: "surveys", label: "Surveys waiting in their bucket", kind: "marketing", def: { enabled: false, everyDays: 3, max: 10 } },
    { key: "first_survey", group: "surveys", label: "Joined but never finished a survey", kind: "marketing", def: { enabled: false, everyDays: 10, max: 4 } },
    { key: "redeem", group: "rewards", label: "Has enough points to redeem", kind: "marketing", def: { enabled: false, everyDays: 15, max: 4 } },
    { key: "streak", group: "rewards", label: "Daily streak about to break", kind: "marketing", def: { enabled: false, everyDays: 3, max: 10 } },
];
const BY_KEY = new Map(CASES.map((c) => [c.key, c]));
export const LIMITS = { everyDays: [1, 90], max: [1, 50], minGapDays: [1, 30] };
const SWITCHES = ["email_reminders", "push", "whatsapp", "sms"];
// The provider catalogue MADP's form shows (same as MFR; no keys). Saving one answers 501 on this panel.
const PROVIDERS = {
    sms: {
        twilio: { label: "Twilio SMS", fields: [{ key: "accountSid", label: "Account SID" }, { key: "authToken", label: "Auth token", secret: true }], sender: "Sender number (+countrycode)", templates: false },
        msg91: { label: "MSG91 (India, DLT)", fields: [{ key: "authKey", label: "Auth key", secret: true }], sender: "Sender ID (6 letters)", templates: "Flow template id" },
    },
    whatsapp: {
        twilio: { label: "Twilio WhatsApp", fields: [{ key: "accountSid", label: "Account SID" }, { key: "authToken", label: "Auth token", secret: true }], sender: "WhatsApp sender (+countrycode)", templates: "Content template SID (optional)" },
        meta: { label: "WhatsApp Cloud API (Meta)", fields: [{ key: "phoneNumberId", label: "Phone number id" }, { key: "accessToken", label: "Access token", secret: true }], sender: "Business number shown to members", templates: "Approved template name" },
    },
};
const CHANNELS = Object.keys(PROVIDERS);
export const NOTE = "Saved only: this panel has no reminder job yet, so nothing is sent from these settings.";

/** The brand's settings: every case with its saved values (or the defaults), and whether the brand saved any. */
export async function settings(origin) {
    const row = await ReminderSetting.findOne({ origin }).lean();
    const saved = row?.cases || {};
    return {
        saved: Boolean(row),
        minGapDays: row?.minGapDays ?? 2,
        updatedAt: row?.updatedAt || null,
        updatedBy: row?.updatedBy || null,
        cases: CASES.map((c) => ({ key: c.key, group: c.group, label: c.label, kind: c.kind, ...c.def, ...(saved[c.key] || {}) })),
    };
}

const inRange = (v, [lo, hi]) => Number.isInteger(v) && v >= lo && v <= hi;

/** Same checks as MFR: unknown cases or values out of range are refused, nothing is half saved. */
export async function saveSettings(origin, body = {}, actor) {
    const errors = [];
    const cases = {};
    const current = await settings(origin);
    for (const [key, v] of Object.entries(body.cases || {})) {
        if (!BY_KEY.has(key)) { errors.push(`Unknown reminder: ${key}`); continue; }
        const was = current.cases.find((c) => c.key === key);
        const next = { enabled: v?.enabled ?? was.enabled, everyDays: v?.everyDays ?? was.everyDays, max: v?.max ?? was.max };
        if (typeof next.enabled !== "boolean") errors.push(`${key}: enabled is true or false`);
        if (!inRange(next.everyDays, LIMITS.everyDays)) errors.push(`${key}: every ${LIMITS.everyDays.join(" to ")} days`);
        if (!inRange(next.max, LIMITS.max)) errors.push(`${key}: at most ${LIMITS.max.join(" to ")} reminders`);
        cases[key] = next;
    }
    const minGapDays = body.minGapDays ?? current.minGapDays;
    if (!inRange(minGapDays, LIMITS.minGapDays)) errors.push(`minGapDays is ${LIMITS.minGapDays.join(" to ")}`);
    const reason = String(body.reason || "").trim().slice(0, 500);
    if (errors.length) return { ok: false, errors };
    const all = Object.fromEntries(current.cases.map((c) => [c.key, cases[c.key] || { enabled: c.enabled, everyDays: c.everyDays, max: c.max }]));
    await ReminderSetting.updateOne(
        { origin },
        {
            $set: { cases: all, minGapDays, updatedBy: actor || null, reason },
            $push: { history: { $each: [{ cases: all, minGapDays, by: actor || null, reason, at: new Date() }], $slice: -50 } },
            $setOnInsert: { origin },
        },
        { upsert: true },
    );
    return { ok: true, settings: await settings(origin) };
}

/** What MADP's Channels card shows: no provider can be set up on this panel yet. */
export const channels = async () => ({ providers: PROVIDERS, channels: CHANNELS.map((c) => ({ channel: c, setup: null })), note: "WhatsApp and SMS providers can't be set up on this panel yet." });

export async function get(origin) {
    const switches = Object.fromEntries(await Promise.all(SWITCHES.map(async (k) => [k, await isOn(origin, k)])));
    return { ...(await settings(origin)), limits: LIMITS, switches, channels: (await channels()).channels, panelSends: false, note: NOTE };
}

export async function save(origin, body = {}, actor) {
    const r = await saveSettings(origin, body, actor);
    if (!r.ok) throw new AdminError("invalid_value", r.errors.join("; "));
    return r.settings;
}

export const preview = () => {
    throw new AdminError("not_supported", "This panel has no reminder job yet, so there is no one to preview. The settings are saved for when it has one.", 501);
};

export const channelNotHere = () => {
    throw new AdminError("not_supported", "WhatsApp and SMS providers can't be set up on this panel yet", 501);
};
