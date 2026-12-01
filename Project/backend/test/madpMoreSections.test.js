// MADP: the console's Expert verification, Rewards, Engagement, Data requests, Help centre and Site & legal pages on
// this panel's own records, through the admin API with the brand's admin token. Needs a MongoDB: MONGO_TEST_URL,
// default mongodb://127.0.0.1:27017. Skips when none is reachable.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_more_sections_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const PRO = "b2b", CONSUMER = "b2c", TEEN = "minor";
const MADP_A = "11111111-1111-4111-8111-111111111111";
const MADP_B = "22222222-2222-4222-8222-222222222222";

let up = false, server, url, models, token, ids = {};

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
    const { User, ExpertVerification, DataRequest, Redemption, Task, TaskEntry, Response } = models;
    await Promise.all(Object.values(models).filter((m) => m?.init).map((m) => m.init().catch(() => {})));
    const col = User.collection;
    const base = { origin: ORIGIN, role: "user", isDeleted: false, createdAt: new Date(), updatedAt: new Date() };
    const admin = await col.insertOne({ ...base, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: CONSUMER });
    const pro = await col.insertOne({ ...base, name: { first: "Ravi", last: "Kumar" }, mail: "ravi@example.invalid", category: PRO });
    const mina = await col.insertOne({ ...base, name: { first: "Mina", last: "Member" }, mail: "mina@example.invalid", category: CONSUMER });
    const teen = await col.insertOne({ ...base, name: { first: "Tara", last: "Teen" }, mail: "tara@example.invalid", category: TEEN });
    const other = await col.insertOne({ origin: OTHER, role: "user", name: { first: "Other" }, mail: "x@example.invalid", category: CONSUMER, isDeleted: false });
    Object.assign(ids, { pro: pro.insertedId, mina: mina.insertedId, teen: teen.insertedId });
    ids.expPro = (await ExpertVerification.create({ origin: ORIGIN, user: pro.insertedId, linkedin: "https://www.linkedin.com/in/ravi", workEmail: "ravi@clinic.example", workDomain: "clinic.example" }))._id;
    ids.expMina = (await ExpertVerification.create({ origin: ORIGIN, user: mina.insertedId, workEmail: "mina@shop.example", workDomain: "shop.example" }))._id;
    await ExpertVerification.create({ origin: OTHER, user: other.insertedId, workDomain: "other.example" });
    ids.dr = (await DataRequest.create({ origin: ORIGIN, user: mina.insertedId, kind: "delete", reason: "Not using it" }))._id;
    ids.red = (await Redemption.create({ origin: ORIGIN, user: mina.insertedId, reference: "R-1", item: { key: "amazon-5", kind: "giftcard", title: "Gift card" }, points: 500, payout: { method: "email", destination: "mina@example.invalid", masked: "m***@example.invalid" } }))._id;
    const idea = await Task.create({ origin: ORIGIN, kind: "idea", title: "Name our mascot", audience: ["teen"], points: 25 });
    ids.idea = (await TaskEntry.create({ origin: ORIGIN, task: idea._id, user: teen.insertedId, text: "Sparky", status: "submitted" }))._id;
    // survey activity today and yesterday for the streak figures
    const day = (n) => new Date(Date.now() - n * 86400000);
    await Response.collection.insertMany([
        { origin: ORIGIN, user: mina.insertedId, survey: { slug: "s1" }, status: "complete", isDeleted: false, createdAt: day(1), updatedAt: day(1) },
        { origin: ORIGIN, user: mina.insertedId, survey: { slug: "s2" }, status: "complete", isDeleted: false, createdAt: day(0), updatedAt: day(0) },
        { origin: OTHER, user: other.insertedId, survey: { slug: "s1" }, status: "complete", isDeleted: false, createdAt: day(0), updatedAt: day(0) },
    ]);
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });

    const app = express();
    app.use(express.json());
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

const call = (path, { method = "GET", body, actor = MADP_A } = {}) =>
    fetch(`${url}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "x-madp-origin": ORIGIN, "x-madp-actor": actor, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

test("expert verification: this brand's queue, masked work e-mail, only professionals can be verified", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const q = await call("/experts");
    assert.equal(q.status, 200);
    assert.equal(q.body.data.total, 2); // not the other brand's
    const p = q.body.data.items.find((x) => x.id === String(ids.expPro));
    assert.equal(p.member.segment, "professional");
    assert.notEqual(p.workEmail, "ravi@clinic.example");
    assert.equal(p.workDomain, "clinic.example");
    assert.equal((await call(`/experts/${ids.expMina}/decision`, { method: "POST", body: { decision: "verified" } })).status, 409);
    const ok = await call(`/experts/${ids.expPro}/decision`, { method: "POST", body: { decision: "verified", adminNote: "LinkedIn matches" } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.after.status, "verified");
    assert.equal((await call(`/experts/${ids.expPro}/decision`, { method: "POST", body: { decision: "declined", note: "Decided already" } })).status, 409);
});

test("site and legal pages: draft, review, a second admin publishes, and the revision is kept", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const c = await call("/content", { method: "POST", body: { key: "privacy", title: "Privacy", body: ["We keep your data safe."] } });
    assert.equal(c.status, 200);
    const id = c.body.data.id;
    assert.equal(c.body.data.after.kind, "legal");
    assert.equal((await call(`/content/${id}/review`, { method: "POST" })).status, 200);
    assert.equal((await call(`/content/${id}/publish`, { method: "POST" })).status, 409); // same admin: four eyes
    const pub = await call(`/content/${id}/publish`, { method: "POST", actor: MADP_B });
    assert.equal(pub.status, 200);
    assert.equal(pub.body.data.after.version, 1);
    const page = await models.ContentPage.findById(id).lean();
    assert.equal(page.live.title, "Privacy"); // what the site's GET /api/v1/content/privacy reads
    assert.equal((await call(`/content/${id}/revisions`)).body.data.length, 1);
    assert.equal((await call("/content")).body.data.length, 1);
});

test("help centre: create, publish, and teen copy never mentions money", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const bad = await call("/help", { method: "POST", body: { slug: "cash-out", topic: "rewards", title: "Cash out", body: ["Get cash via PayPal"] } });
    assert.equal(bad.status, 422);
    const a = await call("/help", { method: "POST", body: { slug: "start-here", topic: "start", title: "Start here", body: ["Finish your profile first."] } });
    assert.equal(a.status, 200);
    assert.equal((await call(`/help/${a.body.data.id}/status`, { method: "POST", body: { status: "published" } })).status, 200);
    const list = await call("/help");
    assert.equal(list.body.data[0].status, "published");
});

test("rewards: catalogue, redemption queue with masked payout, draws off until enabled, offers", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await call("/rewards/catalogue", { method: "POST", body: { key: "amazon-5", kind: "giftcard", title: "Gift card", points: 500 } })).status, 422); // teens would see it
    const it = await call("/rewards/catalogue", { method: "POST", body: { key: "amazon-5", kind: "giftcard", title: "Gift card", points: 500, audience: ["consumer"] } });
    assert.equal(it.status, 200);
    assert.equal((await call("/rewards/catalogue")).body.data.length, 1);
    const q = await call("/redemptions");
    assert.equal(q.status, 200);
    assert.equal(q.body.data.items[0].payout.masked, "m***@example.invalid");
    assert.equal(q.body.data.items[0].payout.destination, undefined);
    const ap = await call(`/redemptions/${ids.red}/decision`, { method: "POST", body: { status: "approved", reason: "Checked the account" } });
    assert.equal(ap.status, 200);
    assert.equal(ap.body.data.after, "approved");
    const dr = await call("/draws");
    assert.equal(dr.status, 200);
    assert.equal(dr.body.data.enabled, false);
    const of = await call("/offers", { method: "POST", body: { title: "Double week", multiplier: 2, startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 7 * 86400000).toISOString() } });
    assert.equal(of.status, 200);
    assert.equal((await call(`/offers/${of.body.data.id}/end`, { method: "POST" })).body.data.active, false);
});

test("engagement: tasks, idea moderation pays the points once, stories, streaks from survey activity", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const poll = await call("/engagement/tasks", { method: "POST", body: { kind: "poll", title: "Tea or coffee?", day: "2026-12-02", options: [{ label: "Tea" }, { label: "Coffee" }], audience: ["consumer"] } });
    assert.equal(poll.status, 200);
    assert.equal((await call("/engagement/tasks")).body.data.length, 2);
    const ideas = await call("/engagement/ideas");
    assert.equal(ideas.body.data.length, 1);
    assert.equal(ideas.body.data[0].by, "Tara T.");
    assert.equal((await call(`/engagement/ideas/${ids.idea}`, { method: "POST", body: { status: "approved" } })).status, 200);
    assert.equal((await call(`/engagement/ideas/${ids.idea}`, { method: "POST", body: { status: "approved" } })).status, 409);
    assert.equal(await models.Rewards.countDocuments({ origin: ORIGIN, category: "task" }), 1);
    const st = await call("/engagement/stories", { method: "POST", body: { type: "story", title: "Your answers changed a menu", audience: ["consumer"] } });
    assert.equal(st.status, 200);
    const sk = await call("/engagement/streaks?days=7");
    assert.equal(sk.status, 200);
    assert.equal(sk.body.data.perDay.reduce((s, d) => s + d.members, 0), 2); // Mina on two days, not the other brand
    assert.equal(sk.body.data.currentStreaks["1-6"], 1);
});

test("data requests: open queue, blocked by an open reward request, then approved", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const q = await call("/data-requests");
    assert.equal(q.status, 200);
    assert.equal(q.body.data.total, 1);
    assert.equal(q.body.data.items[0].member.email.includes("mina@"), false);
    const one = await call(`/data-requests/${ids.dr}`);
    assert.equal(one.body.data.blockers.openRewards, 1);
    assert.equal((await call(`/data-requests/${ids.dr}/decision`, { method: "POST", body: { status: "approved", reason: "Checked it" } })).status, 409);
    await models.Redemption.updateOne({ _id: ids.red }, { $set: { open: false, status: "fulfilled" } });
    const ok = await call(`/data-requests/${ids.dr}/decision`, { method: "POST", body: { status: "approved", reason: "Checked it" } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.after, "approved");
});
