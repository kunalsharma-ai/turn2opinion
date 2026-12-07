// New password must differ from the current one (Kunal, 7 Dec 2026): Settings > Password (PATCH /me)
// and the reset link (PATCH /user). No MongoDB needed.
import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { isSameAsCurrent, SAME_PASSWORD_MESSAGE } from "../app/utils/password.js";
import UserModel from "../app/model/User.js";

const stored = await bcrypt.hash("Old#Pass123", 4);

test("isSameAsCurrent matches only the stored password", async () => {
    assert.equal(await isSameAsCurrent("Old#Pass123", stored), true);
    assert.equal(await isSameAsCurrent("New#Pass456", stored), false);
    assert.equal(await isSameAsCurrent("old#pass123", stored), false);
});

test("accounts without a password (new sign-ups) are never blocked", async () => {
    assert.equal(await isSameAsCurrent("Old#Pass123", undefined), false);
    assert.equal(await isSameAsCurrent("Old#Pass123", ""), false);
    assert.equal(await isSameAsCurrent("", stored), false);
});

function fakeUser() {
    const me = { _id: "u1", isVerified: { email: "verified" }, password: undefined, saved: 0 };
    me.save = async () => { me.saved++; };
    me.constructor = { findById: () => ({ select: async () => ({ password: stored }) }) };
    return me;
}
const changePassword = UserModel.schema.methods.changePassword;

test("changePassword rejects the current password as the new one", async () => {
    const me = fakeUser();
    await assert.rejects(changePassword.call(me, "Old#Pass123", "Old#Pass123"), { message: SAME_PASSWORD_MESSAGE });
    assert.equal(me.saved, 0);
});

test("changePassword still checks the current password first", async () => {
    const me = fakeUser();
    await assert.rejects(changePassword.call(me, "Wrong#1", "Wrong#1"), /Current password invalid/);
});

test("changePassword accepts a different new password", async () => {
    const me = fakeUser();
    await changePassword.call(me, "Old#Pass123", "New#Pass456");
    assert.equal(me.saved, 1);
    assert.equal(await bcrypt.compare("New#Pass456", me.password), true);
});
