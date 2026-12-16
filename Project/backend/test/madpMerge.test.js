// MADP Panel API Contract, admin.members.duplicates: find likely duplicate accounts, merge one into another (dry run
// first) and undo the merge. Same answers as the MFR backend. Needs a MongoDB: MONGO_TEST_URL, default
// mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_merge_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const ACTOR = "11111111-2222-4333-8444-555555555555";

let up = false, server, url, token, generate, db;
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const base = { origin: ORIGIN, role: "user", category: "b2c", gender: "Female", timezone: "Asia/Kolkata", isDeleted: false, isActive: true };
const member = async (first, mail, extra = {}) =>
    String((await db.collection("User").insertOne({ ...base, name: { first, last: "Demo" }, mail, phone: `+9198765${String(Math.random()).slice(2, 7)}`, createdAt: new Date(), ...extra })).insertedId);

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    const { User, Answers, Response } = await import("../app/model/index.js");
    await Promise.all([User.init(), Answers.init(), Response.init()]); // unique indexes, so clashes are detected
    ({ generate } = await import("../app/utils/token.js"));
    const { default: adminRouter } = await import("../app/admin/routes.js");
    db = mongoose.connection.db;
    const admin = await db.collection("User").insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
    const app = express();
    app.use((req, _res, next) => { req.origin = ORIGIN; next(); });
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

const call = (method, path, body, { origin = ORIGIN } = {}) =>
    fetch(`${url}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "x-madp-origin": origin, "x-madp-actor": ACTOR, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

test("discovery and the admin capability list declare admin.members.duplicates", async () => {
    const { discoveryFor } = await import("../app/utils/madpContract.js");
    const { ADMIN_CAPABILITIES } = await import("../app/admin/routes.js");
    assert.ok(discoveryFor(ORIGIN).capabilities.includes("admin.members.duplicates"));
    assert.ok(ADMIN_CAPABILITIES.includes("admin.members.duplicates"));
});

test("finds duplicates by e-mail (Gmail dots and +tags), phone and name + birth date, masked, never teens", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const a = await member("Riya", "riya.sharma@gmail.com", { phone: "+919811100001" });
    const b = await member("Riya", "riyasharma+panel@gmail.com", { phone: "9811100001" });
    await member("Teen", "riya.sharma+teen@gmail.com", { category: "b2c-minor" });
    await member("Other", "riyasharma@gmail.com", { origin: OTHER });

    const byMail = await call("GET", "/members/duplicates?by=email");
    assert.equal(byMail.status, 200);
    const g = byMail.body.data.items.find((x) => x.members.some((m) => m.id === a));
    assert.ok(g, "group found");
    assert.deepEqual(g.members.map((m) => m.id).sort(), [a, b].sort(), "teen and other brand left out");
    assert.ok(g.members.every((m) => !m.email.includes("riya.sharma@gmail.com")), "e-mail masked");

    const full = await call("GET", "/members/duplicates?by=email&full=1");
    assert.ok(full.body.data.items.some((x) => x.members.some((m) => m.email === "riya.sharma@gmail.com")));

    const byPhone = await call("GET", "/members/duplicates?by=phone");
    assert.ok(byPhone.body.data.items.some((x) => x.members.some((m) => m.id === a) && x.members.some((m) => m.id === b)));

    const dob = new Date("1990-05-04");
    const c = await member("Karan", "karan1@example.invalid", { dob });
    const d = await member("karan ", "karan2@example.invalid", { dob });
    const byName = await call("GET", "/members/duplicates?by=name_dob");
    assert.ok(byName.body.data.items.some((x) => x.members.some((m) => m.id === c) && x.members.some((m) => m.id === d)));
});

test("ip and device rules answer 501, an unknown rule 400", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await call("GET", "/members/duplicates?by=ip")).status, 501);
    assert.equal((await call("GET", "/members/duplicates?by=device")).status, 501);
    assert.equal((await call("GET", "/members/duplicates?by=nope")).status, 400);
});

test("merge: dry run changes nothing, apply moves history and closes the duplicate, undo puts it back", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const keep = await member("Mohan", "mohan@example.invalid");
    const dup = await member("Mohan", "mohan+2@example.invalid", { memberStatus: "suspended" });
    const ref = await member("Friend", "friend@example.invalid", { referredBy: dup });
    const r1 = (await db.collection("Rewards").insertOne({ origin: ORIGIN, user: oid(dup), category: "bonus", points: 50, createdAt: new Date() })).insertedId;
    const s1 = (await db.collection("Response").insertOne({ origin: ORIGIN, user: oid(dup), survey: { slug: "s-1", name: "S1" }, status: "complete", points: 20, createdAt: new Date() })).insertedId;
    // both answered the same question: the kept account's answer wins, the duplicate's stays
    await db.collection("Answer").insertOne({ origin: ORIGIN, user: keep, question: "city", answer: "delhi" });
    const a2 = (await db.collection("Answer").insertOne({ origin: ORIGIN, user: dup, question: "city", answer: "mumbai" })).insertedId;
    const a3 = (await db.collection("Answer").insertOne({ origin: ORIGIN, user: dup, question: "pets", answer: "dog" })).insertedId;
    await db.collection("OTP").insertOne({ origin: ORIGIN, user: oid(dup), code: "x" });

    const dry = await call("POST", "/members/merge", { keep, duplicate: dup });
    assert.equal(dry.status, 200);
    assert.equal(dry.body.data.dryRun, true);
    assert.deepEqual(dry.body.data.blockers, []);
    assert.deepEqual(dry.body.data.collections.Answer, { move: 1, stay: 1 });
    assert.equal(dry.body.data.collections.Rewards.move, 1);
    assert.equal(dry.body.data.referrals, 1);
    assert.equal(dry.body.data.points.duplicate.earned, 70);
    assert.equal((await db.collection("Rewards").findOne({ _id: r1 })).user.toString(), dup, "dry run moved nothing");

    assert.equal((await call("POST", "/members/merge?dryRun=0", { keep, duplicate: dup })).status, 400, "reason needed");
    const done = await call("POST", "/members/merge?dryRun=0", { keep, duplicate: dup, reason: "Same person, two e-mails" });
    assert.equal(done.status, 200);
    assert.equal(done.body.data.points.keepAfter.earned, 70);
    const d = await db.collection("User").findOne({ _id: oid(dup) });
    assert.equal(d.memberStatus, "closed");
    assert.equal(String(d.mergedInto), keep);
    assert.equal(String((await db.collection("Rewards").findOne({ _id: r1 })).user), keep);
    assert.equal(String((await db.collection("Response").findOne({ _id: s1 })).user), keep);
    assert.equal((await db.collection("Answer").findOne({ _id: a3 })).user, keep);
    assert.equal((await db.collection("Answer").findOne({ _id: a2 })).user, dup, "clashing answer stays");
    assert.equal((await db.collection("User").findOne({ _id: oid(ref) })).referredBy, keep);
    assert.equal(await db.collection("OTP").countDocuments({ user: oid(dup) }), 0);

    const again = await call("POST", "/members/merge?dryRun=0", { keep, duplicate: dup, reason: "Same person, two e-mails" });
    assert.equal(again.status, 409, "already closed");

    const list = await call("GET", "/members/merges");
    const m = list.body.data.find((x) => x.duplicate === dup);
    assert.ok(m);
    assert.equal(m.moved.Rewards, 1);
    const other = await call("GET", "/members/merges", null, { origin: OTHER });
    assert.ok(other.status >= 400 || other.body.data.length === 0, "another brand never sees this brand's merges");

    assert.equal((await call("POST", `/members/merges/${m.id}/undo`, {})).status, 400, "reason needed");
    const u = await call("POST", `/members/merges/${m.id}/undo`, { reason: "Merged by mistake" });
    assert.equal(u.status, 200);
    assert.equal(u.body.data.after.duplicateStatus, "suspended");
    const back = await db.collection("User").findOne({ _id: oid(dup) });
    assert.equal(back.memberStatus, "suspended");
    assert.equal(back.mergedInto, undefined);
    assert.equal(String((await db.collection("Rewards").findOne({ _id: r1 })).user), dup);
    assert.equal((await db.collection("Answer").findOne({ _id: a3 })).user, dup);
    assert.equal((await db.collection("User").findOne({ _id: oid(ref) })).referredBy, dup);
    assert.equal((await call("POST", `/members/merges/${m.id}/undo`, { reason: "Merged by mistake" })).status, 409);
});

test("merge refuses teens, the same account twice and an open data request", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const a = await member("Asha", "asha@example.invalid");
    const teen = await member("Tia", "tia@example.invalid", { category: "b2c-minor" });
    const r = await call("POST", "/members/merge", { keep: a, duplicate: teen });
    assert.equal(r.body.data.blockers[0].code, "teen_account");
    assert.equal((await call("POST", "/members/merge?dryRun=0", { keep: a, duplicate: teen, reason: "Same person" })).status, 409);
    assert.equal((await call("POST", "/members/merge", { keep: a, duplicate: a })).status, 400);
    const b = await member("Asha", "asha2@example.invalid");
    await db.collection("DataRequest").insertOne({ origin: ORIGIN, user: oid(b), kind: "delete", status: "requested", open: true });
    const dr = await call("POST", "/members/merge", { keep: a, duplicate: b });
    assert.ok(dr.body.data.blockers.some((x) => x.code === "open_data_request"));
    assert.equal((await call("POST", "/members/merge", { keep: a, duplicate: "000000000000000000000000" })).status, 404);
});
