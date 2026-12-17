import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import fileUpload from "express-fileupload";
import pureIP from "express-pureip";
import mongoose from "mongoose";
import appRoute from "./routes/index.js";
import compression from "compression";
import { setOrigin, expressRoute, fsLogger,loadModule } from "./utils/index.js";
import { warmQualitySettings } from "./utils/qualitySettings.js";
import { fillIdentityKeys } from "./utils/signupGuard.js";
const jsonBody = express.json();
(async () => {
    const env = {
        port: process.env.port ?? 3000,
        db: process.env.mongodb ?? "mongodb://db/mfr"
    }
    await mongoose.connect(env.db);
    // starting quality score of every brand that MADP set, so new members start there (utils/qualitySettings.js)
    await warmQualitySettings().catch((e) => console.error("quality settings not loaded", e));
    // one person, one account: give older accounts their e-mail and mobile keys in the background (writes only those
    // two fields; SIGNUP_KEYS_BACKFILL=off skips it). Sign-ups work meanwhile, matching older accounts as typed.
    if (process.env.SIGNUP_KEYS_BACKFILL !== "off")
        fillIdentityKeys(mongoose.model("User").collection).catch((e) => console.error("one-account keys not filled", e?.message));
    const app = express();
    app
        .disable("x-powered-by")
        .set("view-engine", "twig")
        .set('views', "views")
        .use([
            // (req, res, next) => {
            //     console.log("Request received at", req.path);
            //     next()
            // },
            compression(),
            express.static("/src/public"),
            cors({
                origin: function (origin, callback) {
                    const allowedOrigins = [
                        "https://www.myhealthopinions.com",
                        "https://www.turn2opinion.com",
                        "https://www.myfrequentrewards.com",
                        "https://admin.sampledge.duckdns.org",
                        "https://survey.sampledge.com",
                        "https://survey.sampledge.duckdns.org",
                        "https://turn2opinion.com",
                        "https://myfrequentrewards.com",
                        "https://t2o.sampledge.duckdns.org",
                        "https://mfr.sampledge.duckdns.org",
                        "https://mho.sampledge.duckdns.org",
                        "http://t2o.localhost",
                        "http://mfr.localhost",
                        "http://mho.localhost",
                        
                    ];
                    if (!origin) return callback(null, true);

                    if (allowedOrigins.includes(origin)) {
                        callback(null, true);
                    } else {
                        callback(new Error("Not allowed by CORS"));
                    }
                },
                credentials: true,
                methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
                allowedHeaders: [
                    "Content-Type",
                    "Authorization"
                ],
                // the row count of a paged list (?limit=, utils/paginate.js)
                exposedHeaders: ["X-Total-Count"]
            }),
            // The MADP admin API (/api/v1/admin) reads its own JSON with a larger limit: question bank files are several MB.
            // The member help desk (/api/v1/helpdesk) also reads its own JSON: a ticket may carry a 2 MB screenshot.
            (req, res, next) => (req.path.startsWith("/api/v1/admin/") || req.path.startsWith("/api/v1/helpdesk/") ? next() : jsonBody(req, res, next)),
            express.urlencoded({
                extended: true
            }),
            cookieParser(),
            pureIP,
            fileUpload({
                limits: { fileSize: 50 * 1024 * 1024 },
                abortOnLimit: true,
                uploadTimeout: 30000
            }),
            setOrigin,
            (r,s,n)=>{
                console.log(`[${(new Date()).toISOString()}]${r.method}:${r.path}`)
                n();
            },
            appRoute,
            errorRoute,
        ])
        .use(expressRoute(
            async (req) => {
                fsLogger.Log("Fallback route", {
                    ...req.headers,
                    endpoint: req.path,
                    method:req.method,
                    origin: req.origin,
                    method: req.method
                })
                return { message: `Fallback route: ${req.path} is not available`, status: "error" }
            },
            {}
        ))
        .listen(env.port, () => {
            fsLogger.Log(`Server started at port ${env.port}`)
        })
})();

async function errorRoute(error, req, res, next) {
    console.log({error})
    let { status, message } = error;
    if (isNaN(status)) status = 500;
    fsLogger.Log(`Error: ${error.message}`, {
        ...req.headers,
        origin: req.origin
    })
    return res.status(status).json({
        status: "error",
        message
    })
}