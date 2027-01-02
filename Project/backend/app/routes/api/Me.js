import express from "express";
import * as partnerSurveys from "../../admin/partnerSurveys.js";
import { promptFor, record as recordPrompt } from "../../member/profilePrompt.js";
import { saveDevice } from "../../member/device.js";
import * as socialRewards from "../../member/socialRewards.js";
import { beforeSave } from "../../student/service.js";
import { forMember as eventThemesFor, saveChoice as saveEventThemes } from "../../member/eventThemes.js";
import * as connect from "../../member/connect.js";
import { panelNewsFor } from "../../member/panelNews.js";
import { requireAdmin } from "../../utils/access.js";
import { surveyAnswers } from "../../utils/surveyAnswers.js";
import { teenCategory } from "../../utils/goLiveSetup.js";
import {
    Survey as surveyController,
    User as userController,
    OTP as otpController,
    Answer as answerController,
    Response as responseController,
    Profile as profileController
} from "../../controller/index.js";
import Category from "../../model/Category.js";
import UserModel from "../../model/User.js";
import * as Marketing from "../../utils/marketing.js";
import { Profile as profileModel, Rewards as rewardsModel } from "../../model/index.js";
import { PROFILE_REWARD, creditCompletedProfiles, sumCredited } from "../../utils/profileRewards.js";
import { memberHolds } from "../../utils/pointsHolds.js";
import { getSettings as qualitySettings, scoreUpdates, creditSurveyQuality } from "../../utils/qualitySettings.js";
import { Response as ResponseModel } from "../../model/index.js";
import { editIdentity, editLocation, setAddress, addressFromAnswers, stripIdentity, withAccountPhone, AccountEditError } from "../../member/accountEdits.js";
import { linkFor, teenMail, teenMailData, guardianLinks, brand } from "../../utils/teen.js";

const TEEN_LINK_MS = 7 * 24 * 60 * 60 * 1000; // guardian links last 7 days, as the email says
import {
    Mutate,
    expressRoute,
    expressView,
    isAuthenticated,
    fsLogger,
    getMailer,
    sendMail,
    Token
} from "../../utils/index.js"
import { joinProblem } from "../../utils/signupGuard.js";
/** Credited Rewards rows for the signed-in member (profile completion credits and any others). */
async function myRewards(req) {
    return Mutate(await rewardsModel.find({ user: req.user._id, origin: req.origin }).sort({ createdAt: -1 }).lean());
}
/** Credit profiles this member has just finished (once each, see utils/profileRewards.js). */
async function creditProfiles(req) {
    const category = req.user.category || "b2c";
    profileController.request = req;
    // the brand's quality settings from MADP (utils/qualitySettings.js); without them +1 per profile, as before
    const qs = await qualitySettings(req.origin);
    return creditCompletedProfiles({ user: req.user._id, origin: req.origin }, {
        profiles: async () => Mutate(await profileModel.find({ category, origin: req.origin, isActive: true, isDeleted: false }, { slug: 1, name: 1, points: 1, primary: 1, pages: 1 }).lean()),
        status: async () => (await profileController.status()) || {},
        credited: async () => (await rewardsModel.find({ user: req.user._id, origin: req.origin, category: PROFILE_REWARD }, { remarks: 1 }).lean()).map((r) => r.remarks),
        upsert: (filter, update, options) => rewardsModel.updateOne(filter, update, options),
        perProfile: qs.perProfile,
        // quality score per newly finished profile (issue #40), capped at the scale: MADP's when set, else the segment's
        addQuality: async (n) => {
            let scale = qs.scale;
            if (!qs.stored) {
                const cat = await Category.findOne({ name: category }).select("qualityScoreScale").lean();
                scale = cat?.qualityScoreScale ?? Category.schema.path("qualityScoreScale").defaultValue;
            }
            for (const op of scoreUpdates({ _id: req.user._id, origin: req.origin }, n, { scale, startScore: qs.startScore })) await UserModel.updateOne(op.filter, op.update);
        }
    });
}
Date.prototype.resetTime = function (type = "start") {
    if (type === "end") {
        this.setHours(23);
        this.setMinutes(59);
        this.setSeconds(59);
    } else {
        this.setHours(0);
        this.setMinutes(0);
        this.setSeconds(0);
    }
}
const router = express.Router();
router
    .route('/')
    .get(expressRoute(
        async req => {
            if (!req.user || !req.user._id) throw new Error("Invalid request");
            answerController.request = req;
            let message = "";
            let data = Mutate(await userController.read(req.user._id))
            let navbar = [
                {
                    link: "/admin/dashboard",
                    text: "Admin Zone",
                    icon: "fa-solid fa-gear",
                    roles: ["admin", "superadmin", "root"]
                },
                {
                    link: "/member/dashboard",
                    text: "Dashboard",
                    icon: "icon-drawer",
                    roles: ["admin", "superadmin", "root", "respondent"]
                },
                {
                    link: "/member/myaccount",
                    text: "My Account",
                    icon: "icon-user",
                    roles: ["admin", "superadmin", "root", "respondent"]
                },
                {
                    link: "/member/settings",
                    text: "Settings",
                    icon: "icon-settings",
                    roles: ["admin", "superadmin", "root", "respondent"]
                }
            ]
                .map(link => link.roles.includes(data.role) ? ({
                    link: link.link,
                    text: link.text,
                    icon: link.icon
                }) : null)
                .filter(link => Boolean(link));
            data = { ...Mutate(data), ...req.user, navbar }
            data.firstname = data.name.first;
            data.lastname = data.name.last;

            return { message, data };
        },
        userController
    ))
    .post(expressRoute(
        async req => {
            if (!req.user || !req.user._id) throw new Error("Invalid request");
            answerController.request = req;
            let message = "";
            let data = Mutate(await userController.read(req.user._id))
            data.whatsapp = data.phone;
            let temp = Mutate(await answerController.getAnswers({ user: req.user._id, question: { $in: [...req.body.questions] } }))
            temp.firstname = data.name.first;
            temp.lastname = data.name.last;
            return { message, data: { ...data, ...withAccountPhone(temp, data) } };
        },
        userController
    ))
    .patch(expressRoute(
        async req => {
            const [message, data] = ["Password Change Successfully", []];
            const { oldPassword, newPassword, cnfPassword } = req.body;
            if (newPassword !== cnfPassword) throw new Error("Invalid request")
            await userController.changePassword(oldPassword, newPassword);
            return { message, data }
        },
        userController
    ))
    .put(expressRoute(
        async req => {
            const [message, data] = ["Updated successfully", []];
            // name and phone change only through PUT /me/identity (once); other fields as before
            const body = stripIdentity(req.body);
            for (const k of Marketing.PROTECTED) delete body[k]; // only through PUT /me/marketing or the terms below
            // the consent kit's "marketing" id is the marketing e-mail opt-in: keep User.marketingOptIn in step
            let termsBefore = null;
            if (Array.isArray(body.terms)) {
                const cur = await UserModel.findOne({ _id: req.user._id, origin: req.origin }).select("terms category").lean();
                termsBefore = cur?.terms || [];
                body.terms = Marketing.stripForTeen(cur, body.terms);
            }
            await userController.update(req.user._id, body);
            if (termsBefore) await Marketing.syncFromTerms(req.user._id, req.origin, termsBefore, body.terms);
            return { message, data };
        },
        userController
    ))
    .delete(async (req, res) => {
        res.cookie("authorization", null, {
            maxAge: -1
        })
        return res.json({})
    })
// My account: one-time name + mobile edit, and the home location (member/accountEdits.js)
const editRoute = (fn, message) => async (req, res) => {
    try {
        if (!req.user?._id) throw new AccountEditError("Invalid request", 401, "unauthorized");
        const data = await fn(req.user._id, req.origin, req.body || {});
        res.json({ status: "success", message, data });
    } catch (e) {
        if (e instanceof AccountEditError) return res.status(e.status).json({ status: "error", error: e.code, field: e.field, message: e.message });
        fsLogger.Log(`me edit failed: ${e?.message}`);
        res.status(500).json({ status: "error", error: "server_error", message: "Something went wrong. Please try again." });
    }
};
router.put("/identity", editRoute(editIdentity, "Your name and mobile number are updated."));
router.put("/location", editRoute(editLocation, "Your location is updated."));
// "News and offers": the member's marketing e-mail consent (utils/marketing.js)
router
    .route("/marketing")
    .get(expressRoute(
        async req => {
            const u = await UserModel.findOne({ _id: req.user._id, origin: req.origin }).select("marketingOptIn category").lean();
            return { message: "", data: { ...Marketing.view(u), teen: Marketing.isTeen(u) } };
        },
        userController
    ))
    .put(expressRoute(
        async req => {
            const data = await Marketing.setOptIn(req.user._id, req.origin, req.body?.optIn, "profile", "member");
            // keep the consent kit's "marketing" id in step, so Settings shows the same choice
            const cur = await UserModel.findOne({ _id: req.user._id, origin: req.origin }).select("terms").lean();
            const terms = (cur?.terms || []).filter((t) => t !== "marketing");
            if (data.granted) terms.push("marketing");
            await UserModel.updateOne({ _id: req.user._id, origin: req.origin }, { $set: { terms } });
            return { message: "Saved", data };
        },
        userController
    ));
router
    .get("/points",
        expressRoute(
            async req => {
                let message = "";
                let data = []
                responseController.request = req;
                let category = await Category.findOne({ name: req.user.category })
                // a member with no completed survey yet has 0 survey points (getPoints throws then)
                let respPoints = await responseController.getPoints().catch(() => 0);
                // profile completion credits (Round 23); older members are credited on their next profile save
                let rewardPoints = sumCredited(await myRewards(req).catch(() => []));
                // points an admin holds while they are checked (utils/pointsHolds.js): not in the total until released;
                // the member sees each hold's points and note, never the internal reason
                const held = await memberHolds(req.user._id, req.origin).catch(() => ({ heldPoints: 0, holds: [] }));
                data = {
                    respPoints,
                    rewardPoints,
                    redeemPoints: 0,
                    heldPoints: held.heldPoints,
                    holds: held.holds.map(({ points, note, expectedBy, since }) => ({ points, note, expectedBy, since })),
                    totalPoints: Math.max(0, respPoints + rewardPoints - 0 - held.heldPoints),
                    // a panel without a Category record yet (a fresh database) uses the model's default threshold
                    threshold: category?.thresholdPoints ?? Category.schema.path("thresholdPoints").defaultValue,
                    conversionRate: 0.001
                }
                return { message, data }
            },
            userController
        )
    )
    .get(`/statistics`,
        expressRoute(
            async req => {
                let data = [];
                let message = "";

                responseController.request = req;
                data = Mutate(await responseController.surveySummary());
                if (data.length === 1) data = data[0]
                return { message, data }
            },
            responseController
        )
    )
    .get(`/rewards`,
        expressRoute(
            async req => {
                let message = "";
                // credited rewards (profile completion and others), newest first
                const [rows, held] = await Promise.all([
                    myRewards(req).catch(() => []),
                    memberHolds(req.user._id, req.origin).catch(() => ({ heldRewardPoints: 0, holds: [] })),
                ]);
                const earned = sumCredited(rows);
                // a reward on hold stays in the history, marked with the member note, and is not in the total
                const onHold = new Map(held.holds.filter((h) => h.source === "reward").map((h) => [h.entry, h]));
                const data = {
                    total: Math.max(0, earned - held.heldRewardPoints),
                    claimed: 0,
                    earned,
                    held: held.heldRewardPoints,
                    history: rows.map((r) => {
                        const h = onHold.get(String(r._id));
                        return { id: r._id, category: r.category, slug: r.remarks, title: r.title || r.remarks, points: r.points, status: r.status, at: r.createdAt, ...(h ? { onHold: true, note: h.note, expectedBy: h.expectedBy } : {}) };
                    })
                }
                return { message, data }
            },
            responseController
        )
    )
    .patch(`/answer`,
        expressRoute(
            async req => {
                let [message, data] = ["Updated successfully", []]
                req.body = await beforeSave(req, req.body);
                const questions = Object.keys(req.body);
                const answers = questions.map(fld => {
                    return {
                        user: req.user._id,
                        question: fld,
                        answer: req.body[fld]
                    }
                })
                await answerController.save(answers)
                return { message, data }
            },
            answerController
        )
    )
    // members can't change their own segment (Consumer, Professional, Teen): admins only
    .patch("/change-category", requireAdmin,
        expressRoute(
            async req => {
                const [message, data] = [
                    "Category Updated",
                    await userController.changeCategory(req.body.category)
                ];
                return { message, data };
            },
            userController
        )
    )
    .patch("/payment-method",
        expressRoute(
            async req => {
                const [message, data] = [
                    "Payment Method Updated",
                    await userController.changePaymentMethod(req.body)
                ];
                return { message, data };
            },
            userController
        )
    )
    .patch("/parent-details",
        expressRoute(
            async req => {
                const current = await userController.read(req.user._id);
                const body = { ...req.body, category: teenCategory(current?.category) };
                if (body.parent && typeof body.parent === "object")
                    body.parent = { ...body.parent, consent: null, consentStatus: "pending", submittedAt: new Date() };
                await userController.update(req.user._id, body);
                let user = Mutate(await userController.read(req.user._id))
                // The guardian's YES / NO email with the current signed /parent-consent/ links (issue #36). Before,
                // this sent the "minor" template with only the code, so its buttons had no working link.
                const otp = await otpController.generate(user._id, "parent-consent", user.origin || req.origin, TEEN_LINK_MS);
                const link = linkFor(user._id, "parent-consent", otp);
                await teenMail(req, user?.parent?.email, "minor",
                    `${user?.name?.first || "Your teen"} would like to join the ${brand()} Teen panel: your decision`,
                    teenMailData(req, user, { otp: link, links: guardianLinks(req, user, link) }));
                return {
                    status: "success",
                    message: "",
                    data: user
                }
            },
            userController
        )
    )

router
    .route("/change-email")
    .patch(expressRoute(
        async req => {
            let [message, data] = ["", await userController.read(req.user._id)];
            // say straight away when the new address can't be used (taken in any brand, or a temporary inbox)
            const problem = await joinProblem(UserModel.collection, { mail: req.body?.email, exceptId: String(req.user._id) });
            if (problem) throw new Error(problem.code === "email_in_use" ? "This e-mail address is already used by another account." : problem.message);
            let otp = await otpController.generate(
                data._id,
                "email",
                req.origin,
                1 * 24 * 60 * 60 * 1000
            );
            let token = Token.generate({
                user: data._id,
                otp: otp.code,
                email: req.body.email
            }, "24h")
            let mailer = await getMailer(
                "register",
                "change-email",
                {
                    user: data,
                    token,
                    email: req.body.email
                }
            )

            await sendMail(
                { origin: req.origin, "content-type": "application/json" },
                data.mail,
                `${process.env.PROJECT_NAME}: Update E-Mail Address`,
                mailer.data
            )
            message = `Please check your inbox and spam folders of email (${data.mail}) to proceed further in the process.`
            return { message, data };
        },
        userController
    ))
router
    .route("/invite")
    .post(expressRoute(
        async req => {
            const me = await userController.read(req?.user?._id);
            let mails = req.body.emails ?? [];
            let users = Mutate(await userController.list({
                mail: { $in: mails }
            })).map(u => u.mail)
            console.log({ users });
            const emails = mails.filter(e => !users.includes(e));
            // /*
            let mailer = await getMailer(
                "register",
                "invite",
                {
                    user: me,
                    ref: {
                        link: `https://${req.origin}/?ref=${me._id}&signup`
                    }
                }
            )

            for (let index = 0; index < emails.length; index++) {
                const email = emails[index];
                await sendMail(
                    {
                        origin: req.origin,
                        "content-type": "application/json"
                    },
                    email,
                    `Invitation from ${me.fullName} to join ${process.env.PROJECT_NAME}, A survey portal for Business 2 Business Industry`,
                    mailer.data
                )
            }
            await userController.addInvites(emails);
            return {
                message: "E-Mail Sent Successfully", data: {
                    invited: emails,
                    alreadyRegistered: users
                }
            }
        },
        userController
    ))
    .get(expressRoute(
        async req => {
            return {
                message: "",
                data: await userController.invitedUsers()
            }
        },
        userController
    ))
router
    .route("/profile")
    .get(expressRoute(
        async req => {
            if (!req.user || !req.user._id) throw new Error("Invalid request");
            answerController.request = req;
            let message = "";
            let data = Mutate(await userController.read(req.user._id))
            let navbar = [
                {
                    link: "/admin/dashboard",
                    text: "Admin Zone",
                    icon: "fa-solid fa-gear",
                    roles: ["admin", "superadmin", "root", "administrator"]
                },
                {
                    link: "/member/dashboard",
                    text: "Dashboard",
                    icon: "icon-drawer",
                    roles: ["admin", "superadmin", "root", "respondent", "administrator"]
                },
                {
                    link: "/member/myaccount",
                    text: "My Account",
                    icon: "icon-user",
                    roles: ["admin", "superadmin", "root", "respondent", "administrator"]
                },
                {
                    link: "/member/settings",
                    text: "Settings",
                    icon: "icon-settings",
                    roles: ["admin", "superadmin", "root", "respondent", "administrator"]
                }
            ]
                .map(link => link.roles.includes(data.role) ? ({
                    link: link.link,
                    text: link.text,
                    icon: link.icon
                }) : null)
                .filter(link => Boolean(link));
            let profileData = Mutate(await answerController.getAnswers({ user: req.user._id }))
            data = { ...profileData, ...Mutate(data), ...req.user, navbar }
            data.firstname = data.name.first;
            data.lastname = data.name.last;

            return { message, data };
        },
        userController
    ))
    .patch(expressRoute(
        async req => {
            const user = req.user;
            // const { questions, answers } = req.body;
            // a student's study answers are checked against their lists (app/student); every other save is left as it is
            const answers = user ? await beforeSave(req, req.body) : req.body;
            const questions = Object.keys(answers);
            if (!user || !questions || !(questions instanceof Array) || questions.length < 1) throw new Error("Invalid request");
            const updatedAnswers = questions.map(fld => {
                if (!(fld in answers)) return false;
                return {
                    user: user._id,
                    question: fld,
                    answer: answers[fld]
                }
            }).filter(q => Boolean(q))
            await answerController.save(updatedAnswers)
            // a Basic profile location answer moves the home address with it (My account shows the address)
            const addr = addressFromAnswers(answers);
            if (addr) await setAddress(user._id, req.origin, addr).catch((e) => console.error("address sync failed", e?.message));
            // profiles this save completed earn their points once; data lists them ([] when none)
            let credited = [];
            try {
                credited = await creditProfiles(req);
            } catch (e) {
                console.error("profile reward credit failed", e);
            }
            return { message: "Profile updated successfully", data: credited }
        },
        answerController
    ))
router
    .route("/survey")
    .get(expressRoute(
        async req => {
            let message = "";
            let data = await partnerSurveys.addCounts(req.origin, req.user._id, await responseController.mySurveyCounts(), { rewards: 500, loi: 5 });
            return { message, data }
        },
        responseController
    ))
    .post(expressRoute(
        async req => {
            let message = "";
            const { dateRange, source, status, slug } = req.body;

            let filters = {}
            if (dateRange && (dateRange instanceof Array) && dateRange.length === 2) {
                const start = new Date(dateRange[0]);
                const end = new Date(dateRange[1]);
                start.resetTime("start");
                end.resetTime("end");
                filters = {
                    ...filters,
                    createdAt: {
                        $gte: start,
                        $lte: end
                    }
                }
            }
            if (source) {
                filters = {
                    ...filters,
                    source
                }
            }
            if (status) {
                filters = {
                    ...filters,
                    status
                }
            }
            if (slug) {
                filters = {
                    ...filters,
                    slug
                }
            }

            // read first: mySurveys() takes the status out of the filters
            const partner = await partnerSurveys.surveyRows(req.origin, req.user._id, { status, source, slug });
            let data = [...partner, ...(await responseController.mySurveys(filters))];
            // throw new Error("Under development")
            return { message, data }
        },
        responseController
    ))
    .put(expressRoute(
        async req => {
            let message = "";
            // a partner survey sent by MADP (its own personal link per member, no Survey record)
            if (partnerSurveys.isPartnerSlug(req.body?.slug))
                return { message, data: { ...(await partnerSurveys.start(req.origin, req.user._id, req.body.slug)), userInfo: req.user } };
            surveyController.request = req;
            let data = await surveyController.openBySlug(req.body.slug)
            if (!data) throw new Error("Invalid Request");
            let resp = Mutate(await responseController.createOrUpdate({
                user: req.user._id,
                survey: {
                    name: data.name,
                    slug: data.slug
                },
                timeline: {
                    start: new Date(),
                },
                telemetry: [
                    {
                        key: "UserAgent",
                        value: req.headers["user-agent"]
                    },
                    {
                        key: "Languages",
                        value: req.headers["accept-language"]
                    },
                    {
                        key: "IP Address",
                        value: req.clientIP
                    }
                ],
                status: "dropout",
                source: data.source,
                points: data.points
            }))

            return { message, data: { ...data, respID: resp._id, userInfo: req.user } }
        },
        responseController
    ))
    .patch(expressRoute(
        async req => {
            surveyController.request = req;
            answerController.request = req;
            let message = "";
            let data = []
            let response = await responseController.read(req.body.respID);
            // a member can only complete their own response (points follow the response)
            if (!response || String(response.user?._id ?? response.user) !== String(req.user._id)) throw new Error("Invalid request");

            // if (response.status !== "dropout") throw new Error("Invalid request");

            let questions = await surveyController.getQuestions(response.survey.slug);

            // Survey answers are kept on this survey's own response (Response.answers), apart from profile answers:
            // a survey question with the same name as a profile question no longer replaces the member's profile
            // answer, and the member's account details (address...) are never changed by a survey.
            // Responses completed before this change keep their answers in the Answer collection, as they were.
            response.answers = surveyAnswers(questions, req.body);
            response.markModified("answers");
            response.status = "complete";
            response.timeline.end = new Date();
            await response.save()
            // the brand's per-survey quality points (0 unless MADP set them), once per response
            await creditSurveyQuality({ _id: response._id, user: req.user._id, origin: req.origin }, { Response: ResponseModel, User: UserModel }).catch((e) => console.error("survey quality credit failed", e));
            return { message, data }
        },
        responseController
    ))

// Phone, tablet or computer, and its system (member/device.js)
router.put("/device", expressRoute(async (req) => ({ message: "", data: await saveDevice(req) }), userController));

// The "please finish your profile" pop-up (member/profilePrompt.js): what to show now, and what the member did with it
router
    .route("/profile-prompt")
    .get(expressRoute(async (req) => ({ message: "", data: await promptFor(req) }), userController))
    .post(expressRoute(async (req) => ({ message: "", data: await recordPrompt(req, String(req.body?.event || "")) }), userController));

// Social Media Rewards (member/socialRewards.js): the section, a submission (multipart when it has a screenshot), and
// the launch pop-up
router
    .route("/social-rewards")
    .get(socialRewards.memberRoute((req) => socialRewards.sectionFor(req)))
    .post(socialRewards.memberRoute((req) => socialRewards.submit(req)));
router
    .route("/social-rewards/popup")
    .get(socialRewards.memberRoute((req) => socialRewards.popupFor(req)))
    .post(socialRewards.memberRoute((req) => socialRewards.record(req, String(req.body?.event || ""))));
// Special-event themes (member/eventThemes.js): the coming days for this member, and which ones they want to see
router
    .route("/event-themes")
    .get(expressRoute(async (req) => ({ message: "", data: await eventThemesFor(req) }), userController))
    .put(expressRoute(async (req) => ({ message: "", data: await saveEventThemes(req, req.body || {}) }), userController));

// Connect (member/connect.js): whether the menu shows it, the member's answers, and the one-use address to open it
router
    .route("/connect")
    .get(connect.memberRoute((req) => connect.stateFor(req)))
    .post(connect.memberRoute((req) => connect.act(req)));
// and what waits there, for the bell of the dashboard: numbers only
router.route("/connect/news").get(connect.memberRoute((req) => connect.newsFor(req)));
// new surveys and profiles of this panel: how many and since when, never which (member/panelNews.js)
router.route("/connect/panel").get(connect.memberRoute((req) => panelNewsFor(req)));
router.route("/connect/terms").get(connect.memberRoute((req) => connect.termsFor(req)));
router.route("/connect/push").post(connect.memberRoute((req) => connect.pushFor(req)));

export default router;