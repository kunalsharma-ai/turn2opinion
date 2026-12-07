// The profile completion count worked out in Node (utils/profileStatus.js) gives what the aggregation gave
// (statusPipeline in controller/Profile.js), from three indexed reads instead of a scan per question.
import test from "node:test";
import assert from "node:assert/strict";
import { computeStatus, profileQuestionNames, roundHalfEven, profileStatus } from "../app/utils/profileStatus.js";
import { askableQuestions } from "../app/controller/Profile.js";
import { clearMemo } from "../app/utils/memo.js";

const Q = (id, name, parent) => ({ _id: String(id).padStart(4, "0"), name, ...(parent !== undefined ? { parent } : {}) });

test("page titles are not questions; names are trimmed and lower case", () => {
    assert.deepEqual(profileQuestionNames({ pages: [["About you", "Gender ", "DOB"], ["Home", "rural"], "not a page"] }), ["gender", "dob", "rural"]);
});

test("rounding is half to even, like Mongo's $round", () => {
    assert.equal(roundHalfEven(12.5), 12);
    assert.equal(roundHalfEven(13.5), 14);
    assert.equal(roundHalfEven(66.66666), 67);
    assert.equal(roundHalfEven(100), 100);
});

test("filled over applicable, follow-ups apply only once every ancestor is answered", () => {
    const profiles = [{ slug: "basic", pages: [["t", "gender", "dob", "kids", "kids-age", "kids-school"]] }];
    const questions = [Q(1, "gender"), Q(2, "dob", null), Q(3, "kids", ""), Q(4, "kids-age", "kids"), Q(5, "kids-school", "kids-age")];
    // nothing answered: gender, dob, kids apply (3); follow-ups wait for their parents
    assert.deepEqual(computeStatus(profiles, questions, [], true), { basic: { completion: 0, pending: ["gender", "dob", "kids"] } });
    // kids answered: kids-age applies; kids-school waits for kids-age
    assert.deepEqual(computeStatus(profiles, questions, ["Gender", " kids "]), { basic: 50 });
    assert.deepEqual(computeStatus(profiles, questions, ["gender", "kids", "kids-age"], true), { basic: { completion: 60, pending: ["dob", "kids-school"] } });
    assert.deepEqual(computeStatus(profiles, questions, ["gender", "dob", "kids", "kids-age", "kids-school"]), { basic: 100 });
});

test("a parent the member is never asked does not hold its follow-up back; cycles end", () => {
    const profiles = [{ slug: "p", pages: [["t", "a", "b"]] }];
    // "a"'s parent is not an askable question; "b" and "c" are each other's parent
    const questions = [Q(1, "a", "not-asked"), Q(2, "b", "c"), Q(3, "c", "b")];
    assert.deepEqual(computeStatus(profiles, questions, []), { p: 0 });
    assert.deepEqual(computeStatus(profiles, questions, ["a"], true), { p: { completion: 100, pending: [] } });
    assert.deepEqual(computeStatus(profiles, questions, ["b", "c"], true), { p: { completion: 50, pending: ["a"] } });
});

test("one question per name, the first by _id", () => {
    const profiles = [{ slug: "p", pages: [["t", "x", "x"]] }];
    // the first "x" has no parent; a later duplicate with a parent is ignored
    assert.deepEqual(computeStatus(profiles, [Q(1, "x"), Q(2, "x", "y"), Q(3, "y")], []), { p: 0 });
    assert.deepEqual(computeStatus(profiles, [Q(1, "x"), Q(2, "x", "y"), Q(3, "y")], ["x"]), { p: 100 });
});

test("ancestors follow every askable question with the parent's name", () => {
    const profiles = [{ slug: "p", pages: [["t", "c", "d"]] }];
    // "c" -> "b"; there are two "b" questions with different parents: both chains count
    const questions = [Q(1, "b", "a1"), Q(2, "b", "a2"), Q(3, "c", "b"), Q(4, "a1"), Q(5, "a2"), Q(6, "d")];
    assert.deepEqual(computeStatus(profiles, questions, ["b", "a1", "d"]), { p: 100 });
    assert.deepEqual(computeStatus(profiles, questions, ["b", "a1", "a2", "d"], true), { p: { completion: 50, pending: ["c"] } });
});

test("profiles with the same slug add up; empty profiles are left out; no profile is []", () => {
    const questions = [Q(1, "a"), Q(2, "b"), Q(3, "c")];
    const profiles = [
        { slug: "s", pages: [["t", "a", "b"]] },
        { slug: "s", pages: [["t", "c", "a"]] },
        { slug: "empty", pages: [["t", "not-a-question"]] },
        { slug: "none", pages: [] }
    ];
    // s: a, b, c, a -> 4 questions, answered a, a -> 50
    assert.deepEqual(computeStatus(profiles, questions, ["a"]), { s: 50 });
    assert.deepEqual(computeStatus([{ slug: "empty", pages: [["t", "zzz"]] }], questions, []), []);
    assert.deepEqual(computeStatus([], questions, []), []);
});

test("nothing applies: 100 once every question has a saved answer, else 0 (issue #72)", () => {
    const profiles = [{ slug: "health", pages: [["t", "h1", "h2"]] }];
    const questions = [Q(1, "h1", "gate"), Q(2, "h2", "gate"), Q(3, "gate")];
    assert.deepEqual(computeStatus(profiles, questions, ["h1"]), { health: 0 });
    assert.deepEqual(computeStatus(profiles, questions, ["h1", "h2"], true), { health: { completion: 100, pending: [] } });
});

test("half way is rounded to even: 1 of 8 is 12", () => {
    const names = ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8"];
    const profiles = [{ slug: "p", pages: [["t", ...names]] }];
    assert.deepEqual(computeStatus(profiles, names.map((n, i) => Q(i, n)), ["q1"]), { p: 12 });
});

test("profileStatus reads the profiles, the askable questions and the member's answers once each", async () => {
    clearMemo("bank:");
    const calls = [];
    const chain = (rows) => ({ sort: () => chain(rows), lean: async () => rows });
    const models = {
        Profile: { find: (f, p) => (calls.push(["Profile", f, p]), chain([{ slug: "basic", pages: [["t", "gender"]] }])) },
        Question: { find: (f, p) => (calls.push(["Question", f, p]), chain([Q(1, "gender")])) },
        Answer: { find: (f, p) => (calls.push(["Answer", f, p]), chain([{ question: "gender" }])) }
    };
    const args = { userID: "u1", category: "minor", origin: "www.turn2opinion.com", askable: askableQuestions };
    assert.deepEqual(await profileStatus(args, models), { basic: 100 });
    const of = (m) => calls.find((c) => c[0] === m)[1];
    assert.deepEqual(calls.map((c) => c[0]).sort(), ["Answer", "Profile", "Question"]);
    assert.deepEqual(of("Profile"), { isActive: true, isDeleted: false, category: "minor", origin: "www.turn2opinion.com" });
    assert.deepEqual(of("Question"), askableQuestions("minor", "www.turn2opinion.com"));
    assert.deepEqual(of("Answer"), { user: "u1" });
    // the askable questions of a segment and brand are kept for a minute
    await profileStatus({ ...args, detail: true }, models);
    assert.deepEqual(calls.slice(3).map((c) => c[0]).sort(), ["Answer", "Profile"]);
    clearMemo("bank:");
});
