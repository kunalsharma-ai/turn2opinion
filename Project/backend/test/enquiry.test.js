// Issue #93: Live help / Contact page enquiries become support tickets.
import test from "node:test";
import assert from "node:assert/strict";
import { enquiryTicket } from "../app/utils/enquiry.js";

test("a live help enquiry becomes a ticket with the visitor's details", () => {
    const t = enquiryTicket({ name: " Asha  Verma ", email: "Asha@Example.com", phone: "+91 98765 43210", country: "IN", message: "How do I redeem?", topic: "Live chat question", source: "live-chat", page: "/faq/" });
    assert.deepEqual(t.issueRaisedBy, { name: "Asha Verma", email: "asha@example.com" });
    assert.equal(t.subject, "Live chat question (Live help)");
    assert.match(t.description, /^How do I redeem\?/);
    assert.match(t.description, /Phone: \+91 98765 43210/);
    assert.match(t.description, /Country: IN/);
    assert.match(t.description, /Sent from: Live help/);
    assert.equal(t.category, "enquiry");
    assert.deepEqual(t.tags, ["live-chat"]);
});

test("a contact page message gets the contact page subject", () => {
    const t = enquiryTicket({ name: "Ravi", email: "ravi@example.com", topic: "Rewards", message: "My voucher has not arrived yet." });
    assert.equal(t.subject, "Rewards (Contact page)");
});

test("missing details are refused with a clear message", () => {
    assert.throws(() => enquiryTicket({ name: "A", email: "a@b.co", message: "hello" }), /name/);
    assert.throws(() => enquiryTicket({ name: "Asha", email: "not-an-email", message: "hello" }), /email/);
    assert.throws(() => enquiryTicket({ name: "Asha", email: "a@b.co", message: "" }), /question/);
    assert.throws(() => enquiryTicket({ name: { $gt: "" }, email: "a@b.co", message: "hello" }), /name/);
});
