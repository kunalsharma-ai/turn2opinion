// MADP Panel API Contract 1.19.0, admin.event_themes: the special-event themes of the member dashboards
// (app/member/eventThemes.js). Real routes and MongoDB: what MADP may send, who gets which days, and the member's choice.
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_event_themes_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";
const CATEGORY = "b2c";

let up = false, server, url, db, token, otherToken, asha, ravi, ashaToken, raviToken, zoeToken;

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
    asha = await person("Asha", { address: [{ tag: "home", country: "in" }] });
    ravi = await person("Ravi", { address: [{ tag: "home", country: "united states" }] });
    token = generate({ _id: String(admin), origin: ORIGIN, role: "admin" });
    otherToken = generate({ _id: String(admin2), origin: OTHER, role: "admin" });
    ashaToken = generate({ _id: String(asha), origin: ORIGIN });
    raviToken = generate({ _id: String(ravi), origin: ORIGIN });
    zoeToken = generate({ _id: String(await person("Zoe")), origin: ORIGIN });
    const app = express();
    app.use(express.json({ limit: "25mb" }), cookieParser());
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

/* ------------------------------------------------------------------------------------------------ */
const iso = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const event = (id, more = {}) => ({
    id, name: "Demo day", category: "festival", level: 1, tone: "celebration", start: iso(7), end: iso(7), from: iso(0), to: iso(7),
    countries: [], audiences: [], cultural: false, boost: 0, greeting: "Happy demo day, {name}", message: "Have a good one.",
    theme: { pal: ["#ff9933", "#138808", "#000080", "#ffffff"], hero: "flag:IN", with: ["kite"], land: "redfort", layers: ["fall:petal+kite:0.5"], trim: "bunting", open: "burst", tap: ["petal"] },
    ...more,
});
const calendar = (events, more = {}) => ({ on: true, version: "abc123", from: iso(-1), to: iso(150), events, ...more });
const mine = async (tok) => { const r = await member("GET", "/me/event-themes", tok); assert.equal(r.body.status, "success", JSON.stringify(r.body)); return r.body.data; };
const ids = async (tok) => (await mine(tok)).events.map((e) => e.id);

test("the panel offers the special-event themes", async () => {
    const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/utils/madpContract.js");
    assert.ok(["1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0", "1.28.0"].includes(CONTRACT_VERSION));
    assert.ok(CAPABILITIES.includes("admin.event_themes"));
});

test("nothing is shown before MADP sent a calendar", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.deepEqual(await mine(ashaToken), { on: false, country: "IN", events: [], prefs: { mode: "all", hidden: [] } });
    assert.equal((await call("GET", "/event-themes")).body.data.version, null);
});

test("keeps what MADP sends for its own brand, and gives a member only the coming days of the member's country", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await call("PUT", "/event-themes", calendar([
        event("everywhere"),
        event("india", { countries: ["IN"] }),
        event("usa", { countries: ["US"] }),
        event("not-india", { except: ["IN"] }),
        event("over", { from: iso(-9), start: iso(-3), end: iso(-3), to: iso(-3) }),
        event("far", { from: iso(60), start: iso(67), end: iso(67), to: iso(67) }),
    ]));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.version, "abc123");
    assert.equal(r.body.data.events, 6);
    assert.deepEqual(await ids(ashaToken), ["everywhere", "india"]);
    // Ravi's country is written out in full; Zoe gave none and sees only what belongs to everyone
    assert.deepEqual(await ids(raviToken), ["everywhere", "usa", "not-india"]);
    assert.deepEqual(await ids(zoeToken), ["everywhere", "not-india"]);
    const [first] = (await mine(ashaToken)).events;
    assert.equal(first.greeting, "Happy demo day, {name}");
    assert.equal(first.theme.hero, "flag:IN");
    assert.equal((await call("GET", "/event-themes", null, { as: OTHER })).body.data.events, 0);
});

test("refuses a calendar with anything that is not a plain event, and keeps the old one", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const theme = event("x").theme;
    for (const bad of [
        calendar([event("Bad Id")]),
        calendar([event("a1", { greeting: "<img src=x onerror=alert(1)>" })]),
        calendar([event("a1", { theme: { ...theme, pal: ['red"/><script>', "#138808", "#000080", "#ffffff"] } })]),
        calendar([event("a1", { theme: { ...theme, layers: ["<svg>"] } })]),
        calendar([event("a1", { start: "tomorrow" })]),
        calendar([event("a1", { theme: undefined })]),
        calendar([], { on: "yes" }),
        calendar("none"),
        calendar(Array.from({ length: 1501 }, () => event("a1"))),
    ]) {
        const r = await call("PUT", "/event-themes", bad);
        assert.equal(r.status, 400, JSON.stringify(r.body).slice(0, 200));
        assert.ok(JSON.stringify(r.body).includes("invalid_value"));
    }
    assert.deepEqual(await ids(ashaToken), ["everywhere", "india"]);
});

test("a member's choice is kept, counted for MADP, and checked", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const put = (body, tok = ashaToken) => member("PUT", "/me/event-themes", tok, body);
    assert.deepEqual((await put({ mode: "essential", hidden: ["india", "india"] })).body.data, { mode: "essential", hidden: ["india"] });
    assert.deepEqual((await mine(ashaToken)).prefs, { mode: "essential", hidden: ["india"] });
    assert.deepEqual((await mine(raviToken)).prefs, { mode: "all", hidden: [] });
    for (const bad of [{ mode: "loud", hidden: [] }, { mode: "off", hidden: "india" }, { mode: "off", hidden: ["<b>"] }]) assert.notEqual((await put(bad)).body.status, "success");
    await put({ mode: "off", hidden: [] }, raviToken);
    assert.deepEqual((await call("GET", "/event-themes")).body.data.members, { all: 0, essential: 1, off: 1 });
    const anonymous = await member("GET", "/me/event-themes", null);
    assert.ok(anonymous.status === 401 || anonymous.body.status !== "success" || anonymous.body.data.on === false);
});

test("switched off in MADP: the dashboards go back to their own look", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await call("PUT", "/event-themes", calendar([], { on: false, version: "off1" }));
    const m = await mine(ashaToken);
    assert.equal(m.on, false);
    assert.deepEqual(m.events, []);
});
