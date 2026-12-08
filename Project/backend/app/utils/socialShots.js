// Where members' "I follow T2O" screenshots are kept (routes/api/FollowSocial.js) and read back for MADP
// (admin/socialfollows.js).
//
// They used to be named after the member's id (guessable, and /src/public is served by express.static, server.js) and
// moved without waiting, so a failed write still saved a "pending" request. Now each gets a random 24-character name
// and the request is saved only once the file is written. The first folder that can be written is used:
// T2O_SOCIAL_SHOTS if set (a folder outside /src/public keeps them private, but the panel's own /admin/socials page
// then can't show them; MADP always can), else /src/public/social/screenshots (where that page looks), else
// uploads/social under the working folder, else the temp folder. Screenshots are read back from any of them.
import fs from "fs";
import os from "os";
import path from "path";

const LEGACY = "/src/public/social/screenshots";
const writeDirs = () => [...new Set([
    process.env.T2O_SOCIAL_SHOTS,
    LEGACY,
    path.join(process.cwd(), "uploads", "social"),
    path.join(os.tmpdir(), "t2o-social-screenshots"),
].filter(Boolean))];

export const SHOT_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const SHOT_MAX = 5 * 1024 * 1024;
const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };

/** Saves an uploaded file (express-fileupload) in the first folder that can be written. Throws when none can. */
export async function storeShot(name, file) {
    let last;
    for (const dir of writeDirs()) {
        try {
            fs.mkdirSync(dir, { recursive: true });
            const to = path.join(dir, name);
            if (typeof file.mv === "function") await file.mv(to);
            else fs.writeFileSync(to, file.data);
            return to;
        } catch (e) {
            last = e;
        }
    }
    throw last || new Error("no folder for screenshots");
}

/** The file of a stored screenshot name ("abc.png" or the old "/<member>-<page>.png"), or "" when it is gone. */
export function findShot(name) {
    const base = path.basename(String(name || ""));
    if (!base) return "";
    return writeDirs().map((d) => path.join(d, base)).find((f) => fs.existsSync(f)) || "";
}

/** {contentType, data (base64)} of a stored screenshot, or null when it is gone or too large. */
export function readShot(name) {
    try {
        const file = findShot(name);
        if (!file || fs.statSync(file).size > SHOT_MAX) return null;
        const ext = path.extname(file).slice(1).toLowerCase();
        return { contentType: MIME[ext] || "application/octet-stream", data: fs.readFileSync(file).toString("base64") };
    } catch {
        return null;
    }
}
