// MADP Panel API Contract 1.11.0: members' social follow requests in MADP (admin.social_follows), and the member's
// POST /api/v1/follow-social/verify. Before this, T2O had no way to approve a request (the /admin/socials page called
// a PUT that did not exist), so every request stayed pending and no points were paid.
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import express from "express";
import fileUpload from "express-fileupload";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), "t2o-shots-"));
process.env.T2O_SOCIAL_SHOTS = SHOTS;
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_social_follows_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

let up = false, server, url, member, token, otherToken, db, asha, ravi, adminId, pend, pend2, other;

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    const models = await import("../app/model/index.js");
    await Promise.all(Object.values(models).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
    const { generate } = await import("../app/utils/token.js");
    const { default: adminRouter } = await import("../app/admin/routes.js");
    const { default: followRouter } = await import("../app/routes/api/FollowSocial.js");
    db = mongoose.connection.db;
    const users = db.collection("User");
    const base = (origin, d = 0) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(Date.now() - d * 60000), updatedAt: new Date() });
    adminId = (await users.insertOne({ ...base(ORIGIN), role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c" })).insertedId;
    const admin2 = await users.insertOne({ ...base(OTHER), role: "admin", name: { first: "Bo" }, mail: "bo@example.invalid", category: "b2c" });
    asha = (await users.insertOne({ ...base(ORIGIN), name: { first: "Asha", last: "Demo" }, mail: "asha@example.invalid", category: "b2c" })).insertedId;
    ravi = (await users.insertOne({ ...base(ORIGIN), name: { first: "Ravi", last: "Demo" }, mail: "ravi@example.invalid", category: "b2c" })).insertedId;
    token = generate({ _id: String(adminId), origin: ORIGIN, role: "admin" });
    otherToken = generate({ _id: String(admin2.insertedId), origin: OTHER, role: "admin" });
    await db.collection("Socials").insertMany([
        { ...base(ORIGIN), platform: "Instagram", url: "https://www.instagram.com/turn2opinion/", points: 50 },
        { ...base(ORIGIN), platform: "Facebook", url: "https://www.facebook.com/turn2opinion/", points: 30 },
    ]);
    fs.writeFileSync(path.join(SHOTS, "shot1.png"), PNG);
    const sf = db.collection("FollowSocial");
    pend = (await sf.insertOne({ ...base(ORIGIN, 10), platform: "Instagram", user: "@asha", screenshot: "/shot1.png", status: "pending", points: 50, created: { By: asha } })).insertedId;
    pend2 = (await sf.insertOne({ ...base(ORIGIN, 5), platform: "Facebook", user: "ravi.demo", screenshot: "/gone.png", status: "pending", points: 30, created: { By: ravi } })).insertedId;
    await sf.insertOne({ ...base(ORIGIN, 20), platform: "Instagram", user: "@ravi", screenshot: "", status: "approved", points: 50, created: { By: ravi } });
    other = (await sf.insertOne({ ...base(OTHER, 1), platform: "Instagram", user: "@x", screenshot: "", status: "pending", points: 50, created: { By: asha } })).insertedId;
    const app = express();
    app.use("/api/v1/admin", adminRouter);
    // the member routes, as routes/index.js mounts them behind isAuthenticated (a stand-in sets the member here)
    app.use("/api/v1/follow-social", fileUpload(), express.json(), (req, res, next) => {
        req.origin = ORIGIN;
        req.user = { _id: new mongoose.Types.ObjectId(String(req.headers["x-test-user"])) };
        next();
    }, followRouter);
    app.use((err, req, res, next) => res.status(typeof err.code === "number" ? err.code : 500).json({ status: "error", message: err.message }));
    server = app.listen(0);
    url = `http://127.0.0.1:${server.address().port}/api/v1/admin`;
    member = `http://127.0.0.1:${server.address().port}/api/v1/follow-social`;
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    fs.rmSync(SHOTS, { recursive: true, force: true });
});

const call = (method, p, body, { as = ORIGIN } = {}) =>
    fetch(`${url}${p}`, {
        method,
        headers: { authorization: `Bearer ${as === ORIGIN ? token : otherToken}`, "x-madp-origin": as, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

test("discovery declares 1.11.0 with admin.social_follows", async () => {
    const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/utils/madpContract.js");
    const { ADMIN_CAPABILITIES } = await import("../app/admin/routes.js");
    assert.ok(["1.11.0", "1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0", "1.28.0"].includes(CONTRACT_VERSION));
    assert.ok(CAPABILITIES.includes("admin.social_follows"));
    assert.ok(ADMIN_CAPABILITIES.includes("admin.social_follows"));
});

test("the queue lists this brand's waiting requests, oldest first, e-mail masked, with counts", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await call("GET", "/social-follows");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = r.body.data;
    assert.equal(d.total, 2);
    assert.deepEqual(d.counts, { pending: 2, approved: 1, rejected: 0 });
    assert.deepEqual(d.items.map((x) => x.handle), ["@asha", "ravi.demo"]);
    assert.deepEqual(d.items[0].member, { id: String(asha), name: "Asha D.", email: "a***@example.invalid" });
    assert.equal(d.items[0].platform, "instagram");
    assert.deepEqual(d.platforms, ["facebook", "instagram"]);
    assert.equal((await call("GET", `/social-follows?status=all&member=${ravi}`)).body.data.total, 2);
    assert.equal((await call("GET", "/social-follows?status=all&platform=instagram")).body.data.total, 2);
    assert.equal((await call("GET", "/social-follows?status=all&limit=1&page=3")).body.data.items.length, 1);
    assert.equal((await call("GET", "/social-follows?status=nope")).status, 400);
});

test("one request comes with its screenshot; a missing file is null; another brand's is not found", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await call("GET", `/social-follows/${pend}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.data.screenshot, { contentType: "image/png", data: PNG.toString("base64") });
    assert.equal((await call("GET", `/social-follows/${pend2}`)).body.data.screenshot, null);
    assert.equal((await call("GET", `/social-follows/${other}`)).status, 404);
});

test("approve credits the points once as a Rewards row; approved is final; reject needs a reason", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await call("POST", `/social-follows/${pend}/decision`, { decision: "approve" })).status, 400);
    const a = await call("POST", `/social-follows/${pend}/decision`, { decision: "approve", reason: "Screenshot shows the follow" });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.deepEqual(a.body.data, { id: String(pend), member: String(asha), before: { status: "pending" }, after: { status: "approved" }, points: 50, credited: true });
    const rewards = await db.collection("Rewards").find({ user: asha, category: "social" }).toArray();
    assert.equal(rewards.length, 1);
    assert.equal(rewards[0].points, 50);
    assert.equal(rewards[0].title, "Social follow: Instagram");
    assert.equal((await call("POST", `/social-follows/${pend}/decision`, { decision: "reject", reason: "Changed my mind" })).status, 409);
    const doc = await db.collection("FollowSocial").findOne({ _id: pend });
    assert.equal(doc.reason, "Screenshot shows the follow");
    assert.match(doc.decidedBy, /^madp:/);
    const r = await call("POST", `/social-follows/${pend2}/decision`, { decision: "reject", reason: "The screenshot is missing" });
    assert.equal(r.body.data.credited, false);
    assert.equal(await db.collection("Rewards").countDocuments({ user: ravi }), 0);
    assert.equal((await call("POST", `/social-follows/${other}/decision`, { decision: "approve", reason: "Other brand" })).status, 404);
});

const send = (user, fields, file) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    if (file) fd.append("screenshot", new Blob([file.data], { type: file.type }), file.name);
    return fetch(`${member}/verify`, { method: "POST", body: fd, headers: { "x-test-user": String(user) } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
};

test("a member's request is saved with a private random file name; repeats and bad files are refused", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const png = { data: PNG, type: "image/png", name: "me.png" };
    const empty = await send(ravi, { platform: "Facebook", socialId: "" }, png);
    assert.equal(empty.status, 422, JSON.stringify(empty.body));
    assert.equal((await send(ravi, { platform: "Facebook", socialId: "ravi.fb" }, { data: Buffer.from("x"), type: "text/plain", name: "a.txt" })).status, 422);
    assert.equal((await send(ravi, { platform: "Facebook", socialId: "ravi.fb" })).status, 422);
    // the earlier one was rejected: the member may send it again
    const ok = await send(ravi, { platform: "Facebook", socialId: "ravi.fb" }, png);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const saved = await db.collection("FollowSocial").findOne({ user: "ravi.fb" });
    assert.equal(saved.status, "pending");
    assert.match(saved.screenshot, /^[a-f0-9]{24}\.png$/);
    assert.ok(fs.existsSync(path.join(SHOTS, saved.screenshot)));
    assert.equal((await send(ravi, { platform: "Facebook", socialId: "ravi.fb2" }, png)).status, 409); // one waiting already
    assert.equal((await send(ravi, { platform: "Instagram", socialId: "@ravi" }, png)).status, 409); // already rewarded
    // the rejected handle, sent again by the same member, goes back to pending
    const again = await send(ravi, { platform: "Facebook", socialId: "ravi.demo" }, png);
    assert.equal(again.status, 409); // ravi.fb is still waiting
});

test("members see only their own requests; the panel's admin page sees all and can decide (the missing PUT)", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const mine = await fetch(`${member}/verify`, { headers: { "x-test-user": String(asha) } }).then((r) => r.json());
    assert.ok(mine.data.length >= 1);
    assert.ok(mine.data.every((x) => String(x.created.By._id) === String(asha)));
    const all = await fetch(`${member}/verify`, { headers: { "x-test-user": String(adminId) } }).then((r) => r.json());
    assert.ok(all.data.length > mine.data.length);
    const id = (await db.collection("FollowSocial").findOne({ user: "ravi.fb" }))._id;
    const denied = await fetch(`${member}/verify/${id}`, { method: "PUT", headers: { "x-test-user": String(asha), "content-type": "application/json" }, body: JSON.stringify({ status: "approved" }) });
    assert.equal(denied.status, 403);
    const put = await fetch(`${member}/verify/${id}`, { method: "PUT", headers: { "x-test-user": String(adminId), "content-type": "application/json" }, body: JSON.stringify({ status: "approved" }) }).then((r) => r.json());
    assert.equal(put.status, "success");
    assert.equal(put.data.credited, true);
    assert.equal(await db.collection("Rewards").countDocuments({ user: ravi, category: "social" }), 1);
});
