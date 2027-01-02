// Profile completion for one member, worked out in Node from three small indexed reads instead of one aggregation.
//
// Why: the aggregation (statusPipeline in controller/Profile.js) ran, for every question of every profile, a lookup
// on the Answer collection matched with $toLower/$trim (no index can serve that, so the whole Answer collection of
// every member was scanned once per question), a second lookup of all the member's answers, and a $graphLookup on
// Question.parent (no index). A dashboard load or a profile save cost several hundred collection scans, which is
// what kept the database and the API near 200% CPU.
//
// The count is the same as the aggregation's (see test/profileStatusFast.test.js):
//  - profiles: active, not deleted, the member's segment and brand; each page is [title, question, ...]
//  - questions: the askable ones (askableQuestions), one per name, the first by _id
//  - a question applies when every ancestor (parent, its parent, ...) among the askable questions has an answer
//  - it is filled when it applies and the member has an answer saved under its name (any brand, as before)
//  - per slug: round(filled / applicable * 100), half to even like Mongo's $round; with nothing applicable, 100
//    once every question has a saved answer, else 0. A slug whose profiles hold no askable question is left out.
//  - the result is { [slug]: completion } or, with detail, { [slug]: { completion, pending: [names] } };
//    [] when no slug is left (what the aggregation returned then).
import { memo } from "./memo.js";
import { PROFILE_SLUGS, isHiddenForStudents, progress } from "../student/core.js";

const BANK_TTL = 60 * 1000;

/** Mongo's $round: half to even. */
export function roundHalfEven(x) {
    const r = Math.round(x);
    return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

const norm = (v) => (v == null ? null : String(v).trim().toLowerCase());

/** The question names a profile asks: every page without its title, lower case and trimmed. */
export function profileQuestionNames(profile) {
    const out = [];
    for (const page of Array.isArray(profile?.pages) ? profile.pages : []) {
        if (!Array.isArray(page)) continue;
        for (let i = 1; i < page.length; i++) {
            const n = norm(page[i]);
            if (n != null) out.push(n);
        }
    }
    return out;
}

/**
 * profiles: [{ slug, pages }]; questions: the askable questions [{ _id, name, parent }] sorted by _id;
 * answered: the question names the member has answers under (as saved).
 * student: null, or { answers, setting } of a member who is a student (app/student/service.js): work and personal income
 * questions don't count, and the study questions count in the Education profile.
 */
export function computeStatus(profiles, questions, answered, detail = false, student = null) {
    // first askable question per name (by _id), and every askable question's parent per name (for the ancestors)
    const first = new Map();
    const parentsOf = new Map();
    for (const q of questions || []) {
        if (!q || q.name == null) continue;
        if (!first.has(q.name)) first.set(q.name, q);
        if (!parentsOf.has(q.name)) parentsOf.set(q.name, []);
        parentsOf.get(q.name).push(q.parent);
    }
    const answeredNames = new Set();
    for (const a of answered || []) {
        const n = norm(a);
        answeredNames.add(n == null ? "" : n);
    }

    const ancestorCache = new Map();
    const ancestors = (start) => {
        if (start == null || start === "") return [];
        if (ancestorCache.has(start)) return ancestorCache.get(start);
        const seen = new Set();
        const queue = [start];
        while (queue.length) {
            const name = queue.shift();
            if (seen.has(name) || !parentsOf.has(name)) continue;
            seen.add(name);
            for (const p of parentsOf.get(name)) if (p != null && p !== "" && !seen.has(p)) queue.push(p);
        }
        const list = [...seen];
        ancestorCache.set(start, list);
        return list;
    };

    const groups = new Map(); // slug -> totals
    for (const profile of profiles || []) {
        const names = new Set(profileQuestionNames(profile));
        // in the order the questions were found, one per name, like the aggregation's $lookup + $unwind
        for (const name of names) {
            const q = first.get(name);
            if (!q || (student && isHiddenForStudents(name))) continue;
            const slug = profile.slug;
            if (!groups.has(slug)) groups.set(slug, { applicable: 0, filled: 0, total: 0, answered: 0, pending: [] });
            const g = groups.get(slug);
            const has = answeredNames.has(q.name);
            const applies = q.parent == null || ancestors(q.parent).every((n) => answeredNames.has(n));
            g.total++;
            if (has) g.answered++;
            if (applies) {
                g.applicable++;
                if (has) g.filled++;
                else g.pending.push(q.name);
            }
        }
    }
    const education = student ? (profiles || []).find((p) => PROFILE_SLUGS.includes(norm(p.slug))) : null;
    if (education) {
        const g = groups.get(education.slug) || { applicable: 0, filled: 0, total: 0, answered: 0, pending: [] };
        const s = progress(student.answers, student.setting);
        g.applicable += s.applicable;
        g.filled += s.filled;
        g.total += s.applicable;
        g.answered += s.filled;
        g.pending.push(...s.pending);
        groups.set(education.slug, g);
    }
    if (!groups.size) return [];
    const out = {};
    for (const [slug, g] of groups) {
        const completion = g.applicable === 0 ? (g.total > 0 && g.answered === g.total ? 100 : 0) : roundHalfEven((g.filled / g.applicable) * 100);
        out[slug] = detail ? { completion, pending: g.pending } : completion;
    }
    return out;
}

/**
 * The member's completion per profile slug. models: { Profile, Question, Answer } (mongoose models).
 * The askable question list of a segment and brand is kept for a minute (memo "bank:" keys, cleared on bank edits).
 */
export async function profileStatus({ userID, category, origin, detail = false, askable, student = null }, models) {
    const filter = askable(category, origin);
    const [profiles, questions, answered] = await Promise.all([
        models.Profile.find(
            { isActive: true, isDeleted: false, ...(category ? { category } : {}), ...(origin ? { origin } : {}) },
            { slug: 1, pages: 1 }
        ).lean(),
        memo(`bank:status:${category ?? ""}:${origin ?? ""}`, BANK_TTL, () =>
            models.Question.find(filter, { name: 1, parent: 1 }).sort({ _id: 1 }).lean()
        ),
        models.Answer.find({ user: userID }, { _id: 0, question: 1 }).lean()
    ]);
    return computeStatus(profiles, questions, answered.map((a) => a.question), detail, student);
}
