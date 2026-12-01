// Issue #77: a credited profile stays complete in the member's profile list.
import test from "node:test";
import assert from "node:assert/strict";
import { keepCredited } from "../app/utils/profileRewards.js";

test("a credited profile counted under 100% is shown complete", () => {
    const out = keepCredited({ basic: { completion: 92, pending: ["rural"] }, educational: { completion: 40, pending: ["education"] } }, ["basic"]);
    assert.deepEqual(out.basic, { completion: 100, pending: [] });
    assert.deepEqual(out.educational, { completion: 40, pending: ["education"] });
});

test("a credited profile missing from the count is complete; nothing else changes", () => {
    assert.deepEqual(keepCredited({}, ["basic"]), { basic: { completion: 100, pending: [] } });
    assert.deepEqual(keepCredited({ basic: { completion: 100, pending: [] } }, ["basic", "", null]), { basic: { completion: 100, pending: [] } });
    assert.deepEqual(keepCredited(null, []), {});
    assert.deepEqual(keepCredited([], ["x"]), { x: { completion: 100, pending: [] } });
});
