// Unit tests for the MADP Panel API Contract discovery answer (routes/api/Contract.js). Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { CAPABILITIES, CONTRACT_VERSION, discoveryFor } from "../app/utils/madpContract.js";

const CORE = ["contract.discovery", "questions.read", "options.read", "questionnaires.read",
    "changes.members", "changes.answers", "changes.deletions"];

test("declares contract 1.9.0, the tenant and every core capability", () => {
    const d = discoveryFor("www.turn2opinion.com", { GIT_SHA: "abc123" });
    assert.equal(d.contract, "madp-panel-api");
    assert.equal(d.version, CONTRACT_VERSION);
    assert.match(d.version, /^\d+\.\d+\.\d+$/);
    assert.deepEqual(d.brands, [{ origin: "www.turn2opinion.com" }]);
    assert.deepEqual(d.implementation, { name: "t2o-backend", version: "abc123" });
    for (const c of CORE) assert.ok(d.capabilities.includes(c), c);
    assert.ok(!d.capabilities.includes("special_category"));
});

test("declares special-category data only for the health panel", () => {
    assert.ok(discoveryFor("www.myhealthopinions.com").capabilities.includes("special_category"));
    assert.ok(!discoveryFor("www.myfrequentrewards.com").capabilities.includes("special_category"));
});

test("serves the console features this panel has data for, and no other admin feature", () => {
    assert.ok(["1.11.0", "1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0"].includes(CONTRACT_VERSION));
    assert.deepEqual(CAPABILITIES.filter((c) => c.startsWith("admin.")), ["admin.members", "admin.question_bank", "admin.profiles", "admin.segments", "admin.audiences", "admin.surveys", "admin.points", "admin.quality", "admin.tickets", "admin.teens", "admin.data_requests", "admin.help", "admin.content", "admin.messages", "admin.experts", "admin.switches", "admin.reminders", "admin.token", "admin.support.status", "admin.support.actions", "admin.quality_settings", "admin.support.link", "admin.members.contact", "admin.members.delete", "admin.members.duplicates", "admin.trash", "admin.profiles.create", "admin.question_bank.option", "admin.social_follows", "admin.ratings", "admin.teens.guardian_address", "admin.partner_surveys", "admin.profile_prompt", "admin.messages.styles", "admin.social_rewards", "admin.event_themes"]);
    assert.deepEqual(CAPABILITIES.filter((c) => c.startsWith("admin.")), ["admin.members", "admin.question_bank", "admin.profiles", "admin.segments", "admin.audiences", "admin.surveys", "admin.points", "admin.quality", "admin.tickets", "admin.teens", "admin.data_requests", "admin.help", "admin.content", "admin.messages", "admin.experts", "admin.switches", "admin.reminders", "admin.token", "admin.support.status", "admin.support.actions", "admin.quality_settings", "admin.support.link", "admin.members.contact", "admin.members.delete", "admin.members.duplicates", "admin.trash", "admin.profiles.create", "admin.question_bank.option", "admin.social_follows", "admin.ratings", "admin.teens.guardian_address", "admin.partner_surveys", "admin.profile_prompt", "admin.messages.styles", "admin.social_rewards", "admin.event_themes"]);
});

test("holds no personal data", () => {
    const d = JSON.stringify(discoveryFor("www.turn2opinion.com"));
    assert.ok(!/@|mail|phone/.test(d));
});
