// MADP Panel API Contract 1.15.0, admin.partner_surveys: a partner's survey (Supply360) on the member's Surveys page, with
// the member's own link. MADP sends one card per member and says how it ended. Also proves that the panel's own surveys
// (invite, start, finish, points) work as before, with cards around.
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_partner_surveys_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const CATEGORY = "b2c";

let up = false, server, url, db, token, otherToken, asha, ravi, gone, ashaToken, raviToken;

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
    const { default: surveyRouter } = await import("../app/routes/api/Survey.js");
    db = mongoose.connection.db;
    const users = db.collection("User");
    const base = (origin) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });
    const person = async (first, more = {}) => (await users.insertOne({ ...base(ORIGIN), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, category: CATEGORY, ...more })).insertedId;
    const admin = await person("Ada", { role: "admin" });
    const admin2 = await person("Bo", { role: "admin", origin: OTHER });
    asha = await person("Asha");
    ravi = await person("Ravi");
    gone = await person("Gone", { memberStatus: "deleted" });
    token = generate({ _id: String(admin), origin: ORIGIN, role: "admin" });
    otherToken = generate({ _id: String(admin2), origin: OTHER, role: "admin" });
    ashaToken = generate({ _id: String(asha), origin: ORIGIN });
    raviToken = generate({ _id: String(ravi), origin: ORIGIN });
    const app = express();
    app.use(express.json(), cookieParser());
    app.use((req, _res, next) => { req.origin = String(req.headers["x-test-origin"] || ORIGIN); next(); });
    app.use("/api/v1/admin", adminRouter);
    app.use("/api/v1/me", isAuthenticated, meRouter);
    app.use("/api/v1/survey", surveyRouter);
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
const list = async (tok) => (await member("POST", "/me/survey", tok, { status: "active" })).body.data;

test("discovery declares admin.partner_surveys on contract 1.15.0", async () => {
    const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/utils/madpContract.js");
    assert.ok(["1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0", "1.28.0"].includes(CONTRACT_VERSION));
    assert.ok(CAPABILITIES.includes("admin.partner_surveys"));
});

const LINK = "https://survey.example.invalid/r/asha-only-token";
const PROJECT = "s360-demo-1";
const item = (key, memberId, more = {}) => ({ key, memberId: String(memberId), name: "Morning coffee habits", link: LINK, minutes: 8, points: 120, closesAt: null, status: "open", ...more });
const push = (...items) => call("POST", "/partner-surveys", { project: PROJECT, items });
const one = async (...items) => { const r = await push(...items); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.data.results[0]; };
const responses = (user, slug) => db.collection("Response").find({ user, ...(slug ? { "survey.slug": slug } : {}) }).toArray();
let slug;

test("a card is on that member's Surveys page only, without the link; starting it gives their own link", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.deepEqual(await one(item("c1", asha)), { key: "c1", ok: true, status: "open" });
    assert.deepEqual(await one(item("c1", asha)), { key: "c1", ok: true, status: "open" });
    const mine = await list(ashaToken);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].name, "Morning coffee habits");
    assert.equal(mine[0].points, 120);
    assert.ok(!JSON.stringify(mine).includes("asha-only-token"));
    assert.equal((await list(raviToken)).length, 0);
    slug = mine[0].slug;
    const n = (await member("GET", "/me/survey", ashaToken)).body.data;
    assert.equal(n.external.all, 1);
    // somebody else can't open it
    assert.notEqual((await member("PUT", "/me/survey", raviToken, { slug })).body.status, "success");
    const s = await member("PUT", "/me/survey", ashaToken, { slug });
    assert.equal(s.body.status, "success", JSON.stringify(s.body));
    assert.equal(s.body.data.link, LINK);
    assert.deepEqual(s.body.data.pages, []);
    // started: still there to resume, and MADP sending "open" again does not undo it
    assert.equal((await one(item("c1", asha))).status, "started");
    assert.deepEqual((await list(ashaToken)).map((x) => x.slug), [slug]);
    assert.equal((await member("PUT", "/me/survey", ashaToken, { slug })).body.data.link, LINK);
    // opening a card is not a completion: no response, no points
    assert.equal((await responses(asha)).length, 0);
    await member("PATCH", "/me/survey", ashaToken, { respID: s.body.data.respID });
    await member("PATCH", "/survey/response", ashaToken, { sid: s.body.data.respID, status: "complete" });
    assert.equal((await responses(asha)).length, 0);
});

test("finished: hidden while the points wait, then paid once; the outcome can't change afterwards", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await one(item("c1", asha, { status: "review" }))).status, "review");
    assert.equal((await list(ashaToken)).length, 0);
    assert.notEqual((await member("PUT", "/me/survey", ashaToken, { slug })).body.status, "success");
    assert.equal((await responses(asha)).length, 0);
    const done = item("c1", asha, { status: "complete", points: 100 });
    assert.deepEqual(await one(done), { key: "c1", ok: true, status: "complete" });
    assert.deepEqual(await one(done), { key: "c1", ok: true, status: "complete" });
    const [r, ...more] = await responses(asha);
    assert.equal(more.length, 0);
    assert.equal(r.status, "complete");
    assert.equal(r.points, 100);
    assert.equal(r.survey.name, "Morning coffee habits");
    assert.deepEqual(await one(item("c1", asha, { status: "terminate" })), { key: "c1", ok: false, status: "complete", reason: "already_complete" });
    const p = (await member("GET", "/me/points", ashaToken)).body.data;
    assert.equal(p.respPoints, 100);
});

test("terminate, quota full, reject and withdraw give no points; a closed survey is hidden", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await push(item("t1", ravi, { name: "Term one" }), item("q1", ravi, { name: "Quota one" }), item("x1", ravi, { name: "Reject one" }), item("w1", ravi, { name: "Withdrawn one" }), item("old", ravi, { name: "Closed one", closesAt: new Date(Date.now() - 1000).toISOString() }));
    assert.deepEqual((await list(raviToken)).map((x) => x.name).sort(), ["Quota one", "Reject one", "Term one", "Withdrawn one"]);
    const r = await push(item("t1", ravi, { status: "terminate" }), item("q1", ravi, { status: "overquota" }), item("x1", ravi, { status: "rejected" }), item("w1", ravi, { status: "withdrawn" }));
    assert.ok(r.body.data.results.every((x) => x.ok));
    assert.equal((await list(raviToken)).length, 0);
    const rows = await responses(ravi);
    assert.deepEqual(rows.map((x) => x.status).sort(), ["overquota", "terminate"]);
    assert.ok(rows.every((x) => x.points === 0));
    // a withdrawn card can come back
    assert.equal((await one(item("w1", ravi))).status, "open");
    assert.equal((await list(raviToken)).length, 1);
    await one(item("w1", ravi, { status: "withdrawn" }));
});

test("bad cards are refused one by one; another brand can't reach this member", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await push(item("b1", asha, { link: "http://plain.example.invalid" }), item("b2", "nope"), item("b3", "a".repeat(24)), item("b4", gone), item("b5", asha, { points: -1 }), item("b6", asha, { status: "paid" }), item("c1", ravi, { status: "complete" }));
    assert.deepEqual(r.body.data.results.map((x) => x.reason), ["bad_link", "bad_member", "unknown_member", "member_not_active", "bad_points", "bad_status", "other_member"]);
    assert.equal((await call("POST", "/partner-surveys", { project: PROJECT, items: [] })).status, 400);
    assert.equal((await call("POST", "/partner-surveys", { items: [item("z", asha)] })).status, 400);
    const o = await call("POST", "/partner-surveys", { project: PROJECT, items: [item("o1", asha)] }, { as: OTHER });
    assert.equal(o.body.data.results[0].reason, "unknown_member");
    assert.equal((await member("POST", "/admin/partner-surveys", ashaToken, { project: PROJECT, items: [item("z", asha)] })).status >= 400, true);
    assert.equal(await db.collection("PartnerSurvey").countDocuments({ key: { $in: ["b1", "b2", "b3", "b4", "b5", "b6", "z", "o1"] } }), 0);
});

test("the panel's own surveys work as before: invite, see it, start, finish, points", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await push(item("side", ravi, { name: "Card next to it" }));
    const made = await call("POST", "/surveys", { name: "Own survey", slug: "own-survey", category: CATEGORY, source: "external", points: 40, loi: 5, link: "https://own.example.invalid/?id=$uid" });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const id = made.body.data.id;
    assert.equal((await call("POST", `/surveys/${id}/status`, { status: "active" })).status, 200);
    const inv = await call("POST", `/surveys/${id}/invite?dryRun=0`, {});
    assert.equal(inv.status, 200, JSON.stringify(inv.body));
    assert.ok(inv.body.data.invited >= 2);
    assert.ok((await list(raviToken)).some((x) => x.slug === "own-survey"));
    const s = await member("PUT", "/me/survey", raviToken, { slug: "own-survey" });
    assert.equal(s.body.status, "success", JSON.stringify(s.body));
    assert.equal(s.body.data.link, "https://own.example.invalid/?id=$uid");
    const sid = s.body.data.respID;
    let [row] = await responses(ravi, "own-survey");
    assert.equal(String(row._id), sid);
    assert.equal(row.status, "dropout");
    const back = await member("PATCH", "/survey/response", raviToken, { sid, status: "complete" });
    assert.equal(back.body.status, "success", JSON.stringify(back.body));
    [row] = await responses(ravi, "own-survey");
    assert.equal(row.status, "complete");
    assert.equal(row.points, 40);
    assert.ok(row.timeline.end);
    // it ends once, and only the member's own
    await member("PATCH", "/survey/response", raviToken, { sid, status: "terminate" });
    await member("PATCH", "/survey/response", ashaToken, { sid, status: "terminate" });
    assert.equal((await responses(ravi, "own-survey"))[0].status, "complete");
    assert.notEqual((await member("PUT", "/me/survey", raviToken, { slug: "own-survey" })).body.status, "success");
    assert.deepEqual((await list(raviToken)).map((x) => x.name), ["Card next to it"]);
});
