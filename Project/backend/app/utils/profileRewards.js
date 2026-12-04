// Profile completion rewards (Round 23).
//
// Each Profile already carries `points` (default 50) but nothing ever credited them. When a member's
// profile reaches 100% (same count as ProfileController.status()), one Rewards document is written:
//   { user, origin, category: "profile", remarks: <profile slug>, points, status: "credited" }
// The write is an upsert keyed on (user, origin, category, remarks) with $setOnInsert, backed by a
// unique index on the Rewards model, so saving a finished profile again, two tabs saving at once or a
// later edit never credits the same profile twice. Points are only added, never taken back.
//
// Pure helpers take their data and writers as arguments so they can be unit tested without a database.

export const PROFILE_REWARD = "profile";
// Each finished profile also adds this much to the member's quality score (issue #40; the member area and Help
// centre promise "+50 points and +1 quality score" per profile). It is added only together with a NEW reward row,
// so it is just as idempotent, and never above the segment's quality scale.
export const QUALITY_PER_PROFILE = 1;

// Points for a finished profile. Primary profiles (Basic, Educational, Financial, Professional, or Profile.primary)
// keep their own Profile.points (default 50). Every other profile is offered to members as a survey card
// (Kunal, 2026-11-30): a short one (under 15 questions) earns 50, a long one (15 or more questions) earns 70.
export const PRIMARY_SLUGS = ["basic", "educational", "financial", "professional"];
export const SHORT_PROFILE_POINTS = 50;
export const HIGH_PROFILE_POINTS = 70;
export const HIGH_PROFILE_MIN_QUESTIONS = 15;
export const isPrimaryProfile = (p) => (typeof p?.primary === "boolean" ? p.primary : PRIMARY_SLUGS.includes(String(p?.slug || "").toLowerCase()));
/** Questions a member is asked in a profile: pages are [title, question, ...]; each question once (the WhatsApp copy
 *  of the phone is never asked). The same count the member area shows on the card. */
export function profileQuestionCount(p) {
    const names = new Set();
    for (const pg of Array.isArray(p?.pages) ? p.pages : []) {
        if (!Array.isArray(pg)) continue;
        pg.slice(1).forEach((n) => n && n !== "alternate-phone-whatsapp" && names.add(n));
    }
    return names.size;
}
export function profileRewardPoints(p) {
    if (isPrimaryProfile(p)) return Math.max(0, Math.round(Number(p?.points ?? 50) || 0));
    return profileQuestionCount(p) >= HIGH_PROFILE_MIN_QUESTIONS ? HIGH_PROFILE_POINTS : SHORT_PROFILE_POINTS;
}

/** Profiles at 100% that have no reward yet. */
export function profilesToCredit(profiles = [], status = {}, creditedSlugs = []) {
    const done = new Set(creditedSlugs.map(String));
    return profiles
        .filter((p) => p && p.slug && !done.has(String(p.slug)))
        .filter((p) => Number(status?.[p.slug]) >= 100)
        .map((p) => ({ slug: String(p.slug), name: p.name || p.slug, points: profileRewardPoints(p) }))
        .filter((p) => p.points > 0);
}

/** The Rewards upsert for one profile: only inserts, never changes an existing credit. */
export function rewardUpsert({ user, origin, slug, name, points }) {
    const filter = { user, origin, category: PROFILE_REWARD, remarks: slug };
    return {
        filter,
        update: { $setOnInsert: { ...filter, points, status: "credited", title: name } },
        options: { upsert: true }
    };
}

/** A duplicate-key error from the unique index means another request credited it first: not an error. */
export const isDuplicate = (e) => e && (e.code === 11000 || /E11000|duplicate key/i.test(String(e.message || "")));

/**
 * Credit every newly completed profile once.
 * deps: { profiles(), status(), credited() -> [slug], upsert(filter, update, options) -> { upsertedCount } }
 * Returns the profiles credited by THIS call (empty when nothing new was finished).
 */
export async function creditCompletedProfiles({ user, origin }, deps) {
    if (!user) return [];
    const [profiles, status, credited] = await Promise.all([deps.profiles(), deps.status(), deps.credited()]);
    const due = profilesToCredit(profiles, status, credited);
    const out = [];
    for (const p of due) {
        const { filter, update, options } = rewardUpsert({ user, origin, ...p });
        try {
            const r = await deps.upsert(filter, update, options);
            const inserted = r ? (r.upsertedCount ?? (r.upserted ? 1 : 0)) > 0 : false;
            if (inserted) out.push(p);
        } catch (e) {
            if (!isDuplicate(e)) throw e;
        }
    }
    // per finished profile: the brand's setting from MADP (utils/qualitySettings.js), else 1
    const per = Number.isInteger(deps.perProfile) ? deps.perProfile : QUALITY_PER_PROFILE;
    if (out.length && deps.addQuality && per > 0) {
        try {
            await deps.addQuality(out.length * per);
            out.forEach((p) => (p.quality = per));
        } catch (e) {
            console.error("profile quality score update failed", e); // the points stay credited
        }
    }
    return out;
}

/**
 * The atomic updates that add `add` to a member's quality score without passing the segment's scale:
 * a member without a score starts at the model default (100), then $inc, then anything above the scale is cut back.
 * Atomic, so two saves finishing different profiles at the same moment both count.
 */
export function qualityUpdates(who, add, scale = 200) {
    const cap = Number(scale) > 0 ? Number(scale) : 200;
    return [
        { filter: { ...who, qualityScore: { $exists: false } }, update: { $set: { qualityScore: 100 } } },
        { filter: { ...who }, update: { $inc: { qualityScore: Number(add) || 0 } } },
        { filter: { ...who, qualityScore: { $gt: cap } }, update: { $set: { qualityScore: cap } } }
    ];
}

/** Sum of credited reward points (profile rewards and any other credited Rewards rows). */
export function sumCredited(rows = []) {
    return rows.filter((r) => r && (r.status || "credited") === "credited").reduce((a, r) => a + (Number(r.points) || 0), 0);
}

/**
 * Issue #77: a profile whose completion was credited stays complete in the member's profile list. The credit is
 * written the moment the count reaches 100%; the list recounts on every visit and could come out lower later (a
 * question added to the profile, a changed question bank), so the member saw Basic "not complete" next to its
 * credited reward, and the profiles after it stayed locked.
 * status: { [slug]: { completion, pending } } from ProfileController.status(true); credited: [slug].
 */
export function keepCredited(status = {}, credited = []) {
    const out = { ...(status && typeof status === "object" && !Array.isArray(status) ? status : {}) };
    for (const slug of credited) {
        if (!slug) continue;
        const st = out[slug];
        if (!st || Number(st.completion) < 100) out[slug] = { completion: 100, pending: [] };
    }
    return out;
}
