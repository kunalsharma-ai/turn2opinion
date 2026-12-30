// What the "please finish your profile" pop-up (profilePrompt.js) needs from this panel: how many required questions the
// member still has to answer in the profiles that are open to them, and the first of those profiles.
// Same rules as the member area (frontend-1 member/data/MemberData.jsx aboutYou): the primary profiles come first, the
// others open together once every primary one is complete.
import { Profile, Question, Rewards } from "../model/index.js";
import profileController, { askableQuestions } from "../controller/Profile.js";
import { PROFILE_REWARD, isPrimaryProfile, keepCredited } from "../utils/profileRewards.js";

export const DEFAULT_TEXT = {
    title: "Hi {name}, please complete your profile",
    message: "A few of your profile questions are still waiting for an answer. Please complete them so we can send you surveys that suit you.",
    button: "Complete now",
};
export const EXTRA_CATEGORIES = [];

const isTeen = (u) => String(u?.category || "").toLowerCase().includes("minor");
const consented = (u) => (u?.parent?.consent === true || u?.parent?.consentStatus === "approved") && u?.parent?.consentStatus !== "withdrawn";

/** { left, slug, open: the slugs that can be done now } for this member, or null when they must not be asked (a teen without the guardian's consent). */
export async function pendingFor(req) {
    const { user, origin } = req;
    if (isTeen(user) && !consented(user)) return null;
    // status() first: it reads the controller's current request, which a later await could hand to another request
    profileController.request = req;
    const counted = await profileController.status(true);
    const [credited, profiles, optional] = await Promise.all([
        Rewards.find({ user: user._id, origin, category: PROFILE_REWARD }, { remarks: 1 }).lean(),
        Profile.find({ origin, category: user.category, isActive: true, isDeleted: false }).select("slug primary +sortOrder").sort({ sortOrder: 1, _id: 1 }).lean(),
        Question.find({ ...askableQuestions(user.category, origin), isRequired: false }, { name: 1 }).lean(),
    ]);
    const status = keepCredited(counted, credited.map((r) => r.remarks));
    const skip = new Set(optional.map((q) => q.name));
    const list = profiles.filter((p) => p.slug && status[p.slug]).map((p) => ({
        slug: p.slug,
        primary: isPrimaryProfile(p),
        done: status[p.slug].completion >= 100,
        left: (status[p.slug].pending || []).filter((n) => !skip.has(n)).length,
    }));
    const marked = list.filter((p) => p.primary);
    const first = marked.length ? marked : list.slice(0, 2);
    const open = first.every((p) => p.done) ? list : first;
    const waiting = open.filter((p) => !p.done && p.left > 0);
    if (waiting.length) return { left: waiting.reduce((n, p) => n + p.left, 0), slug: waiting[0].slug, open: waiting.map((p) => p.slug) };
    // A primary profile with only optional questions not looked at yet still keeps the others locked: the way to the
    // required questions behind it goes through that profile (there the member can skip them).
    const behind = list.filter((p) => !p.done && !open.includes(p)).reduce((n, p) => n + p.left, 0);
    return { left: behind, slug: behind ? first.find((p) => !p.done).slug : null };
}
