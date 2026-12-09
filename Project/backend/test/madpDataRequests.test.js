// MADP Data requests on this panel: a member files a delete / deactivate request (POST /api/v1/auth/delete, the
// same call as the MFR backend) and MADP lists, opens and decides it through the admin API
// (admin.data_requests). Nothing is deleted. Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017.
// Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_datareq_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const MADP_A = "11111111-1111-4111-8111-111111111111";

let up = false, server, url, token, A, models, ids = {};

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    models = await import("../app/model/index.js");
    A = await import("../app/member/accountActions.js");
    const { generate } = await import("../app/utils/token.js");
    const { default: adminRouter } = await import("../app/admin/routes.js");
    const col = models.User.collection;
    const password = await bcrypt.hash("Secret#123", 10);
    const admin = await col.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    const mina = await col.insertOne({ origin: ORIGIN, role: "user", name: { first: "Mina", last: "Member" }, mail: "mina@example.invalid", category: "b2c", password, isDeleted: false });
    const other = await col.insertOne({ origin: OTHER, role: "user", name: { first: "Other" }, mail: "x@example.invalid", category: "b2c", password, isDeleted: false });
    Object.assign(ids, { mina: String(mina.insertedId), other: String(other.insertedId) });
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
    const app = express();
    app.use((req, res, next) => { req.origin = req.headers.host; next(); });
    app.use("/api/v1/admin", adminRouter);
    server = app.listen(0);
    url = `http://127.0.0.1:${server.address().port}/api/v1/admin`;
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const call = (path, { method = "GET", body } = {}) =>
    fetch(`${url}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "x-madp-origin": ORIGIN, "x-madp-actor": MADP_A, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

test("the page's action codes", async () => {
    const { parseAction } = await import("../app/member/accountActions.js");
    assert.deepEqual(parseAction(30), { kind: "deactivate", days: 30 });
    assert.deepEqual(parseAction("-1"), { kind: "hold", days: null });
    assert.deepEqual(parseAction("Delete"), { kind: "delete", days: null });
    assert.equal(parseAction(45), null);
    assert.equal(parseAction("wipe"), null);
});

test("a member files a request with their password; a second open one is refused", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const me = { _id: ids.mina };
    await assert.rejects(A.fileAccountAction(me, ORIGIN, { action: "Delete", password: "wrong" }), { status: 400, code: "password" });
    await assert.rejects(A.fileAccountAction(me, ORIGIN, { action: "Delete" }), { status: 400, code: "password" });
    await assert.rejects(A.fileAccountAction(me, ORIGIN, { id: ids.other, action: "Delete", password: "Secret#123" }), { status: 403 });
    await assert.rejects(A.fileAccountAction({ _id: ids.other }, ORIGIN, { action: "Delete", password: "Secret#123" }), { status: 403 }); // other brand
    await assert.rejects(A.fileAccountAction({ _id: "x", isApp: true }, ORIGIN, { action: "Delete", password: "Secret#123" }), { status: 403 });
    const r = await A.fileAccountAction(me, ORIGIN, { id: ids.mina, action: "Delete", password: "Secret#123" });
    assert.equal(r.kind, "delete");
    assert.equal(r.status, "requested");
    ids.req = r.requestId;
    await assert.rejects(A.fileAccountAction(me, ORIGIN, { action: "Delete", password: "Secret#123" }), { status: 409 });
    const d = await A.fileAccountAction(me, ORIGIN, { action: 60, password: "Secret#123" });
    assert.equal(d.days, 60);
    ids.deact = d.requestId;
    const mine = await A.myRequests(me, ORIGIN);
    assert.equal(mine.length, 2);
    assert.equal(mine[0].adminNote, undefined);
});

test("MADP lists, opens and decides a request; nothing is deleted", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const l = await call("/data-requests");
    assert.equal(l.status, 200);
    assert.equal(l.body.data.total, 2);
    const item = l.body.data.items.find((x) => x.id === ids.req);
    assert.equal(item.member.name, "Mina M.");
    assert.notEqual(item.member.email, "mina@example.invalid"); // masked
    const g = await call(`/data-requests/${ids.req}`);
    assert.equal(g.status, 200);
    assert.deepEqual(g.body.data.blockers, { openRewards: 0, holds: 0 });
    assert.equal((await call(`/data-requests/${ids.req}/decision`, { method: "POST", body: { status: "approved" } })).status, 400); // reason
    assert.equal((await call(`/data-requests/${ids.req}/decision`, { method: "POST", body: { status: "done", reason: "skip ahead" } })).status, 409);
    const ok = await call(`/data-requests/${ids.req}/decision`, { method: "POST", body: { status: "approved", reason: "Checked, nothing open" } });
    assert.equal(ok.status, 200);
    assert.deepEqual([ok.body.data.before, ok.body.data.after], ["requested", "approved"]);
    const done = await call(`/data-requests/${ids.req}/decision`, { method: "POST", body: { status: "done", reason: "Carried out by support", note: "Your account was closed." } });
    assert.equal(done.status, 200);
    const after = await call(`/data-requests/${ids.req}`);
    assert.equal(after.body.data.open, false);
    assert.equal(after.body.data.adminNote, "Carried out by support");
    assert.deepEqual(after.body.data.history.map((h) => h.status), ["requested", "approved", "done"]);
    assert.equal(after.body.data.history[2].by, `madp:${MADP_A}`);
    assert.equal(await models.User.collection.countDocuments({ _id: new mongoose.Types.ObjectId(ids.mina) }), 1);
    assert.equal((await call("/data-requests")).body.data.total, 1); // open only by default
    assert.equal((await call("/data-requests?status=all")).body.data.total, 2);
    assert.equal((await call("/data-requests?status=done")).body.data.total, 1);
    assert.equal((await call("/data-requests/abc")).status, 404);
});

test("contract discovery declares admin.data_requests", async () => {
    const { discoveryFor } = await import("../app/utils/madpContract.js");
    assert.ok(discoveryFor(ORIGIN).capabilities.includes("admin.data_requests"));
    const { ADMIN_CAPABILITIES } = await import("../app/admin/routes.js");
    assert.ok(ADMIN_CAPABILITIES.includes("admin.data_requests"));
});
