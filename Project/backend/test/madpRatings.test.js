// MADP Panel API Contract 1.12.0: members' ratings from the About section, approved in MADP (admin.ratings).
// Members save a rating with PUT or POST /api/v1/testimonial; it waits until MADP approves it; the public list shows
// approved ratings only. Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is
// reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_ratings_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";

let up = false, server, url, site, token, otherToken, ashaToken, teenToken, raviToken, db, asha, ravi, old, other;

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
    const { default: testimonialRouter } = await import("../app/routes/api/MemberTestimonial.js");
    db = mongoose.connection.db;
    const users = db.collection("User");
    const base = (origin, d = 0) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(Date.now() - d * 60000), updatedAt: new Date() });
    const admin = await users.insertOne({ ...base(ORIGIN), role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c" });
    const admin2 = await users.insertOne({ ...base(OTHER), role: "admin", name: { first: "Bo" }, mail: "bo@example.invalid", category: "b2c" });
    asha = (await users.insertOne({ ...base(ORIGIN), name: { first: "Asha", last: "Demo" }, mail: "asha@example.invalid", category: "b2c", address: [{ tag: "home", country: "in" }] })).insertedId;
    ravi = (await users.insertOne({ ...base(ORIGIN), name: { first: "Ravi", last: "Demo" }, mail: "ravi@example.invalid", phone: "+910000000000", category: "b2c" })).insertedId;
    const teen = (await users.insertOne({ ...base(ORIGIN), name: { first: "Tia" }, mail: "tia@example.invalid", category: "minor", isMinor: true })).insertedId;
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
    otherToken = generate({ _id: String(admin2.insertedId), origin: OTHER, role: "admin" });
    ashaToken = generate({ _id: String(asha), origin: ORIGIN });
    raviToken = generate({ _id: String(ravi), origin: ORIGIN });
    teenToken = generate({ _id: String(teen), origin: ORIGIN });
    const t = db.collection("Testimonial");
    // saved before statuses existed (added by an admin, already on the site)
    old = (await t.insertOne({ ...base(ORIGIN, 60), reviewer: ravi, rate: 4, message: "Older review already on the site" })).insertedId;
    other = (await t.insertOne({ ...base(OTHER, 1), reviewer: asha, rate: 1, message: "Other brand", status: "pending" })).insertedId;
    const app = express();
    app.use(express.json(), cookieParser());
    app.use((req, _res, next) => { req.origin = String(req.headers["x-test-origin"] || ORIGIN); next(); });
    app.use("/api/v1/testimonial", testimonialRouter);
    app.use("/api/v1/admin", adminRouter);
    server = app.listen(0);
    site = `http://127.0.0.1:${server.address().port}/api/v1/testimonial`;
    url = `http://127.0.0.1:${server.address().port}/api/v1/admin`;
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const call = (method, p, body, { as = ORIGIN } = {}) =>
    fetch(`${url}${p}`, {
        method,
        headers: { authorization: `Bearer ${as === ORIGIN ? token : otherToken}`, "x-madp-origin": as, "x-test-origin": as, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const member = (method, tok, body) =>
    fetch(site, {
        method,
        headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

test("discovery declares 1.12.0 with admin.ratings", async () => {
    const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/utils/madpContract.js");
    assert.ok(["1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0", "1.28.0"].includes(CONTRACT_VERSION));
    assert.ok(CAPABILITIES.includes("admin.ratings"));
});

test("a member saves a rating (PUT rate/message or POST rating/text); it waits and is not public yet", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await member("PUT", null, { rate: 5, message: "Great" })).status, 401);
    assert.equal((await member("PUT", teenToken, { rate: 5, message: "Great panel" })).status, 403);
    assert.equal((await member("PUT", ashaToken, { rate: 9, message: "Great panel" })).status, 400);
    assert.equal((await member("PUT", ashaToken, { rate: 5, message: "" })).status, 400);
    const r = await member("PUT", ashaToken, { rate: 5, message: "Quick payouts and <b>friendly</b> support", name: "Fake Name" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.status, "pending");
    // a second rating while one waits changes that one
    const again = await member("POST", ashaToken, { rating: 4, text: "Quick payouts and friendly support team" });
    assert.equal(again.status, 200);
    assert.equal(again.body.data.id, r.body.data.id);
    const saved = await db.collection("Testimonial").find({ origin: ORIGIN, reviewer: asha }).toArray();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].rate, 4);
    assert.equal(saved[0].message, "Quick payouts and friendly support team");
    const pub = await member("GET");
    assert.equal(pub.status, 200);
    assert.deepEqual(pub.body.data.map((x) => x.id), [String(old)]);
    assert.equal(pub.body.data[0].name, "Ravi D.");
    assert.ok(!JSON.stringify(pub.body).includes("example.invalid"));
    assert.ok(!JSON.stringify(pub.body).includes("+91"));
});

test("MADP lists this brand's ratings newest first, e-mail masked, with counts and the average", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await call("GET", "/ratings");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = r.body.data;
    assert.equal(d.total, 1);
    assert.equal(d.items[0].member.name, "Asha D.");
    assert.ok(!d.items[0].member.email.startsWith("asha@"));
    assert.equal(d.items[0].rating, 4);
    assert.deepEqual(d.counts, { pending: 1, approved: 1, rejected: 0 });
    assert.equal(d.average, 4);
    const all = (await call("GET", "/ratings?status=all")).body.data;
    assert.deepEqual(all.items.map((x) => x.member.name), ["Asha D.", "Ravi D."]);
    assert.equal(all.items[1].status, "approved");
    assert.equal((await call("GET", "/ratings?status=all&rating=4")).body.data.total, 2);
    assert.equal((await call("GET", `/ratings?status=all&member=${ravi}`)).body.data.total, 1);
    assert.equal((await call("GET", "/ratings?status=nope")).status, 400);
    assert.equal((await call("GET", "/ratings?rating=7")).status, 400);
    // the other brand sees only its own
    const o = (await call("GET", "/ratings", null, { as: OTHER })).body.data;
    assert.deepEqual(o.items.map((x) => x.id), [String(other)]);
});

test("approve shows it on the site, reject takes it down, the same decision twice is 409", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const id = (await call("GET", "/ratings")).body.data.items[0].id;
    assert.equal((await call("GET", `/ratings/${id}`)).body.data.status, "pending");
    assert.equal((await call("POST", `/ratings/${id}/decision`, { decision: "approve" })).status, 400);
    assert.equal((await call("POST", `/ratings/${id}/decision`, { decision: "approve", reason: "Fair review" }, { as: OTHER })).status, 404);
    const a = await call("POST", `/ratings/${id}/decision`, { decision: "approve", reason: "Fair and polite review" });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.deepEqual(a.body.data.before, { status: "pending" });
    assert.deepEqual(a.body.data.after, { status: "approved" });
    assert.equal((await call("POST", `/ratings/${id}/decision`, { decision: "approve", reason: "Approve it again" })).status, 409);
    let pub = (await member("GET")).body.data;
    assert.deepEqual(pub.map((x) => x.id), [id, String(old)]);
    assert.equal(pub[0].rating, 4);
    assert.equal(pub[0].country, "in");
    // a member's later rating does not change the approved one
    await member("PUT", ashaToken, { rate: 1, message: "Second thoughts after a while" });
    assert.equal((await db.collection("Testimonial").findOne({ _id: new mongoose.Types.ObjectId(id) })).rate, 4);
    const down = await call("POST", `/ratings/${id}/decision`, { decision: "reject", reason: "Member asked to remove it" });
    assert.deepEqual(down.body.data.after, { status: "rejected" });
    const legacy = await call("POST", `/ratings/${old}/decision`, { decision: "reject", reason: "Not about the panel" });
    assert.deepEqual(legacy.body.data.before, { status: "approved" });
    pub = (await member("GET")).body.data;
    assert.deepEqual(pub, []);
    const row = await db.collection("Testimonial").findOne({ _id: new mongoose.Types.ObjectId(id) });
    assert.equal(row.reason, "Member asked to remove it");
    assert.match(row.decidedBy, /^madp:/);
});
