
Date.prototype.isMinor = function (cn = "IN") {
    let today = new Date();
    let age = (today - this) / (365.25 * 24 * 3600 * 1000);
    return age < 18
}
import {HttpError} from "express-web-tools";
import { CrudController, Mutate } from "../utils/index.js";
import {
    User as userModel,
    Invites as invitesModel, Answers,
    Survey as modelSurvey,
    Response as responseModel,
    Alerts as alertModel,
    Category as categoryModel
} from "../model/index.js";
import fs from "fs"
import { joinProblem, identityKeys, cleanPhone } from "../utils/signupGuard.js";
import { isMinorCategory } from "../utils/goLiveSetup.js";
/** Member states that cannot sign in or use the member API (same list as the MFR backend). */
export const BLOCKED_STATUSES = ["suspended", "banned", "closed", "deleted"];
class User extends CrudController {
    fixUserIssue() {
        super.request = {
            ...this.request,
            user: {
                _id: null
            }
        }
    }
    async login({ phone, mail, password }) {
        let user
        if (!phone)
            user = await super.list({ mail });
        if (!mail) {
            user = await super.list({ phone: phone.replace(/\D/g, "") });
            // typed with the trunk 0 (91 07456...): accounts keep the number without it
            if (!user.length) user = await super.list({ phone: cleanPhone(phone) });
        }

        if (user.length !== 1) throw new Error(`${!phone ? "E-Mail id" : "Phone no."} or Password is invalid`)
        let temp = await userModel.findById(user[0]._id).select("+role");
        // deleted from MADP (admin/members.js): no sign-in until an admin restores the account
        // deleted from MADP: the account is gone for the member (9 Dec 2026)
        if (temp?.memberStatus === "deleted") throw new Error("This account does not exist.");
        if (BLOCKED_STATUSES.includes(temp?.memberStatus)) throw new Error("This account is not active. Please contact support.");

        let response = await temp.verifyPassword(password);
        if (response) {
            return temp;
        }
        throw new Error(`${!phone ? "E-Mail id" : "Phone no."} or Password is invalid`)
    }
    async listTeamMembers(query = {}, populateFields = null, sort = {}, project = null){
        return await super.list({ ...query, role: { $in: ["superadmin", "root","admin","agent"] } }, populateFields, sort, project)
    }
    async list(query = {}, populateFields = null, sort = {}, project = null) {
        return await super.list({ ...query, role: { $nin: ["superadmin", "root"] } }, populateFields, sort, project)
    }
    // Segment settings from the MADP console (sign-up open, countries, minimum age; MADP issue #134). A segment with
    // no settings saved keeps today's behaviour.
    async checkSegmentRules(data) {
        const origin = data?.origin || this.request?.origin;
        const cat = String(data?.category || "b2c").toLowerCase();
        const c = await categoryModel.findOne({ origin, name: cat, isDeleted: { $ne: true } }).lean();
        const s = c?.settings;
        if (!s) return;
        if (s.signupOpen === false) throw new Error("Sign-up for this panel is closed at the moment.");
        const country = String(data?.address?.[0]?.country || "").toLowerCase();
        if (Array.isArray(s.countries) && s.countries.length && country && !s.countries.includes(country))
            throw new Error("Sign-up isn't open in your country yet.");
        if (s.minAge && data?.dob) {
            const dob = new Date(data.dob);
            const now = new Date();
            let age = now.getUTCFullYear() - dob.getUTCFullYear();
            if (now.getUTCMonth() < dob.getUTCMonth() || (now.getUTCMonth() === dob.getUTCMonth() && now.getUTCDate() < dob.getUTCDate())) age--;
            if (age < s.minAge) throw new Error(`You need to be at least ${s.minAge} to join this panel.`);
        }
    }
    async create(data) {
        this.fixUserIssue();
        await this.checkSegmentRules(data);
        // One person, one account, in every brand: no second sign-up with the same e-mail (+tags and Gmail dots
        // included) or mobile, and no temporary inbox. A Teen's own phone is optional and often a parent's, so it is
        // not compared; the Teen's e-mail is.
        const teen = isMinorCategory(data?.category);
        const problem = await joinProblem(userModel.collection, { mail: data?.mail, phone: teen ? null : data?.phone });
        if (problem) throw new Error(problem.message);
        await invitesModel.updateMany({
            email: data.mail
        }, {
            $set:{
                isActive: false
            }
        })
        // kept without the trunk 0 (91 07456... -> 917456...), which the Basic profile refuses
        if (data?.phone) data.phone = cleanPhone(data.phone);
        const user = await super.create(data);
        if(user.referredBy){
            let alert =new alertModel({
                ...this.commonFilters,
                user:user.referredBy,
                title:"New Referral Joined",
                subtitle:`${user.mail} has joined`,
                cta:`/member/referrals`,
                ctaType:"link"
            })
            await alert.save();
        }
        // Auto-invite to active surveys with autoInvite enabled
        try {
            const surveys = await modelSurvey.find({
                category: user.category,
                autoInvite: true,
                status: "active",
                ...this.commonFilters
            });

            if (surveys.length > 0) {
                const autoInvites = surveys.map(s => ({
                    user: user._id,
                    survey: {
                        name: s.name,
                        slug: s.slug
                    },
                    status: "invited",
                    source: s.source,
                    points: s.points,
                    ...this.commonFilters
                }));
                await responseModel.insertMany(autoInvites, { ordered: false });
            }
        } catch (e) {
            console.log(e);
            console.log("Auto-invite failed for new user", e.message);
        }

        return user;
    }
    async update(id, data) {
        this.fixUserIssue();
        // keep the one-person keys in step when an update writes the e-mail or phone directly
        if (data && typeof data === "object") {
            const k = identityKeys({ mail: data.mail, phone: data.phone });
            if (typeof data.mail === "string") data = { ...data, mailKey: k.mailKey || undefined };
            if ("phone" in data) data = { ...data, phoneKey: k.phoneKey || undefined };
        }
        return await super.update(id, data);
    }
    async read(id) {
        let user = await userModel.findById(id).select("+role +isActive")
        user.isNew = false;
        await user.save();
        let temp = Mutate(
            user
        )

        let dob = new Date(temp.dob);
        return { ...temp, isMinor: dob.isMinor() };
    }
    async delete(id) {
        this.fixUserIssue();
        return await super.delete(id);
    }
    async setPassword(user, password) {
        let temp = await super.read(user);
        return await temp.setPassword(password);
    }
    async changePassword(currentPassword, newPassword) {
        let user = await super.read(this.request.user._id);
        return await user.changePassword(currentPassword, newPassword)
    }
    async addInvites(emails) {
        for (let index = 0; index < emails.length; index++) {
            const email = emails[index];
            let invite = await invitesModel.create({
                invitedBy: this.request.user._id,
                email,
                isActive: true,
                isDeleted: false,
                origin: this.request.origin
            })
            await invite.save();
        }
        return true;
    }
    async invitedUsers() {
        const temp = await invitesModel.find({
            ...this.commonFilters,
            invitedBy: this.request.user._id,
            isActive: {
                $in: [true, false]
            }
        }, {
            createdAt: -1,
            email: 1,
            isActive: 1,

        })
        return temp;
    }
    async summary() {
        let summary = Mutate(await userModel.aggregate([
            {
                $match: {
                    ...this.commonFilters
                }
            },
            {
                $group: {
                    _id: "$category",
                    value: {
                        $sum: 1
                    }
                }
            },
            {
                $project: {
                    label: "$_id",
                    value: 1,
                    _id: 0
                }
            }
        ]))
        summary.unshift({
            label: "Total Panelists",
            value: summary.reduce((a, c) => {
                a += Number(c.value);
                return a;
            }, 0)
        })
        return summary;
    }
    async changeCategory(newCategory) {
        let user = await super.read(this.request.user._id);
        user.category = newCategory;
        return await user.save();
    }
    async changePaymentMethod(paymentMethod) {
        return await super.update(this.request.user._id, { paymentMethod });
    }
    async refreshUser(data) {
        await Answers.deleteMany({
            user: data.user
        })
        let user = await userModel.findById(data.user);
        await responseModel.deleteMany({
            "survey.slug": "welcome",
            user: user._id
        })
        user.terms = [];
        await user.save();
        return true;
    }
    async appsList(query = {}, populateFields = null, sort = {}, project = null) {
        return await super.list({ ...query, role: { $in: ["root"] } }, populateFields, sort, project)
    }
    async appCreateUser(userInfo) {
        return super.create(userInfo);
    }
    async appLoginUser(query) {
        return await super.findOne({ ...query, ...this.commonFilters, role: "root" })
    }
    async birthday() {
        return await this.model.aggregate([
            {
                $project: {
                    birthday: {
                        $dateToString: {
                            format: "%m-%d",
                            date: "$dob",
                            timezone: "Asia/Kolkata"
                        }
                    },
                    today: {
                        $dateToString: {
                            format: "%m-%d",
                            date: "$$NOW",
                            timezone: "Asia/Kolkata"
                        }
                    },
                    hrs: {
                        $hour: {
                            date: "$$NOW",
                            timezone: "$timezone"
                        }
                    },
                    name: 1,
                    mail: 1,
                    gender: 1,
                    ethnicity: 1
                }
            },
            {
                $match: {
                    hrs: {
                        $gte: 18,
                        $lt: 23
                    },
                    // $expr: {
                    //     $eq: ["$today", "$birthday"]
                    // }
                }
            }
        ]);
    }
    async filterUsers(filters) {
        const validFilters = filters.filter(
            ({ question, answer }) => question && ![null,"",[]].includes(answer)
        );
        let userIds=null;
        for (const [index, filter] of validFilters.entries()) {
            const {question,answer}=filter;
            const temp = await Answers.distinct("user", {
                question: question,
                answer: { $in: answer },
            });
            if(index === 0){
                userIds=temp
                continue;
            }
            switch (filter.operator) {
                case "AND":
                    userIds=userIds.filter(u=>temp.includes(u));
                    break;
                case "OR":
                    userIds = new Set([...userIds, ...temp])
                    break;
                default:
                    break;
            }
        }
        return await this.list({
            _id: { $in: [...userIds] },
        })
    }
}

export default new User(userModel)
