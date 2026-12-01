// Issue #75: the profile completion count only counts what the question screen can ask the member.
import test from "node:test";
import assert from "node:assert/strict";
import { askableQuestions, statusPipeline } from "../app/controller/Profile.js";

const stage = (pipe, key, pred = () => true) => pipe.find((s) => s[key] && pred(s[key]));

test("questions are the member's own: active, not deleted, this brand and segment, one per name", () => {
    assert.deepEqual(askableQuestions("minor", "www.turn2opinion.com"), { isActive: { $ne: false }, isDeleted: { $ne: true }, category: "minor", origin: "www.turn2opinion.com" });
    const pipe = statusPipeline("u1", "minor", "www.turn2opinion.com");
    const q = stage(pipe, "$lookup", (l) => l.from === "Question");
    assert.equal(q.$lookup.pipeline[0].$match.category, "minor");
    assert.equal(q.$lookup.pipeline[0].$match.origin, "www.turn2opinion.com");
    assert.ok(q.$lookup.pipeline.some((s) => s.$group && s.$group._id === "$name"));
    const g = stage(pipe, "$graphLookup");
    assert.deepEqual(g.$graphLookup.restrictSearchWithMatch, askableQuestions("minor", "www.turn2opinion.com"));
});

test("page titles are not questions", () => {
    const names = stage(statusPipeline("u1", "minor", "o"), "$addFields", (a) => a.questionNames && a.questionNames.$reduce);
    assert.deepEqual(names.$addFields.questionNames.$reduce.in.$concatArrays[1], { $slice: ["$$this", 1, 100000] });
});

test("detail adds the pending questions; the plain count is unchanged in shape", () => {
    const last = (d) => statusPipeline("u1", "b2c", "o", d).at(-2).$group.data.$push.v;
    assert.equal(last(false), "$completion");
    assert.deepEqual(last(true), { completion: "$completion", pending: "$pending" });
});
