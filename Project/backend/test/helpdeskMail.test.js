// Issue #120: a ticket raised on the Help page through MADP's help desk sent no e-mail, because the panel left it to
// MADP and MADP holds member e-mails until its sending switches are on. The panel now sends its own "Support Ticket
// Created" e-mail (member + team), after the answer. No database: the models and the mail helper are stand-ins.
import { test, mock, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const MEMBER_ID = "65a000000000000000000001";
const member = { _id: MEMBER_ID, origin: "www.turn2opinion.com", mail: "Mina@Example.invalid", name: { first: "Mina", last: "Rao" } };
let mails = [];
let madpAnswer = { ticket_no: "T2O-2612-00001", status: "Sent" };

mock.module("../app/model/index.js", {
    namedExports: {
        SupportLink: { findOne: () => ({ select: () => ({ lean: async () => null }) }) },
        Response: { collection: { find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [] }) }) }) } },
        PartnerSurvey: { collection: { find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [] }) }) }) } },
        User: { collection: { findOne: async (q) => (String(q._id) === MEMBER_ID ? member : null) } }
    }
});
mock.module("../app/utils/ticketMail.js", {
    namedExports: { sendTicketMailLater: (...args) => { mails.push(args); return Promise.resolve(); } }
});
const H = await import("../app/member/helpdesk.js");

let madp;
before(async () => {
    madp = http.createServer((req, res) => {
        req.resume();
        req.on("end", () => { res.writeHead(201, { "content-type": "application/json" }); res.end(JSON.stringify(madpAnswer)); });
    });
    await new Promise((r) => madp.listen(0, r));
    Object.assign(process.env, { MADP_SUPPORT_URL: `http://127.0.0.1:${madp.address().port}`, MADP_SUPPORT_KEY: "k".repeat(64), MADP_SUPPORT_PANEL: "t2o" });
});
after(() => {
    madp?.close();
    for (const k of ["MADP_SUPPORT_URL", "MADP_SUPPORT_KEY", "MADP_SUPPORT_PANEL"]) delete process.env[k];
});
beforeEach(() => {
    mails = [];
    madpAnswer = { ticket_no: "T2O-2612-00001", status: "Sent" };
});

const raise = (body) => H.createTicket({ user: { _id: MEMBER_ID }, origin: member.origin, headers: {}, query: {}, params: {}, body });

test("a help desk ticket sends the member the 'Support Ticket Created' e-mail", async () => {
    const r = await raise({ category: "Points", message: "Points missing\n\nI finished the survey yesterday." });
    assert.equal(r.ticket_no, "T2O-2612-00001");
    assert.equal(mails.length, 1);
    const [origin, name, , , vars, to, team] = mails[0];
    assert.equal(origin, "www.turn2opinion.com");
    assert.equal(name, "ticket-created");
    assert.equal(to, "mina@example.invalid");
    assert.deepEqual(vars.user, { name: "Mina Rao", email: "mina@example.invalid" });
    assert.equal(vars.data.ticketNo, "T2O-2612-00001");
    assert.equal(vars.data.subject, "Points missing");
    assert.equal(typeof team, "function", "the team list is read after the answer");
});

test("no second e-mail when MADP joins the ticket to an open one", async () => {
    madpAnswer = { ticket_no: "T2O-2612-00001", status: "Sent", merged: true };
    await raise({ category: "Points", message: "Still missing" });
    assert.equal(mails.length, 0);
});

test("a bot (honeypot filled) gets no e-mail", async () => {
    await raise({ category: "Points", message: "hello", website: "http://spam.example" });
    assert.equal(mails.length, 0);
});
