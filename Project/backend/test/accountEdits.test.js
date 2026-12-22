// My account edits: one-time name + mobile, location any number of times (app/member/accountEdits.js).
// The checks run anywhere; the database part needs a MongoDB (MONGO_TEST_URL, default mongodb://127.0.0.1:27017) and
// skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { checkIdentity, checkLocation, checkPhone, addressFromAnswers, stripIdentity, withAccountPhone, AccountEditError } from "../app/member/accountEdits.js";

const adult = { category: "b2c" };
const teen = { category: "minor" };
const err = (fn, field) => assert.throws(fn, (e) => e instanceof AccountEditError && (!field || e.field === field));

test("phone: valid per country, digits stored with the dial code", () => {
    assert.equal(checkPhone("+91 98765 43210", "IN"), "919876543210");
    assert.equal(checkPhone("447911123456", "GB"), "447911123456");
    assert.equal(checkPhone("91 09876543210", "IN"), "919876543210"); // the trunk 0 is not kept
    assert.equal(checkPhone("390236618300", "IT"), "390236618300"); // in Italy the 0 is part of the number
    err(() => checkPhone("9198765", "IN"), "phone"); // too short for India
    err(() => checkPhone("919876543210", "GB"), "phone"); // Indian number under the UK code
    err(() => checkPhone("", "IN"), "phone");
    err(() => checkPhone("919999999999", "IN"), "phone"); // all one digit
});

test("identity: names use letters, middle and last optional, Teens may skip the phone", () => {
    assert.deepEqual(checkIdentity({ first: " Simran ", middle: "", last: "Kaur", phone: "919876543210", phoneCountry: "IN" }, adult), { first: "Simran", middle: "", last: "Kaur", phone: "919876543210" });
    err(() => checkIdentity({ first: "S1mran", phone: "919876543210" }, adult), "first");
    err(() => checkIdentity({ first: "Simran-", phone: "919876543210", phoneCountry: "IN" }, adult), "first"); // issue #92
    err(() => checkIdentity({ first: "Sim|ran", phone: "919876543210", phoneCountry: "IN" }, adult), "first");
    assert.equal(checkIdentity({ first: "अनन्या", last: "O’Neil-Rao", phone: "919876543210", phoneCountry: "IN" }, adult).first, "अनन्या");
    err(() => checkIdentity({ first: "Simran", middle: "K2", phone: "919876543210" }, adult), "middle");
    err(() => checkIdentity({ first: "Simran", phone: "" }, adult), "phone");
    assert.equal(checkIdentity({ first: "Riya", phone: "" }, teen).phone, "");
});

test("location: country code, state in that country, city, postal code per country", () => {
    assert.deepEqual(checkLocation({ country: "in", state: "in-dl", city: "New Delhi", zip: "110006" }), { country: "IN", state: "IN-DL", city: "New Delhi", zip: "110006" });
    assert.equal(checkLocation({ country: "AE", state: "", city: "Dubai", zip: "" }).zip, "");
    err(() => checkLocation({ country: "IN", state: "GB-ENG", city: "Delhi" }), "state");
    err(() => checkLocation({ country: "IN", state: "IN-DL", city: "D" }), "city");
    err(() => checkLocation({ country: "IN", state: "IN-DL", city: "Delhi", zip: "11000" }), "zip");
    err(() => checkLocation({ country: "India", city: "Delhi" }), "country");
});

test("a Basic profile save maps its location answers to the address; PUT /me drops name and phone", () => {
    assert.deepEqual(addressFromAnswers({ country: "IN", state: ["IN-DL"], city: "New Delhi", zipcode: "110006", gender: "Female" }), { country: "IN", state: "IN-DL", city: "New Delhi", zipcode: "110006" });
    assert.equal(addressFromAnswers({ gender: "Female" }), null);
    assert.deepEqual(stripIdentity({ name: { first: "X" }, "name.first": "Y", phone: "1", identityEditedAt: null, profilePicture: "p.png" }), { profilePicture: "p.png" });
});

test("the Basic profile shows the account's mobile, without a trunk 0, not an older answer", () => {
    assert.deepEqual(withAccountPhone({ phone: "9109876543210", city: "Delhi" }, { phone: "919812345678" }), { phone: "919812345678", city: "Delhi" });
    assert.equal(withAccountPhone({ phone: "9109876543210" }, { phone: "9109876543210" }).phone, "919876543210");
    assert.deepEqual(withAccountPhone({ phone: "919876543210" }, {}), { phone: "919876543210" });
});

// ---------- database ----------
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `account_edits_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
let up = false, User, Answers, edits, id;

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    ({ User, Answers } = await import("../app/model/index.js"));
    edits = await import("../app/member/accountEdits.js");
    id = (await User.collection.insertOne({ origin: ORIGIN, category: "b2c", name: { first: "Simran", middle: "", last: "" }, mail: "s@example.invalid", phone: "919876543898", address: [{ tag: "home", country: "in", state: "in-dl", city: "new delhi", zipcode: "110006" }] })).insertedId;
    await Answers.collection.insertMany([
        { user: String(id), origin: ORIGIN, question: "firstname", answer: ["Simran"] },
        { user: String(id), origin: ORIGIN, question: "city", answer: ["New Delhi"] }
    ]);
});
after(async () => {
    if (!up) return;
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

test("name and mobile change once, and the Basic answers follow", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await assert.rejects(edits.editIdentity(id, ORIGIN, { first: "Simran", middle: "", last: "", phone: "919876543898", phoneCountry: "IN" }), { code: "unchanged" });
    const r = await edits.editIdentity(id, ORIGIN, { first: "Simran", middle: "K", last: "Kaur", phone: "919812345678", phoneCountry: "IN" });
    assert.ok(r.identityEditedAt);
    const u = await User.collection.findOne({ _id: id });
    assert.equal(u.name.last, "Kaur");
    assert.equal(u.phone, "919812345678");
    assert.equal(u.identityPrevious.phone, "919876543898");
    assert.deepEqual((await Answers.collection.findOne({ user: String(id), question: "firstname" })).answer, ["Simran"]);
    assert.equal(await Answers.collection.countDocuments({ user: String(id), question: "lastname" }), 0); // never added
    await assert.rejects(edits.editIdentity(id, ORIGIN, { first: "Other", phone: "919812345678", phoneCountry: "IN" }), { code: "already_used", status: 409 });
});

test("location changes any number of times and moves the city answer", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await edits.editLocation(id, ORIGIN, { country: "IN", state: "IN-MH", city: "Pune", zip: "411001" });
    await edits.editLocation(id, ORIGIN, { country: "IN", state: "IN-KA", city: "Bengaluru", zip: "560001" });
    const u = await User.collection.findOne({ _id: id });
    assert.deepEqual([u.address[0].state, u.address[0].city, u.address[0].zipcode], ["in-ka", "bengaluru", "560001"]);
    assert.deepEqual((await Answers.collection.findOne({ user: String(id), question: "city" })).answer, ["Bengaluru"]);
});
