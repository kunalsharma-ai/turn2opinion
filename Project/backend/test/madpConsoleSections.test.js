// MADP console sections ported from the MFR backend: Help centre, Site & legal pages, Portal messages, Expert
// verification, Feature switches and Auto reminders (admin.help, admin.content, admin.messages, admin.experts,
// admin.switches, admin.reminders). Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when
// none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_sections_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const MADP_A = "11111111-1111-4111-8111-111111111111";
const MADP_B = "22222222-2222-4222-8222-222222222222";
const PRO = "b2b";
const TEEN = "minor";

let up = false, server, url, token, models, ids = {};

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
    await Promise.all(Object.values(models).filter((m) => m?.init).map((m) => m.init().catch(() => {})));
    const col = models.User.collection;
    const admin = await col.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    const pro = await col.insertOne({ origin: ORIGIN, role: "user", name: { first: "Pia", last: "Pro" }, mail: "pia@example.invalid", category: PRO, isDeleted: false });
    const con = await col.insertOne({ origin: ORIGIN, role: "user", name: { first: "Cal" }, mail: "cal@example.invalid", category: "b2c", isDeleted: false });
    await col.insertOne({ origin: ORIGIN, role: "user", name: { first: "Tia" }, mail: "tia@example.invalid", category: TEEN, isDeleted: false });
    await col.insertOne({ origin: OTHER, role: "user", name: { first: "Oz" }, mail: "oz@example.invalid", category: "b2c", isDeleted: false });
    Object.assign(ids, { pro: pro.insertedId, con: con.insertedId });
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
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

const call = (path, { method = "GET", body, actor = MADP_A } = {}) =>
    fetch(`${url}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "x-madp-origin": ORIGIN, "x-madp-actor": actor, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

test("discovery lists the six sections", async () => {
    const { CAPABILITIES } = await import("../app/utils/madpContract.js");
    for (const c of ["admin.help", "admin.content", "admin.messages", "admin.experts", "admin.switches", "admin.reminders"]) assert.ok(CAPABILITIES.includes(c), c);
});

test("help centre: add, edit, publish; teen money guardrail; one brand only", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let r = await call("/help", { method: "POST", body: { slug: "how-points-work", topic: "rewards", title: "How points work", body: ["You earn points for each survey."] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const id = r.body.data.id;
    r = await call("/help", { method: "POST", body: { slug: "cash", topic: "rewards", title: "Cash out", body: ["Get PayPal cash"] } });
    assert.equal(r.status, 422);
    r = await call("/help", { method: "POST", body: { slug: "how-points-work", topic: "rewards", title: "Again", body: ["x"] } });
    assert.equal(r.status, 409);
    r = await call(`/help/${id}`, { method: "PUT", body: { title: "How your points work" } });
    assert.equal(r.status, 200);
    r = await call(`/help/${id}/status`, { method: "POST", body: { status: "published" } });
    assert.equal(r.body.data.after.status, "published");
    r = await call("/help");
    assert.equal(r.body.data.length, 1);
    assert.equal(r.body.data[0].title, "How your points work");
    assert.equal(await models.HelpArticle.countDocuments({ origin: OTHER }), 0);
});

test("site and legal pages: a legal page needs a second admin; the site reads the live copy", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let r = await call("/content", { method: "POST", body: { key: "privacy", title: "Privacy", body: [{ h2: "Who we are" }, "We are a research panel."] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const id = r.body.data.id;
    assert.equal(r.body.data.after.kind, "legal");
    r = await call(`/content/${id}/publish`, { method: "POST" });
    assert.equal(r.status, 409); // not from review
    await call(`/content/${id}/review`, { method: "POST" });
    r = await call(`/content/${id}/publish`, { method: "POST" });
    assert.equal(r.body.code, "four_eyes");
    r = await call(`/content/${id}/publish`, { method: "POST", actor: MADP_B });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.after.version, 1);
    r = await call(`/content/${id}/revisions`);
    assert.equal(r.body.data.length, 1);
    const { forSite } = await import("../app/routes/api/Content.js");
    const live = await forSite(ORIGIN, "privacy");
    assert.equal(live.title, "Privacy");
    assert.equal(await forSite(OTHER, "privacy"), null);
    r = await call("/content", { method: "POST", body: { key: "about", title: "About", body: [{ html: "<b>x</b>" }] } });
    assert.equal(r.status, 400);
});

test("portal messages: draft, edit, count, send once to members' inboxes, and withdraw", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let r = await call("/messages", { method: "POST", body: { title: "Hello", body: "New surveys this week", cta: "/member/surveys" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const id = r.body.data.id;
    r = await call("/messages", { method: "POST", body: { title: "Bad", body: "x", cta: "https://evil.example" } });
    assert.equal(r.status, 400);
    r = await call(`/messages/${id}`, { method: "PUT", body: { subtitle: "This week" } });
    assert.equal(r.status, 200);
    r = await call(`/messages/${id}/preview`, { method: "POST", body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.teens, 0); // teens only when the filter names them
    const expected = r.body.data.recipients;
    assert.ok(expected >= 2);
    r = await call(`/messages/${id}/send`, { method: "POST", body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.recipients, expected);
    assert.equal(await models.MessageReceipt.countDocuments({ message: new mongoose.Types.ObjectId(id) }), expected);
    // no teen, no other brand, no staff got it
    const users = (await models.MessageReceipt.find({ message: new mongoose.Types.ObjectId(id) }).lean()).map((x) => String(x.user));
    const got = await models.User.collection.find({ _id: { $in: users.map((u) => new mongoose.Types.ObjectId(u)) } }).toArray();
    assert.ok(got.every((u) => u.origin === ORIGIN && u.category !== TEEN && u.role === "user"));
    // a second send (double click, retry) sends nothing more
    r = await call(`/messages/${id}/send`, { method: "POST", body: {} });
    assert.equal(r.status, 409);
    assert.equal(await models.MessageReceipt.countDocuments({ message: new mongoose.Types.ObjectId(id) }), expected);
    r = await call(`/messages/${id}`);
    assert.equal(r.body.data.status, "sent");
    assert.equal(r.body.data.recipients, expected);
    r = await call(`/messages/${id}`, { method: "PUT", body: { subtitle: "Too late" } });
    assert.equal(r.status, 409);
    r = await call(`/messages/${id}/withdraw`, { method: "POST" });
    assert.equal(r.status, 200);
    r = await call(`/messages/${id}`);
    assert.equal(r.body.data.status, "withdrawn");
});

test("expert verification: list, open and decide a waiting request", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let r = await call("/experts");
    assert.equal(r.status, 200);
    assert.equal(r.body.data.total, 0);
    const v = await models.ExpertVerification.create({ origin: ORIGIN, user: ids.pro, linkedin: "https://www.linkedin.com/in/pia", workEmail: "pia@clinic.example", workDomain: "clinic.example" });
    const c = await models.ExpertVerification.create({ origin: ORIGIN, user: ids.con, linkedin: "https://www.linkedin.com/in/cal" });
    r = await call("/experts");
    assert.equal(r.body.data.counts.requested, 2);
    assert.ok(!JSON.stringify(r.body).includes("pia@clinic.example")); // work e-mail masked
    r = await call(`/experts/${v._id}`);
    assert.equal(r.body.data.member.segment, "professional");
    r = await call(`/experts/${c._id}/decision`, { method: "POST", body: { decision: "verified" } });
    assert.equal(r.status, 409); // only professionals
    r = await call(`/experts/${v._id}/decision`, { method: "POST", body: { decision: "declined", note: "no" } });
    assert.equal(r.body.code, "reason_required");
    r = await call(`/experts/${v._id}/decision`, { method: "POST", body: { decision: "verified" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await call(`/experts/${v._id}/decision`, { method: "POST", body: { decision: "declined", note: "changed my mind" } });
    assert.equal(r.status, 409);
});

test("feature switches: saved with a reason, narrowed rows win, kill turns everything off", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let r = await call("/switches");
    assert.equal(r.status, 200);
    assert.ok(r.body.data.switches.length > 10);
    assert.ok(r.body.data.switches.every((s) => s.effective === false && s.panelActs === false));
    r = await call("/switches/redemptions", { method: "PUT", body: { on: true } });
    assert.equal(r.body.code, "reason_required");
    r = await call("/switches/redemptions", { method: "PUT", body: { on: true, reason: "Open rewards" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await call("/switches/redemptions", { method: "PUT", body: { on: false, reason: "Not for India yet", country: "in" } });
    assert.equal(r.status, 200);
    r = await call("/switches?country=in");
    assert.equal(r.body.data.switches.find((s) => s.key === "redemptions").effective, false);
    r = await call("/switches");
    assert.equal(r.body.data.switches.find((s) => s.key === "redemptions").effective, true);
    r = await call("/switches/points_hold", { method: "PUT", body: { on: true, value: 500, reason: "Hold points" } });
    assert.equal(r.status, 400);
    r = await call("/switches/kill", { method: "PUT", body: { on: true, reason: "Stop all now" } });
    assert.equal(r.status, 200);
    r = await call("/switches");
    assert.equal(r.body.data.killed, true);
    assert.equal(r.body.data.switches.find((s) => s.key === "redemptions").effective, false);
    r = await call("/switches/nope", { method: "PUT", body: { on: true, reason: "whatever" } });
    assert.equal(r.status, 404);
});

test("auto reminders: settings saved and checked; preview and channels answer 501; nothing is sent", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let r = await call("/reminders");
    assert.equal(r.status, 200);
    assert.equal(r.body.data.saved, false);
    assert.equal(r.body.data.cases.length, 8);
    assert.equal(r.body.data.panelSends, false);
    r = await call("/reminders", { method: "PUT", body: { cases: { surveys: { enabled: true, everyDays: 0 } } } });
    assert.equal(r.status, 400);
    r = await call("/reminders", { method: "PUT", body: { cases: { surveys: { enabled: true, everyDays: 4 } }, minGapDays: 3, reason: "Weekly nudge" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.cases.find((c) => c.key === "surveys").everyDays, 4);
    assert.equal(r.body.data.minGapDays, 3);
    assert.equal((await call("/reminders/preview", { method: "POST", body: {} })).status, 501);
    r = await call("/channels");
    assert.equal(r.status, 200);
    assert.ok(r.body.data.channels.every((c) => c.setup === null));
    assert.equal((await call("/channels/sms", { method: "PUT", body: { provider: "twilio" } })).status, 501);
});
