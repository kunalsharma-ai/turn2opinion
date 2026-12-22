// Moving a member between Consumer and Professional from MADP (POST /api/v1/admin/members/:id/segment). Needs a MongoDB:
// MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_segment_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const MADP_A = "11111111-1111-4111-8111-111111111111";
const REASON = "Picked Professional by mistake";

let up = false, server, url, models, token, generate;
const ids = {};
const yearsAgo = (n) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - n); d.setUTCDate(d.getUTCDate() - 2); return d; };

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    models = await import("../app/model/index.js");
    ({ generate } = await import("../app/utils/token.js"));
    const { default: adminRouter } = await import("../app/admin/routes.js");
    const { default: profileRouter } = await import("../app/routes/api/Profile.js");
    const { default: questionRouter } = await import("../app/routes/api/Question.js");
    const col = models.User.collection;
    const admin = await col.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    const add = async (key, over) => {
        const r = await col.insertOne({ origin: ORIGIN, role: "user", isDeleted: false, createdAt: new Date(), updatedAt: new Date("2026-01-01"), name: { first: key }, mail: `${key}@example.invalid`, category: "b2b", dob: yearsAgo(30), ...over });
        ids[key] = String(r.insertedId);
    };
    await add("pro", {});
    await add("race", {});
    await add("site", {});
    await add("teen", { category: "minor", dob: yearsAgo(15) });
    await add("young", { category: "b2c", dob: yearsAgo(16) });
    await add("gone", { memberStatus: "deleted", deletedAt: new Date() });
    await add("other", { origin: OTHER });
    const pro = new mongoose.Types.ObjectId(ids.pro);
    await models.Answers.collection.insertOne({ origin: ORIGIN, user: ids.pro, question: "pets", answer: "dog", isDeleted: false });
    await models.Rewards.collection.insertOne({ origin: ORIGIN, user: pro, category: "profile", title: "Basic", remarks: "basic", points: 50, isDeleted: false, createdAt: new Date() });
    // each segment has its own "professional" profile; only the Professional one insists on the website
    const bank = { origin: ORIGIN, isActive: true, isDeleted: false };
    await models.Profile.collection.insertMany([
        { ...bank, name: "work", slug: "professional", category: "b2b", pages: [["Work", "add-company-website"]] },
        { ...bank, name: "about", slug: "basic", category: "b2c", pages: [["You", "pets"]] },
    ]);
    await models.Question.collection.insertMany([
        { ...bank, name: "add-company-website", label: "Company website", type: "text", category: ["b2b"], isRequired: true },
        { ...bank, name: "pets", label: "Pets", type: "text", category: ["b2c"], isRequired: true },
    ]);
    token = generate({ _id: String(admin.insertedId), role: "admin", origin: ORIGIN });
    const app = express();
    app.use(express.json());
    app.use("/api/v1/admin", adminRouter);
    app.use((req, res, next) => { req.origin = ORIGIN; next(); });
    app.use("/api/v1/profile", profileRouter);
    app.use("/api/v1/question", questionRouter);
    server = app.listen(0);
    url = `http://127.0.0.1:${server.address().port}/api/v1/admin`;
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const call = (path, body) =>
    fetch(`${url}${path}`, {
        method: body ? "POST" : "GET",
        headers: { authorization: `Bearer ${token}`, "x-madp-origin": ORIGIN, "x-madp-actor": MADP_A, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));
const move = (key, category, reason = REASON) => call(`/members/${ids[key]}/segment`, { category, reason });
const stored = (key) => models.User.collection.findOne({ _id: new mongoose.Types.ObjectId(ids[key]) });

test("Professional to Consumer and back: answers and points stay, history is newest first", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await move("pro", "b2c");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.data, { before: { category: "b2b" }, after: { category: "b2c" } });
    let m = (await call(`/members/${ids.pro}`)).body.data;
    assert.deepEqual([m.category, m.segment, m.counts.answers, m.points.available], ["b2c", "consumer", 1, 50]);
    assert.deepEqual([m.segmentChanges[0].from, m.segmentChanges[0].to, m.segmentChanges[0].reason, m.segmentChanges[0].actor], ["b2b", "b2c", REASON, MADP_A]);
    assert.ok(m.segmentChanges[0].at);
    assert.ok((await stored("pro")).updatedAt > new Date("2026-01-02"), "MADP's sync picks the member up as changed");

    assert.equal((await move("pro", "b2b", "Member asked to go back")).status, 200);
    m = (await call(`/members/${ids.pro}`)).body.data;
    assert.equal(m.category, "b2b");
    assert.deepEqual(m.segmentChanges.map((c) => c.to), ["b2b", "b2c"]);

    assert.equal((await move("pro", "b2b")).status, 200); // already there: nothing is added
    assert.equal((await stored("pro")).segmentChanges.length, 2);
});

test("the admin's reason is not part of the member's own record", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await move("race", "b2c");
    assert.equal((await stored("race")).segmentChanges.length, 1);
    const own = await models.User.findById(ids.race);
    assert.equal(own.toObject().segmentChanges, undefined);
});

test("teens, other brands, deleted members, unknown segments and a missing reason are refused", async (t) => {
    if (!up) return t.skip("no MongoDB");
    for (const key of ["teen", "young"]) {
        const r = await move(key, "b2b");
        assert.deepEqual([r.status, r.body.code], [409, "teen_member"], key);
    }
    for (const to of ["minor", "admin", "", undefined]) assert.equal((await move("pro", to)).body.code, "bad_segment");
    assert.equal((await move("pro", "b2c", "no")).body.code, "reason_required");
    assert.equal((await move("gone", "b2c")).status, 409);
    assert.equal((await move("other", "b2c")).status, 404);
    assert.deepEqual([(await stored("teen")).category, (await stored("young")).category, (await stored("gone")).category, (await stored("other")).category], ["minor", "b2c", "b2b", "b2b"]);
});

test("the member's screens follow the move at once, on the sign-in they already have", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const old = generate({ _id: ids.site, category: "b2b", origin: ORIGIN, role: "user" }); // made before the move
    const post = (path, body) => fetch(`${url.replace("/admin", "")}${path}`, { method: "POST", headers: { authorization: `Bearer ${old}`, "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const asked = async () => (await post("/question", { name: { $in: ["add-company-website", "pets"] } })).data.map((q) => q.name);
    const open = async (category) => (await post("/profile", { category })).data.map((p) => [p.slug, p.pending]);
    assert.deepEqual(await asked(), ["add-company-website"]);
    assert.deepEqual(await open("b2b"), [["professional", ["add-company-website"]]]);
    assert.equal((await move("site", "b2c")).status, 200);
    assert.deepEqual(await asked(), ["pets"], "the Professional website question is not asked any more");
    assert.deepEqual(await open("b2c"), [["basic", ["pets"]]]);
});
