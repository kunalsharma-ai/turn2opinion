// Member Messages (/api/v1/messages) with MADP on the other side: a member starts a chat, MADP's Ticket desk replies,
// the member sees it as unread, opens it, answers (the ticket goes back to MADP's queue), and reads portal messages
// MADP sent. Members only see their own. Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips
// when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
delete process.env.SUPPORT_TEAM_EMAIL;
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `member_messages_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const MADP = "11111111-1111-4111-8111-111111111111";

let up = false, server, base, token, models, ids = {};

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
    const { default: messagesRouter } = await import("../app/routes/api/Messages.js");
    await Promise.all(Object.values(models).filter((m) => m?.init).map((m) => m.init().catch(() => {})));
    await mongoose.connection.collection("idconfig").updateOne({ module: "support-ticket", origin: ORIGIN }, { $setOnInsert: { limit: 99999, prefix: "T2O-", suffix: "", sequence: 1, minLength: 4, isActive: true, isDeleted: false } }, { upsert: true });
    const col = models.User.collection;
    const admin = await col.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    const mia = await col.insertOne({ origin: ORIGIN, role: "user", name: { first: "Mia", last: "Member" }, mail: "mia@example.invalid", category: "b2c", isDeleted: false });
    const ben = await col.insertOne({ origin: ORIGIN, role: "user", name: { first: "Ben" }, mail: "ben@example.invalid", category: "b2c", isDeleted: false });
    const tia = await col.insertOne({ origin: ORIGIN, role: "user", name: { first: "Tia" }, mail: "tia@example.invalid", category: "minor", isDeleted: false });
    Object.assign(ids, { mia: String(mia.insertedId), ben: String(ben.insertedId), tia: String(tia.insertedId) });
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.origin = ORIGIN;
        const as = req.headers["x-test-user"];
        if (as) req.user = { _id: as };
        next();
    });
    app.use("/api/v1/messages", messagesRouter);
    app.use("/api/v1/admin", (req, res, next) => { req.origin = req.headers.host; next(); }, adminRouter);
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const json = async (r) => ({ status: r.status, body: await r.json() });
const as = (who, path, { method = "GET", body } = {}) =>
    fetch(`${base}/messages${path}`, { method, headers: { "x-test-user": ids[who], "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }).then(json);
const madp = (path, { method = "GET", body } = {}) =>
    fetch(`${base}/admin${path}`, { method, headers: { authorization: `Bearer ${token}`, "x-madp-origin": ORIGIN, "x-madp-actor": MADP, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }).then(json);

test("a member chats with the team and MADP's Ticket desk answers", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let r = await as("mia", "/conversations", { method: "POST", body: { subject: "Points missing", message: "I finished the coffee survey but got no points.", topic: "rewards" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const no = r.body.data.conversation.no;
    assert.ok(no);
    assert.equal(r.body.data.messages.length, 1);
    assert.equal(r.body.data.conversation.state, "waiting");

    // MADP sees it on the Ticket desk and replies, plus an internal note the member must never see
    r = await madp("/tickets?status=open_all");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const tk = r.body.data.items.find((i) => i.no === no);
    assert.ok(tk, "ticket on the desk");
    assert.ok(tk.memberSeenAt, "seen when started");
    r = await madp(`/tickets/${tk.id}/reply`, { method: "POST", body: { message: "Thanks Mia, we credited 120 points.", agentName: "Asha" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.status, "pending");
    await madp(`/tickets/${tk.id}/reply`, { method: "POST", body: { message: "checked the ledger", internal: true } });

    // the member's inbox shows one unread reply
    r = await as("mia", "/");
    assert.equal(r.status, 200);
    const c = r.body.data.conversations.find((x) => x.no === no);
    assert.equal(c.unread, 1);
    assert.equal(c.state, "replied");
    assert.equal(c.lastFrom, "team");
    assert.equal(r.body.data.unread.conversations, 1);

    // opening it shows the chat (no internal note) and marks it read
    r = await as("mia", `/conversations/${no}`);
    assert.deepEqual(r.body.data.messages.map((m) => m.from), ["member", "team"]);
    assert.equal(r.body.data.messages[1].name, "Asha");
    assert.ok(!JSON.stringify(r.body).includes("ledger"));
    r = await as("mia", "/unread");
    assert.equal(r.body.data.conversations, 0);

    // the member answers: back to MADP's queue as "open", and MADP sees who wrote it
    r = await as("mia", `/conversations/${no}/reply`, { method: "POST", body: { message: "Got them, thank you!" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.messages.length, 3);
    r = await madp(`/tickets/${tk.id}`);
    assert.equal(r.body.data.status, "open");
    assert.equal(r.body.data.conversation.at(-1).by, "member");

    // closed: no more replies, start a new one
    await madp(`/tickets/${tk.id}/status`, { method: "POST", body: { status: "closed" } });
    r = await as("mia", `/conversations/${no}/reply`, { method: "POST", body: { message: "One more thing" } });
    assert.equal(r.status, 409);
});

test("members only see their own conversations", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r0 = await as("mia", "/");
    const no = r0.body.data.conversations[0].no;
    let r = await as("ben", `/conversations/${no}`);
    assert.equal(r.status, 404);
    r = await as("ben", `/conversations/${no}/reply`, { method: "POST", body: { message: "hijack" } });
    assert.equal(r.status, 404);
    r = await as("ben", "/");
    assert.equal(r.body.data.conversations.length, 0);
    r = await fetch(`${base}/messages/`).then(json);
    assert.equal(r.status, 403);
});

test("checks the message and limits new conversations per day", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let r = await as("ben", "/conversations", { method: "POST", body: { subject: "Hi", message: "x" } });
    assert.equal(r.status, 422);
    r = await as("ben", "/conversations", { method: "POST", body: { subject: "Hello", message: "y".repeat(2001) } });
    assert.equal(r.status, 422);
    for (let i = 0; i < 5; i++) {
        r = await as("ben", "/conversations", { method: "POST", body: { subject: `Question ${i}`, message: "A question for the team" } });
        assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    r = await as("ben", "/conversations", { method: "POST", body: { subject: "Question 6", message: "A question for the team" } });
    assert.equal(r.status, 429);
});

test("portal messages MADP sends arrive in the inbox, can be read, and go when withdrawn", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let r = await madp("/messages", { method: "POST", body: { title: "New surveys", body: "Three new surveys this week", cta: "/member/surveys", ctaLabel: "See surveys" } });
    const id = r.body.data.id;
    r = await madp(`/messages/${id}/send`, { method: "POST", body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await as("mia", "/");
    const a = r.body.data.announcements.find((x) => x.id === id);
    assert.ok(a);
    assert.equal(a.read, false);
    assert.equal(a.cta, "/member/surveys");
    assert.equal(r.body.data.unread.announcements, 1);
    r = await as("tia", "/");
    assert.equal(r.body.data.announcements.length, 0, "teens only when named");
    r = await as("mia", `/announcements/${id}/read`, { method: "POST" });
    assert.equal(r.body.data.marked, 1);
    r = await as("mia", "/unread");
    assert.equal(r.body.data.announcements, 0);
    r = await madp(`/messages/${id}`);
    assert.equal(r.body.data.read, 1);
    await madp(`/messages/${id}/withdraw`, { method: "POST" });
    r = await as("mia", "/");
    assert.equal(r.body.data.announcements.length, 0);
});

test("a celebration style reaches the member, an unknown one is refused", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let r = await madp("/messages", { method: "POST", body: { title: "Hi", body: "x", style: "blink" } });
    assert.equal(r.status, 400);
    r = await madp("/messages", { method: "POST", body: { title: "Happy New Year", body: "Thank you for this year.", style: "new_year" } });
    const id = r.body.data.id;
    assert.equal(r.body.data.after.style, "new_year");
    await madp(`/messages/${id}/send`, { method: "POST", body: {} });
    r = await as("mia", "/");
    assert.equal(r.body.data.announcements.find((x) => x.id === id).style, "new_year");
    r = await madp("/messages", { method: "POST", body: { title: "Plain", body: "x" } });
    assert.equal(r.body.data.after.style, "normal");
});
