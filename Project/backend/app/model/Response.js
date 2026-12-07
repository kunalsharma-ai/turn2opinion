import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

export default mongooseModel(
    "Response",
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        survey: {
            name: { type: String },
            slug: { type: String },
        },
        timeline: {
            start: { type: Date },
            end: { type: Date, required: false, default: null },
        },
        telemetry: [
            {
                key: { type: String },
                value: { type: String }
            }
        ],
        status: {
            type: String,
            trim: true,
            lowercase: true,
            default: "invited"
        },
        loi: {
            type: Number,
            default: 0
        },
        source: {
            type: String
        },
        points: {
            type: Number,
            required: true,
            default: 0
        },
        forReview: {
            type: mongoose.Schema.Types.Mixed
        },
        rating: {
            type: Number,
            default: 3
        },
        // this survey's answers ({ questionName: answer }), kept apart from the member's profile answers.
        // Responses completed before this field existed have none (their answers stayed in the Answer collection).
        answers: {
            type: mongoose.Schema.Types.Mixed
        },
        // the brand's per-survey quality points were added for this response (utils/qualitySettings.js); never twice
        qualityCredited: {
            type: Boolean
        }
    },
    [
        [
            {
                "survey.slug": 1,
                user: 1
            },
            {
                unique: 1
            }
        ],
        // changed-since feed (routes/api/Changes.js), same index as the MFR and MHO backends
        [{ origin: 1, updatedAt: 1, _id: 1 }],
        // a member's responses (points, statistics, surveys, activity): the unique index above starts with the slug
        [{ user: 1, origin: 1, status: 1 }]
    ],
    {
        methods: {
            async complete() {
                if (![null, "", "dropout", "invited"].includes(this.status)) throw new Error("Unable to change status of your response");
                this.status = "complete"
                await this.save()
                return this;
            },
            async terminate() {
                if (![null, "", "dropout", "invited"].includes(this.status)) throw new Error("Unable to change status of your response");
                this.status = "terminate"
                await this.save()
                return this;
            },
            async overquota() {
                if (![null, "", "dropout", "invited"].includes(this.status)) throw new Error("Unable to change status of your response");
                this.status = "overquota"
                await this.save()
                return this;
            }
        }
    }
);

