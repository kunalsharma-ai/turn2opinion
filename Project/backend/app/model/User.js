import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";
import bcrypt from "bcryptjs";
import { isSameAsCurrent, SAME_PASSWORD_MESSAGE } from "../utils/password.js";
import dns from "dns";
import { promisify } from "util"
import { parsePhoneNumberFromString } from "libphonenumber-js"
import { isMinorCategory } from "../utils/goLiveSetup.js";
import { startScoreFor } from "../utils/qualityStart.js";
import { mailKey, phoneKey } from "../utils/signupGuard.js";


const resolveMx = promisify(dns.resolveMx)

// Whole years between a date of birth and today (birthday-exact, not 365.25-day maths).
export function ageInYears(dob, now = new Date()) {
    if (!dob) return null;
    const d = new Date(dob);
    if (isNaN(d.getTime())) return null;
    let y = now.getFullYear() - d.getFullYear();
    const m = now.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < d.getDate())) y--;
    return y;
}

export default mongooseModel(
    "User",
    {
        nayaHai: {
            type: Boolean,
            default: true,
        },
        tourStatus: {
            seenRoutes: {
                type: mongoose.Schema.Types.Mixed,
                default: {},
            },
        },
        respondentID: {
            type: String
        },
        qualityScore: {
            type: Number,
            default: 100,
            min: [0, "Minimum score should not go below zero"]
        },
        category: {
            type: String,
            required: [true, "Please select your category"],
            default: "b2c"
        },
        name: {
            salutation: {
                type: String,
                trim: true,
                enum: ["Mr.", "Ms.", "Mrs.", "Dr.", "Prof.", "Mx."]
            },
            first: {
                type: String,
                trim: true,
                required: [true, "Firstname is required"]
            },
            middle: {
                type: String,
                trim: true,
                default: ""
            },
            // Last name is optional on the registration forms (some members have a single name).
            last: {
                type: String,
                trim: true,
                default: ""
            }
        },
        gender: {
            type: String,
            enum: ["Male", "Female", "Other"],
            required: [true, "Gender is required"]
        },
        dob: {
            type: Date,
            required: [true, "Date of birth is required"],
            validate: {
                validator: function (value) {
                    if (!value || isNaN(new Date(value).getTime())) return false;
                    const today = new Date();
                    const age = (today - new Date(value)) / (1000 * 60 * 60 * 24 * 365.25);
                    return age >= 13 && age <= 120;
                },
                message: "Date of birth must result in age between 13 and 120 years"
            }
        },
        mail: {
            type: String,
            required: [true, "Email is required"],
            // unique: [true, "You are already registered."],
            lowercase: true,
            trim: true,
            match: [
                /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                "Please enter a valid email address",
            ],
            validate: {
                validator: async function (email) {
                    // Extract domain
                    const domain = email.split("@")[1];
                    if (!domain) return false;
                    try {
                        const records = await resolveMx(domain);
                        return records && records.length > 0; // has MX record
                    } catch (err) {
                        return false; // domain has no MX record or not resolvable
                    }
                },
                message: "Please type correct email address.",
            },
        },
        phone: {
            type: String,
            // unique: [true, "Phone number is already in use by another user"],
            trim: true,
            validate: {
                validator: function (v) {
                    if (!v) return true;
                    const phoneNumber = parsePhoneNumberFromString(`+${v}`);
                    return phoneNumber ? phoneNumber.isValid() : false;
                },
                message: props => `${props.value} is not a valid phone number`
            },
            set: function (v) {
                const phoneNumber = parsePhoneNumberFromString(v);
                return phoneNumber ? phoneNumber.format("E.164") : v;
            }
        },
        timezone: {
            type: String,
            required: [true, "Timezone required"]
        },
        address: [{
            tag: {
                type: String,
                trim: true,
                required: [true, "Define tag for address"]
            },
            house: {
                type: String,
                trim: true,
                lowercase: true,
            },
            street: {
                type: String,
                trim: true,
                lowercase: true,
            },
            city: {
                type: String,
                trim: true,
                lowercase: true,
            },
            state: {
                type: String,
                trim: true,
                lowercase: true,
            },
            country: {
                type: String,
                trim: true,
                lowercase: true,
            },
            zipcode: {
                type: String,
                trim: true,
                lowercase: true,
            },
            gps: {
                type: {
                    type: String,
                    enum: ["Point"],
                    default: "Point"
                },
                coordinates: {
                    type: [Number],
                    default: [0, 0]
                }
            }
        }],
        isVerified: {
            email: {
                type: String,
                enum: ["unverified", "verified", "rejected"],
                default: "unverified"
            },
            phone: {
                type: String,
                enum: ["unverified", "verified", "rejected"],
                default: "unverified"
            },
            video: {
                type: String,
                enum: ["unverified", "verified", "rejected"],
                default: "unverified"
            },
            inPersonVisit: {
                type: String,
                enum: ["unverified", "verified", "rejected"],
                default: "unverified"
            },
        },
        // the kind of device and the system the member last used (member/device.js): nothing else about it is kept
        device: { kind: { type: String }, os: { type: String }, at: { type: Date } },
        profilePicture: {
            type: String,
            default: null
        },
        notification: [
            {
                channel: { type: String, required: true },
                category: [{
                    type: String
                }],
                identity: {
                    type: String,
                    required: true
                }
            }
        ],
        referredBy: {
            type: String,
            required: false,
            default: null,
            select: false
        },
        consent: {
            canShareVideo: { type: Boolean, default: false },
            canShareGPS: { type: Boolean, default: false },
            canAcceptPushNotification: { type: Boolean, default: false },
        },
        password: { type: String, select: false },
        // When the sign-up welcome questionnaire was answered (answers are stored as Answer records).
        welcomeCompletedAt: { type: Date },
        origin: {
            type: String,
            required: true,
        },
        terms: [{ type: String }],
        socials: [
            {
                channel: { type: String, required: true },
                account: { type: String }
            }
        ],
        role: {
            type: String,
            default: "respondent",
            lowercase: true,
            trim: true,
            enum: ["respondent", "administrator", "root", "admin"],
            select: false
        },
        paymentMethod: {
            method: {
                type: String,
                default: ""
            },
            details: {}
        },
        parent: {
            email: {
                type: String,
                lowercase: true,
                trim: true,
                match: [
                    /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                    "Please enter a valid email address",
                ],
                validate: {
                    validator: async function (email) {
                        // Extract domain
                        const domain = email.split("@")[1];
                        if (!domain) return false;
                        try {
                            const records = await resolveMx(domain);
                            return records && records.length > 0; // has MX record
                        } catch (err) {
                            return false; // domain has no MX record or not resolvable
                        }
                    },
                    message: "Please type correct email address.",
                },
            },
            name: {
                salutation: {
                    type: String,
                    trim: true,
                    enum: ["Mr.", "Ms.", "Mrs.", "Dr.", "Prof.", "Mx."]
                },
                first: {
                    type: String,
                    trim: true
                },
                middle: {
                    type: String,
                    trim: true
                },
                last: {
                    type: String,
                    trim: true
                }
            },
            relation: {
                type: String,
                trim: true,
                lowercase: true,
                enum: ["father", "mother", "guardian"]
            },
            phone: { type: String, trim: true },
            dob: { type: Date },
            // Asked only when the relation is "guardian".
            gender: { type: String, enum: ["Male", "Female", "Other"] },
            consent: {
                type: Boolean,
                default: null
            },
            // Consent record for Teen (13-17) members. consentStatus is what the member area reads.
            consentStatus: {
                type: String,
                enum: ["pending", "approved", "withdrawn", "declined", "expired", "cancelled"]
            },
            submittedAt: { type: Date },
            onboardingOpenedAt: { type: Date },
            consentAt: { type: Date },
            consentVersion: { type: String },
            consentIP: { type: String },
            consentConfirmations: [{ type: String }],
            verifiedVia: { type: String },
            // Teen registration v2 (21 Nov 2026): the guardian's YES/NO, the onboarding form and the
            // full consent record. All optional, so older records keep working.
            decision: { type: String, enum: ["yes", "no"] },
            decisionAt: { type: Date },
            declineReasons: [{ type: String }],
            declineNote: { type: String, maxlength: 1000 },
            onboarding: { type: mongoose.Schema.Types.Mixed },
            onboardingAt: { type: Date },
            consentRecord: { type: mongoose.Schema.Types.Mixed },
            // the parent's own answer about surveys for themselves (utils/parentSurveys.js); empty when left open
            surveys: { answer: { type: String, enum: ["yes", "no"] }, at: { type: Date }, version: { type: String } },
            linkRenewedAt: { type: Date },
            remindersSent: { type: Number, default: 0 },
            lastReminderAt: { type: Date }
        },
        // The teen's own confirmations on step 3 of the Teen sign-up (not the guardian's consent).
        teenConsent: {
            version: { type: String },
            statements: [{ type: String }],
            acceptedAt: { type: Date },
            ip: { type: String }
        },
        registrationClosedAt: { type: Date },
        // Delete from MADP (Panel API Contract 1.3.0, admin.members.delete). A delete is soft: memberStatus "deleted"
        // hides the member from MADP's lists, audiences and mailings and blocks sign-in (controller/User.js login,
        // utils/isAuthenticated.js). Nothing is erased: deletedFrom keeps the status to go back to, and MADP can
        // restore the member within 30 days (admin/members.js remove/undelete/purge). Unset means active.
        memberStatus: { type: String, enum: ["active", "suspended", "banned", "archived", "closed", "deleted"] },
        deletedAt: { type: Date },
        deletedFrom: { type: String, trim: true },
        deletedBy: { type: String, trim: true },
        statusReason: { type: String, trim: true },
        statusChangedAt: { type: Date },
        // Set when MADP merges this account into another (admin/merge.js); the account is then closed. Undo unsets it.
        mergedInto: { type: mongoose.Schema.Types.ObjectId },
        mergedAt: { type: Date },
        registrationClosedReason: { type: String },
        // Marketing e-mail consent ("News and offers"). Unset means never asked: treat it as no. Only an explicit
        // tick grants it; nothing opts existing members in. Teens can't opt in. See utils/marketing.js.
        marketingOptIn: {
            granted: { type: Boolean },
            at: { type: Date },
            source: { type: String, enum: ["signup", "profile", "admin"] },
            wording: { type: String, trim: true }
        },
        // Every change to marketingOptIn, newest last (proof of consent). Capped in utils/marketing.js.
        marketingOptInHistory: [{
            _id: false,
            granted: Boolean,
            at: Date,
            source: { type: String, enum: ["signup", "profile", "admin"] },
            wording: String,
            by: String
        }],
        // Moves between Consumer and Professional made from MADP (admin/members.js changeSegment), newest last. Holds the
        // admin's reason, so it is never read with the member's own record.
        segmentChanges: {
            type: [{ _id: false, from: String, to: String, reason: String, actor: String, at: Date }],
            select: false,
            default: undefined
        },
        // One-time edit of name and mobile from My account (member/accountEdits.js). Unset = not used yet. Support
        // can give a member another edit by unsetting identityEditedAt. identityPrevious keeps what it replaced.
        identityEditedAt: { type: Date },
        identityPrevious: {
            first: String,
            middle: String,
            last: String,
            phone: String
        },
        // The e-mail and mobile as one person (utils/signupGuard.js: "+tags" and Gmail dots dropped, phone with its
        // country code and without the trunk 0). Kept up to date on every save; used only to refuse a second account.
        mailKey: { type: String, select: false },
        phoneKey: { type: String, select: false }
    },
    [
        [
            {
                mail: 1,
                origin: 1
            },
            {
                unique: true
            }
        ],
        // changed-since feed (routes/api/Changes.js)
        [{ origin: 1, updatedAt: 1, _id: 1 }],
        // a member's referrals (POST /api/v1/user, Referrals page): read on every dashboard load
        [{ referredBy: 1, origin: 1 }],
        // one person, one account: looked up in every brand at sign-up and on a change of e-mail or mobile
        [{ mailKey: 1 }],
        [{ phoneKey: 1 }]
    ],
    {
        pre: {
            // a new member starts at the brand's starting quality score when MADP set one (utils/qualitySettings.js)
            validate: function () {
                if (this.isNew || this.isModified("mail") || this.mailKey === undefined) this.mailKey = mailKey(this.mail) || undefined;
                if (this.isNew || this.isModified("phone") || this.phoneKey === undefined) this.phoneKey = phoneKey(this.phone) || undefined;
                if (!this.isNew || this.qualityScore !== 100) return;
                const start = startScoreFor(this.origin);
                if (start !== null && start !== 100) this.qualityScore = start;
            }
        },
        virtuals: {
            country: function () {
                let { address } = this;
                if (!address || !Array.isArray(address) || address.length === 0) return "";
                let { country } = address[0];
                if (!country) return "";
                return country.toUpperCase();
            },
            fullName: function () {
                return [this.name.salutation, this.name.first, this.name.middle, this.name.last]
                    .filter(Boolean)
                    .join(" ");
            },
            fullname: function () {
                return [this.name.salutation, this.name.first, this.name.middle, this.name.last]
                    .filter(Boolean)
                    .join(" ");
            },
            // Where a member is in sign-up, from real backend events (see docs in the PR).
            registrationStatus: function () {
                const verified = this.isVerified?.email === "verified";
                const years = ageInYears(this.dob);
                const isTeen = isMinorCategory(this.category) || (years !== null && years < 18);
                if (!isTeen) return verified ? "account-active" : "email-verification-pending";
                const p = this.parent || {};
                if (!p.email) return verified ? "parent-details-needed" : "registration-started";
                if (p.consent === true || p.consentStatus === "approved") return verified ? "account-active" : "account-activation-pending";
                if (p.consentStatus === "withdrawn") return "consent-withdrawn";
                if (p.consentStatus === "declined" || p.decision === "no") return "registration-rejected";
                if (p.consentStatus === "expired") return "registration-expired";
                if (p.consentStatus === "cancelled") return "registration-cancelled";
                // After YES: the onboarding form, then the consent form.
                if (p.decision === "yes") return p.onboardingAt ? "consent-pending" : "onboarding-pending";
                return p.onboardingOpenedAt ? "parent-reviewing" : "parent-verification-pending";
            },
            // Short reference shown to the family and support (never the database id itself).
            registrationRef: function () {
                const id = String(this._id || "");
                return id ? `T2O-TN-${id.slice(-6).toUpperCase()}` : "";
            },
            age: function () {
                if (!this.dob) return null;
                const today = new Date();
                const dob = new Date(this.dob);
                let temp = {
                    years: today.getFullYear() - dob.getFullYear(),
                    month: today.getMonth() - dob.getMonth(),
                    day: today.getMonth() - dob.getMonth()
                }
                if (temp.day < 0) { temp.month = temp.month - 1; temp.day += 30; }
                if (temp.month < 0) { temp.years = temp.years - 1; temp.month += 12; }
                return temp;
            }
        },
        method: {
            verifyPassword: async function (password) {
                const user = await this.constructor.findById(this._id).select("+password");
                if (!user.password) throw new Error("Account is inactive");
                return await bcrypt.compare(password, user.password)
            },
            setPassword: async function (password) {
                this.isVerified.email = "verified";
                this.password = await bcrypt.hash(password, 10);
                await this.save();
                return this;
            },
            resetPassword: async function (admin, password) {
                if (!admin || !admin.category || !["admin", "superadmin", "root"].includes(admin.category)) throw new Error("Permission denined");
                this.isVerified.email = "verified";
                this.password = await bcrypt.hash(password, 10);
                await this.save();
                return this;
            },
            changePassword: async function (currentPassword, newPassword) {
                const user = await this.constructor.findById(this._id).select("+password");
                if (!(await bcrypt.compare(currentPassword, user.password))) throw new Error("Current password invalid. Check your password and try again.");
                if (await isSameAsCurrent(newPassword, user.password)) throw new Error(SAME_PASSWORD_MESSAGE);
                this.isVerified.email = "verified";
                this.password = await bcrypt.hash(newPassword, 10);
                await this.save();
                return this;
            },
            changeRole: async function (newRole = "respondent") {
                this.role = newRole;
                await this.save();
                return this;
            }
        }
    }
)