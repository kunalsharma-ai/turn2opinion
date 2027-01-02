// The guardian's own answer about surveys for themselves, sent with the teen's consent (PUT /user/parent-consent/:id).
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns";
import express from "express";
import mongoose from "mongoose";

// The User model checks that a parent's address can receive mail; no lookup leaves this test.
dns.resolveMx = (domain, cb) => cb(null, [{ exchange: `mx.${domain}`, priority: 10 }]);
dns.promises.resolveMx = async (domain) => [{ exchange: `mx.${domain}`, priority: 10 }];
process.env.JWT_SECRET ||= "test-secret-for-the-parent-surveys-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `parent_surveys_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";

let up = false, server, url, models, linkSig;

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    models = await import("../app/model/index.js");
    ({ linkSig } = await import("../app/utils/teen.js"));
    const { default: userRouter } = await import("../app/routes/api/User.js");
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.origin = ORIGIN; next(); });
    app.use("/api/v1/user", userRouter);
    server = app.listen(0);
    url = `http://127.0.0.1:${server.address().port}/api/v1/user`;
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

/** A teen whose guardian said yes and sent the form, and the guardian's consent with `extra` in the body. */
async function consent(name, extra) {
    const { insertedId } = await models.User.collection.insertOne({
        origin: ORIGIN, category: "minor", gender: "Female", timezone: "Asia/Kolkata", isActive: true, isDeleted: false, createdAt: new Date(), name: { first: name, last: "Demo" },
        mail: `${name.toLowerCase()}@example.invalid`, dob: new Date("2011-05-04"), isVerified: {},
        parent: { email: `parent.${name.toLowerCase()}@example.invalid`, relation: "mother", name: { first: "Parent" }, decision: "yes", onboardingAt: new Date(), onboarding: { P01: "IN" }, consentStatus: "pending" },
    });
    const id = String(insertedId);
    const otp = await new models.OTP().generateOTP(insertedId, "parent-consent", ORIGIN, 86400000);
    const r = await fetch(`${url}/parent-consent/${id}`, {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: otp.code, s: linkSig(id, "parent-consent", otp.code), termsRead: true, declaration: true, selections: { participation: true, privacy: true, contact: true }, ...extra }),
    }).then((x) => x.json());
    assert.equal(r.status, "success", JSON.stringify(r));
    return (await models.User.collection.findOne({ _id: insertedId })).parent;
}

test("yes and no are kept with the parent; left open, the consent still counts and nothing is kept", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const yes = await consent("Asha", { parentSurveys: true });
    assert.equal(yes.consentStatus, "approved");
    assert.equal(yes.surveys.answer, "yes");
    assert.ok(yes.surveys.at instanceof Date);
    assert.equal((await consent("Bina", { parentSurveys: false })).surveys.answer, "no");
    for (const [name, extra] of [["Chan", {}], ["Dev", { parentSurveys: "yes" }]]) {
        const open = await consent(name, extra);
        assert.equal(open.consentStatus, "approved");
        assert.equal(open.surveys?.answer, undefined);
    }
});
