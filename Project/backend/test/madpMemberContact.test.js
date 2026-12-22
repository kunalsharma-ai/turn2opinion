// MADP Panel API Contract 1.9.0, admin.members.contact: an admin changes a member's e-mail, phone, date of birth or
// address from MADP when the member asks. Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips
// when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_contact_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";

let up = false, server, url, User, token, a, teen;

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    ({ User } = await import("../app/model/index.js"));
    const { generate } = await import("../app/utils/token.js");
    const { default: adminRouter } = await import("../app/admin/routes.js");
    const col = User.collection;
    const admin = await col.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    const base = { origin: ORIGIN, role: "user", category: "b2c", gender: "Female", timezone: "Asia/Kolkata", isDeleted: false, createdAt: new Date() };
    a = String((await col.insertOne({ ...base, name: { first: "Mina" }, mail: "mina@example.invalid", phone: "+919876543210", dob: new Date("1990-04-21"), isVerified: { email: "verified", phone: "verified" }, address: [{ tag: "home", city: "delhi", country: "india" }] })).insertedId);
    await col.insertOne({ ...base, name: { first: "Ben" }, mail: "ben@example.invalid", phone: "919812345678" });
    await col.insertOne({ ...base, origin: OTHER, name: { first: "Olu" }, mail: "olu@example.invalid", phone: "+919811111111" });
    const y = new Date().getUTCFullYear() - 15;
    teen = String((await col.insertOne({ ...base, category: "b2c minor", name: { first: "Tia" }, mail: "tia@example.invalid", dob: new Date(`${y}-01-10`) })).insertedId);
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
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

const put = (id, body) =>
    fetch(`${url}/members/${id}/contact`, {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "x-madp-origin": ORIGIN, "content-type": "application/json" },
        body: JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));
const reason = "Member asked in ticket TKT-1001";

test("refuses a change without a reason, with an unknown field or with bad values", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await put(a, { phone: "+91 98765 43299" })).status, 400);
    assert.equal((await put(a, { reason })).body.code, "no_fields");
    assert.equal((await put(a, { mail: "x@example.invalid", reason })).body.code, "field_not_editable");
    assert.equal((await put(a, { phone: "12", reason })).body.code, "invalid_value");
    assert.equal((await put(a, { email: "not-an-email", reason })).body.code, "invalid_value");
    assert.equal((await put(a, { dob: "1990-02-31", reason })).body.code, "invalid_value");
    assert.equal((await put(a, { address: { planet: "mars" }, reason })).body.code, "invalid_value");
});

test("refuses an e-mail or phone another member uses, in this brand or another", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const e = await put(a, { email: "Ben@Example.invalid", reason });
    assert.equal(e.status, 409);
    assert.equal(e.body.code, "email_in_use");
    const p = await put(a, { phone: "+91 98123 45678", reason });
    assert.equal(p.status, 409);
    assert.equal(p.body.code, "phone_in_use");
    // one person, one account in every brand (Dec 2026): another brand's e-mail or phone clashes too,
    // however it is typed (+tag, trunk 0)
    assert.equal((await put(a, { phone: "+91 98111 11111", reason })).body.code, "phone_in_use");
    assert.equal((await put(a, { email: "olu+t2o@example.invalid", reason })).body.code, "email_in_use");
    assert.equal((await put(a, { phone: "+91 98111 22222", reason })).status, 200);
});

test("changes e-mail, phone, date of birth and address, asks to verify again and answers masked values", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await put(a, {
        email: " New.Mina@Example.invalid ",
        phone: "+91 98765 43299",
        dob: "1991-01-02",
        address: { city: "Noida", zipcode: "201301" },
        reason,
        ticket_no: "TKT-1001",
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.data.changed, ["email", "phone", "dob", "address"]);
    assert.equal(r.body.data.after.email, "n***@example.invalid");
    assert.equal(r.body.data.after.phone, "+91***99");
    assert.deepEqual(r.body.data.after.address, { city: "noida", country: "india" });
    assert.ok(!JSON.stringify(r.body).includes("new.mina@example.invalid"));
    const u = await User.collection.findOne({ _id: new mongoose.Types.ObjectId(a) });
    assert.equal(u.mail, "new.mina@example.invalid");
    assert.equal(u.phone, "919876543299"); // country code and number, no "+" (as sign-up keeps it)
    assert.equal(u.dob.toISOString().slice(0, 10), "1991-01-02");
    assert.deepEqual([u.address.length, u.address[0].tag, u.address[0].city, u.address[0].country, u.address[0].zipcode], [1, "home", "noida", "india", "201301"]);
    assert.equal(u.isVerified.email, "unverified");
    assert.equal(u.isVerified.phone, "unverified");
    // the same values again change nothing
    const same = await put(a, { email: "new.mina@example.invalid", phone: "+919876543299", reason });
    assert.deepEqual(same.body.data.changed, []);
});

test("a date of birth that moves the member across 18 goes through the teen path", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await put(teen, { dob: "1990-01-10", reason });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "dob_changes_age_group");
    const y = new Date().getUTCFullYear() - 14;
    assert.equal((await put(teen, { dob: `${y}-01-10`, reason })).status, 200);
});

test("a phone an earlier build saved with a \"+\" is put right when the same number is entered", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const id = String((await User.collection.insertOne({ origin: ORIGIN, role: "user", category: "b2c", isDeleted: false, name: { first: "Pia" }, mail: "pia@example.invalid", phone: "+919800012345", isVerified: { phone: "verified" } })).insertedId);
    const r = await put(id, { phone: "+91 98000 12345", reason });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.data.changed, []);
    const u = await User.collection.findOne({ _id: new mongoose.Types.ObjectId(id) });
    assert.equal(u.phone, "919800012345");
    assert.equal(u.isVerified.phone, "verified");
});

test("another brand's member is not found", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const other = await User.collection.findOne({ origin: OTHER });
    assert.equal((await put(String(other._id), { phone: "+91 98765 40000", reason })).status, 404);
});

test("a changed phone also moves the Basic profile's answer, and never adds one", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const { Answers } = await import("../app/model/index.js");
    const base = { origin: ORIGIN, role: "user", category: "b2c", isDeleted: false };
    const id = String((await User.collection.insertOne({ ...base, name: { first: "Asha" }, mail: "asha@example.invalid", phone: "9109800055555" })).insertedId);
    const other = String((await User.collection.insertOne({ ...base, name: { first: "Ivy" }, mail: "ivy@example.invalid", phone: "919800066666" })).insertedId);
    await Answers.collection.insertOne({ user: id, origin: ORIGIN, question: "phone", answer: ["9109800055555"] });
    const answer = async (user) => (await Answers.collection.findOne({ user, question: "phone" }))?.answer;
    assert.equal((await put(id, { phone: "+91 98000 77777", reason })).status, 200);
    assert.deepEqual(await answer(id), ["919800077777"]);
    // an answer left behind by an earlier build is put right by entering the same number again
    await Answers.collection.updateOne({ user: id, question: "phone" }, { $set: { answer: ["9109800055555"] } });
    assert.equal((await put(id, { phone: "+91 98000 77777", reason })).status, 200);
    assert.deepEqual(await answer(id), ["919800077777"]);
    // another change leaves it alone; a member without the answer does not get one
    assert.equal((await put(id, { address: { city: "Pune" }, reason })).status, 200);
    assert.deepEqual(await answer(id), ["919800077777"]);
    assert.equal((await put(other, { phone: "+91 98000 88888", reason })).status, 200);
    assert.equal(await answer(other), undefined);
});
