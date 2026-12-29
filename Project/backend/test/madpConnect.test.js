// MADP Panel API Contract 1.20.0, admin.connect: Connect in the member dashboard (app/member/connect.js). Real routes
// and MongoDB: what shows when, what is sent to Connect, the notice, and a parent's yes or no.
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import http from "node:http";
import { EventEmitter } from "node:events";
import assert from "node:assert/strict";
import express from "express";
import fileUpload from "express-fileupload";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_connect_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const CATEGORY = "b2c";
const TEEN = "b2c - minor";
const CONTRACT_FILE = "../app/utils/madpContract.js";

let up = false, server, url, db, token, otherToken, asha, ravi, ashaToken, raviToken, tara, teenToken;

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
    const { parentPage } = await import("../app/member/connect.js");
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
    tara = await person("Tara", { category: TEEN });
    teenToken = generate({ _id: String(tara), origin: ORIGIN });
    raviToken = generate({ _id: String(ravi), origin: ORIGIN });
    const app = express();
    app.use(express.json(), express.urlencoded({ extended: false }), cookieParser(), fileUpload());
    app.use((req, _res, next) => { req.origin = String(req.headers["x-test-origin"] || ORIGIN); next(); });
    app.use("/api/v1/admin", adminRouter);
    app.use("/api/v1/me", isAuthenticated, meRouter);
    app.get("/api/v1/connect-parent", parentPage);
    app.post("/api/v1/connect-parent", parentPage);
    app.use((e, _req, res, _next) => res.status(typeof e.code === "number" ? e.code : 500).json({ status: "error", message: e.message }));
    server = app.listen(0);
    url = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const request = (method, p, body, headers) =>
    fetch(`${url}${p}`, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined })
        .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const call = (method, p, body, { as = ORIGIN } = {}) =>
    request(method, `/admin${p}`, body, { authorization: `Bearer ${as === ORIGIN ? token : otherToken}`, "x-madp-origin": as, "x-test-origin": as });
const member = (method, p, tok, body) => request(method, p, body, tok ? { authorization: `Bearer ${tok}` } : {});
/** What the parent's browser does with the link: opens the page, or presses one of its buttons. */
const parent = async (method, t, answer) => {
    const r = await fetch(`${url}/connect-parent${method === "GET" ? `?t=${t}` : ""}`, { method, body: method === "POST" ? new URLSearchParams({ t, answer }) : undefined });
    return { status: r.status, text: await r.text() };
};
const PARENT = "pia.demo@example.invalid";
const parentReady = () => db.collection("User").updateOne({ _id: tara }, { $set: { parent: { email: PARENT, name: { first: "Pia" }, consent: true, consentStatus: "approved" } } });
const parentGone = () => db.collection("User").updateOne({ _id: tara }, { $set: { "parent.consentStatus": "withdrawn" } });

/* The panel's mail service, and Connect itself, played here: the real calls over HTTP, with no message sent. */
const mails = [], launches = [];
let mailWorks = true, answer = () => [201, { url: "https://connect.example.test/launch#code=demo", code: "demo", expiresAt: "2026-12-28T20:00:00.000Z" }];
let newsAnswer = () => [200, { items: [] }];
const realRequest = http.request;
http.request = function (options, done) {
    if (options?.hostname !== "email") return realRequest.apply(this, arguments);
    const req = new EventEmitter();
    req.setTimeout = () => req;
    let sent = "";
    req.write = (c) => { sent += c; return true; };
    req.end = (c) => {
        if (c) sent += c;
        if (mailWorks) mails.push(JSON.parse(sent));
        const res = new EventEmitter();
        res.statusCode = mailWorks ? 200 : 500;
        setImmediate(() => { done(res); res.emit("data", JSON.stringify({ status: mailWorks ? "success" : "error" })); res.emit("end"); });
    };
    return req;
};
const connectServer = await new Promise((r) => {
    const s = http.createServer((req, res) => {
        let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
            launches.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(b) });
            const [status, data] = req.url.endsWith("/news") ? newsAnswer() : answer(); res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data));
        });
    }).listen(0, "127.0.0.1", () => r(s));
});
after(() => { http.request = realRequest; connectServer.close(); });

const KEY = "demo-connect-key-for-tests-only-0123456789";
const save = (more = {}) => ({ live: true, url: `http://127.0.0.1:${connectServer.address().port}`, listing: "notice", noticeDays: 14, notice: { title: "New: Connect", message: "Say hello to Connect." }, categories: [CATEGORY, TEEN], guardianMails: true, reason: "Demo reason for the test", ...more });
const state = async (tok) => (await member("GET", "/me/connect", tok)).body.data;
const act = (tok, action, more = {}) => member("POST", "/me/connect", tok, { action, ...more });
const answers = () => db.collection("ConnectAnswer");
const tokenIn = (m) => m.content.match(/connect-parent\?t=([\w-]{43})/)[1];

test("Connect stays hidden until MADP switches it on, and only for the chosen member types", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const { CONTRACT_VERSION, CAPABILITIES } = await import(CONTRACT_FILE);
    assert.equal(CONTRACT_VERSION, "1.20.0");
    assert.ok(CAPABILITIES.includes("admin.connect"));
    const first = await call("GET", "/connect/settings");
    assert.equal(first.status, 200);
    assert.equal(first.body.data.live, false);
    assert.equal(first.body.data.keySet, false);
    assert.deepEqual(await state(ashaToken), { show: false });
    assert.equal((await act(ashaToken, "open")).status, 404);

    const noKey = await call("PUT", "/connect/settings", save());
    assert.equal(noKey.status, 400);
    assert.equal(noKey.body.code, "no_key");
    for (const wrong of [{ url: "http://connect.example.test" }, { url: "https://user:pw@connect.example.test" }, { listing: "all" }, { noticeDays: 400 }, { categories: "all" }, { reason: "" }, { notice: { title: "", message: "" } }])
        assert.equal((await call("PUT", "/connect/settings", save({ key: KEY, ...wrong }))).status, 400, JSON.stringify(wrong));

    const saved = await call("PUT", "/connect/settings", save({ key: KEY, categories: [TEEN] }));
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data.keySet, true);
    assert.ok(!JSON.stringify(saved.body).includes(KEY), "the key is never answered");
    const stored = await db.collection("ConnectSetting").findOne({ origin: ORIGIN });
    assert.ok(!JSON.stringify(stored).includes(KEY), "and is stored encrypted");
    assert.deepEqual(await state(ashaToken), { show: false }, "her member type is not chosen");

    assert.equal((await call("PUT", "/connect/settings", save())).status, 200, "a left-out key stays");
    assert.equal((await state(ashaToken)).show, true);
    assert.equal((await call("GET", "/connect/settings", undefined, { as: OTHER })).body.data.live, false, "another brand has its own settings");
});

test("opening Connect: a one-use address for this member only, without name or e-mail", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await act(ashaToken, "open", { section: "messages", externalUserId: String(ravi) });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.data, { url: "https://connect.example.test/launch#code=demo" });
    assert.deepEqual(launches.at(-1), { path: "/api/v1/panel-network/launch", auth: `Bearer ${KEY}`, body: { externalUserId: String(asha), section: "messages" } });
    await act(ashaToken, "open", { section: "admin" });
    assert.deepEqual(launches.at(-1).body, { externalUserId: String(asha) });

    const normal = answer;
    for (const [status, reason, code] of [[404, "not_ready", "preparing"], [404, "held", "held"], [404, "left_out", "closed"], [403, "suspended", "suspended"], [403, "off", "closed"], [403, "guardian", "preparing"], [500, "", "unreachable"]]) {
        answer = () => [status, { error: { code: "x", message: "internal words", details: { reason } } }];
        const e = await act(ashaToken, "open");
        assert.equal(e.body.code, code);
        assert.ok(!e.body.message.includes("internal"));
    }
    answer = () => [200, { url: "javascript:alert(1)" }];
    assert.equal((await act(ashaToken, "open")).status, 424);
    answer = normal;
    assert.equal((await member("POST", "/me/connect", undefined, { action: "open" })).status, 401);
});

test("the notice: shown until answered, its first date kept, and No thanks reaches MADP without a name", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const before = new Date(Date.now() - 1000).toISOString();
    assert.equal((await state(ashaToken)).notice.title, "New: Connect");
    await act(ashaToken, "seen");
    const first = (await answers().findOne({ user: asha })).noticeAt;
    assert.ok(first);
    assert.ok((await state(ashaToken)).notice, "seen is not answered");
    await act(ashaToken, "ok");
    assert.equal((await state(ashaToken)).notice, null);
    assert.equal(+(await answers().findOne({ user: asha })).noticeAt, +first);

    const no = await act(raviToken, "no");
    assert.equal(no.body.data.optedOut, true);
    assert.equal(no.body.data.notice, null);
    const list = (await call("GET", `/connect/members?since=${encodeURIComponent(before)}&limit=500`)).body.data;
    assert.equal(list.total, 2);
    assert.deepEqual(Object.keys(list.items[0]).sort(), ["changedAt", "guardianConsentAt", "guardianDeclinedAt", "id", "noticeAt", "optedOutAt"]);
    const rv = list.items.find((x) => x.id === String(ravi));
    assert.ok(rv.noticeAt && rv.optedOutAt);
    assert.equal(list.items.find((x) => x.id === String(asha)).optedOutAt, null);
    assert.equal((await call("GET", "/connect/members?limit=1&page=2")).body.data.items.length, 1);
    assert.equal((await call("GET", `/connect/members?since=${encodeURIComponent(new Date(Date.now() + 60000).toISOString())}`)).body.data.total, 0);
    assert.equal((await call("GET", "/connect/members?since=soon")).status, 400);
    assert.equal((await call("GET", "/connect/members", undefined, { as: OTHER })).body.data.total, 0);
    const c = (await call("GET", "/connect/settings")).body.data.counts;
    assert.deepEqual(c, { noticed: 2, optedOut: 1, guardianYes: 0, guardianNo: 0 });
});

test("a panel where members join by themselves invites them, and records no notice", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await call("PUT", "/connect/settings", save({ listing: "join" }));
    await answers().deleteOne({ user: asha });
    const n = (await state(ashaToken)).notice;
    assert.equal(n.join, true);
    assert.equal(n.days, 0);
    await act(ashaToken, "seen");
    assert.equal(await answers().countDocuments({ user: asha }), 0);
    const total = (await call("GET", "/connect/members")).body.data.total;
    await act(ashaToken, "ok");
    assert.equal((await state(ashaToken)).notice, null);
    assert.equal((await answers().findOne({ user: asha })).noticeAt, undefined);
    assert.equal((await call("GET", "/connect/members")).body.data.total, total, "nothing for MADP to read");
    // who opened it needs no invitation any more
    await answers().deleteOne({ user: asha });
    assert.equal((await act(ashaToken, "open")).status, 200);
    assert.equal((await state(ashaToken)).notice, null);
    await call("PUT", "/connect/settings", save());
});

test("the bell: what waits in SampConnect as numbers, asked once a minute, and quiet when it does not answer", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const news = async (tok) => (await member("GET", "/me/connect/news", tok));
    const asked = () => launches.filter((l) => l.path.endsWith("/news")).length;
    const at = "2026-12-29T03:00:00.000Z";
    newsAnswer = () => [200, { items: [{ kind: "messages", count: 2, at, text: "secret" }, { kind: "gossip", count: 1, at }, { kind: "requests", count: 0, at }] }];
    const before = asked();
    const [a, b] = [await news(ashaToken), await news(ashaToken)];
    assert.equal(a.status, 200);
    assert.deepEqual(a.body.data, { items: [{ kind: "messages", count: 2, at }] });
    assert.deepEqual(b.body.data, a.body.data);
    assert.equal(asked(), before + 1);
    const sent = launches.findLast((l) => l.path.endsWith("/news"));
    assert.deepEqual(sent.body, { externalUserId: String(asha) });
    assert.equal(sent.auth, `Bearer ${KEY}`);
    assert.deepEqual((await news(teenToken)).body.data, { items: [] }, "nothing for a teen without the parent's yes");
    assert.equal(asked(), before + 1);
    // read there: the next question is a fresh one
    newsAnswer = () => [200, { items: [] }];
    await act(ashaToken, "open");
    assert.deepEqual((await news(ashaToken)).body.data, { items: [] });
    // out of order: an empty bell, not an error, and SampConnect is left alone for a minute
    newsAnswer = () => [500, {}];
    const n = asked();
    assert.deepEqual((await news(raviToken)).body.data, { items: [] });
    await act(raviToken, "open");
    assert.equal((await news(raviToken)).status, 200);
    assert.equal(asked(), n + 1);
});

test("a teen: closed until the parent says yes on the page behind the mail's link", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await parentReady();
    let s = await state(teenToken);
    assert.equal(s.state, "guardian");
    assert.equal(s.notice, null);
    assert.equal(s.guardian.canAsk, true);
    assert.ok(!JSON.stringify(s).includes(PARENT), "the parent's address is masked");
    const before = launches.length;
    assert.equal((await act(teenToken, "open")).status, 403);
    assert.equal(launches.length, before, "Connect is not even asked");
    assert.equal((await act(teenToken, "ok")).status, 403, "a teen cannot answer the adults' notice");

    await call("PUT", "/connect/settings", save({ guardianMails: false }));
    assert.equal((await state(teenToken)).guardian.canAsk, false);
    assert.equal((await act(teenToken, "ask")).status, 409);
    assert.equal(mails.length, 0, "no mail while MADP has them off");
    await call("PUT", "/connect/settings", save());

    mailWorks = false;
    assert.equal((await act(teenToken, "ask")).status, 424);
    assert.equal((await state(teenToken)).guardian.canAsk, true, "a mail that did not go is not counted");
    mailWorks = true;
    const two = await Promise.all([act(teenToken, "ask"), act(teenToken, "ask")]);
    assert.deepEqual(two.map((r) => r.status).sort(), [200, 409], "two presses, one mail");
    assert.equal(mails.length, 1);
    assert.equal(mails[0].to, PARENT);
    assert.ok(!JSON.stringify(two).includes("connect-parent"), "the teen never gets the link");
    assert.equal((await act(teenToken, "ask")).status, 409);

    const tok = tokenIn(mails[0]);
    assert.ok(!JSON.stringify(await answers().find().toArray()).includes(tok), "only a hash is stored");
    const shown = await parent("GET", tok);
    assert.equal(shown.status, 200);
    assert.match(shown.text, /May Tara use SampConnect\?/);
    assert.equal((await state(teenToken)).state, "guardian", "opening the link answers nothing");
    assert.equal((await parent("GET", "x".repeat(43))).status, 404);
    assert.equal((await parent("POST", "x".repeat(43), "yes")).status, 404);

    assert.equal((await parent("POST", tok, "yes")).status, 200);
    assert.equal((await state(teenToken)).state, "open");
    assert.equal((await act(teenToken, "open")).status, 200);

    assert.equal((await parent("POST", tok, "no")).status, 200);
    s = await state(teenToken);
    assert.equal(s.state, "guardian");
    assert.equal(s.guardian.declined, true);
    assert.equal(s.guardian.canAsk, false, "a no is not asked again");
    assert.equal((await act(teenToken, "open")).status, 403);
    const row = (await call("GET", "/connect/members")).body.data.items.at(-1);
    assert.ok(row.guardianConsentAt && row.guardianDeclinedAt, "MADP gets both dates");

    await answers().updateOne({ user: tara }, { $unset: { guardianConsentAt: 1, guardianDeclinedAt: 1 }, $set: { askedAt: new Date(Date.now() - 15 * 24 * 3600 * 1000) } });
    assert.equal((await parent("POST", tok, "yes")).status, 410, "an old link cannot say yes");
    assert.equal((await parent("POST", tok, "no")).status, 200, "but can always say no");
});

test("without the panel's own guardian consent a teen's yes for Connect does not open it", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await answers().updateOne({ user: tara }, { $set: { guardianConsentAt: new Date() }, $unset: { guardianDeclinedAt: 1 } });
    assert.equal((await state(teenToken)).state, "open");
    await parentGone();
    assert.equal((await state(teenToken)).state, "guardian");
    assert.equal((await act(teenToken, "open")).status, 403);
});

test("switching off closes it at once; deleting a member for good deletes the answers", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await call("PUT", "/connect/settings", save({ live: false }));
    assert.deepEqual(await state(ashaToken), { show: false });
    assert.equal((await act(ashaToken, "open")).status, 404);
    const { forget } = await import("../app/member/connect.js");
    await forget(ORIGIN, ravi);
    assert.equal(await answers().countDocuments({ user: ravi }), 0);
});
