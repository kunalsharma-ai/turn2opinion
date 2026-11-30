import { test } from "node:test";
import assert from "node:assert/strict";
import { surveyAnswers } from "../app/utils/surveyAnswers.js";

test("keeps only the survey's own answered questions and their specify text", () => {
    const out = surveyAnswers(["q1", "q2", "q3", "age"], {
        q1: "yes", q2: "", q3: ["a", "others"], q3_specify: "mine", age: 30, respID: "r1", gender: "male"
    });
    assert.deepEqual(out, { q1: "yes", q3: ["a", "others"], q3_specify: "mine" });
});

test("empty input gives no answers", () => {
    assert.deepEqual(surveyAnswers(null, { a: 1 }), {});
    assert.deepEqual(surveyAnswers(["a"], {}), {});
    assert.deepEqual(surveyAnswers(["a"], { a: [] }), {});
});
