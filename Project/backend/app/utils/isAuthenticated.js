import API from "./API.js";
import { verify } from "./token.js";
import {User as userModel, IntegratedApp} from "../model/index.js"
import { versionAccepted } from "./appToken.js";
import { Mutate } from "./index.js";
export default async function isAuthenticated(req, res, next) {
    const authtoken = req.headers.authorization??req.cookies.authorization;
    
    if (!authtoken) {
        return res.status(401).json({
            status: "error",
            message: "Unauthorized [No Token Found]"
        })
    }
    const token = authtoken.split(" ")[1];
    if (!token) {
        return res.status(401).json({
            status: "error",
            message: "Unauthorized- [Invalid Token]"
        })
    }
    try {
        let user = verify(token);
        if (!user || !user._id || !req.origin) {
            return res.status(401).json({
                status: "error",
                message: "Unauthorized--[Token Mismatched]"
            })
        }

        if (user.origin !== req.origin) {
            return res.status(403).json({
                status: "error",
                message: "Forbidden"
            })
        }

        // An integrated application's token (made on /api/v1/user/apps, used by MADP): the app must still be switched
        // on and the token must be its newest one (or the one before it during the grace time after a renew from MADP,
        // utils/appToken.js). It acts as an admin (role root).
        if (user.app) {
            const app = await appFor(user);
            if (!app) return res.status(401).json({ status: "error", code: "app_token_revoked", message: "This app token is no longer valid." });
            req.appClient = app;
            req.tokenClaims = user;
            req.user = { _id: String(app._id), name: { first: app.name, last: "app" }, fullName: `${app.name} app`, role: "root", isApp: true, origin: app.origin };
            return next();
        }
        req.tokenClaims = user;
        req.user = await getUserDetails(user);
        // A member deleted, held or deactivated from MADP (admin/members.js) is signed out at once, whatever token they
        // still hold: 401 makes the member area drop its token (util/api.js). A deleted account answers as not existing.
        if (!req.user || req.user.memberStatus === "deleted") {
            return res.status(401).json({ status: "error", code: "account_deleted", message: "This account does not exist" });
        }
        if (["suspended", "banned", "closed"].includes(req.user.memberStatus)) {
            return res.status(401).json({ status: "error", code: "account_inactive", message: "This account is not active" });
        }
        return next();
    } catch (error) {
        console.log(error);

        return res.status(401).json({
            status: "error",
            message: "token expired"
        })
    }
}

async function getUserDetails(user) {
    let usr=Mutate(await userModel.findById(user._id));
    return usr;
}

// the app named in an app token, when it is switched on and the token is accepted (same as the MFR and MHO backends)
export async function appFor(claims) {
    if (!claims?._id || !claims.app) return null;
    const app = await IntegratedApp.findOne({ _id: claims._id, origin: claims.origin, isDeleted: { $ne: true } }).select("+isActive").lean().catch(() => null);
    if (!app || app.isActive === false || !versionAccepted(app, claims.tv)) return null;
    // remember when it was last used (at most once a minute, never blocks the request)
    if (!app.lastUsedAt || Date.now() - new Date(app.lastUsedAt).getTime() > 60000)
        IntegratedApp.updateOne({ _id: app._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
    return app;
}
