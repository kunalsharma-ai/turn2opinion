// Student questions: the part that reads and writes the panel's database. The rules are in core.js; both files are the same
// on all three panels. MADP turns it on (Panel API Contract 1.28.0, admin.students); while it is off every function here
// hands back exactly what it was given, without one extra database read.
import { Answers, StudentSetting } from "../model/index.js";
import { AdminError } from "../admin/http.js";
import * as core from "./core.js";

const low = (v) => String(v ?? "").trim().toLowerCase();
const list = (v) => [].concat(v ?? []).map((x) => String(x ?? "").trim()).filter(Boolean);
const SPECIFY = core.QUESTIONS.filter((q) => q.other).map((q) => `${q.name}_specify`);
const OWN = [...core.STATUS_QUESTIONS, "country", ...core.QUESTIONS.map((q) => q.name), ...SPECIFY];

// ---------------------------------------------------------------- the switch, kept for half a minute
const KEEP = 30 * 1000;
const kept = new Map();
export async function settingOf(origin) {
    const hit = kept.get(origin);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = core.cleanSetting(await StudentSetting.findOne({ origin }).lean());
    kept.set(origin, { value, until: Date.now() + KEEP });
    return value;
}
export const forget = () => kept.clear();

const mapOf = (rows) => {
    const out = {};
    for (const r of rows) if (!core.filled(out[low(r.question)])) out[low(r.question)] = list(r.answer);
    return out;
};
const countryOf = (user) => {
    const a = (Array.isArray(user?.address) ? user.address.find((x) => x?.tag === "home") || user.address[0] : user?.address) || {};
    return String(a.country || user?.country || "").trim().toUpperCase();
};
/** The signed-in member as a student: { setting, answers }, or null when the switch is off or they are not a student. */
export async function studentOf(req, { saving } = {}) {
    if (!req?.user?._id || !req.origin || !core.categoryOk(req.user.category)) return null;
    const setting = await settingOf(req.origin);
    if (!setting.enabled) return null;
    const user = String(req.user._id);
    if (!saving) {
        const is = await Answers.findOne({ user, origin: req.origin, question: { $in: core.STATUS_QUESTIONS }, answer: { $in: [core.STUDENT, "Student"] } }).select("_id").lean();
        if (!is) return null;
    }
    const answers = mapOf(await Answers.find({ user, origin: req.origin, question: { $in: OWN } }).select("+answer question").lean());
    if (!core.filled(answers.country) && countryOf(req.user)) answers.country = [countryOf(req.user)];
    return { setting, answers, student: core.isStudentStatus(answers) };
}

// ---------------------------------------------------------------- what the question screens read
const isEducation = (p) => core.PROFILE_SLUGS.includes(low(p?.slug)) || core.PROFILE_SLUGS.includes(low(p?.name));
/** One profile as a student sees it: work and personal income questions out, study questions added to Education. */
function forStudent(p, st, adding) {
    const pages = (Array.isArray(p.pages) ? p.pages : []).map((pg) => (Array.isArray(pg) ? pg.filter((n, i) => i === 0 || !core.isHiddenForStudents(n)) : pg));
    return { ...p, pages: adding ? [...pages, ...core.pages(st.setting)] : pages };
}
export function profilesForStudent(profiles, st) {
    if (!st || !st.student) return profiles;
    const at = profiles.findIndex(isEducation);
    const { pending, names } = core.progress(st.answers, st.setting);
    return profiles.map((p, i) => (i === at ? { ...forStudent(p, st, true), studentLeft: pending.length, studentAsked: names.length, studentNext: pending[0] || null } : forStudent(p, st, false)));
}
/** POST /api/v1/question for one of these questions, or null when it is not one of them (or not for this member). */
export async function questionFor(req, name) {
    const q = core.question(name);
    if (!q) return null;
    const setting = req?.origin ? await settingOf(req.origin) : core.cleanSetting();
    if (!setting.enabled || setting.off.includes(q.name) || !core.categoryOk(req?.user?.category)) return [];
    return [core.definition(q, setting, req.origin, req.user.category)];
}
/** Work questions carry hideWhen, so they go away on the screen the moment Student is picked. */
export async function markHidden(req, questions) {
    if (!Array.isArray(questions) || !req?.origin || !core.categoryOk(req?.user?.category)) return questions;
    if (!(await settingOf(req.origin)).enabled) return questions;
    return questions.map((q) => (core.isHiddenForStudents(q?.name) ? { ...q, hideWhen: { questions: core.STATUS_QUESTIONS, value: core.STUDENT } } : q));
}
/** The list of one of these questions, from the answers on the screen (body.with) over the saved ones. null = not ours. */
export async function optionsFor(req, name, body = {}) {
    const q = core.question(name);
    if (!q) return null;
    const st = await studentOf(req, { saving: true });
    if (!st) return [];
    const answers = { ...st.answers };
    const given = body && typeof body.with === "object" && body.with ? body.with : {};
    for (const n of core.needsOf(q)) if (n in given) answers[n] = list(given[n]).slice(0, 10);
    return core.options(q, answers, st.setting);
}
/** The employment status list gets its Student answer where the panel's own list has none. */
export async function withStudentStatus(req, name, options) {
    if (!core.STATUS_QUESTIONS.includes(low(name)) || !Array.isArray(options) || !options.length || !req?.origin) return options;
    if (req.user?.category && !core.categoryOk(req.user.category)) return options;
    if (options.some((o) => low(o?.value) === core.STUDENT) || !(await settingOf(req.origin)).enabled) return options;
    return [...options, { ...options[0], _id: `${low(name)}:student`, id: `${low(name)}:student`, label: "Student", value: core.STUDENT, describeLabel: "", isSelected: false, isExclusive: false, sortOrder: 0, translations: undefined }];
}

/**
 * Option lists are public, so the route does not know the member. The lists of these questions need a signed-in member; the
 * employment status list looks who is asking when there is a token, and stays public (the sign-up form) when there is none.
 */
export const identify = (isAuthenticated) => (req, res, next) => {
    const name = req.params.parent;
    if (core.question(name)) return isAuthenticated(req, res, next);
    if (!core.STATUS_QUESTIONS.includes(low(name)) || req.user || !(req.headers.authorization || req.cookies?.authorization)) return next();
    const quiet = { status: () => quiet, json: () => { req.user = undefined; next(); } };
    return isAuthenticated(req, quiet, next);
};

// ---------------------------------------------------------------- saving
/** What to store for a save of the question screen: checked and completed (core.cleanSave). Other members' saves are untouched. */
export async function beforeSave(req, body) {
    const keys = Object.keys(body || {});
    const ours = keys.some((k) => core.isStudentQuestion(k));
    const status = keys.find((k) => core.STATUS_QUESTIONS.includes(k));
    if (!ours && !status && !keys.includes("country")) return body;
    const st = await studentOf(req, { saving: true });
    if (!st) return ours ? core.cleanSave({}, body, core.cleanSetting(), { student: false }) : body;
    const student = status ? core.isStudentStatus({ [status]: body[status] }) : st.student;
    return core.cleanSave(st.answers, body, st.setting, { student });
}

// ---------------------------------------------------------------- MADP (contract 1.28.0, admin.students)
const MAX_MEMBERS = 5000;
const text = (v, max) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
export async function adminGet(origin) {
    const [doc, students] = await Promise.all([
        StudentSetting.findOne({ origin }).lean(),
        Answers.distinct("user", { origin, question: { $in: core.STATUS_QUESTIONS }, answer: { $in: [core.STUDENT, "Student"] } }),
    ]);
    const s = core.cleanSetting(doc);
    const pageOf = new Map(core.pages().flatMap(([t, ...names]) => names.map((n) => [n, t])));
    return {
        enabled: s.enabled, students: students.length, changedAt: doc?.changedAt || null, changedBy: doc?.updatedBy || null,
        questions: core.QUESTIONS.map((q) => ({
            name: q.name, page: pageOf.get(q.name), emoji: q.emoji, label: core.definition(q, s).label, defaultLabel: q.label, type: q.type, required: q.required,
            on: !s.off.includes(q.name), other: Boolean(q.other), max: q.max || 0, needs: core.needsOf(q).slice(-1)[0] || null, perCountry: ["university", "school", "board", "class", "exam"].includes(q.src),
            options: q.list || [],
        })),
        added: s.added.map((x) => ({ question: x.question, scope: x.scope || "", label: x.label, at: x.at || null, by: x.by || null })),
        hiddenWork: core.HIDDEN_FOR_STUDENTS.length,
    };
}
/** Body: { enabled?, off?: [names], labels?: { name: text } } */
export async function adminPut(origin, body = {}, actor = "") {
    const set = { changedAt: new Date(), updatedBy: text(actor, 120) };
    if (body.enabled !== undefined) {
        if (typeof body.enabled !== "boolean") throw new AdminError("invalid_value", "enabled is true or false");
        set.enabled = body.enabled;
    }
    if (body.off !== undefined) {
        if (!Array.isArray(body.off) || body.off.some((n) => !core.question(n))) throw new AdminError("invalid_value", "off is a list of student question names");
        set.off = [...new Set(body.off.map(low))];
    }
    if (body.labels !== undefined) {
        if (!body.labels || typeof body.labels !== "object" || Array.isArray(body.labels)) throw new AdminError("invalid_value", "labels is { question: text }");
        set.labels = {};
        for (const [n, v] of Object.entries(body.labels)) {
            const q = core.question(n), t = text(v, 200);
            if (!q || /[<>]/.test(t)) throw new AdminError("invalid_value", `The wording of ${n} is not valid`);
            if (t && t !== q.label) set.labels[q.name] = t;
        }
    }
    await StudentSetting.updateOne({ origin }, { $set: set, $setOnInsert: { origin } }, { upsert: true });
    forget();
    return adminGet(origin);
}
async function membersWithText(origin, only) {
    const users = await Answers.find({ origin, question: { $in: only ? [`${only}_specify`] : SPECIFY }, "answer.0": { $exists: true } }).select("user").sort({ updatedAt: -1 }).limit(MAX_MEMBERS * 4).lean();
    const ids = [...new Set(users.map((u) => String(u.user)))].slice(0, MAX_MEMBERS);
    const by = new Map(ids.map((id) => [id, []]));
    const rows = ids.length ? await Answers.find({ origin, user: { $in: ids }, question: { $in: OWN } }).select("+answer question user").lean() : [];
    for (const r of rows) by.get(String(r.user))?.push(r);
    return [...by].map(([user, r]) => ({ user, answers: mapOf(r) }));
}
/** What members typed under "Please specify" and nobody decided on yet. Counts only, never who. */
export async function adminTyped(origin) {
    const setting = core.cleanSetting(await StudentSetting.findOne({ origin }).lean());
    const items = core.typedAnswers(await membersWithText(origin), setting);
    return { total: items.length, items: items.slice(0, 500) };
}
/** Every word of the search, in any order: "delhi uni" finds "University of Delhi". */
const finds = (label, q) => String(q ?? "").split(/\s+/).map(core.normText).filter(Boolean).every((w) => core.normText(label).includes(w));
export const adminList = async (origin, query = {}) => {
    if (!core.question(query.question)) throw new AdminError("not_found", "No such student question", 404);
    const setting = core.cleanSetting(await StudentSetting.findOne({ origin }).lean());
    const all = core.listFor(query.question, String(query.scope || ""), setting).filter((x) => finds(x, query.q));
    return { total: all.length, items: all.slice(0, 50) };
};
const store = (origin, user, question, answer) => ({ updateOne: { filter: { origin, user, question }, update: { $set: { answer } }, upsert: true } });
/**
 * One decision: { question, scope, text, action, label?, to? }
 *   add     the text (or the corrected `label`) joins that list, and the members who typed it get it as their answer
 *   merge   it is the listed option `to`: the members get that one
 *   remove  it stays out of the list and of this queue; the members keep "Other"
 *   drop    takes back an earlier "add": the members go back to "Other" with their text
 */
export async function adminDecide(origin, body = {}, actor = "") {
    const q = core.question(body.question);
    if (!q || !q.other) throw new AdminError("not_found", "No such student question", 404);
    const scope = text(body.scope, 200), typed = text(body.text, 120), at = new Date(), by = text(actor, 120);
    if (!typed) throw new AdminError("invalid_value", "text is missing");
    const setting = core.cleanSetting(await StudentSetting.findOne({ origin }).lean());
    const listed = core.listFor(q.name, scope, setting);
    const save = (update) => StudentSetting.updateOne({ origin }, { ...update, $setOnInsert: { origin } }, { upsert: true });
    let becomes = "";
    if (body.action === "add") {
        becomes = text(body.label || typed, 80);
        const why = core.badText(becomes);
        if (why) throw new AdminError("invalid_value", why);
        if (listed.some((x) => core.normText(x) === core.normText(becomes))) throw new AdminError("conflict", "This answer is already in the list. Merge it instead.", 409);
        await save({ $push: { added: { question: q.name, scope, label: becomes, at, by } } });
    } else if (body.action === "merge") {
        becomes = listed.find((x) => x === String(body.to || "").trim()) || "";
        if (!becomes) throw new AdminError("invalid_value", "Choose an answer of this list to merge into");
    } else if (body.action === "remove") {
        await save({ $push: { rejected: { question: q.name, scope, label: typed, at, by } } });
        forget();
        return { members: 0, answer: null };
    } else if (body.action === "drop") {
        if (!setting.added.some((x) => x.question === q.name && String(x.scope || "") === scope && x.label === typed)) throw new AdminError("not_found", "This answer was not added here", 404);
        await save({ $pull: { added: { question: q.name, scope, label: typed } } });
        forget();
        const rows = await Answers.find({ origin, question: q.name, answer: typed }).select("+answer user").lean();
        const ops = rows.flatMap((r) => [store(origin, r.user, q.name, list(r.answer).map((x) => (x === typed ? core.OTHER : x))), store(origin, r.user, `${q.name}_specify`, [typed])]);
        if (ops.length) await Answers.bulkWrite(ops, { ordered: false });
        return { members: rows.length, answer: null };
    } else throw new AdminError("invalid_value", "action is add, merge, remove or drop");
    forget();
    const hit = (await membersWithText(origin, q.name)).filter((m) => core.isTyped(q, m.answers, scope, typed));
    const ops = hit.flatMap((m) => [
        store(origin, m.user, q.name, [...new Set(list(m.answers[q.name]).map((x) => (x === core.OTHER ? becomes : x)))]),
        store(origin, m.user, `${q.name}_specify`, []),
    ]);
    if (ops.length) await Answers.bulkWrite(ops, { ordered: false });
    return { members: hit.length, answer: becomes };
}
