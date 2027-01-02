// MADP Panel API Contract 1.14.0, admin.teens.guardian_address: support changes the parent or guardian's e-mail on a
// teen registration still waiting for them (the teen typed it wrong), and the fresh invitation goes to the new address.
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after, mock } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
process.env.LINK_SECRET ||= "test-link-secret";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_guardian_email_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
const OTHER = "www.other-brand.example";

// the mail service is not reachable in a test: record what would be sent
const mails = [];
const real = await import("../app/utils/teen.js");
mock.module("../app/utils/teen.js", {
    namedExports: { ...real, teenMail: async (req, to, template, subject, data) => { mails.push({ to, template, subject, data }); return true; } },
});

let up = false, server, url, User, OTP, token, pending, expired, answered, approved, other;

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    ({ User, OTP } = await import("../app/model/index.js"));
    const { generate } = await import("../app/utils/token.js");
    const { default: adminRouter } = await import("../app/admin/routes.js");
    const col = User.collection;
    const admin = await col.insertOne({ origin: ORIGIN, role: "admin", name: { first: "Ada" }, mail: "ada@example.invalid", category: "b2c", isDeleted: false });
    const y = new Date().getUTCFullYear() - 15;
    const teen = async (first, parent, origin = ORIGIN) =>
        String((await col.insertOne({ origin, role: "user", category: "minor", isDeleted: false, createdAt: new Date(), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, dob: new Date(`${y}-01-10`), parent: { relation: "father", name: { first: "Dad" }, consent: null, consentStatus: "pending", submittedAt: new Date(), ...parent } })).insertedId);
    pending = await teen("Goodluck", { email: "wrong.father@example.invalid", onboardingOpenedAt: new Date(), remindersSent: 2 });
    expired = await teen("Esha", { email: "old.esha@example.invalid", consentStatus: "expired" });
    answered = await teen("Riya", { email: "dad.riya@example.invalid", decision: "yes", decisionAt: new Date() });
    approved = await teen("Ana", { email: "dad.ana@example.invalid", consent: true, consentStatus: "approved" });
    other = await teen("Mona", { email: "dad.mona@example.invalid" }, OTHER);
    token = generate({ _id: String(admin.insertedId), origin: ORIGIN, role: "admin" });
    const app = express();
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

const call = (method, path, body) =>
    fetch(`${url}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "x-madp-origin": ORIGIN, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => ({ status: r.status, body: await r.json() }));
const put = (id, body) => call("PUT", `/teens/registrations/${id}/guardian-email`, body);
const reason = "Teen typed his father's e-mail wrong";
const mailSwitch = async (on) => {
    const r = await call("PUT", "/switches/email_admin_actions", { on, reason: "Testing guardian e-mail" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    (await import("../app/admin/switches.js")).forget();
};

test("discovery declares admin.teens.guardian_address on contract 1.14.0", async (t) => {
    const { discoveryFor, CONTRACT_VERSION } = await import("../app/utils/madpContract.js");
    assert.ok(["1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0", "1.28.0"].includes(CONTRACT_VERSION));
    assert.ok(discoveryFor(ORIGIN).capabilities.includes("admin.teens.guardian_address"));
    const { ADMIN_CAPABILITIES } = await import("../app/admin/routes.js");
    assert.ok(ADMIN_CAPABILITIES.includes("admin.teens.guardian_address"));
});

test("refuses without a reason, a bad address, the teen's own address and the same address", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await put(pending, { email: "father@example.invalid" })).body.code, "reason_required");
    assert.equal((await put(pending, { email: "not-an-email", reason })).status, 422);
    const own = await put(pending, { email: "Goodluck@example.invalid", reason });
    assert.equal(own.status, 422);
    assert.equal(own.body.code, "guardian_own_email");
    assert.equal((await put(pending, { email: "esha@example.invalid", reason })).body.code, "guardian_is_teen");
    const same = await put(pending, { email: "Wrong.Father@example.invalid", reason });
    assert.equal(same.status, 409);
    assert.equal(same.body.code, "unchanged");
});

test("refuses once somebody answered, after consent, and on another brand", async (t) => {
    if (!up) return t.skip("no MongoDB");
    for (const id of [answered, approved]) {
        const r = await put(id, { email: "someone.new@example.invalid", reason });
        assert.equal(r.status, 409);
        assert.equal(r.body.code, "bad_state");
    }
    assert.equal((await put(other, { email: "x.mona@example.invalid", reason })).status, 404);
    assert.equal((await User.collection.findOne({ _id: new mongoose.Types.ObjectId(answered) })).parent.email, "dad.riya@example.invalid");
});

test("switch on: the address changes, the old link dies and the invitation goes to the new address", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await mailSwitch(true);
    const _id = new mongoose.Types.ObjectId(pending);
    const old = await new OTP().generateOTP(_id, "parent-consent", ORIGIN, 86400000);
    mails.length = 0;
    const r = await put(pending, { email: " Father.Goodluck@Example.invalid ", reason, ticket_no: "T-1001" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = r.body.data;
    assert.equal(d.status, "pending_guardian_approval");
    assert.equal(d.linkSent, true);
    assert.equal(d.linkReason, null);
    assert.ok(!d.after.email.includes("father.goodluck"), "the answer is masked");
    const u = await User.collection.findOne({ _id });
    assert.equal(u.parent.email, "father.goodluck@example.invalid");
    assert.equal(u.parent.onboardingOpenedAt, undefined, "the old opening does not count for the new guardian");
    assert.equal(u.parent.remindersSent, 0);
    assert.equal(u.parent.emailChanges.at(-1).ticketNo, "T-1001");
    assert.ok(!JSON.stringify(u.parent.emailChanges).includes("father.goodluck@"), "the change log keeps masked addresses only");
    const live = await OTP.findOne({ user: _id, channel: "parent-consent" }).lean();
    assert.ok(live && live.code !== old.code, "the old link's code is gone");
    assert.equal(mails.length, 1);
    assert.equal(mails[0].to, "father.goodluck@example.invalid");
    assert.equal(mails[0].template, "minor");
    assert.match(mails[0].data.links.yes, new RegExp(`/parent-consent/\\?user=${pending}&code=${live.code}&s=[0-9a-f]{32}&d=yes$`));
    await mailSwitch(false);
});

test("switch off: the address still changes, nothing is sent, the old link dies; an expired one stays expired", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const _id = new mongoose.Types.ObjectId(expired);
    await new OTP().generateOTP(_id, "parent-consent", ORIGIN, 86400000);
    mails.length = 0;
    const r = await put(expired, { email: "mother.esha@example.invalid", reason: "Wrong address at sign-up" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.linkSent, false);
    assert.equal(r.body.data.linkReason, "email_off");
    assert.equal(r.body.data.status, "expired");
    assert.equal(mails.length, 0);
    assert.equal(await OTP.countDocuments({ user: _id, channel: "parent-consent" }), 0);
    assert.equal((await User.collection.findOne({ _id })).parent.email, "mother.esha@example.invalid");
});
