// The question bank cache (utils/memo.js) and opt-in list paging (utils/paginate.js).
import test from "node:test";
import assert from "node:assert/strict";
import { memo, clearMemo } from "../app/utils/memo.js";
import { paginate, pageParams } from "../app/utils/paginate.js";

test("memo runs the lookup once for a burst of calls and keeps the value", async () => {
    clearMemo();
    let runs = 0;
    const fn = async () => (++runs, [1, 2]);
    const [a, b] = await Promise.all([memo("k", 1000, fn), memo("k", 1000, fn)]);
    assert.equal(runs, 1);
    assert.deepEqual(a, b);
    await memo("k", 1000, fn);
    assert.equal(runs, 1);
    clearMemo("k");
    await memo("k", 1000, fn);
    assert.equal(runs, 2);
});

test("memo does not keep a failure, an expired value or a value keep() refuses", async () => {
    clearMemo();
    let runs = 0;
    await assert.rejects(memo("f", 1000, async () => { runs++; throw new Error("db down"); }));
    assert.equal(await memo("f", 1000, async () => (++runs, "ok")), "ok");
    assert.equal(runs, 2);
    await memo("t", 0, async () => runs++);
    await memo("t", 0, async () => runs++);
    assert.equal(runs, 4);
    const keep = (v) => v.length <= 2;
    await memo("big", 1000, async () => (runs++, [1, 2, 3]), { keep });
    await memo("big", 1000, async () => (runs++, [1, 2, 3]), { keep });
    assert.equal(runs, 6);
});

test("clearMemo(prefix) clears only that prefix", async () => {
    clearMemo();
    let runs = 0;
    await memo("bank:a", 1000, async () => runs++);
    await memo("other", 1000, async () => runs++);
    clearMemo("bank:");
    await memo("bank:a", 1000, async () => runs++);
    await memo("other", 1000, async () => runs++);
    assert.equal(runs, 3);
});

test("no ?limit= answers the whole list, as before", () => {
    const list = [1, 2, 3];
    assert.equal(paginate({ query: {} }, list), list);
    assert.equal(paginate({ query: { limit: "0" } }, list), list);
    assert.equal(pageParams({ limit: "abc" }), null);
});

test("?limit=&page= or &skip= pages the list, ?q= searches labels, the total goes in X-Total-Count", () => {
    const headers = {};
    const req = (query) => ({ query, res: { set: (k, v) => (headers[k] = v) } });
    const list = ["Delhi", "New Delhi", "Mumbai", "Pune", "Delhi Cantt"].map((label) => ({ label, value: label }));
    assert.deepEqual(paginate(req({ limit: "2" }), list).map((x) => x.label), ["Delhi", "New Delhi"]);
    assert.equal(headers["X-Total-Count"], "5");
    assert.deepEqual(paginate(req({ limit: "2", page: "2" }), list).map((x) => x.label), ["Mumbai", "Pune"]);
    assert.deepEqual(paginate(req({ limit: "2", skip: "4" }), list).map((x) => x.label), ["Delhi Cantt"]);
    assert.deepEqual(paginate(req({ limit: "10", q: "DELHI" }), list).map((x) => x.label), ["Delhi", "New Delhi", "Delhi Cantt"]);
    assert.equal(headers["X-Total-Count"], "3");
    assert.equal(pageParams({ limit: "99999" }).limit, 1000);
});
