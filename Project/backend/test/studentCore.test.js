// The rules of the student questions (app/student/core.js + bank.json). The same file runs on all three panels. No database.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as core from "../app/student/core.js";

const q = core.question;
const on = core.cleanSetting({ enabled: true });
const labels = (name, a, s = on) => core.options(q(name), a, s).map((o) => o.label);
const LEVELS = q("student-level").list;
const college = { country: ["IN"], "student-level": [LEVELS[3]] };

test("every question has a closed list, and every follow-up hangs on a question of this set", () => {
    assert.equal(core.QUESTIONS.length, 44);
    for (const x of core.QUESTIONS) {
        assert.match(x.name, /^student-[a-z-]+$/);
        assert.ok(["select", "multiselect"].includes(x.type));
        assert.ok(x.list || x.src, x.name);
        for (const n of core.needsOf(x)) assert.ok(q(n), `${x.name} needs ${n}`);
        for (const [n, want] of x.when || []) if (want !== "*" && q(n).list) for (const v of want) assert.ok(v === "others" || q(n).list.includes(v), `${x.name}: ${v}`);
    }
    assert.deepEqual(core.pages().flatMap((p) => p.slice(1)).sort(), core.QUESTIONS.map((x) => x.name).sort());
});

test("nothing about work, company or personal income is asked", () => {
    for (const x of core.QUESTIONS) assert.doesNotMatch(x.label, /company|website|personal income|your (own )?salary/i);
    for (const n of ["personal-income", "industry", "orgwebsite", "orgsize", "organization-revenue", "patient-orgsize", "experience-patient"]) assert.ok(core.isHiddenForStudents(n), n);
    assert.ok(!core.isHiddenForStudents("household-income"));
    assert.ok(!core.isHiddenForStudents("empstat"));
});

test("level decides the questions: school, college and exam each have their own", () => {
    const asked = (a) => core.progress(a, on).names;
    const school = asked({ country: ["IN"], "student-level": [LEVELS[0]] });
    assert.ok(school.includes("student-school") && school.includes("student-board") && !school.includes("student-university"));
    const col = asked(college);
    assert.ok(col.includes("student-university") && col.includes("student-degree") && !col.includes("student-school") && !col.includes("student-field"));
    const exam = asked({ country: ["IN"], "student-level": [LEVELS[7]] });
    assert.ok(exam.includes("student-exam") && !exam.includes("student-university"));
});

test("degree, field, branch and subjects follow each other; a degree with one field is not asked twice", () => {
    for (const level of LEVELS.slice(1, 7)) {
        const a = { country: ["IN"], "student-level": [level] };
        const degrees = labels("student-degree", a);
        assert.ok(degrees.length > 20, level);
        assert.equal(degrees.at(-1), "Other");
        for (const d of degrees.slice(0, -1)) {
            const b = { ...a, "student-degree": [d] };
            const full = core.withDerived(b, on);
            const fields = core.choices(q("student-field"), full, on);
            assert.ok(fields.length, d);
            for (const f of fields) {
                const c = core.withDerived({ ...b, "student-field": [f] }, on);
                const branches = core.choices(q("student-branch"), c, on);
                assert.ok(branches.length, `${d} ${f}`);
                for (const br of branches) assert.ok(labels("student-subjects", { ...c, "student-branch": [br] }).length > 3, `${d} ${f} ${br}`);
            }
        }
    }
    const phys = { ...college, "student-degree": ["Bachelor of Science in Physics"] };
    if (labels("student-degree", college).includes("Bachelor of Science in Physics")) {
        assert.deepEqual(labels("student-field", phys), []);
        assert.ok(core.withDerived(phys, on)["student-field"]);
    }
});

test("lists follow the member's country, and every country can answer", () => {
    const uni = (c) => labels("student-university", { ...college, country: [c] });
    assert.equal(uni("IN")[0], "University of Delhi");
    assert.ok(uni("US").length > 500 && !uni("US").includes("University of Delhi"));
    for (const c of ["in", "FR", "JP", "NP", "BD", "PK", "LK", "XX", ""]) {
        for (const n of ["student-university", "student-last-school"]) assert.ok(labels(n, { ...college, country: [c] }).includes("Other"), `${n} ${c}`);
        for (const n of ["student-board", "student-class"]) assert.ok(labels(n, { country: [c], "student-level": [LEVELS[0]] }).length > 1, `${n} ${c}`);
        assert.ok(labels("student-exam", { country: [c], "student-level": [LEVELS[7]] }).length > 2);
    }
});

test("Other needs a text, without links, mails or numbers; a text that is in the list becomes that answer", () => {
    assert.equal(core.badText("दिल्ली पब्लिक स्कूल"), ""); // any script
    const u = q("student-university");
    assert.match(core.check(u, ["others"], "", college, on).error, /write your answer/);
    for (const bad of ["a", "see www.x.com", "me@example.invalid", "98765 43210 11", "<b>x</b>", "x".repeat(81)]) assert.ok(core.check(u, ["others"], bad, college, on).error, bad);
    assert.deepEqual(core.check(u, ["others"], " My  New College ", college, on), { value: ["others"], specify: "My New College" });
    assert.deepEqual(core.check(u, ["others"], "university of delhi", college, on), { value: ["University of Delhi"], specify: "" });
    // the patient and caregiver sections send the typed text as the answer
    assert.deepEqual(core.check(u, "My New College", "My New College", college, on), { value: ["others"], specify: "My New College" });
    assert.ok(core.check(u, ["Harvard University"], "", college, on).error, "another country's university is refused");
});

test("several answers: the most there can be, and None alone", () => {
    const d = q("student-devices");
    assert.ok(core.check(d, ["Smartphone", "None of these"], "", {}, on).error);
    assert.ok(core.check(d, ["Smartphone", "Tablet", "Laptop", "Desktop computer", "A device shared with family"], "", {}, on).error);
    assert.deepEqual(core.check(d, ["Smartphone", "Laptop"], "", {}, on).value, ["Smartphone", "Laptop"]);
    assert.ok(core.check(q("student-level"), [LEVELS[0], LEVELS[1]], "", {}, on).error);
});

test("a save empties what no longer applies, refuses what is not in a list, and leaves every other answer alone", () => {
    const saved = { ...college, "student-university": ["University of Delhi"], "student-degree": ["Bachelor of Commerce (BCom)"], "student-study-year": ["2nd year"] };
    const out = core.cleanSave(saved, { "student-level": LEVELS[0], empstat: "student", education: "Graduate" }, on);
    assert.deepEqual(out["student-university"], []);
    assert.deepEqual(out["student-degree"], []);
    assert.deepEqual(out["student-study-year"], []);
    assert.equal(out.education, "Graduate");
    assert.throws(() => core.cleanSave(college, { "student-university": "Hogwarts" }, on), /choose an answer from the list/);
    assert.deepEqual(core.cleanSave({}, { "student-level": LEVELS[0], gender: "male" }, on, { student: false }), { gender: "male" });
});

test("switched-off questions and MADP's own wording", () => {
    const s = core.cleanSetting({ enabled: true, off: ["student-coaching", "nope"], labels: { "student-level": "What do you study?" } });
    assert.ok(!core.pages(s).flat().includes("student-coaching"));
    assert.deepEqual(core.options(q("student-coaching"), college, s), []);
    assert.equal(core.definition(q("student-level"), s).label, "What do you study?");
});

test("typed answers are counted per list and never name a member; an added one joins only its own list", () => {
    const m = (country, text) => ({ answers: { ...college, country: [country], "student-university": ["others"], "student-university_specify": [text] } });
    const rows = core.typedAnswers([m("IN", "New College"), m("IN", "new college"), m("NP", "New College")], on);
    assert.deepEqual(rows.map((r) => [r.scope, r.members]), [["IN", 2], ["NP", 1]]);
    assert.ok(!JSON.stringify(rows).includes("user"));
    const s = core.cleanSetting({ enabled: true, added: [{ question: "student-university", scope: "IN", label: "New College" }] });
    assert.ok(labels("student-university", college, s).includes("New College"));
    assert.ok(!labels("student-university", { ...college, country: ["NP"] }, s).includes("New College"));
    assert.equal(core.typedAnswers([m("IN", "New College")], core.cleanSetting({ rejected: [{ question: "student-university", scope: "IN", label: "NEW college" }] })).length, 0);
});
