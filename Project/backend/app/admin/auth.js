// Panel admin API (/api/v1/admin) for the MADP super admin console, with token sign-in (MADP Panel API Contract
// 1.2.0: admin routes take `Authorization: Bearer <token>`). The token is this panel's admin or integrated-app token,
// the same one MADP syncs with. The brand is x-madp-origin (MADP may call this backend on an internal address, so the
// Host is not the brand), else the Host. The token must belong to that brand (isAuthenticated compares the token's
// origin with req.origin), so a token of one brand can't act on another. Optional MADP_ADMIN_API_ORIGINS limits the
// brands this API serves. x-madp-actor (the MADP admin id) is
// only used for this backend's own log; MADP checks the admin's permissions and keeps the audit trail.
import { requireAdmin } from "../utils/access.js";

const list = (v) => String(v || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
export const allowedOrigins = () => list(process.env.MADP_ADMIN_API_ORIGINS);
const deny = (res, status, message) => res.status(status).json({ status: "error", code: "admin_auth", message });

export function requireMadp(req, res, next) {
    if (!/^bearer\s+\S+/i.test(String(req.headers.authorization || ""))) return deny(res, 401, "Send the panel's admin token");
    const tenant = String(req.headers["x-madp-origin"] || req.origin || req.headers.host || "").toLowerCase();
    if (!tenant) return deny(res, 400, "Missing tenant");
    const allowed = allowedOrigins();
    if (allowed.length && !allowed.includes(tenant)) return deny(res, 403, "Unknown brand origin");
    req.origin = tenant;
    return requireAdmin(req, res, () => {
        const actor = String(req.headers["x-madp-actor"] || "");
        req.adminOrigin = tenant;
        req.adminActor = /^[0-9a-f-]{36}$/i.test(actor) ? actor : `token:${req.user?._id}`;
        return next();
    });
}
