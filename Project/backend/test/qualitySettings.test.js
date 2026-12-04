// Quality score settings from MADP (contract 1.7.0, admin.quality_settings): GET/PUT through the admin API, and the
// numbers the panel then uses (tiers, scale, starting score, per profile, per survey). Needs a MongoDB for the API
// part: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips that part when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { validate, scoreUpdates, tierOf, DEFAULTS } from "../app/utils/qualitySettings.js";
import { creditCompletedProfiles } from "../app/utils/profileRewards.js";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `quality_settings_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const MADP = "11111111-1111-4111-8111-111111111111";
const NEXT = {
    scale: 300, startScore: 120, perProfile: 3, perSurvey: 2,
    tiers: [{ key: "bronze", label: "Bronze", min: 0 }, { key: "silver", label: "Silver", min: 100 }, { key: "gold", label: "Gold", min: 200 }],
};

test("validate refuses bad settings and keeps good ones", () => {
    assert.deepEqual(validate({ ...DEFAULTS }), { ...DEFAULTS, tiers: DEFAULTS.tiers });
    assert.throws(() => validate({ ...DEFAULTS, startScore: 250 }), /startScore/);
    assert.throws(() => validate({ ...DEFAULTS, tiers: [{ key: "a", label: "A", min: 5 }] }), /starts at 0/);
    assert.throws(() => validate({ ...DEFAULTS, tiers: [{ key: "a", label: "A", min: 0 }, { key: "b", label: "B", min: 0 }] }), /higher/);
    assert.throws(() => validate({ ...DEFAULTS, perProfile: 1.5 }), /perProfile/);
});

test("score updates start a member at the starting score and stop at the scale", () => {
    const ops = scoreUpdates({ _id: "u1", origin: "t2o" }, 3, { scale: 300, startScore: 120 });
    assert.deepEqual(ops.map((o) => o.update), [{ $set: { qualityScore: 120 } }, { $inc: { qualityScore: 3 } }, { $set: { qualityScore: 300 } }]);
    assert.equal(tierOf(150, NEXT.tiers).tier.key, "silver");
    assert.equal(tierOf(150, NEXT.tiers).toNext, 50);
});

test("a finished profile adds the brand's per-profile points (0 adds nothing)", async () => {
    const deps = (per, added) => ({
        profiles: async () => [{ slug: "basic", name: "Basic", points: 50 }],
        status: async () => ({ basic: 100 }),
        credited: async () => [],
        upsert: async () => ({ upsertedCount: 1 }),
        perProfile: per,
        addQuality: async (n) => added.push(n),
    });
    const a = [];
    const out = await creditCompletedProfiles({ user: "u1", origin: "t2o" }, deps(3, a));
    assert.deepEqual(a, [3]);
    assert.equal(out[0].quality, 3);
    const b = [];
    await creditCompletedProfiles({ user: "u1", origin: "t2o" }, deps(0, b));
    assert.deepEqual(b, []);
    const c = [];
    await creditCompletedProfiles({ user: "u1", origin: "t2o" }, deps(undefined, c));
    assert.deepEqual(c, [1], "without settings it stays +1");
});

let up = false, server, url, token, models, ids = {};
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
    const admin = await models.User.collection.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    const m = await models.User.collection.insertOne({ origin: ORIGIN, role: "user", name: { first: "Mina" }, mail: "mina@example.invalid", category: "b2c", qualityScore: 150, isDeleted: false });
    ids.mina = m.insertedId;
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

const call = (path, { method = "GET", body, origin = ORIGIN } = {}) =>
    fetch(`${url}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "x-madp-origin": origin, "x-madp-actor": MADP, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

test("MADP reads and sets the settings; tiers, review and score changes follow them", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const g = await call("/quality/settings");
    assert.equal(g.status, 200);
    assert.equal(g.body.data.setByMadp, false);
    assert.equal(g.body.data.scale, 200);
    assert.equal(g.body.data.perProfile, 1);

    assert.equal((await call("/quality/settings", { method: "PUT", body: { ...NEXT } })).status, 400, "needs a reason");
    assert.equal((await call("/quality/settings", { method: "PUT", body: { ...NEXT, startScore: 400, reason: "Bigger scale" } })).status, 400);
    const p = await call("/quality/settings", { method: "PUT", body: { ...NEXT, reason: "Bigger scale, approved in MADP", approvedBy: "admin-b" } });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.data.before.scale, 200);
    assert.deepEqual(p.body.data.after, NEXT);

    const tiers = await call("/quality/tiers");
    assert.deepEqual(tiers.body.data, { scale: 300, default: 120, tiers: NEXT.tiers });
    const r = await call("/quality/review?below=250");
    assert.equal(r.status, 200, "below may now go up to the new scale");
    assert.equal(r.body.data.rows.find((x) => x.member === String(ids.mina)).tier, "silver");
    const ch = await call(`/members/${ids.mina}/quality`, { method: "POST", body: { rule: "restore", delta: 250, note: "checked by hand" } });
    assert.equal(ch.body.data.after.score, 300, "capped at the new scale");

    // the other brand keeps the built-in values
    const { getSettings } = await import("../app/utils/qualitySettings.js");
    assert.equal((await getSettings(OTHER, { fresh: true })).scale, 200);
});

test("a new member starts at the starting score, and a completed survey adds perSurvey once", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const { User, Response } = models;
    const { creditSurveyQuality, getSettings } = await import("../app/utils/qualitySettings.js");
    await getSettings(ORIGIN, { fresh: true });
    const u = new User({ origin: ORIGIN, name: { first: "New" }, mail: "new.member@example.invalid", category: "b2c", role: "user" });
    await u.validate().catch(() => {}); // other required fields are not the point here
    assert.equal(u.qualityScore, 120);
    const other = new User({ origin: OTHER, name: { first: "Else" }, mail: "else@example.invalid", category: "b2c", role: "user" });
    await other.validate().catch(() => {});
    assert.equal(other.qualityScore, 100);

    const resp = await Response.collection.insertOne({ origin: ORIGIN, user: ids.mina, survey: { slug: "s1", name: "S1" }, status: "complete", isDeleted: false });
    await User.collection.updateOne({ _id: ids.mina }, { $set: { qualityScore: 150 } });
    const doc = { _id: resp.insertedId, user: ids.mina, origin: ORIGIN };
    assert.equal(await creditSurveyQuality(doc, { Response, User }), 2);
    assert.equal(await creditSurveyQuality(doc, { Response, User }), 0, "never twice");
    assert.equal((await User.collection.findOne({ _id: ids.mina })).qualityScore, 152);
});
