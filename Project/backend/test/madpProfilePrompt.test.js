// MADP Panel API Contract 1.16.0, admin.profile_prompt: the "please finish your profile" pop-up of the member area
// (app/member/profilePrompt.js). Real routes and MongoDB: who sees it, when, where it leads, and what MADP sets and reads.
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_profile_prompt_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const CATEGORY = "b2c";

let up = false, server, url, db, token, otherToken, asha, ravi, ashaToken, raviToken;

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
    const { isAuthenticated } = await import("../app/utils/index.js");
    const { default: adminRouter } = await import("../app/admin/routes.js");
    const { default: meRouter } = await import("../app/routes/api/Me.js");
    db = mongoose.connection.db;
    const users = db.collection("User");
    const base = (origin) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });
    const person = async (first, more = {}) => (await users.insertOne({ ...base(ORIGIN), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, category: CATEGORY, ...more })).insertedId;
    const admin = await person("Ada", { role: "admin" });
    const admin2 = await person("Bo", { role: "admin", origin: OTHER });
    asha = await person("Asha");
    ravi = await person("Ravi");
    token = generate({ _id: String(admin), origin: ORIGIN, role: "admin" });
    otherToken = generate({ _id: String(admin2), origin: OTHER, role: "admin" });
    ashaToken = generate({ _id: String(asha), origin: ORIGIN });
    raviToken = generate({ _id: String(ravi), origin: ORIGIN });
    const app = express();
    app.use(express.json(), cookieParser());
    app.use((req, _res, next) => { req.origin = String(req.headers["x-test-origin"] || ORIGIN); next(); });
    app.use("/api/v1/admin", adminRouter);
    app.use("/api/v1/me", isAuthenticated, meRouter);
    server = app.listen(0);
    url = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const send = (method, p, body, headers) =>
    fetch(`${url}${p}`, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined })
        .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const call = (method, p, body, { as = ORIGIN } = {}) =>
    send(method, `/admin${p}`, body, { authorization: `Bearer ${as === ORIGIN ? token : otherToken}`, "x-madp-origin": as, "x-test-origin": as });
const member = (method, p, tok, body) => send(method, p, body, tok ? { authorization: `Bearer ${tok}` } : {});

const REASON = "Switching the pop-up on for the demo";
const WORDS = { title: "Hi {name}, please complete your profile", message: "You have {left} questions left.", button: "Complete now", gapDays: 1, laterDays: 3 };
const save = (more = {}, opt) => call("PUT", "/profile-prompt", { on: [CATEGORY], ...WORDS, reason: REASON, ...more }, opt);
const ask = async (tok) => { const r = await member("GET", "/me/profile-prompt", tok); assert.equal(r.body.status, "success", JSON.stringify(r.body)); return r.body.data; };
const did = async (tok, event) => (await member("POST", "/me/profile-prompt", tok, { event })).body;
const answer = (user, ...names) => db.collection("Answer").insertMany(names.map((question) => ({ user: String(user), question, answer: ["yes"], origin: ORIGIN, isActive: true, isDeleted: false })));
const DAY = 24 * 60 * 60 * 1000;
/** Moves what the member did back in time, as if `days` days had passed. */
const later = async (user, days) => {
    const d = await db.collection("ProfilePrompt").findOne({ user: String(user) });
    const back = (v) => (v ? new Date(v.getTime() - days * DAY) : v);
    await db.collection("ProfilePrompt").updateOne({ _id: d._id }, { $set: { lastShownAt: back(d.lastShownAt), ...(d.laterUntil ? { laterUntil: back(d.laterUntil) } : {}) } });
};
const segment = async (category = CATEGORY) => (await call("GET", "/profile-prompt")).body.data.segments.find((s) => s.category === category);
const NOW = new Date();
const base = { origin: ORIGIN, isActive: true, isDeleted: false, createdAt: NOW, updatedAt: NOW };

/** Basic (primary): two required questions, an optional one and a follow-up; Shopping stays locked until Basic is done. */
async function bank() {
    const q = (name, more = {}) => ({ ...base, name, label: name, type: "text", category: [CATEGORY], parent: null, ...more });
    await db.collection("Question").insertMany([q("zz-one"), q("zz-two"), q("zz-opt", { isRequired: false }), q("zz-two-more", { parent: "zz-two" }), q("zz-shop")]);
    await db.collection("Profile").insertMany([
        { ...base, slug: "basic", name: "Basic Profile", category: CATEGORY, sortOrder: 1, points: 50, primary: true, pages: [["Page", "zz-one", "zz-opt", "zz-two", "zz-two-more"]] },
        { ...base, slug: "shopping", name: "Demo shopping", category: CATEGORY, sortOrder: 2, points: 50, primary: false, pages: [["Page", "zz-shop"]] },
    ]);
}

test("discovery declares admin.profile_prompt on contract 1.16.0", async () => {
    const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/utils/madpContract.js");
    assert.ok(["1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0", "1.28.0"].includes(CONTRACT_VERSION));
    assert.ok(CAPABILITIES.includes("admin.profile_prompt"));
});

test("off until MADP switches a segment on, and the setting is checked before it is saved", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await bank();
    assert.deepEqual(await ask(ashaToken), { show: false });
    assert.equal((await did(ashaToken, "shown")).data.recorded, false);
    const first = (await call("GET", "/profile-prompt")).body.data;
    assert.ok(first.segments.length && first.segments.every((s) => s.on === false));
    assert.equal(first.gapDays, 1);
    assert.equal(first.laterDays, 3);
    for (const [bad, code] of [[{ reason: "" }, "reason_required"], [{ on: ["nobody"] }, "invalid_value"], [{ title: " " }, "invalid_value"], [{ message: "<b>Hi</b>" }, "invalid_value"], [{ button: "x".repeat(31) }, "invalid_value"], [{ gapDays: 0 }, "invalid_value"], [{ laterDays: 61 }, "invalid_value"]]) {
        const r = await save(bad);
        assert.ok(r.status >= 400 && r.status < 500, JSON.stringify(bad));
        assert.ok(JSON.stringify(r.body).includes(code), JSON.stringify(r.body));
    }
    assert.equal(await db.collection("ProfilePromptSetting").countDocuments(), 0);
    const r = await save();
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.segments.find((s) => s.category === CATEGORY).on, true);
    assert.equal(r.body.data.reason, REASON);
    // the other brand keeps its own (empty) setting
    assert.ok((await call("GET", "/profile-prompt", null, { as: OTHER })).body.data.segments.every((s) => !s.on));
});

test("asks for the open profile with a question left; optional questions and locked profiles don't count", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const p = await ask(ashaToken);
    assert.deepEqual(p, { show: true, title: "Hi Asha, please complete your profile", message: "You have 2 questions left.", button: "Complete now", left: 2, slug: "basic" });
    // looking is not showing: it stays until the page says it was shown
    assert.equal((await ask(ashaToken)).show, true);
    // answering a question opens its follow-up
    await answer(asha, "zz-two");
    assert.equal((await ask(ashaToken)).left, 2);
});

test("once a day, and quiet for three days after Later", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await did(ashaToken, "shown")).data.recorded, true);
    assert.equal((await ask(ashaToken)).show, false);
    await later(asha, 1);
    assert.equal((await ask(ashaToken)).show, true);
    await did(ashaToken, "shown");
    assert.equal((await did(ashaToken, "later")).data.recorded, true);
    await later(asha, 2);
    assert.equal((await ask(ashaToken)).show, false);
    await later(asha, 1.1);
    assert.equal((await ask(ashaToken)).show, true);
    // a button without a pop-up, or an event that does not exist, records nothing
    assert.equal((await did(raviToken, "open")).data.recorded, false);
    assert.notEqual((await did(raviToken, "deleted")).status, "success");
    assert.equal(await db.collection("ProfilePrompt").countDocuments({ user: String(ravi) }), 0);
});

test("goes on to the next profile, stops when everything is answered and counts the member as finished", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await did(ashaToken, "shown");
    await did(ashaToken, "open");
    await answer(asha, "zz-one", "zz-two-more");
    assert.equal((await ask(ashaToken)).show, false); // shown today
    assert.equal((await segment()).completed, 0);
    await later(asha, 1);
    // Basic only has its optional question left, which still locks Shopping: the way there goes through Basic
    const via = await ask(ashaToken);
    assert.equal(via.slug, "basic");
    assert.equal(via.left, 1);
    await answer(asha, "zz-opt");
    const p = await ask(ashaToken);
    assert.equal(p.slug, "shopping");
    assert.equal(p.left, 1);
    await did(ashaToken, "shown");
    await answer(asha, "zz-shop");
    assert.equal((await ask(ashaToken)).show, false);
    assert.deepEqual(await segment(), { category: CATEGORY, on: true, members: 1, shown: 4, opened: 1, later: 1, completed: 1 });
    // a new question later: asked again, and no longer counted as finished
    await later(asha, 1);
    await db.collection("Answer").deleteOne({ user: String(asha), question: "zz-shop" });
    assert.equal((await ask(ashaToken)).slug, "shopping");
    await did(ashaToken, "shown");
    assert.equal((await segment()).completed, 0);
});

test("a teen is asked only once the parent or guardian has approved", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const TEEN = "minor";
    await db.collection("Question").insertOne({ ...base, name: "zz-teen", label: "Teen", type: "text", category: [TEEN], parent: null });
    await db.collection("Profile").insertOne({ ...base, slug: "teen-basic", name: "Teen basic", category: TEEN, sortOrder: 1, points: 50, pages: [["Page", "zz-teen"]] });
    const teen = (await db.collection("User").insertOne({ ...base, name: { first: "Tara", last: "Demo" }, mail: "tara@example.invalid", category: TEEN, dob: new Date("2012-01-01"), parent: { mail: "parent@example.invalid", consent: false } })).insertedId;
    const { generate } = await import("../app/utils/token.js");
    const teenToken = generate({ _id: String(teen), origin: ORIGIN });
    assert.equal((await save({ on: [CATEGORY, TEEN] })).status, 200);
    assert.deepEqual(await ask(teenToken), { show: false });
    await db.collection("User").updateOne({ _id: teen }, { $set: { "parent.consent": true } });
    const p = await ask(teenToken);
    assert.equal(p.show, true);
    assert.equal(p.left, 1);
    assert.equal(p.slug, "teen-basic");
});

test("two tabs at once make one record; switching off stops it at once", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await Promise.all([1, 2, 3, 4].map(() => did(raviToken, "shown")));
    const rows = await db.collection("ProfilePrompt").find({ user: String(ravi) }).toArray();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].shown, 4);
    await later(ravi, 2);
    assert.equal((await ask(raviToken)).show, true);
    assert.equal((await save({ on: [] })).status, 200);
    assert.equal((await ask(raviToken)).show, false);
    // needs a signed-in member
    assert.notEqual((await member("GET", "/me/profile-prompt")).body.status, "success");
});
