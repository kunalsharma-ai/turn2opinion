// Issue #72: adds missing "gate" questions to profiles, so their follow-up questions can be asked.
//
// A follow-up question (Question.parent) is only asked once its parent question is answered. When the parent is in
// no profile of the member's segment, the follow-ups can never be asked. In the 25 Nov 2026 bank export:
//   - Health (Consumer and Teen): `disabled` and its 12 follow-ups hang off `physically-challendged`
//     ("Do you fall in any physically challenged category?"), which is in no profile at all and not tagged for Teens.
//     The Teen Health profile holds nothing else, so a Teen could never complete it.
//   - Lifestyle and food (Teen): `food12` and `food13` hang off `food11`, which is tagged for Consumers only.
// This script puts each missing parent into the profile, just before its first follow-up, and tags it for the
// profile's segment (Question.category). Question names, option values and profile slugs are never changed.
//
//   mongodb=<connection string> node scripts/profile-gate-questions.js --origin www.turn2opinion.com            # dry run
//   mongodb=<connection string> node scripts/profile-gate-questions.js --origin www.turn2opinion.com --apply    # write (backup in logs/)
//   mongodb=<connection string> node scripts/profile-gate-questions.js --rollback logs/profile-gate-questions-….json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const catsOf = (c) => (Array.isArray(c) ? c : String(c || "").split(",")).map((x) => String(x).trim()).filter(Boolean);
const namesOf = (pages) => (Array.isArray(pages) ? pages : []).flatMap((pg) => (Array.isArray(pg) ? pg.slice(1) : []));

/**
 * The changes to make. profiles: [{ _id, slug, category, pages }], questions: [{ _id, name, parent, category }].
 * Returns { profiles: [{ _id, slug, category, pages (new), added: [{ parent, before }] }],
 *           questions: [{ _id, name, category (new), added: [segment] }], missing: [{ slug, category, parent }] }
 * A parent asked in another profile of the same segment is fine (the question screen reads that answer) and is left
 * alone. A parent that does not exist is reported in `missing`, never invented.
 */
export function planGates(profiles, questions) {
    const byName = new Map();
    for (const q of questions) if (q && q.name && !byName.has(q.name)) byName.set(q.name, q);
    const asked = new Map(); // segment -> names asked in any of its profiles
    for (const p of profiles) for (const c of catsOf(p.category)) {
        if (!asked.has(c)) asked.set(c, new Set());
        namesOf(p.pages).forEach((n) => asked.get(c).add(n));
    }
    const outP = [], outQ = new Map(), missing = [];
    for (const p of profiles) {
        const segs = catsOf(p.category);
        let pages = (p.pages || []).map((pg) => (Array.isArray(pg) ? [...pg] : pg));
        const added = [];
        // a parent put in can itself be a follow-up of a missing question: repeat until nothing changes
        for (let round = 0; round < 5; round++) {
            let changed = false;
            for (const pg of pages) {
                if (!Array.isArray(pg)) continue;
                for (let i = 1; i < pg.length; i++) {
                    const q = byName.get(pg[i]);
                    const pn = q && typeof q.parent === "string" ? q.parent.trim() : "";
                    if (!pn) continue;
                    const here = new Set(namesOf(pages));
                    if (here.has(pn) || segs.every((c) => asked.get(c)?.has(pn))) continue;
                    const pq = byName.get(pn);
                    if (!pq) {
                        if (!missing.some((m) => m.slug === p.slug && m.parent === pn)) missing.push({ slug: p.slug, category: p.category, parent: pn });
                        continue;
                    }
                    pg.splice(i, 0, pn);
                    added.push({ parent: pn, before: q.name });
                    segs.forEach((c) => asked.get(c)?.add(pn));
                    const want = segs.filter((c) => !catsOf(pq.category).includes(c));
                    if (want.length) {
                        const cur = outQ.get(pn) || { _id: pq._id, name: pn, category: catsOf(pq.category), added: [] };
                        want.forEach((c) => { if (!cur.category.includes(c)) { cur.category.push(c); cur.added.push(c); } });
                        outQ.set(pn, cur);
                    }
                    changed = true;
                    i++;
                }
            }
            if (!changed) break;
        }
        if (added.length) outP.push({ _id: p._id, slug: p.slug, category: p.category, pages, added });
    }
    return { profiles: outP, questions: [...outQ.values()], missing };
}

async function main() {
    const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
    const has = (k) => process.argv.includes(k);
    const origin = arg("--origin");
    const rollback = arg("--rollback");
    if (!process.env.mongodb || (!origin && !rollback)) {
        console.error("Usage: mongodb=<connection string> node scripts/profile-gate-questions.js --origin <host> [--apply] | --rollback <backup file>");
        process.exit(1);
    }
    const { default: mongoose } = await import("mongoose");
    await mongoose.connect(process.env.mongodb);
    const db = mongoose.connection.db;
    const P = db.collection("Profile"), Q = db.collection("Question");
    if (rollback) {
        const b = JSON.parse(fs.readFileSync(rollback, "utf8"));
        for (const p of b.profiles) await P.updateOne({ _id: new mongoose.Types.ObjectId(p._id) }, { $set: { pages: p.pages } });
        for (const q of b.questions) await Q.updateOne({ _id: new mongoose.Types.ObjectId(q._id) }, { $set: { category: q.category } });
        console.log(`Rolled back ${b.profiles.length} profile(s) and ${b.questions.length} question(s).`);
        return mongoose.disconnect();
    }
    const profiles = await P.find({ origin, isDeleted: { $ne: true } }, { projection: { slug: 1, category: 1, pages: 1 } }).toArray();
    const questions = await Q.find({ origin, isDeleted: { $ne: true } }, { projection: { name: 1, parent: 1, category: 1 } }).toArray();
    const plan = planGates(profiles, questions);
    for (const p of plan.profiles) p.added.forEach((a) => console.log(`profile ${String(p.category).padEnd(6)} ${p.slug}: add ${a.parent} before ${a.before}`));
    for (const q of plan.questions) console.log(`question ${q.name}: tag for ${q.added.join(", ")}`);
    for (const m of plan.missing) console.log(`not found: ${m.parent} (asked before follow-ups in ${m.category} ${m.slug}), left alone`);
    if (!plan.profiles.length && !plan.questions.length) console.log("Nothing to change.");
    else if (has("--apply")) {
        const before = {
            profiles: plan.profiles.map((p) => ({ _id: String(p._id), slug: p.slug, pages: profiles.find((x) => String(x._id) === String(p._id)).pages })),
            questions: plan.questions.map((q) => ({ _id: String(q._id), name: q.name, category: questions.find((x) => String(x._id) === String(q._id)).category }))
        };
        const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "logs");
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, `profile-gate-questions-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
        fs.writeFileSync(file, JSON.stringify(before, null, 2));
        for (const p of plan.profiles) await P.updateOne({ _id: p._id }, { $set: { pages: p.pages } });
        for (const q of plan.questions) await Q.updateOne({ _id: q._id }, { $set: { category: q.category } });
        console.log(`Changed ${plan.profiles.length} profile(s) and ${plan.questions.length} question(s). Backup: ${file}`);
    } else console.log("Dry run: nothing written. Add --apply to write.");
    await mongoose.disconnect();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
