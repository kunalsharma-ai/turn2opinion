// One person, one account (Dec 2026): the sign-up, "is this e-mail registered?", the e-mail check and the one-time
// mobile edit refuse an e-mail or mobile that any account in any brand already holds (+tags, Gmail dots, trunk 0
// included) and temporary inboxes, while members who already have an account carry on as before.
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import mongoose from "mongoose";
import { MESSAGES, fillIdentityKeys } from "../app/utils/signupGuard.js";

process.env.JWT_SECRET ||= "test-secret-for-one-account-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `one_account_test_${process.pid}_${Date.now()}`;
const T2O = "www.turn2opinion.com";
const MFR = "www.myfrequentrewards.com";

let up = false, server, User, edits, mina;

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    ({ User } = await import("../app/model/index.js"));
    edits = await import("../app/member/accountEdits.js");
    const { default: appRoute } = await import("../app/routes/index.js");
    const { setOrigin } = await import("../app/utils/index.js");
    const col = User.collection;
    const base = { category: "b2c", isActive: true, isDeleted: false, dob: new Date("1990-01-01"), name: { first: "X" } };
    // saved before the keys existed: no mailKey / phoneKey, phone with the trunk 0 and no "+"
    mina = (await col.insertOne({ ...base, origin: T2O, mail: "mina.k@gmail.com", phone: "940763077972" })).insertedId;
    // another brand
    await col.insertOne({ ...base, origin: MFR, mail: "ravi@company.example", phone: "+919876543210" });
    const app = express();
    app.use([express.json(), setOrigin, appRoute]);
    server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const call = (method, path, body, host = T2O) => new Promise((resolve, reject) => {
    const data = JSON.stringify(body ?? {});
    const req = http.request({ host: "127.0.0.1", port: server.address().port, path, method, headers: { host, "content-type": "application/json", "content-length": Buffer.byteLength(data) } }, (res) => {
        let t = ""; res.on("data", (c) => { t += c; });
        res.on("end", () => resolve({ status: res.statusCode, json: JSON.parse(t || "{}") }));
    });
    req.on("error", reject);
    req.end(data);
});
const signUp = (over, host) => call("PUT", "/api/v1/user", {
    name: { first: "Asha", last: "Rao" }, dob: "1992-05-05", gender: "Female", timezone: "Asia/Kolkata", category: "b2b",
    address: [{ tag: "home", country: "in", state: "in-dl", city: "delhi" }], ...over,
}, host);

test("a second sign-up with the same e-mail is refused in any segment and brand, +tags and Gmail dots included", async (t) => {
    if (!up) return t.skip("no MongoDB");
    // before the older accounts have their keys: the address as typed, with or without a +tag
    assert.equal((await signUp({ mail: "mina.k+1@gmail.com", phone: "919812300001" })).json.message, MESSAGES.mail);
    assert.equal((await signUp({ mail: "ravi+t2o@company.example", phone: "919812300002" })).json.message, MESSAGES.mail); // MFR account
    // the background job gives older accounts their keys without touching anything else
    const before = await User.collection.findOne({ _id: mina });
    assert.deepEqual(await fillIdentityKeys(User.collection), { checked: 2, updated: 2 });
    const after = await User.collection.findOne({ _id: mina });
    assert.deepEqual([after.mailKey, after.phoneKey, after.updatedAt], ["minak@gmail.com", "94763077972", before.updatedAt]);
    assert.deepEqual(await fillIdentityKeys(User.collection), { checked: 0, updated: 0 });
    // then Gmail dots and googlemail too, from either brand
    for (const mail of ["MinaK@gmail.com", "m.i.n.a.k+business@googlemail.com"])
        assert.equal((await signUp({ mail, phone: "919812300001" })).json.message, MESSAGES.mail, mail);
    assert.equal((await signUp({ mail: "minak@gmail.com", phone: "919812300003" }, MFR)).json.message, MESSAGES.mail);
    assert.equal(await User.collection.countDocuments({}), 2, "no account was made");
});

test("a second sign-up with the same mobile is refused however it is typed; a Teen's own phone is not compared", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await signUp({ mail: "new.one@gmail.com", phone: "94763077972" })).json.message, MESSAGES.phone); // the 94 + 0 case
    assert.equal((await signUp({ mail: "new.two@gmail.com", phone: "919876543210" })).json.message, MESSAGES.phone); // held on MFR
    const year = new Date().getFullYear() - 15;
    const teen = await signUp({ mail: "teen.one@gmail.com", phone: "919876543210", dob: `${year}-02-02`, category: "minor", parent: { email: "parent.one@gmail.com" } });
    assert.notEqual(teen.json.message, MESSAGES.phone);
});

test("temporary inboxes can't join", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await signUp({ mail: "someone@yopmail.com", phone: "919812300004" })).json.message, MESSAGES.disposable);
    assert.equal((await signUp({ mail: "someone@mailinator.com", phone: "919812300005" })).json.message, MESSAGES.disposable);
});

test("the sign-up form's checks: registered anywhere, and can this address be used", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await call("POST", "/api/v1/user/check", { mail: "mina.k+7@gmail.com" })).json.data, 1);
    assert.equal((await call("POST", "/api/v1/user/check", { mail: "minak@googlemail.com" })).json.data, 1);
    assert.equal((await call("POST", "/api/v1/user/check", { mail: "ravi@company.example" })).json.data, 1); // MFR account
    assert.equal((await call("POST", "/api/v1/user/check", { mail: "nobody@gmail.com" })).json.data, 0);
    assert.equal((await call("POST", "/api/v1/user/check", { phone: "+94 76 307 7972" })).json.data, 1);
    const v = await call("POST", "/api/v1/validator/email", { email: "a@yopmail.com" });
    assert.deepEqual([v.status, v.json.valid, v.json.reason], [200, false, "disposable"]);
    assert.equal((await call("POST", "/api/v1/validator/email", { email: "not-an-email" })).json.reason, "format");
});

test("an existing member's one-time mobile edit can't take another account's number; their own number is fine", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await assert.rejects(edits.editIdentity(mina, T2O, { first: "Mina", phone: "919876543210", phoneCountry: "IN" }), { code: "phone_in_use", status: 409 });
    const u = await User.collection.findOne({ _id: mina });
    assert.equal(u.identityEditedAt, undefined, "the one-time edit was not used up");
    const r = await edits.editIdentity(mina, T2O, { first: "Mina", phone: "919811100000", phoneCountry: "IN" });
    assert.ok(r.identityEditedAt);
    assert.equal((await User.collection.findOne({ _id: mina })).phoneKey, "919811100000");
});

test("a free address and number get past the check (the sign-up then carries on as before)", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await signUp({ mail: "fresh.person@gmail.com", phone: "919812300009" });
    assert.ok(![MESSAGES.mail, MESSAGES.phone, MESSAGES.disposable].includes(r.json.message), r.json.message);
});
