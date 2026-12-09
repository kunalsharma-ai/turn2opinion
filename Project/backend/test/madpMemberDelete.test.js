// MADP Panel API Contract 1.3.0, admin.members.delete and admin.trash: delete a member (soft, restore within 30 days,
// permanent delete by a second admin) and the Archive of console content. Same answers as the MFR backend. Needs a
// MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_delete_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const ACTOR = "11111111-2222-4333-8444-555555555555";
const SECOND = "99999999-2222-4333-8444-555555555555";

let up = false, server, url, memberUrl, User, token, generate, col;
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const base = { origin: ORIGIN, role: "user", category: "b2c", gender: "Female", timezone: "Asia/Kolkata", isDeleted: false, isActive: true };
const member = async (first, extra = {}) =>
    String((await col.insertOne({ ...base, name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, phone: "+919876543210", createdAt: new Date(), ...extra })).insertedId);

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    ({ User } = await import("../app/model/index.js"));
    ({ generate } = await import("../app/utils/token.js"));
    const { default: adminRouter } = await import("../app/admin/routes.js");
    const { default: isAuthenticated } = await import("../app/utils/isAuthenticated.js");
    col = User.collection;
    const admin = await col.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
    const app = express();
    app.use((req, _res, next) => { req.origin = ORIGIN; next(); });
    app.use("/api/v1/admin", adminRouter);
    app.get("/api/v1/me", isAuthenticated, (req, res) => res.json({ status: "success" }));
    server = app.listen(0);
    const root = `http://127.0.0.1:${server.address().port}/api/v1`;
    url = `${root}/admin`;
    memberUrl = `${root}/me`;
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const call = (method, path, body, { actor = ACTOR, origin = ORIGIN } = {}) =>
    fetch(`${url}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "x-madp-origin": origin, "x-madp-actor": actor, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => ({ status: r.status, body: await r.json() }));
const del = (id, body, o) => call("POST", `/members/${id}/delete`, body, o);
const undel = (id, body, o) => call("POST", `/members/${id}/undelete`, body, o);
const purge = (id, body, o) => call("POST", `/members/${id}/purge`, body, o);

test("discovery declares every admin capability this panel serves, delete and trash included", async () => {
    const { discoveryFor } = await import("../app/utils/madpContract.js");
    const { ADMIN_CAPABILITIES } = await import("../app/admin/routes.js");
    const caps = discoveryFor(ORIGIN).capabilities;
    for (const c of ["admin.members.delete", "admin.trash", "admin.members.contact"]) assert.ok(caps.includes(c), c);
    for (const c of ADMIN_CAPABILITIES) assert.ok(caps.includes(c), `discovery lacks ${c}`);
});

test("delete hides the member, blocks the member API, and restore puts back the old status", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const id = await member("Dina", { memberStatus: "archived" });
    await mongoose.connection.db.collection("OTP").insertOne({ origin: ORIGIN, user: oid(id), channel: "email", code: "x" });
    const memberToken = generate({ _id: id, origin: ORIGIN });
    const me = () => fetch(memberUrl, { headers: { authorization: `Bearer ${memberToken}` } }).then((r) => r.status);
    assert.equal(await me(), 200);

    assert.equal((await del(id, {})).body.code, "reason_required");
    const d = await del(id, { reason: "Member asked in ticket THLP10033" });
    assert.equal(d.status, 200);
    assert.equal(d.body.data.before.status, "archived");
    assert.equal(d.body.data.after.status, "deleted");
    assert.ok(new Date(d.body.data.after.restoreUntil) > new Date(Date.now() + 29 * 864e5));
    assert.equal((await del(id, { reason: "Member asked again" })).body.code, "already_deleted");
    const u = await col.findOne({ _id: oid(id) });
    assert.equal(u.deletedBy, ACTOR);
    assert.equal(u.deletedFrom, "archived");
    assert.equal(await mongoose.connection.db.collection("OTP").countDocuments({ user: oid(id) }), 0, "no sign-in codes left");
    assert.equal(await me(), 401, "the member API signs a deleted member out");

    // hidden from the normal list and from audiences, shown with status=deleted and the restore date
    const list = await call("GET", "/members");
    assert.ok(!list.body.data.items.some((m) => m.id === id));
    const gone = await call("GET", "/members?status=deleted");
    const row = gone.body.data.items.find((m) => m.id === id);
    assert.equal(row.status, "deleted");
    assert.ok(row.restoreUntil);
    assert.ok(row.email.includes("*"), "masked without full=1");
    const { query } = await import("../app/admin/audiences.js");
    assert.equal(await User.countDocuments({ ...(await query(ORIGIN, {})), _id: oid(id) }), 0);

    const r = await undel(id, { reason: "Deleted by mistake" });
    assert.deepEqual(r.body.data, { before: { status: "deleted" }, after: { status: "archived" } });
    assert.equal((await undel(id, { reason: "Deleted by mistake" })).body.code, "not_deleted");
    const back = await col.findOne({ _id: oid(id) });
    assert.equal(back.deletedAt, undefined);
    assert.equal(await me(), 200);
});

test("sign-in with password answers that a deleted account does not exist", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const { User: userController } = await import("../app/controller/index.js");
    userController.request = { origin: ORIGIN };
    const id = await member("Lena");
    await del(id, { reason: "Duplicate sign-up" });
    await assert.rejects(() => userController.login({ mail: "lena@example.invalid", password: "whatever" }), /does not exist/i);
});

test("restore is refused after 30 days", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const id = await member("Eli");
    await del(id, { reason: "Duplicate sign-up" });
    await col.updateOne({ _id: oid(id) }, { $set: { deletedAt: new Date(Date.now() - 31 * 864e5) } });
    const r = await undel(id, { reason: "Too late now" });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "restore_window_over");
});

test("another brand's member can't be deleted", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const id = await member("Olu", { origin: OTHER });
    assert.equal((await del(id, { reason: "Not ours to delete" })).status, 404);
});

test("permanent delete: only deleted members, a second admin, and it leaves tombstones", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const db = mongoose.connection.db;
    const id = await member("Gus");
    await db.collection("Answer").insertOne({ origin: ORIGIN, user: id, question: "q1", answer: ["x"], isDeleted: false });
    await db.collection("Rewards").insertOne({ origin: ORIGIN, user: oid(id), category: "survey", points: 10 });
    await db.collection("SupportTicket").insertOne({ origin: ORIGIN, issueRaisedBy: { name: "Gus Demo", email: "gus@example.invalid" } });
    assert.equal((await purge(id, { reason: "Remove for good" })).body.code, "not_deleted");
    await del(id, { reason: "Duplicate sign-up" });
    const same = await purge(id, { reason: "Remove for good" });
    assert.equal(same.status, 409);
    assert.equal(same.body.code, "four_eyes");
    const p = await purge(id, { reason: "Remove for good" }, { actor: SECOND });
    assert.equal(p.status, 200);
    assert.deepEqual(p.body.data.after, { status: "purged" });
    assert.equal(p.body.data.removed.answers, 1);
    assert.equal(await col.countDocuments({ _id: oid(id) }), 0);
    assert.equal(await db.collection("Answer").countDocuments({ user: id }), 0);
    assert.equal(await db.collection("Rewards").countDocuments({ user: oid(id) }), 1, "the ledger keeps the id for accounting");
    const ticket = await db.collection("SupportTicket").findOne({ origin: ORIGIN, "issueRaisedBy.name": "Deleted member" });
    assert.ok(ticket && !String(ticket.issueRaisedBy.email).includes("gus"));
    const tomb = await db.collection("Tombstone").find({ user: id, origin: ORIGIN }).toArray();
    assert.deepEqual(tomb.map((x) => x.kind).sort(), ["answers", "member"]);
    assert.equal((await undel(id, { reason: "Gone for good" })).status, 404);
});

test("full=1 gives the full e-mail and phone (MADP sends it only for pii.view)", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const id = await member("Fay");
    const one = await call("GET", `/members/${id}?full=1`);
    assert.equal(one.body.data.email, "fay@example.invalid");
    assert.equal(one.body.data.phone, "+919876543210");
    const masked = await call("GET", `/members/${id}`);
    assert.notEqual(masked.body.data.email, "fay@example.invalid");
    const rows = await call("GET", "/members?q=fay@example.invalid&full=1");
    assert.equal(rows.body.data.items[0].email, "fay@example.invalid");
});

test("Archive of console content: delete, list, restore, and a second admin to purge", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const db = mongoose.connection.db;
    const a = String((await db.collection("Audience").insertOne({ origin: ORIGIN, name: "Delhi women", filter: {}, isDeleted: false, isActive: true })).insertedId);
    const live = String((await db.collection("Survey").insertOne({ origin: ORIGIN, name: "Live one", slug: "live-one", status: "active", isDeleted: false })).insertedId);
    assert.equal((await call("POST", `/trash/audience/${a}/delete`, {})).body.code, "reason_required");
    assert.equal((await call("POST", `/trash/survey/${live}/delete`, { reason: "Not needed now" })).body.code, "cannot_delete");
    assert.equal((await call("POST", `/trash/reward/${a}/delete`, { reason: "Not on this panel" })).body.code, "invalid_value");
    const d = await call("POST", `/trash/audience/${a}/delete`, { reason: "Old audience" });
    assert.equal(d.status, 200);
    assert.equal((await call("GET", "/audiences")).body.data.some?.((x) => String(x.id || x._id) === a) ?? false, false);
    const list = await call("GET", "/trash");
    assert.equal(list.body.data[0].id, a);
    assert.equal(list.body.data[0].label, "Delhi women");
    assert.deepEqual((await call("GET", "/trash?kind=reward")).body.data, []);
    assert.equal((await call("POST", `/trash/audience/${a}/restore`, { reason: "Needed after all" })).status, 200);
    await call("POST", `/trash/audience/${a}/delete`, { reason: "Old audience" });
    assert.equal((await call("POST", `/trash/audience/${a}/purge`, { reason: "Remove for good" })).body.code, "four_eyes");
    assert.equal((await call("POST", `/trash/audience/${a}/purge`, { reason: "Remove for good" }, { actor: SECOND })).status, 200);
    assert.equal(await db.collection("Audience").countDocuments({ _id: oid(a) }), 0);
});

const status = (id, body, o) => call("POST", `/members/${id}/status`, body, o);

test("hold or deactivate (suspend) signs the member out and reactivate lets them back in (9 Dec 2026)", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const id = await member("Hana");
    const memberToken = generate({ _id: id, origin: ORIGIN });
    const me = () => fetch(memberUrl, { headers: { authorization: `Bearer ${memberToken}` } }).then(async (r) => ({ status: r.status, body: await r.json() }));
    assert.equal((await me()).status, 200);

    assert.equal((await status(id, { action: "suspend" })).body.code, "reason_required");
    assert.equal((await status(id, { action: "nap", reason: "Member asked for a break" })).body.code, "bad_action");
    assert.notEqual((await status(id, { action: "suspend", reason: "Member asked for a break" }, { origin: OTHER })).status, 200);
    const s = await status(id, { action: "suspend", reason: "Member asked for a break" });
    assert.deepEqual(s.body.data, { before: { status: "active" }, after: { status: "suspended" } });
    const out = await me();
    assert.equal(out.status, 401);
    assert.equal(out.body.code, "account_inactive");
    assert.equal((await status(id, { action: "suspend", reason: "Member asked for a break" })).status, 409);

    const { User: userController } = await import("../app/controller/index.js");
    userController.request = { origin: ORIGIN };
    await assert.rejects(() => userController.login({ mail: "hana@example.invalid", password: "whatever" }), /not active/i);

    const r = await status(id, { action: "reactivate", reason: "The 30 days are over" });
    assert.deepEqual(r.body.data, { before: { status: "suspended" }, after: { status: "active" } });
    assert.equal((await me()).status, 200);

    // a deleted member's token answers that the account does not exist
    await del(id, { reason: "Member asked to delete the account" });
    const gone = await me();
    assert.equal(gone.status, 401);
    assert.equal(gone.body.code, "account_deleted");
});
