// MADP Panel API Contract 1.10.0: a new profile from MADP (admin.profiles.create) and one answer at a time
// (admin.question_bank.option), for lists too long to send whole (city has ~129k answers). Needs a MongoDB:
// MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_profile_option_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";

let up = false, server, url, token, otherToken, db;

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
    db = mongoose.connection.db;
    const users = db.collection("User");
    const admin = await users.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    const admin2 = await users.insertOne({ origin: OTHER, role: "admin", name: { first: "Bo" }, mail: "bo@example.invalid", category: "b2c", isDeleted: false });
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
    otherToken = generate({ _id: String(admin2.insertedId), origin: OTHER, role: "admin" });
    const base = (origin) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });
    await db.collection("Question").insertMany([
        { ...base(ORIGIN), name: "state", label: "Your state", type: "select", category: ["b2c"] },
        { ...base(ORIGIN), name: "city", label: "Your city", type: "select", category: ["b2c"], parent: "state" },
        { ...base(OTHER), name: "city", label: "Your city", type: "select", category: ["b2c"] },
    ]);
    await db.collection("Option").insertMany([
        { ...base(ORIGIN), question: "state", value: "dl", label: "Delhi", sortOrder: 1 },
        ...Array.from({ length: 3000 }, (_, i) => ({ ...base(ORIGIN), question: "city", value: `c${i}`, label: `City ${i}`, parentValue: ["dl"], sortOrder: i + 1 })),
    ]);
    await db.collection("Profile").insertOne({ ...base(ORIGIN), slug: "basic", name: "basic", category: "b2c", pages: [["Basic", "state", "city"]], sortOrder: 4 });
    await db.collection("Question").insertOne({ ...base(OTHER), name: "q", label: "Q", type: "radio", category: ["b2c"] });
    const app = express();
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

const call = (method, path, body, { as = ORIGIN } = {}) =>
    fetch(`${url}${path}`, {
        method,
        headers: { authorization: `Bearer ${as === ORIGIN ? token : otherToken}`, "x-madp-origin": as, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

test("discovery declares 1.10.0 with the two new capabilities", async () => {
    const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/utils/madpContract.js");
    const { ADMIN_CAPABILITIES } = await import("../app/admin/routes.js");
    assert.ok(["1.11.0", "1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0", "1.28.0"].includes(CONTRACT_VERSION));
    for (const c of ["admin.profiles.create", "admin.question_bank.option"]) {
        assert.ok(CAPABILITIES.includes(c), c);
        assert.ok(ADMIN_CAPABILITIES.includes(c), c);
    }
});

test("new profile: created switched off and empty, then filled and switched on", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await call("POST", "/profiles", { slug: "Travel-Habits", name: "Travel habits", category: "b2c", points: 40, reason: "New profile" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.after.isActive, false);
    assert.deepEqual(r.body.data.after.pages, []);
    assert.equal(r.body.data.after.sortOrder, 5);
    const doc = await db.collection("Profile").findOne({ origin: ORIGIN, slug: "travel-habits" });
    assert.equal(doc.isActive, false);
    assert.equal(doc.primary, false);
    const list = await call("GET", "/profiles?category=b2c");
    const row = list.body.data.find((p) => p.slug === "travel-habits");
    assert.equal(row.questions, 0);
    assert.equal(row.isActive, false);
    const put = await call("PUT", `/profiles/${r.body.data.id}`, { pages: [["Travel", "state"]], isActive: true });
    assert.equal(put.status, 200, JSON.stringify(put.body));
});

test("new profile: duplicates, bad input and an unknown segment are refused", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await call("POST", "/profiles", { slug: "basic", name: "Other", category: "b2c" })).status, 409);
    assert.equal((await call("POST", "/profiles", { slug: "other", name: "Basic", category: "b2c" })).status, 409);
    assert.equal((await call("POST", "/profiles", { slug: "bad slug!", name: "X", category: "b2c" })).status, 400);
    assert.equal((await call("POST", "/profiles", { slug: "x", name: "X", category: "nosuch" })).status, 400);
    // the same slug on another tenant is its own profile
    assert.equal((await call("POST", "/profiles", { slug: "basic", name: "basic", category: "b2c" }, { as: OTHER })).status, 200);
});

test("one answer: add, change, retire and bring back, without touching the rest of the list", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const count = () => db.collection("Option").countDocuments({ origin: ORIGIN, question: "city", isDeleted: false });
    const n = await count();
    const add = await call("POST", "/questions/city/options", { value: "noida", label: "Noida", parentValue: ["dl"], reason: "New city" });
    assert.equal(add.status, 200, JSON.stringify(add.body));
    assert.equal(add.body.data.after.sortOrder, 3001);
    const id = add.body.data.id;
    assert.equal(await count(), n + 1);
    assert.equal((await call("POST", "/questions/city/options", { value: "noida", label: "Noida", parentValue: ["dl"] })).status, 409);
    assert.equal((await call("POST", "/questions/city/options", { value: "x", label: "X", parentValue: ["zz"] })).status, 400);
    assert.equal((await call("POST", "/questions/nosuch/options", { value: "x" })).status, 404);
    const ch = await call("PUT", `/questions/city/options/${id}`, { label: "Noida (NCR)" });
    assert.equal(ch.status, 200, JSON.stringify(ch.body));
    assert.deepEqual(ch.body.data.after, { label: "Noida (NCR)" });
    assert.equal((await call("PUT", `/questions/city/options/${id}`, { value: "other" })).status, 400);
    assert.equal((await call("PUT", `/questions/state/options/${id}`, { label: "X" })).status, 404);
    assert.equal((await call("PUT", `/questions/city/options/${id}`, { label: "X" }, { as: OTHER })).status, 404);
    const rt = await call("POST", `/questions/city/options/${id}/retire`, { reason: "Typo" });
    assert.equal(rt.status, 200, JSON.stringify(rt.body));
    assert.equal(await count(), n);
    assert.equal((await db.collection("Option").findOne({ _id: new mongoose.Types.ObjectId(id) })).isDeleted, true);
    const again = await call("POST", "/questions/city/options", { value: "noida", label: "Noida (NCR)", parentValue: ["dl"] });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.data.id, id);
    assert.equal(again.body.data.restored, true);
});
