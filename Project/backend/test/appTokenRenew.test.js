// The token MADP calls with: its lifetime and renewing it from MADP (contract 1.5.0, admin.token, utils/appToken.js).
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET ||= "test-secret-for-the-app-token-renew-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `app_token_renew_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const DAY = 86400000;

let up = false, server, url, models, signIn, memberToken;

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    models = await import("../app/model/index.js");
    const { generate } = await import("../app/utils/token.js");
    const { default: adminRouter } = await import("../app/admin/routes.js");
    const col = models.User.collection;
    const admin = await col.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false, createdAt: new Date() });
    const m = await col.insertOne({ origin: ORIGIN, role: "user", name: { first: "Mina" }, mail: "mina@example.invalid", category: "b2c", isDeleted: false, createdAt: new Date() });
    signIn = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
    memberToken = generate({ _id: String(m.insertedId), origin: ORIGIN, role: "user" });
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

const call = (path, { method = "GET", body, auth } = {}) =>
    fetch(`${url}${path}`, {
        method,
        headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), "x-madp-origin": ORIGIN, "content-type": "application/json" },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));
const info = (auth) => call("/token", { auth });
const renew = (auth, body) => call("/token/renew", { method: "POST", auth, body });

test("only an admin or app token may read or renew", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await info()).status, 401);
    assert.equal((await info(memberToken)).status, 403);
    assert.equal((await renew(memberToken, { lifetimeDays: 30 })).status, 403);
});

test("a bad lifetime is refused", async (t) => {
    if (!up) return t.skip("no MongoDB");
    for (const lifetimeDays of [0, 3651, 1.5, "30", undefined]) {
        const r = await renew(signIn, { lifetimeDays });
        assert.equal(r.status, 400, String(lifetimeDays));
        assert.equal(r.body.code, "invalid");
    }
    assert.equal((await renew(signIn, { lifetimeDays: 30, previousEndsInMinutes: 5000 })).status, 400);
});

test("an admin's sign-in token renews into a MADP app token with the chosen lifetime", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const before = await info(signIn);
    assert.equal(before.status, 200);
    assert.equal(before.body.data.kind, "sign_in");
    const r = await renew(signIn, { lifetimeDays: 90 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = r.body.data;
    assert.deepEqual([d.kind, d.app, d.previous.kind], ["app", "MADP", "sign_in"]);
    assert.equal(Math.round((new Date(d.expiresAt) - new Date(d.issuedAt)) / DAY), 90);
    const claims = jwt.decode(d.token);
    assert.equal(claims.app, true);
    assert.ok(!("mail" in claims) && !("email" in claims));
    const now = await info(d.token);
    assert.equal(now.status, 200, JSON.stringify(now.body));
    assert.deepEqual([now.body.data.kind, now.body.data.app, now.body.data.lifetimeDays], ["app", "MADP", 90]);
    const app = await models.IntegratedApp.findOne({ origin: ORIGIN, name: "MADP" }).lean();
    assert.ok(app);
    assert.ok(!JSON.stringify(app).includes(d.token));
    assert.equal((await call("/members", { auth: d.token })).status, 200);
});

test("never expires, grace time for the old token, and switching the app off still stops it", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const first = (await renew(signIn, { lifetimeDays: null, label: "MADP never" })).body.data;
    assert.equal(first.expiresAt, null);
    assert.equal(jwt.decode(first.token).exp, undefined);
    assert.equal((await info(first.token)).body.data.expiresAt, null);

    const second = await renew(first.token, { lifetimeDays: 30, previousEndsInMinutes: 5 });
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(second.body.data.previous.kind, "app");
    const left = new Date(second.body.data.previous.endsAt) - Date.now();
    assert.ok(left > 4 * 60000 && left <= 5 * 60000 + 1000);
    const old = await info(first.token);
    assert.equal(old.status, 200);
    assert.ok(old.body.data.endsAt);
    assert.equal((await renew(first.token, { lifetimeDays: 30 })).status, 400);

    const third = await renew(second.body.data.token, { lifetimeDays: 30, previousEndsInMinutes: 0 });
    assert.equal(third.status, 200);
    assert.equal((await info(second.body.data.token)).status, 401);
    assert.equal((await info(first.token)).status, 401);
    const t3 = third.body.data.token;
    assert.equal((await info(t3)).status, 200);

    await models.IntegratedApp.updateOne({ origin: ORIGIN, name: "MADP never" }, { $set: { isActive: false } });
    assert.equal((await info(t3)).status, 401);
    assert.equal((await renew(signIn, { lifetimeDays: 30, label: "MADP never" })).status, 400);
});

test("the Integrated Applications API adds an app and makes a token that works", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const { default: userRouter } = await import("../app/routes/api/User.js");
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.origin = ORIGIN; next(); });
    app.use("/api/v1/user", userRouter);
    const s = app.listen(0);
    try {
        const base = `http://127.0.0.1:${s.address().port}/api/v1/user/apps`;
        const go = (method, body, auth) => fetch(base, { method, headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }).then(async (r) => ({ status: r.status, body: await r.json() }));
        assert.equal((await go("GET", null, memberToken)).status, 403);
        const add = await go("PUT", { name: "Partner feed" }, signIn);
        assert.equal(add.status, 200, JSON.stringify(add.body));
        const made = await go("POST", { _id: add.body.data._id }, signIn);
        assert.equal(made.status, 200, JSON.stringify(made.body));
        const tok = made.body.data.token;
        assert.equal((await info(tok)).status, 200);
        // an app token can't manage apps
        assert.equal((await go("GET", null, tok)).status, 403);
        // a second token stops the first at once
        const again = await go("POST", { _id: add.body.data._id }, signIn);
        assert.equal((await info(tok)).status, 401);
        assert.equal((await info(again.body.data.token)).status, 200);
    } finally {
        s.close();
    }
});
