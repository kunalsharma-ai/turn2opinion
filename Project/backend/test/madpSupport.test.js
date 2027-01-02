// Automated support tickets with MADP (contract 1.6.0): the member snapshot and the approved actions MADP's rule
// engine calls (admin.support.status, admin.support.actions), and the member help desk that sends tickets to MADP's
// signed Ticket API (member/helpdesk.js). The MADP side is a local fake that checks the signature the way MADP does.
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips the database parts when none is reachable.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_support_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const MADP_A = "11111111-1111-4111-8111-111111111111";
const KEY = "a".repeat(64);

let up = false, server, url, token, models, S, H, ids = {}, sent = [];
let madpServer, madpUrl, madpSeen = [];

before(async () => {
    S = await import("../app/admin/support.js");
    H = await import("../app/member/helpdesk.js");
    // A fake MADP intake: verifies the signature exactly like MADP (canonical string over the raw body).
    const nonces = new Set();
    madpServer = http.createServer((req, res) => {
        let raw = "";
        req.on("data", (c) => (raw += c));
        req.on("end", () => {
            const h = req.headers;
            const body = crypto.createHash("sha256").update(raw).digest("hex");
            const canon = `${h["x-madp-timestamp"]}\n${h["x-madp-nonce"]}\n${req.method}\n${req.url}\n${h["x-madp-origin"]}\n${h["x-madp-actor"]}\n${body}`;
            const want = crypto.createHmac("sha256", KEY).update(canon).digest("hex");
            const reply = (status, json) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(json)); };
            if (want !== h["x-madp-signature"] || h["x-madp-origin"] !== "t2o") return reply(401, { error: "UNAUTHORIZED", message: "The request signature is not valid" });
            if (nonces.has(h["x-madp-nonce"])) return reply(409, { error: "UNAUTHORIZED", message: "replayed" });
            nonces.add(h["x-madp-nonce"]);
            madpSeen.push({ method: req.method, url: req.url, body: raw ? JSON.parse(raw) : null, idem: h["idempotency-key"] });
            if (req.url.startsWith("/api/v1/support/intake/tickets") && req.method === "POST" && req.url.endsWith("/tickets")) return reply(201, { ticket_no: "T2O-2612-00001", status: "Sent" });
            if (req.url.startsWith("/api/v1/support/intake/tickets/T2O-2612-00001/attachments/")) { res.writeHead(200, { "content-type": "image/png" }); return res.end(Buffer.from([137, 80, 78, 71])); }
            if (req.url.startsWith("/api/v1/support/intake/tickets/NOPE")) return reply(404, { error: "NOT_FOUND", message: "No such ticket" });
            if (req.url.startsWith("/api/v1/support/intake/topics")) return reply(200, { topics: [{ category: "Points", sub_categories: [] }] });
            return reply(200, { ok: true, url: req.url });
        });
    });
    await new Promise((r) => madpServer.listen(0, r));
    madpUrl = `http://127.0.0.1:${madpServer.address().port}`;

    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    models = await import("../app/model/index.js");
    const { generate } = await import("../app/utils/token.js");
    const { default: adminRouter } = await import("../app/admin/routes.js");
    const col = models.User.collection;
    const admin = await col.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    const mina = await col.insertOne({ origin: ORIGIN, role: "user", name: { first: "Mina", last: "Member" }, mail: "mina@example.invalid", category: "b2c", isVerified: { email: "unverified" }, terms: ["marketing"], marketingOptIn: { granted: true, at: new Date(), source: "signup" }, address: [{ country: "in" }], isDeleted: false });
    const teen = await col.insertOne({ origin: ORIGIN, role: "user", name: { first: "Tia" }, mail: "tia@example.invalid", category: "b2c-minor", isDeleted: false });
    const other = await col.insertOne({ origin: "www.other.example", role: "user", name: { first: "Other" }, mail: "o@example.invalid", category: "b2c", isDeleted: false });
    Object.assign(ids, { admin: String(admin.insertedId), mina: String(mina.insertedId), teen: String(teen.insertedId), other: String(other.insertedId) });
    await models.Category.collection.insertOne({ origin: ORIGIN, name: "b2c", thresholdPoints: 1000, isDeleted: false });
    await models.Survey.collection.insertMany([
        { origin: ORIGIN, slug: "s-paid", name: "Paid survey", category: "b2c", source: "x", points: 300, status: "active", loi: 10, isDeleted: false },
        { origin: ORIGIN, slug: "s-zero", name: "Zero survey", category: "b2c", source: "x", points: 200, status: "closed", loi: 10, isDeleted: false },
        { origin: ORIGIN, slug: "s-term", name: "Screened survey", category: "b2c", source: "x", points: 100, status: "active", loi: 10, isDeleted: false },
    ]);
    const now = new Date();
    await models.Response.collection.insertMany([
        { origin: ORIGIN, user: mina.insertedId, survey: { slug: "s-paid", name: "Paid survey" }, status: "complete", points: 300, timeline: { end: now }, createdAt: now, updatedAt: now, isDeleted: false },
        { origin: ORIGIN, user: mina.insertedId, survey: { slug: "s-zero", name: "Zero survey" }, status: "complete", points: 50, timeline: { end: now }, createdAt: now, updatedAt: now, isDeleted: false },
        { origin: ORIGIN, user: mina.insertedId, survey: { slug: "s-term", name: "Screened survey" }, status: "terminate", points: 0, createdAt: now, updatedAt: now, isDeleted: false },
    ]);
    token = generate({ _id: ids.admin, origin: ORIGIN, role: "admin" });
    S.setMailer({ getMailer: async (c, t, d) => ({ data: `${c}/${t}:${d.user.mail}` }), sendMail: async (h, to, subject) => { sent.push({ to, subject, origin: h.origin }); return { ok: true }; } });
    const app = express();
    app.use((req, res, next) => { req.origin = req.headers.host; next(); });
    app.use("/api/v1/admin", adminRouter);
    server = app.listen(0);
    url = `http://127.0.0.1:${server.address().port}/api/v1/admin`;
});

after(async () => {
    madpServer?.close();
    if (!up) return;
    S.setMailer(null);
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const call = (path, { method = "GET", body } = {}) =>
    fetch(`${url}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "x-madp-origin": ORIGIN, "x-madp-actor": MADP_A, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));
const act = (code, extra = {}) => call("/support/actions", { method: "POST", body: { action_code: code, member_id: ids.mina, ref: "", value: null, reason: "test", ticket_no: "T2O-2612-00001", idempotency_key: `k-${code}-${Math.random()}`, ...extra } });

test("survey statuses in the words of MADP's rules", () => {
    assert.equal(S.surveyStatus("complete"), "complete");
    assert.equal(S.surveyStatus("terminate"), "screened_out");
    assert.equal(S.surveyStatus("overquota"), "over_quota");
    assert.equal(S.surveyStatus("dropout"), "incomplete");
    assert.equal(S.surveyStatus("invited"), "invited");
});

test("the contract declares the support capabilities", async () => {
    const { CAPABILITIES, CONTRACT_VERSION } = await import("../app/utils/madpContract.js");
    const { ADMIN_CAPABILITIES } = await import("../app/admin/routes.js");
    assert.ok(["1.11.0", "1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0", "1.28.0"].includes(CONTRACT_VERSION));
    for (const c of ["admin.support.status", "admin.support.actions", "admin.support.link"]) {
        assert.ok(CAPABILITIES.includes(c), c);
        assert.ok(ADMIN_CAPABILITIES.includes(c), c);
    }
});

test("snapshot: masked contact, points, threshold and the chosen survey", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await call(`/support/members/${ids.mina}/snapshot?survey_ref=s-zero`);
    assert.equal(r.status, 200);
    const s = r.body.data;
    assert.equal(s.member_id, ids.mina);
    assert.equal(s.first_name, "Mina");
    assert.equal(s.email_masked, "m***@example.invalid");
    assert.ok(!JSON.stringify(s).includes("mina@example.invalid"));
    assert.equal(s.account_status, "active");
    assert.equal(s.fraud_flag, false);
    assert.equal(s.email_verified, false);
    assert.equal(s.country, "IN");
    assert.equal(s.points_balance, 350);
    assert.equal(s.redeem_threshold, 1000);
    assert.equal(s.redemption, null);
    assert.deepEqual(s.survey, { survey_ref: "s-zero", status: "complete", open: false, completed_at: s.survey.completed_at, points_expected: 200, points_credited: 50, validation_days: 0, consolation_points: 0, fresh_link_count: null });
    assert.equal(s.ledger_90d.length, 2);
    const term = (await call(`/support/members/${ids.mina}/snapshot?survey_ref=s-term`)).body.data.survey;
    assert.equal(term.status, "screened_out");
    assert.equal(term.open, true);
    assert.equal((await call(`/support/members/${ids.mina}/snapshot`)).body.data.survey, null);
});

test("snapshot of a member of another brand or an unknown id is not found", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await call(`/support/members/${ids.other}/snapshot`)).status, 404);
    assert.equal((await call(`/support/members/nope/snapshot`)).status, 404);
});

test("CREDIT_POINTS credits only what is still owed, once per key, and only with a completion record", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const key = "T2O-2612-00001:CREDIT_POINTS:s-zero";
    const first = await act("CREDIT_POINTS", { ref: "s-zero", value: 200, idempotency_key: key });
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.data, { ok: true, detail: "Credited 150 points for survey s-zero", value: 150 });
    const again = await act("CREDIT_POINTS", { ref: "s-zero", value: 200, idempotency_key: key });
    assert.equal(again.body.data.ok, true);
    assert.equal(again.body.data.repeated, true);
    const other = await act("CREDIT_POINTS", { ref: "s-zero", value: 200 });
    assert.equal(other.body.data.ok, false, "nothing is owed any more");
    assert.equal((await act("CREDIT_POINTS", { ref: "s-term", value: 100 })).body.data.ok, false, "screened out: no completion");
    assert.equal((await act("CREDIT_POINTS", { ref: "s-paid", value: 300 })).body.data.ok, false, "already paid");
    const s = (await call(`/support/members/${ids.mina}/snapshot?survey_ref=s-zero`)).body.data;
    assert.equal(s.points_balance, 500);
    assert.equal(s.survey.points_credited, 200);
});

test("actions this panel has no feature for answer ok:false with the reason; unknown codes are refused", async (t) => {
    if (!up) return t.skip("no MongoDB");
    for (const code of ["RESEND_VOUCHER", "REOPEN_REDEMPTION", "SEND_FRESH_SURVEY_LINK", "SEND_CHANGE_CONTACT_LINK"]) {
        const r = await act(code);
        assert.equal(r.status, 200);
        assert.equal(r.body.data.ok, false, code);
        assert.ok(r.body.data.detail);
    }
    assert.equal((await act("DELETE_ACCOUNT")).status, 422);
    assert.equal((await act("CREDIT_BONUS", { value: null })).status, 422);
    assert.equal((await act("CREDIT_POINTS", { member_id: ids.other, value: 5 })).status, 404);
});

test("reset and verification e-mails go to adults only; unsubscribe switches marketing off", async (t) => {
    if (!up) return t.skip("no MongoDB");
    sent = [];
    const reset = await act("SEND_RESET_LINK");
    assert.deepEqual(reset.body.data, { ok: true, detail: "Password reset link sent" });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "mina@example.invalid");
    assert.equal(sent[0].origin, ORIGIN);
    assert.equal((await act("SEND_RESET_LINK", { member_id: ids.teen })).body.data.ok, false);
    assert.equal(sent.length, 1);
    const off = await act("UNSUBSCRIBE_EMAILS");
    assert.equal(off.body.data.ok, true);
    const u = await models.User.collection.findOne({ _id: new mongoose.Types.ObjectId(ids.mina) });
    assert.equal(u.marketingOptIn.granted, false);
    assert.ok(!u.terms.includes("marketing"));
});

// ---- the member help desk -------------------------------------------------------------------------------------

const memberReq = (extra = {}) => ({ user: { _id: ids.mina || "65a000000000000000000001" }, origin: ORIGIN, query: {}, params: {}, body: {}, headers: {}, ...extra });
const withMadp = async (fn) => {
    const keep = { ...process.env };
    Object.assign(process.env, { MADP_SUPPORT_URL: madpUrl, MADP_SUPPORT_KEY: KEY, MADP_SUPPORT_PANEL: "t2o" });
    try { return await fn(); } finally { for (const k of ["MADP_SUPPORT_URL", "MADP_SUPPORT_KEY", "MADP_SUPPORT_PANEL"]) if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; }
};

test("the help desk is off until MADP's address and the ticket key are set", async () => {
    delete process.env.MADP_SUPPORT_URL;
    delete process.env.MADP_SUPPORT_KEY;
    assert.deepEqual(await H.status(memberReq()), { enabled: false });
    await assert.rejects(H.topics(memberReq()), { status: 503, code: "not_configured" });
    await withMadp(async () => assert.deepEqual(await H.status(memberReq()), { enabled: true }));
});

test("signing matches the Panel API Contract's canonical string", () => {
    const h = H.signedHeaders(KEY, { method: "post", path: "/api/v1/support/intake/tickets", origin: "t2o", actor: "panel", body: "{}", now: 1_700_000_000_000, nonce: "0".repeat(32) });
    const want = crypto.createHmac("sha256", KEY).update(`1700000000\n${"0".repeat(32)}\nPOST\n/api/v1/support/intake/tickets\nt2o\npanel\n${crypto.createHash("sha256").update("{}").digest("hex")}`).digest("hex");
    assert.equal(h["x-madp-signature"], want);
    assert.equal(h["x-madp-origin"], "t2o");
});

test("raising a ticket adds the signed-in member's id and e-mail; the browser can't choose another member", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await withMadp(async () => {
        madpSeen = [];
        const png = Buffer.from([137, 80, 78, 71]).toString("base64");
        const r = await H.createTicket(memberReq({ headers: { "idempotency-key": "form-12345678" }, body: { member_id: ids.other, member_email: "evil@example.invalid", category: "Points", sub_category: "Missing points", survey_ref: "s-zero", message: "Points missing", attachment: { name: "shot.png", type: "image/png", data: png } } }));
        assert.deepEqual(r, { ticket_no: "T2O-2612-00001", status: "Sent" });
        const seen = madpSeen[0];
        assert.equal(seen.url, "/api/v1/support/intake/tickets");
        assert.equal(seen.idem, "form-12345678");
        assert.equal(seen.body.member_id, ids.mina);
        assert.equal(seen.body.member_email, "mina@example.invalid");
        assert.equal(seen.body.member_first_name, "Mina");
        assert.equal(seen.body.survey_ref, "s-zero");
        assert.equal(seen.body.attachment.type, "image/png");
        await assert.rejects(H.createTicket(memberReq({ body: { category: "Points", attachment: { name: "x.gif", type: "image/gif", data: png } } })), { status: 422 });
        await assert.rejects(H.createTicket(memberReq({ body: {} })), { status: 422 });
    });
});

test("the survey picker lists the member's Supply360 survey cards by MADP's card key, next to the panel's own surveys", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const key = "0b5a3c1e-6f7d-4e2a-9c1b-2d3e4f5a6b7c";
    await models.PartnerSurvey.create({ origin: ORIGIN, key, user: new mongoose.Types.ObjectId(ids.mina), project: "S360-1", name: "EV purchase intent", minutes: 12, points: 150, status: "open" });
    await models.PartnerSurvey.create({ origin: ORIGIN, key: "9b5a3c1e-6f7d-4e2a-9c1b-2d3e4f5a6b7c", user: new mongoose.Types.ObjectId(ids.other), project: "S360-1", name: "Someone else's", status: "open" });
    const r = await H.pickers(memberReq({}));
    const card = r.surveys.find((x) => x.ref === key);
    assert.deepEqual({ label: card.label, status: card.status, partner: card.partner }, { label: "EV purchase intent", status: "open", partner: true });
    assert.ok(r.surveys.some((x) => x.ref === "s-paid"), "the panel's own surveys stay");
    assert.ok(!r.surveys.some((x) => x.label === "Someone else's"), "only the member's own cards");
    // Raising a ticket about it sends the card key as survey_ref, which MADP matches to the member's invitation.
    await withMadp(async () => {
        madpSeen = [];
        await H.createTicket(memberReq({ body: { category: "Surveys", survey_ref: key, message: "Is this survey for car owners only?" } }));
        assert.equal(madpSeen[0].body.survey_ref, key);
    });
});

test("my tickets, a thread, replies, feedback and clarify go to MADP for the signed-in member only", async () => {
    await withMadp(async () => {
        madpSeen = [];
        const me = ids.mina || "65a000000000000000000001";
        await H.listTickets(memberReq());
        await H.unread(memberReq());
        await H.thread(memberReq({ params: { no: "t2o-2612-00001" } }));
        await H.reply(memberReq({ params: { no: "T2O-2612-00001" }, body: { message: "Still missing", member_id: "someone-else" } }));
        await H.feedback(memberReq({ params: { no: "T2O-2612-00001" }, body: { solved: false } }));
        await H.clarify(memberReq({ params: { no: "T2O-2612-00001" }, body: { intent_code: "OTHER", about: "points", recent: true } }));
        assert.deepEqual(madpSeen.map((s) => `${s.method} ${s.url}`), [
            `GET /api/v1/support/intake/members/${me}/tickets`,
            `GET /api/v1/support/intake/members/${me}/unread`,
            `GET /api/v1/support/intake/tickets/T2O-2612-00001?member_id=${me}`,
            "POST /api/v1/support/intake/tickets/T2O-2612-00001/messages",
            "POST /api/v1/support/intake/tickets/T2O-2612-00001/feedback",
            "POST /api/v1/support/intake/tickets/T2O-2612-00001/clarify",
        ]);
        assert.equal(madpSeen[3].body.member_id, me);
        assert.deepEqual(madpSeen[5].body, { member_id: me, intent_code: "OTHER", about: "points", recent: true });
        const img = await H.screenshot(memberReq({ params: { no: "T2O-2612-00001", id: "3f2b8c1e-1d2a-4b3c-9d4e-5f6a7b8c9d0e" } }));
        assert.equal(img.type, "image/png");
        await assert.rejects(H.thread(memberReq({ params: { no: "../../admin" } })), { status: 404 });
        await assert.rejects(H.thread(memberReq({ params: { no: "NOPE-1" } })), { status: 404 });
        await assert.rejects(H.feedback(memberReq({ params: { no: "T2O-2612-00001" }, body: { solved: "yes" } })), { status: 422 });
    });
});

test("app tokens and a wrong key never reach MADP as a member", async () => {
    await withMadp(async () => {
        await assert.rejects(H.listTickets({ user: { _id: "x", isApp: true }, origin: ORIGIN, query: {}, params: {} }), { status: 403 });
        process.env.MADP_SUPPORT_KEY = "b".repeat(64);
        await assert.rejects(H.topics(memberReq()), { status: 503, code: "not_connected" });
    });
});

// ---- the help desk link over the panel token (contract 1.8.0, admin.support.link) ------------------------------

test("MADP's address is https, or http to a local or internal name, and never has a path", async () => {
    const L = await import("../app/admin/supportLink.js");
    assert.equal(L.madpUrl("https://madp.example.com/"), "https://madp.example.com");
    assert.equal(L.madpUrl("http://madp-api:4000"), "http://madp-api:4000");
    assert.equal(L.madpUrl("http://127.0.0.1:9"), "http://127.0.0.1:9");
    for (const bad of ["http://madp.example.com", "https://madp.example.com/api", "https://u:p@madp.example.com", "ftp://x", "nonsense", ""])
        assert.throws(() => L.madpUrl(bad), { code: "invalid" }, bad);
});

test("MADP links the help desk over the panel token: no environment values needed", async (t) => {
    if (!up) return t.skip("no MongoDB");
    delete process.env.MADP_SUPPORT_URL;
    delete process.env.MADP_SUPPORT_KEY;
    H.forget();
    let r = await call("/support/link");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.data, { linked: false, source: null, madp_url: null, panel_code: null, key_last4: null, linked_at: null });
    // the old way still shows, so MADP can tell it apart
    await withMadp(async () => {
        const e = await call("/support/link");
        assert.equal(e.body.data.source, "env");
        assert.equal(e.body.data.key_last4, "aaaa");
    });
    for (const body of [{ madp_url: "http://madp.example.com", panel_code: "t2o", key: KEY }, { madp_url: madpUrl, panel_code: "T 2", key: KEY }, { madp_url: madpUrl, panel_code: "t2o", key: "short" }]) {
        const bad = await call("/support/link", { method: "PUT", body });
        assert.equal(bad.status, 400, JSON.stringify(body));
        assert.equal(bad.body.code, "invalid");
    }
    r = await call("/support/link", { method: "PUT", body: { madp_url: `${madpUrl}/`, panel_code: "t2o", key: KEY } });
    assert.equal(r.status, 200);
    assert.equal(r.body.data.linked, true);
    assert.equal(r.body.data.source, "madp");
    assert.equal(r.body.data.madp_url, madpUrl);
    assert.equal(r.body.data.key_last4, "aaaa");
    assert.ok(!JSON.stringify(r.body).includes(KEY), "the key is never sent back");
    // the help desk now works with nothing in the environment
    assert.deepEqual(await H.status(memberReq()), { enabled: true });
    madpSeen = [];
    const topics = await H.topics(memberReq());
    assert.deepEqual(topics, { topics: [{ category: "Points", sub_categories: [] }] });
    assert.equal(madpSeen.length, 1);
    // another brand on the same backend is not linked by it
    assert.deepEqual(await H.status({ ...memberReq(), origin: "www.other.example" }), { enabled: false });
    // the link wins over stale environment values (an old key in .env no longer matters)
    process.env.MADP_SUPPORT_URL = "http://127.0.0.1:1";
    process.env.MADP_SUPPORT_KEY = "b".repeat(64);
    await H.topics(memberReq());
    delete process.env.MADP_SUPPORT_URL;
    delete process.env.MADP_SUPPORT_KEY;
    // a new key from MADP is used at once on this replica
    r = await call("/support/link", { method: "PUT", body: { madp_url: madpUrl, panel_code: "t2o", key: "c".repeat(64) } });
    assert.equal(r.body.data.key_last4, "cccc");
    await assert.rejects(H.topics(memberReq()), { status: 503, code: "not_connected" });
    await models.SupportLink.deleteMany({});
    H.forget();
});
