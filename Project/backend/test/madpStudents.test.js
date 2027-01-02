// MADP Panel API Contract 1.28.0, admin.students: the student questions inside the Education profile (app/student). Real
// routes and MongoDB. What matters most: nobody else sees any difference, and nothing changes while the switch is off.
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const BASE = process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017";
const DB = `madp_students_test_${process.pid}_${Date.now()}`;
const ORIGIN = "www.turn2opinion.com";
let up = false, server, url, db, service, clearMemo, admin, asha, ravi, teen, pro;
const tokens = {};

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
    ({ clearMemo } = await import("../app/utils/memo.js"));
    service = await import("../app/student/service.js");
    const { default: routes } = await import("../app/routes/index.js");
    db = mongoose.connection.db;
    const base = { origin: ORIGIN, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() };
    const person = async (first, category, more = {}) => {
        const id = (await db.collection("User").insertOne({ ...base, name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, category, role: "respondent", ...more })).insertedId;
        tokens[first] = generate({ _id: String(id), origin: ORIGIN, role: more.role || "respondent" });
        return String(id);
    };
    admin = await person("Ada", "b2c", { role: "admin" });
    asha = await person("Asha", "b2c", { address: [{ tag: "home", country: "IN" }] });
    ravi = await person("Ravi", "b2c", { address: [{ tag: "home", country: "IN" }] });
    teen = await person("Tina", "minor");
    pro = await person("Paul", "b2b");
    const q = (name, parent = "", type = "select", category = ["b2c", "minor", "b2b"]) => ({ ...base, name, label: name, type, parent, category, isRequired: true });
    await db.collection("Question").insertMany([q("gender"), q("country"), q("personal-income", "country"), q("household-income", "country"), q("education"), q("empstat"), q("industry", "empstat"), q("organization-revenue", "country")]);
    await db.collection("Option").insertMany([
        ...["Employed full-time", "Homemaker"].map((v) => ({ ...base, question: "empstat", label: v, value: v, parentValue: [] })),
        { ...base, question: "education", label: "Graduate", value: "Graduate", parentValue: [] },
        { ...base, question: "industry", label: "Retail", value: "Retail", parentValue: ["Employed full-time"] },
    ]);
    const p = (slug, category, names) => ({ ...base, name: slug, slug, category, pages: [[slug, ...names]], points: 50, sortOrder: 1 });
    for (const c of ["b2c", "minor", "b2b"]) await db.collection("Profile").insertMany([
        p("basic", c, ["gender", "country", "personal-income", "household-income"]), p("educational", c, ["education"]), p("professional", c, ["empstat", "industry", "organization-revenue"]),
    ]);
    const app = express();
    app.use(express.json({ limit: "25mb" }), cookieParser());
    app.use((req, _res, next) => { req.origin = ORIGIN; next(); });
    app.use(routes);
    server = app.listen(0);
    url = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const call = (who, method, p, body) => fetch(`${url}${p}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${tokens[who]}`, ...(who === "Ada" ? { "x-madp-origin": ORIGIN } : {}) }, body: body ? JSON.stringify(body) : undefined })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const profiles = async (who, category = "b2c") => Object.fromEntries((await call(who, "POST", "/profile", { category })).body.data.map((p) => [p.slug, p]));
const save = (who, body) => call(who, "PATCH", "/me/profile", body);
const names = (p) => p.pages.flatMap((pg) => pg.slice(1));
const answer = async (user, question) => (await db.collection("Answer").findOne({ user, question, origin: ORIGIN }))?.answer;
const options = async (who, name, body = {}) => (await call(who, "POST", `/option/${name}`, body)).body.data.map((o) => o.value);
const turn = (on) => call("Ada", "PUT", "/admin/students", { enabled: on });

test("while the switch is off nothing is different, not even for a member who signed up as a student", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await save("Asha", { gender: "female", country: "IN", empstat: "student" })).body.status, "success");
    const p = await profiles("Asha");
    assert.deepEqual(names(p.educational), ["education"]);
    assert.ok(names(p.basic).includes("personal-income"));
    assert.equal(p.educational.studentLeft, undefined);
    assert.deepEqual((await options("Asha", "empstat")).sort(), ["Employed full-time", "Homemaker"]);
    assert.deepEqual((await call("Asha", "POST", "/question", { name: "student-level" })).body.data, []);
    assert.equal((await call("Asha", "POST", "/question", { name: "industry" })).body.data[0].hideWhen, undefined);
    assert.equal((await call("Ada", "GET", "/admin/students")).body.data.enabled, false);
});

test("switched on: a student gets the study questions in Education and no work or personal income question", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await turn(true);
    assert.equal(r.body.data.enabled, true, JSON.stringify(r.body));
    assert.equal(r.body.data.students, 1);
    clearMemo();
    assert.ok((await options("Ravi", "empstat")).includes("student"));
    const p = await profiles("Asha");
    assert.equal(names(p.educational)[0], "education");
    assert.ok(names(p.educational).includes("student-level") && names(p.educational).includes("student-career-job"));
    assert.ok(!names(p.basic).includes("personal-income"));
    assert.ok(names(p.basic).includes("household-income"));
    assert.deepEqual(names(p.professional), ["empstat"]);
    assert.equal(p.professional.status, 100);
    assert.ok(p.educational.studentLeft > 10 && p.educational.studentAsked < 44);
    const def = (await call("Asha", "POST", "/question", { name: "student-degree" })).body.data[0];
    assert.deepEqual(def.needs, ["student-level"]);
    assert.equal(def.required, true);
    assert.ok((await call("Ravi", "POST", "/question", { name: "industry" })).body.data[0].hideWhen);
});

test("every other member sees exactly what they saw before", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await save("Ravi", { gender: "male", country: "IN", empstat: "Employed full-time", industry: "Retail", education: "Graduate" });
    const p = await profiles("Ravi");
    assert.deepEqual(names(p.educational), ["education"]);
    assert.equal(p.educational.status, 100);
    assert.deepEqual(names(p.professional), ["empstat", "industry", "organization-revenue"]);
    for (const [who, cat] of [["Tina", "minor"], ["Paul", "b2b"]]) {
        await save(who, { empstat: "student" });
        const x = await profiles(who, cat);
        assert.deepEqual(names(x.educational), ["education"], who);
        assert.ok(names(x.basic).includes("personal-income"), who);
        assert.ok(!(await options(who, "empstat")).includes("student"), who);
        assert.deepEqual((await call(who, "POST", "/question", { name: "student-level" })).body.data, [], who);
    }
    // a member who is not a student cannot store a study answer
    await save("Ravi", { "student-level": "Doctorate (PhD)" });
    assert.equal(await answer(ravi, "student-level"), undefined);
});

test("an old work answer is hidden for a student, not deleted", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await save("Ravi", { empstat: "Homemaker" });
    await save("Ravi", { empstat: "Employed full-time", industry: "Retail" });
    await save("Ravi", { empstat: "student", industry: null });
    assert.deepEqual([].concat(await answer(ravi, "industry")), ["Retail"]);
    assert.deepEqual(names((await profiles("Ravi")).professional), ["empstat"]);
    await save("Ravi", { empstat: "Homemaker", industry: null });
    assert.ok(![].concat(await answer(ravi, "industry") ?? []).includes("Retail"));
});

test("lists follow the answers on the screen; the server refuses what is not in them and empties what no longer fits", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const BACH = "Bachelor’s degree", SCHOOL = "School (class 11 or 12, or equal)";
    assert.deepEqual(await options("Asha", "student-degree", { with: { "student-level": null } }), []);
    assert.ok((await options("Asha", "student-degree", { with: { "student-level": BACH } })).includes("Bachelor of Commerce (BCom)"));
    assert.equal((await options("Asha", "student-university", { with: { "student-level": BACH } }))[0], "University of Delhi");
    assert.deepEqual(await options("Asha", "student-university", { with: { "student-level": SCHOOL } }), []);
    assert.equal((await save("Asha", { education: "Graduate", "student-level": BACH, "student-degree": "Bachelor of Commerce (BCom)", "student-university": "University of Delhi" })).body.status, "success");
    const bad = await save("Asha", { "student-university": "Harvard University" });
    assert.equal(bad.body.status, "error");
    assert.match(bad.body.message, /choose an answer from the list/);
    assert.deepEqual(await answer(asha, "student-university"), ["University of Delhi"]);
    await save("Asha", { "student-level": SCHOOL });
    assert.deepEqual(await answer(asha, "student-university"), []);
    assert.deepEqual(await answer(asha, "student-degree"), []);
});

test("a student who answers everything asked reaches 100 % and is paid once", async (t) => {
    if (!up) return t.skip("no MongoDB");
    let credited = [];
    const a = {};
    for (let round = 0; round < 3; round++) for (const n of names((await profiles("Asha")).educational).filter((x) => x.startsWith("student-"))) {
        const def = (await call("Asha", "POST", "/question", { name: n })).body.data[0];
        const list = await options("Asha", n, { with: Object.fromEntries(def.needs.map((x) => [x, a[x] ?? null])) });
        if (!list.length || a[n]) continue;
        a[n] = n === "student-school" ? "others" : def.type === "multiselect" ? [list[0]] : list[0];
        const body = { [n]: a[n], ...(a[n] === "others" ? { "student-school_specify": "Green Valley School" } : {}) };
        const r = await save("Asha", body);
        assert.equal(r.body.status, "success", `${n}: ${r.body.message}`);
        credited.push(...r.body.data);
    }
    const p = await profiles("Asha");
    assert.equal(p.educational.status, 100, JSON.stringify(p.educational.pending));
    assert.equal(p.educational.studentLeft, 0);
    assert.equal(credited.filter((x) => x.slug === "educational").length, 1);
    // another level later: Education stays complete (nothing locks again) and says how many are open
    await save("Asha", { "student-level": "Bachelor’s degree" });
    const q = await profiles("Asha");
    assert.equal(q.educational.status, 100);
    assert.ok(q.educational.studentLeft > 0);
    await save("Asha", { "student-level": "School (class 11 or 12, or equal)", "student-school": "others", "student-school_specify": "Green Valley School" });
});

test("MADP sees the typed answer without a name, adds it to India's list, and can take it back", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const typed = (await call("Ada", "GET", "/admin/students/typed")).body.data.items;
    const row = typed.find((x) => x.text === "Green Valley School");
    assert.deepEqual([row.question, row.scope, row.members], ["student-school", "IN", 1]);
    assert.ok(!JSON.stringify(typed).includes(asha));
    const decide = (b) => call("Ada", "POST", "/admin/students/typed", { question: row.question, scope: row.scope, text: row.text, ...b });
    assert.equal((await decide({ action: "nonsense" })).status, 400);
    assert.equal((await decide({ action: "merge", to: "Not in the list" })).status, 400);
    const done = await decide({ action: "add", label: "Green Valley School, Delhi" });
    assert.deepEqual(done.body.data, { members: 1, answer: "Green Valley School, Delhi" });
    assert.deepEqual(await answer(asha, "student-school"), ["Green Valley School, Delhi"]);
    assert.ok((await options("Asha", "student-school", { with: { "student-level": "School (class 11 or 12, or equal)" } })).includes("Green Valley School, Delhi"));
    assert.ok(!(await call("Ada", "GET", "/admin/students/typed")).body.data.items.some((x) => x.question === "student-school"));
    assert.equal((await decide({ action: "add", label: "Green Valley School, Delhi" })).status, 409);
    await call("Ada", "POST", "/admin/students/typed", { question: "student-school", scope: "IN", text: "Green Valley School, Delhi", action: "drop" });
    assert.deepEqual(await answer(asha, "student-school"), ["others"]);
    assert.deepEqual(await answer(asha, "student-school_specify"), ["Green Valley School, Delhi"]);
    assert.ok((await call("Ada", "GET", "/admin/students/list?question=student-school&scope=IN&q=doon")).body.data.items.length);
    assert.ok((await call("Ada", "GET", "/admin/students/list?question=student-university&scope=IN&q=delhi%20uni")).body.data.items.some((x) => /University of Delhi|Delhi University/.test(x)));
});

test("wording and single questions from MADP; only an admin may", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await call("Ada", "PUT", "/admin/students", { off: ["student-coaching"], labels: { "student-level": "What do you study now?" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await call("Asha", "POST", "/question", { name: "student-level" })).body.data[0].label, "What do you study now?");
    assert.ok(!names((await profiles("Asha")).educational).includes("student-coaching"));
    assert.equal((await call("Ada", "PUT", "/admin/students", { off: ["gender"] })).status, 400);
    assert.notEqual((await call("Asha", "PUT", "/admin/students", { enabled: false })).status, 200);
    await turn(false);
    assert.deepEqual(names((await profiles("Asha")).educational), ["education"]);
    assert.ok(names((await profiles("Asha")).basic).includes("personal-income"));
});
