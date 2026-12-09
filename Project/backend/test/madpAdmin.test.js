// Integration test for the MADP admin API (app/admin): members, question bank and profiles with the panel's admin
// token. Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable.
// Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_admin_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";

let up = false, server, url, models, token, memberToken, otherToken, member;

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
    const { User, Question, Option, Profile, Answers } = models;
    const col = User.collection;
    const admin = await col.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada", last: "Admin" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false, createdAt: new Date() });
    const m = await col.insertOne({ origin: ORIGIN, role: "user", respondentID: "R-1", name: { first: "Mina", last: "Member" }, mail: "mina@example.invalid", phone: "9876543210", category: "b2c", gender: "Female", isDeleted: false, createdAt: new Date() });
    const otherAdmin = await col.insertOne({ origin: OTHER, role: "admin", name: { first: "O" }, mail: "o@example.invalid", category: "b2c", isDeleted: false });
    member = String(m.insertedId);
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
    memberToken = generate({ _id: member, origin: ORIGIN, role: "user" });
    otherToken = generate({ _id: String(otherAdmin.insertedId), origin: OTHER, role: "admin" });
    await Question.collection.insertMany([
        { origin: ORIGIN, name: "gender", label: "Gender", type: "radio", category: ["b2c"], isDeleted: false, isActive: true },
        { origin: ORIGIN, name: "city", label: "City", type: "text", category: ["b2c"], isDeleted: false, isActive: true },
        { origin: OTHER, name: "secret", label: "Other brand", type: "text", category: ["b2c"], isDeleted: false },
    ]);
    await Option.collection.insertMany([
        { origin: ORIGIN, question: "gender", value: "f", label: "Female", parentValue: [], isDeleted: false },
        { origin: ORIGIN, question: "gender", value: "m", label: "Male", parentValue: [], isDeleted: false },
    ]);
    await Profile.collection.insertOne({ origin: ORIGIN, slug: "basic", name: "basic", category: "b2c", pages: [["About you", "gender", "city"]], primary: true, isDeleted: false, isActive: true });
    await Answers.collection.insertOne({ origin: ORIGIN, user: member, question: "gender", answer: ["f"], isDeleted: false });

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

const call = (path, { method = "GET", body, auth = token, origin = ORIGIN } = {}) =>
    fetch(`${url}${path}`, {
        method,
        headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), "x-madp-origin": origin, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

test("needs the brand's admin token", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await call("/questions", { auth: null })).status, 401);
    assert.equal((await call("/questions", { auth: memberToken })).status, 403);
    // another brand's admin token can't read this brand
    assert.equal((await call("/questions", { auth: otherToken })).status, 403);
});

test("lists and opens questions of this brand only", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const list = await call("/questions");
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.data.items.map((q) => q.name), ["city", "gender"]);
    const q = await call("/questions/gender");
    assert.deepEqual(q.body.data.options.map((o) => o.value), ["f", "m"]);
    assert.deepEqual(q.body.data.profiles, [{ slug: "basic", category: "b2c" }]);
});

test("profiles show isPrimary from the stored primary flag, and can be changed", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const p = await call("/profiles");
    assert.equal(p.body.data.length, 1);
    assert.equal(p.body.data[0].isPrimary, true);
    assert.equal(p.body.data[0].questions, 2);
    const ch = await call(`/profiles/${p.body.data[0].id}`, { method: "PUT", body: { isPrimary: false, estimatedMinutes: 4 } });
    assert.equal(ch.status, 200);
    const stored = await models.Profile.collection.findOne({ origin: ORIGIN, slug: "basic" });
    assert.equal(stored.primary, false);
    assert.equal(stored.estimatedMinutes, 4);
});

test("bank export, import dry run and write, versions", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const ex = await call("/qb/export");
    assert.equal(ex.body.data.Question.length, 2);
    const file = { Question: [...ex.body.data.Question, { name: "pets", label: "Pets", type: "checkbox", category: ["b2c"] }], Option: ex.body.data.Option, Profile: ex.body.data.Profile };
    const dry = await call("/qb/import", { method: "POST", body: file });
    assert.equal(dry.body.data.dryRun, true);
    assert.equal(dry.body.data.questions.adds, 1);
    assert.equal(await models.Question.collection.countDocuments({ origin: ORIGIN, name: "pets" }), 0);
    const wrote = await call("/qb/import?dryRun=0", { method: "POST", body: file });
    assert.equal(wrote.status, 200);
    assert.equal(await models.Question.collection.countDocuments({ origin: ORIGIN, name: "pets" }), 1);
    const v = await call("/qb/versions", { method: "POST", body: { note: "first" } });
    assert.equal(v.body.data.number, 1);
    assert.equal((await call("/qb/versions")).body.data.length, 1);
    assert.equal((await call("/qb/rules/check")).status, 200);
});

test("members: masked list, member page, ledger and unmask", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const list = await call("/members?typeQuestions=gender");
    assert.equal(list.status, 200);
    const row = list.body.data.items.find((r) => r.id === member);
    assert.equal(row.email, "m***@example.invalid");
    assert.deepEqual(row.types, { gender: ["Female"] });
    const page = await call(`/members/${member}`);
    assert.equal(page.body.data.counts.answers, 1);
    assert.equal((await call(`/members/${member}/ledger`)).status, 200);
    const un = await call(`/members/${member}/unmask`, { method: "POST", body: { fields: ["email"] } });
    assert.equal(un.body.data.values.email, "mina@example.invalid");
    // status is served since 9 Dec 2026 (hold/deactivate from MADP): no reason, no change
    assert.equal((await call(`/members/${member}/status`, { method: "POST", body: { action: "suspend" } })).status, 400);
});
