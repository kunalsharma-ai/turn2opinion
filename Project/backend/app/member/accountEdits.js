// My account edits (frontend-1 /member/profile/):
//   PUT /api/v1/me/identity  { first, middle, last, phone, phoneCountry }  name and mobile, ONCE per member
//   PUT /api/v1/me/location  { country, state, city, zip }                 home location, any number of times
// The one-time rule lives here, not only in the page: the write only matches a member whose identityEditedAt is
// unset, so two requests at once can't both pass. PUT /api/v1/me no longer changes name or phone (see stripIdentity).
// Both keep the member's Basic profile answers in step (firstname, middlename, lastname, phone, country, state, city,
// zipcode), and a Basic profile save updates the home address (addressFromAnswers). Question names are never renamed.
import { parsePhoneNumberFromString, getCountryCallingCode } from "libphonenumber-js";
import { User, Answers } from "../model/index.js";
import { takenBy, phoneKey, cleanPhone } from "../utils/signupGuard.js";

export class AccountEditError extends Error {
    constructor(message, status = 400, code = "invalid", field = null) {
        super(message);
        this.status = status;
        this.code = code;
        this.field = field;
    }
}

// letters in any script (with their accent marks), spaces and . ' - inside the name, as member/v6/lib/validate/names.js;
// no leading or trailing punctuation and no doubled punctuation ("Simran-", "A--B", issue #92)
const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]{0,98}$/u;
const nameOk = (v) => NAME_RE.test(v) && !/['’-]$/.test(v) && !/['’.-]{2,}/.test(v);
const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const isTeen = (u) => /minor|teen/i.test(String(u?.category || ""));

/** Digits only, dial code first and no trunk 0 ("919876543210"), as sign-up stores it. Throws AccountEditError when not valid. */
export function checkPhone(raw, country) {
    const digits = String(raw ?? "").replace(/\D/g, "");
    if (!digits) throw new AccountEditError("Enter your mobile number.", 400, "invalid", "phone");
    const p = parsePhoneNumberFromString(`+${digits}`);
    if (!p || !p.isValid()) throw new AccountEditError("Enter a valid mobile number for the selected country.", 400, "invalid", "phone");
    const cc = String(country || "").toUpperCase();
    if (cc) {
        let code = "";
        try {
            code = getCountryCallingCode(cc);
        } catch {
            throw new AccountEditError("Choose the country code.", 400, "invalid", "phone");
        }
        if (String(p.countryCallingCode) !== String(code)) throw new AccountEditError("That number does not match the selected country code.", 400, "invalid", "phone");
    }
    if (/^(\d)\1+$/.test(String(p.nationalNumber))) throw new AccountEditError("That number doesn’t look real.", 400, "invalid", "phone");
    return cleanPhone(digits);
}

/** { first, middle, last, phone } checked and tidied. Teens may leave the phone empty. */
export function checkIdentity(body, user) {
    const first = clean(body?.first);
    const middle = clean(body?.middle);
    const last = clean(body?.last);
    if (!nameOk(first)) throw new AccountEditError("Enter your first name using letters only.", 400, "invalid", "first");
    if (middle && !nameOk(middle)) throw new AccountEditError("Use letters only in your middle name, or leave it empty.", 400, "invalid", "middle");
    if (last && !nameOk(last)) throw new AccountEditError("Use letters only in your last name, or leave it empty.", 400, "invalid", "last");
    const rawPhone = String(body?.phone ?? "").replace(/\D/g, "");
    let phone = "";
    if (rawPhone || !isTeen(user)) phone = checkPhone(rawPhone, body?.phoneCountry);
    return { first, middle, last, phone };
}

const sameDigits = (a, b) => phoneKey(a) === phoneKey(b);

/** Saves the one-time name and mobile edit. Returns the new values and when the edit was used. */
export async function editIdentity(userId, origin, body) {
    const u = await User.findOne({ _id: userId, origin }).select("name phone category identityEditedAt").lean();
    if (!u) throw new AccountEditError("Account not found.", 404, "not_found");
    if (u.identityEditedAt) throw new AccountEditError("You have already used your one-time change of name and mobile number. Contact support if something is wrong.", 409, "already_used");
    const next = checkIdentity(body, u);
    const before = { first: u.name?.first || "", middle: u.name?.middle || "", last: u.name?.last || "", phone: u.phone || "" };
    if (next.first === before.first && next.middle === before.middle && next.last === before.last && (sameDigits(next.phone, before.phone) || (!next.phone && !before.phone)))
        throw new AccountEditError("Nothing has changed. Your one-time edit has not been used.", 400, "unchanged");
    // a new mobile must not belong to another account in any brand (a Teen's optional phone is often a parent's)
    if (next.phone && !sameDigits(next.phone, before.phone) && !isTeen(u) && (await takenBy(User.collection, { phone: next.phone, exceptId: u._id })).phone)
        throw new AccountEditError("This mobile number is already registered with another account. Your one-time edit has not been used.", 409, "phone_in_use", "phone");
    const at = new Date();
    const set = { "name.first": next.first, "name.middle": next.middle, "name.last": next.last, identityEditedAt: at, identityPrevious: before };
    if (next.phone) {
        set.phone = next.phone;
        set.phoneKey = phoneKey(next.phone);
    }
    // only a member who has not used the edit yet matches: a second request at the same time changes nothing
    const r = await User.collection.updateOne({ _id: u._id, origin, identityEditedAt: { $exists: false } }, { $set: set, $currentDate: { updatedAt: true } });
    if (!r.modifiedCount) throw new AccountEditError("You have already used your one-time change of name and mobile number.", 409, "already_used");
    await syncAnswers(String(u._id), origin, { firstname: next.first, middlename: next.middle, lastname: next.last, ...(next.phone ? { phone: next.phone } : {}) });
    return { ...next, identityEditedAt: at };
}

// Postal codes the sign-up form checks by country (components/onboarding/LocationFields.jsx); others: 2-12 letters/digits.
const POSTAL = {
    IN: /^[1-9]\d{5}$/,
    US: /^\d{5}(-\d{4})?$/,
    GB: /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i,
    CA: /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i,
    AU: /^\d{4}$/,
    DE: /^\d{5}$/,
    FR: /^\d{5}$/,
    BR: /^\d{5}-?\d{3}$/,
    JP: /^\d{3}-?\d{4}$/
};

/** { country: "IN", state: "IN-DL" | free text | "", city, zip } checked and tidied. */
export function checkLocation(body) {
    const country = clean(body?.country).toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) throw new AccountEditError("Choose your country.", 400, "invalid", "country");
    let state = clean(body?.state);
    if (/^[a-z]{2}-[a-z0-9]{1,3}$/i.test(state)) {
        state = state.toUpperCase();
        if (state.slice(0, 2) !== country) throw new AccountEditError("Choose a state in the selected country.", 400, "invalid", "state");
    } else if (state && !/^[\p{L}][\p{L}\p{M} .'()-]{1,59}$/u.test(state)) throw new AccountEditError("Check the state name.", 400, "invalid", "state");
    const city = clean(body?.city);
    if (city.length < 2 || city.length > 80 || !/^[\p{L}\p{M}0-9 .'()-]+$/u.test(city)) throw new AccountEditError("Choose or type your city.", 400, "invalid", "city");
    const zip = clean(body?.zip ?? body?.zipcode).toUpperCase();
    if (zip) {
        const rule = POSTAL[country];
        if (rule ? !rule.test(zip) : !/^[A-Z0-9 -]{2,12}$/.test(zip)) throw new AccountEditError("Check the postal code for your country.", 400, "invalid", "zip");
    }
    return { country, state, city, zip };
}

/** Writes parts of the home address (the "home" tagged entry, else the first, else a new one). Lower case, as stored. */
export async function setAddress(userId, origin, parts) {
    const u = await User.findOne({ _id: userId, origin }).select("address").lean();
    if (!u) throw new AccountEditError("Account not found.", 404, "not_found");
    const list = Array.isArray(u.address) ? u.address : [];
    let i = list.findIndex((a) => /home/i.test(a?.tag || ""));
    if (i < 0 && list.length) i = 0;
    const low = Object.fromEntries(Object.entries(parts).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v ?? "").trim().toLowerCase()]));
    if (!Object.keys(low).length) return;
    if (i < 0) {
        await User.collection.updateOne({ _id: u._id, origin }, { $push: { address: { tag: "home", ...low } }, $currentDate: { updatedAt: true } });
        return;
    }
    const set = Object.fromEntries(Object.entries(low).map(([k, v]) => [`address.${i}.${k}`, v]));
    await User.collection.updateOne({ _id: u._id, origin }, { $set: set, $currentDate: { updatedAt: true } });
}

/** Saves the home location and the Basic profile's location answers. */
export async function editLocation(userId, origin, body) {
    const loc = checkLocation(body);
    await setAddress(userId, origin, { country: loc.country, state: loc.state, city: loc.city, zipcode: loc.zip });
    await syncAnswers(String(userId), origin, { country: loc.country, state: loc.state, city: loc.city, zipcode: loc.zip });
    return loc;
}

/** Updates the member's existing answers to these questions (never adds one, so no profile changes its %). */
export async function syncAnswers(user, origin, values) {
    const ops = Object.entries(values).map(([question, v]) => ({
        updateMany: { filter: { user, origin, question }, update: { $set: { answer: v === "" || v == null ? [] : [String(v)] } } }
    }));
    if (ops.length) await Answers.bulkWrite(ops, { ordered: false });
}

/** A Basic profile save -> the parts of the home address it answers, or null. Answers arrive as values or [value]. */
export function addressFromAnswers(body) {
    if (!body || typeof body !== "object") return null;
    const one = (v) => (Array.isArray(v) ? v[0] : v);
    const out = {};
    for (const [q, k] of [["country", "country"], ["state", "state"], ["city", "city"], ["zipcode", "zipcode"]]) {
        if (!(q in body)) continue;
        const v = one(body[q]);
        if (v != null && typeof v !== "object") out[k] = String(v).trim();
    }
    if (out.country !== undefined && !/^[a-z]{2}$/i.test(out.country)) delete out.country;
    if (out.state !== undefined && out.state.length > 60) delete out.state;
    if (out.city !== undefined && out.city.length > 80) delete out.city;
    if (out.zipcode !== undefined && out.zipcode.length > 12) delete out.zipcode;
    return Object.keys(out).length ? out : null;
}

/**
 * Saved answers as the Basic profile shows them: the mobile is the account's own, never an older answer. An answer kept
 * with a trunk 0 (+91 07456...) failed the profile's check while its field is locked, so the member could not go on.
 */
export function withAccountPhone(answers, user) {
    return user?.phone ? { ...answers, phone: cleanPhone(user.phone) } : answers;
}

/** PUT /api/v1/me body without name or phone (they change only through PUT /me/identity). */
export function stripIdentity(body) {
    const b = { ...(body || {}) };
    for (const k of Object.keys(b)) if (k === "name" || k === "phone" || k.startsWith("name.") || k.startsWith("identity")) delete b[k];
    return b;
}
