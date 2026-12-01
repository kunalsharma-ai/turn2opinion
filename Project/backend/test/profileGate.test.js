// Issue #72: scripts/profile-gate-questions.js puts a follow-up's missing parent question into the profile.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { planGates } from "../scripts/profile-gate-questions.js";

const bank = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`../scripts/question-bank-t2o/${f}`, import.meta.url))));

test("the 25 Nov bank: Health gets its gate question for Consumers and Teens, Teen food gets food11", () => {
    const plan = planGates(bank("Profile.json.gz"), bank("Question.json.gz"));
    const added = plan.profiles.flatMap((p) => p.added.map((a) => `${[].concat(p.category).join(",")} ${p.slug}: ${a.parent} before ${a.before}`)).sort();
    assert.deepEqual(added, [
        "b2c health: physically-challendged before disabled",
        "minor health: physically-challendged before disabled",
        "minor lifestyle-food: food11 before food12"
    ]);
    const teenHealth = plan.profiles.find((p) => p.slug === "health" && [].concat(p.category).includes("minor"));
    assert.deepEqual(teenHealth.pages[0].slice(0, 3), ["health", "physically-challendged", "disabled"]);
    const tags = Object.fromEntries(plan.questions.map((q) => [q.name, q.added]));
    assert.deepEqual(tags, { "physically-challendged": ["minor"], food11: ["minor"] });
    assert.deepEqual(plan.missing, []);
});

test("parents asked in another profile of the same segment are left alone; unknown parents are reported", () => {
    const profiles = [
        { _id: 1, slug: "basic", category: "b2c", pages: [["basic", "relationship"]] },
        { _id: 2, slug: "kids", category: "b2c", pages: [["kids", "children-num", "ghost-child"]] }
    ];
    const questions = [
        { _id: 10, name: "relationship", parent: "", category: ["b2c"] },
        { _id: 11, name: "children-num", parent: "relationship", category: ["b2c"] },
        { _id: 12, name: "ghost-child", parent: "ghost", category: ["b2c"] }
    ];
    const plan = planGates(profiles, questions);
    assert.deepEqual(plan.profiles, []);
    assert.deepEqual(plan.missing, [{ slug: "kids", category: "b2c", parent: "ghost" }]);
});

test("a chain of missing parents is added in order, and nothing is renamed", () => {
    const profiles = [{ _id: 1, slug: "x", category: ["minor"], pages: [["x", "c"]] }];
    const questions = [
        { _id: 1, name: "a", parent: "", category: "b2c" },
        { _id: 2, name: "b", parent: "a", category: ["b2c", "minor"] },
        { _id: 3, name: "c", parent: "b", category: ["minor"] }
    ];
    const plan = planGates(profiles, questions);
    assert.deepEqual(plan.profiles[0].pages, [["x", "a", "b", "c"]]);
    // only "a" needs the Teen tag ("b" already has it)
    assert.deepEqual(plan.questions.map((q) => [q.name, q.category]), [["a", ["b2c", "minor"]]]);
});
