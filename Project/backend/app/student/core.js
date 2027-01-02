// Student questions (Kunal, 2 Jan 2027): a member whose employment status is Student is asked about their studies and
// career plans inside the existing Education profile, and is not asked about work or personal income.
//
// This file holds the rules only (no database, no request), and is the same file on all three panels. The questions and
// lists are in bank.json. Everything is off until the switch is turned on in MADP, and nothing here is ever stored in the
// panel's own question bank, so the questions of every other member stay exactly as they are.
import fs from "fs";

const BANK = JSON.parse(fs.readFileSync(new URL("./bank.json", import.meta.url), "utf8"));
export const PREFIX = "student-";
export const OTHER = "others";
export const PROFILE_SLUGS = ["educational", "education", "educational profile"];
/** The employment status questions of the three panels, and the answer that means Student. */
// where more than one is answered, the first one in this list decides
export const STATUS_QUESTIONS = ["employment-status", "empstat-homeuser", "empstat"];
export const STUDENT = "student";
/** Adult members only. Teens (13 to 17) stay in the Teen panel; professionals are not asked. */
export const CATEGORIES = ["b2c", "patient", "care giver"];
/** Work and personal income questions a student is never asked (family income stays). */
export const HIDDEN_FOR_STUDENTS = [
    "personal-income", "pension", "jobseeker", "hw", "freelancer", "industry", "sector", "department", "jobrole", "add-seniority",
    "orgsize", "orgoverseas", "orgdecision", "orgspend", "experience", "organization-revenue", "orgwebsite", "orglinkedin",
    "org-country", "org-state", "org-zipcode", "org-city", "orglocation", "unemp-industry", "unemp-specialization", "unemp-department", "unemp-jobtype",
    "jobseeker-patient", "availing-pension", "patient-sector", "employment-jobrole", "patient-orgoverseas", "patient-orgsize", "experience-patient",
    "orgdecision-patient", "freelancer-patient", "jobseeker-homeuser", "pension-homeuser", "employment-industry", "employment-sector", "cg-jobrole", "experience-caregiver",
];
const HIDDEN = new Set(HIDDEN_FOR_STUDENTS);
export const isHiddenForStudents = (name) => HIDDEN.has(low(name));

export const QUESTIONS = BANK.questions;
const BY = new Map(QUESTIONS.map((q) => [q.name, q]));
export const question = (name) => BY.get(low(name)) || null;
export const isStudentQuestion = (name) => BY.has(low(name).replace(/_specify$/, ""));

const low = (v) => String(v ?? "").trim().toLowerCase();
const list = (v) => [].concat(v ?? []).map((x) => String(x ?? "").trim()).filter(Boolean);
const one = (v) => list(v)[0] || "";
export const filled = (v) => list(v).length > 0;
export const normText = (v) => String(v ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const STREAMS = Object.keys(BANK.streams);
const FIELDS = [...new Set(STREAMS.map((s) => BANK.streams[s][0]))];
const LEVEL = "student-level", DEGREE = "student-degree", FIELD = "student-field", BRANCH = "student-branch";

export const isStudentStatus = (answers) => list(answers?.[STATUS_QUESTIONS.find((q) => filled(answers?.[q]))]).some((v) => low(v) === STUDENT);
export const categoryOk = (category) => CATEGORIES.includes(low(category));

/** What MADP decided: { enabled, off: [names], labels: {name: text}, added: [{question, scope, label}], rejected: [...] } */
export const cleanSetting = (s) => ({
    enabled: s?.enabled === true,
    off: list(s?.off).filter((n) => BY.has(n)),
    labels: s?.labels && typeof s.labels === "object" ? s.labels : {},
    added: Array.isArray(s?.added) ? s.added : [],
    rejected: Array.isArray(s?.rejected) ? s.rejected : [],
});

// ---------------------------------------------------------------- lists
const streamsOf = (a) => {
    const d = one(a[DEGREE]);
    if (!d) return [];
    const hit = (BANK.degrees[one(a[LEVEL])] || []).find((x) => x[0] === d);
    return hit ? hit[1].map((i) => STREAMS[i]) : STREAMS; // a degree written under Other can be in any stream
};
/** What the list of a question hangs on: the country, or the answer above it. An added answer joins only that list. */
export function scopeOf(q, a) {
    switch (q.src) {
        case "university": case "school": case "board": case "exam": return one(a.country).toUpperCase();
        case "degree": return one(a[LEVEL]);
        case "field": return "";
        case "branch": return one(a[FIELD]);
        case "subjects": return one(a[BRANCH]);
        case "schoolSubjects": return one(a["student-stream"]);
        case "examSubjects": return one(a["student-exam"]);
        case "jobs": return one(a["student-career-department"]);
        default: return "";
    }
}
function baseList(q, a, now) {
    if (q.list) return q.list;
    const c = BANK.countries[one(a.country).toUpperCase()] || {};
    switch (q.src) {
        case "university": return [...(c.university || []), ...(c.more || [])];
        case "school": return c.school || [];
        case "board": case "class": case "exam": return c[q.src] || BANK.any[q.src];
        case "degree": {
            const all = (BANK.degrees[one(a[LEVEL])] || []).map((d) => d[0]);
            const pop = BANK.popular[one(a[LEVEL])];
            const first = pop ? (pop[one(a.country).toUpperCase()] || pop["*"] || []).filter((d) => all.includes(d)) : [];
            return [...first, ...all.filter((d) => !first.includes(d))];
        }
        case "field": { const f = new Set(streamsOf(a).map((s) => BANK.streams[s][0])); return FIELDS.filter((x) => f.has(x)); }
        case "branch": return streamsOf(a).filter((s) => BANK.streams[s][0] === one(a[FIELD]));
        case "subjects": { const s = BANK.streams[one(a[BRANCH])]; return s ? [...new Set([...s[1].filter((x) => !/^Another subject$/i.test(x)), ...(BANK.levelSubjects[one(a[LEVEL])] || [])])] : []; }
        case "schoolSubjects": return BANK.schoolSubjects[one(a["student-stream"])] || BANK.schoolSubjects["General, no stream"];
        case "examSubjects": return BANK.examSubjects[one(a["student-exam"])] || BANK.examSubjects.others;
        case "jobs": return BANK.jobs[one(a["student-career-department"])] || [];
        case "finish": { const y = now.getUTCFullYear(); return [0, 1, 2, 3, 4, 5].map((i) => String(y + i)).concat(`${y + 6} or later`); }
        default: return [];
    }
}
/** Is this question asked of a student with these answers? Every rule has to hold. */
export function applies(q, a, setting = cleanSetting()) {
    if (setting.off.includes(q.name)) return false;
    return (q.when || []).every(([n, want]) => {
        const got = list(a[n]);
        return got.length > 0 && (want === "*" || got.some((v) => want.includes(v)));
    });
}
const same = (x, y) => normText(x) === normText(y);
export function addedFor(q, a, setting) {
    const scope = scopeOf(q, a);
    return setting.added.filter((x) => x.question === q.name && String(x.scope || "") === scope).map((x) => String(x.label));
}
/** The labels (they are also the saved values) a member can pick, without Other. */
export function choices(q, a, setting = cleanSetting(), now = new Date()) {
    const base = baseList(q, a, now);
    const extra = addedFor(q, a, setting).filter((x) => !base.some((b) => same(b, x)));
    if (!q.none || !base.includes(q.none)) return [...base, ...extra];
    return [...base.filter((x) => x !== q.none), ...extra, q.none];
}
/** The only answer there can be (a degree that names one field): saved for the member, never asked. */
function onlyAnswer(q, a, setting, now) {
    if (q.src !== "field" && q.src !== "branch") return "";
    const l = choices(q, a, setting, now);
    return l.length === 1 ? l[0] : "";
}
/** The answers, with those filled in that follow from another answer. */
export function withDerived(answers, setting = cleanSetting(), now = new Date()) {
    const a = { ...answers };
    for (const n of [FIELD, BRANCH]) {
        const q = BY.get(n);
        if (!applies(q, a, setting)) continue;
        const v = onlyAnswer(q, a, setting, now);
        if (v) a[n] = v;
    }
    return a;
}
/** Options in the panels' own shape. Empty when the question is not asked: the question screens then skip it. */
export function options(q, answers, setting = cleanSetting(), now = new Date()) {
    const a = withDerived(answers, setting, now);
    if (!applies(q, a, setting) || onlyAnswer(q, a, setting, now)) return [];
    const labels = choices(q, a, setting, now);
    const out = labels.map((l, i) => ({ _id: `${q.name}:${i}`, id: `${q.name}:${i}`, question: q.name, label: l, value: l, parentValue: [], sortOrder: i, isSelected: false, isExclusive: l === q.none, describeLabel: "" }));
    if (q.other) out.push({ _id: `${q.name}:o`, id: `${q.name}:o`, question: q.name, label: "Other", value: OTHER, parentValue: [], sortOrder: labels.length, isSelected: false, isExclusive: false, describeLabel: "Please specify" });
    return out;
}
/** The student answers the list of a question reads, so the question screens ask for it again when one changes. */
export function needsOf(q) {
    const out = new Set();
    const walk = (x) => (x.when || []).forEach(([n]) => { if (!out.has(n)) { out.add(n); walk(BY.get(n)); } });
    walk(q);
    return [...out];
}
const CHILDREN = new Map(QUESTIONS.map((q) => [q.name, QUESTIONS.filter((x) => needsOf(x).includes(q.name)).map((x) => x.name)]));

/** A question definition in the panels' own shape (POST /api/v1/question). */
export function definition(q, setting = cleanSetting(), origin = "", category = "") {
    const label = String(setting.labels[q.name] || "").trim() || q.label;
    return {
        _id: q.name, id: q.name, name: q.name, label, type: q.type, category: [].concat(category || CATEGORIES), origin,
        isRequired: q.required, required: q.required, isEditable: true, hasOthers: false, hasNone: false, hasSkip: false,
        maxSelections: String(q.max || 0), size: "6", icon: null, iconspecs: { color: "#000000" }, emoji: q.emoji, isMoney: false,
        isActive: true, isDeleted: false, children: CHILDREN.get(q.name), needs: needsOf(q),
    };
}
/** The pages added to the Education profile: [title, question, ...]. */
export const pages = (setting = cleanSetting()) => BANK.pages
    .map(([t, ...names]) => [t, ...names.filter((n) => !setting.off.includes(n))]).filter((p) => p.length > 1);

// ---------------------------------------------------------------- checks
/** What is wrong with a text typed under "Please specify", or "". */
export function badText(v) {
    const t = String(v ?? "").trim();
    if (!t) return "Please write your answer";
    if (t.length < 2 || !/\p{L}.*\p{L}/u.test(t)) return "Please write a proper name";
    if (t.length > 80) return "Please keep it under 80 letters";
    if (/@|https?:|www\.|\b[a-z0-9-]+\.(com|in|org|net|co|io|info)\b/i.test(t) || /(\d[\s-]?){7,}/.test(t)) return "Please do not write links, e-mail addresses or phone numbers";
    if (/[<>{}$\\]/.test(t)) return "Please use letters and numbers only";
    return "";
}
/** Checks one answer against its list. Returns { error } or { value: [..], specify }. */
export function check(q, value, specify, answers, setting = cleanSetting(), now = new Date()) {
    const allowed = choices(q, answers, setting, now);
    let v = [...new Set(list(value))];
    let text = one(specify).replace(/\s+/g, " ");
    // the patient and caregiver sections save a typed answer as the answer itself, next to "_specify"
    if (q.other && text) v = [...new Set(v.map((x) => (!allowed.includes(x) && (x === text || same(x, text) || /^(__other__|others?)$/i.test(x)) ? OTHER : x)))];
    if (q.type !== "multiselect" && v.length > 1) return { error: "Please choose one answer" };
    if (q.src === "finish") v = v.map((x) => (/^20\d\d( or later)?$/.test(x) ? x : ""));
    else if (v.some((x) => !allowed.includes(x) && !(q.other && x === OTHER))) return { error: "Please choose an answer from the list" };
    if (v.some((x) => !x)) return { error: "Please choose an answer from the list" };
    if (q.none && v.includes(q.none) && v.length > 1) return { error: `"${q.none}" cannot be chosen with another answer` };
    if (q.max && v.length > q.max) return { error: `Please choose up to ${q.max} answers` };
    if (!v.includes(OTHER)) return { value: v, specify: "" };
    const why = badText(text);
    if (why) return { error: why };
    const hit = allowed.find((x) => same(x, text));
    return hit ? { value: [...new Set(v.map((x) => (x === OTHER ? hit : x)))], specify: "" } : { value: v, specify: text };
}
/**
 * One save: `saved` are the member's answers before it, `body` what the question screen sent. Returns the body to store:
 * every student answer checked, a follow-up that no longer applies (the degree changed, ...) emptied, and what follows from
 * another answer filled in. Throws an Error with a sentence for the member when an answer is not allowed.
 */
export function cleanSave(saved, body, setting, { student = true, now = new Date() } = {}) {
    const out = {};
    // a student's old work answers are hidden, not deleted: the emptied ones of a question that just went away are not stored
    for (const [k, v] of Object.entries(body || {})) if (!isStudentQuestion(k) && !(student && isHiddenForStudents(k) && !filled(v))) out[k] = v;
    const sent = Object.keys(body || {}).filter((k) => isStudentQuestion(k));
    const statusIn = STATUS_QUESTIONS.some((q) => q in (body || {}));
    if (!student || (!sent.length && !statusIn && !("country" in (body || {})))) return out;
    const a = { ...saved };
    for (const [k, v] of Object.entries(out)) if (k === "country") a.country = v;
    for (const k of sent) a[low(k)] = body[k];
    for (const q of QUESTIONS) {
        const inBody = sent.some((k) => low(k) === q.name || low(k) === `${q.name}_specify`);
        const had = filled(saved[q.name]);
        if (!inBody && !had && !(q.src === "field" || q.src === "branch")) continue;
        const ask = applies(q, a, setting);
        const auto = ask ? onlyAnswer(q, a, setting, now) : "";
        let value = auto ? [auto] : ask ? list(a[q.name]) : [];
        let specify = "";
        if (!auto && value.length) {
            const r = check(q, a[q.name], a[`${q.name}_specify`], a, setting, now);
            // an answer on the screen is refused with a reason; an older one that no longer fits its list is emptied
            if (r.error && inBody && filled(body[q.name] ?? body[Object.keys(body).find((k) => low(k) === q.name)])) { const e = new Error(`${definition(q, setting).label} ${r.error}.`); e.question = q.name; throw e; }
            value = r.error ? [] : r.value; specify = r.error ? "" : r.specify;
        }
        a[q.name] = value; a[`${q.name}_specify`] = specify;
        const before = list(saved[q.name]);
        if (inBody || before.length !== value.length || value.some((x) => !before.includes(x))) {
            out[q.name] = value;
            if (specify || filled(saved[`${q.name}_specify`])) out[`${q.name}_specify`] = specify ? [specify] : [];
        }
    }
    return out;
}
/** The student part of the Education profile: { applicable, filled, pending: [names], names }. */
export function progress(answers, setting = cleanSetting(), now = new Date()) {
    const a = withDerived(answers, setting, now);
    const out = { applicable: 0, filled: 0, pending: [], names: [] };
    for (const q of QUESTIONS) {
        if (!applies(q, a, setting) || onlyAnswer(q, a, setting, now)) continue;
        out.names.push(q.name);
        const has = filled(a[q.name]);
        if (!q.required && !has) continue; // an optional question never holds the profile back
        out.applicable += 1;
        if (has) out.filled += 1; else out.pending.push(q.name);
    }
    return out;
}

// ---------------------------------------------------------------- typed answers, for MADP
/**
 * The texts members typed under "Please specify", one row per question, list and text, newest count first.
 * members: [{ answers: { question: [..] } }]. Never says who wrote it.
 */
export function typedAnswers(members, setting = cleanSetting()) {
    const rows = new Map();
    const done = new Set(setting.rejected.map((r) => `${r.question}|${r.scope || ""}|${normText(r.label)}`));
    for (const m of members) {
        const a = m.answers || {};
        for (const q of QUESTIONS) {
            if (!q.other || !list(a[q.name]).includes(OTHER)) continue;
            const text = one(a[`${q.name}_specify`]);
            if (!text) continue;
            const scope = scopeOf(q, a), key = `${q.name}|${scope}|${normText(text)}`;
            if (done.has(key)) continue;
            const r = rows.get(key) || { question: q.name, label: definition(q, setting).label, scope, text, members: 0, countries: {} };
            r.members += 1;
            const c = one(a.country).toUpperCase() || "?";
            r.countries[c] = (r.countries[c] || 0) + 1;
            rows.set(key, r);
        }
    }
    return [...rows.values()].sort((x, y) => y.members - x.members || x.question.localeCompare(y.question) || x.text.localeCompare(y.text));
}
/** A list a typed answer can be merged into (the options it would sit next to). */
export function listFor(name, scope, setting = cleanSetting()) {
    const q = question(name);
    if (!q) return [];
    const a = {};
    if (["university", "school", "board", "exam"].includes(q.src)) a.country = scope;
    else if (q.src === "degree") a[LEVEL] = scope;
    else if (q.src === "field") { a[LEVEL] = OTHER; a[DEGREE] = OTHER; }
    else if (q.src === "branch") { a[LEVEL] = OTHER; a[DEGREE] = OTHER; a[FIELD] = scope; }
    else if (q.src === "subjects") a[BRANCH] = scope;
    else if (q.src === "schoolSubjects") a["student-stream"] = scope;
    else if (q.src === "examSubjects") a["student-exam"] = scope;
    else if (q.src === "jobs") a["student-career-department"] = scope;
    return choices(q, a, setting);
}
/** Is this typed answer of this member the one decided on? */
export function isTyped(q, a, scope, text) {
    return list(a[q.name]).includes(OTHER) && scopeOf(q, a) === String(scope || "") && same(one(a[`${q.name}_specify`]), text);
}
