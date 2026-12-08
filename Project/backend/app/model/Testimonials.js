import { MongooseModel } from "express-web-tools";
import mongoose from "mongoose";

const testimonialsSchema = new MongooseModel(
    "Testimonial",
    new mongoose.Schema({
        rate: {
            type: Number,
            min: 1,
            max: 5,
            required: true
        },
        message: {
            type: String,
            required: true
        },
        reviewer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User", // Replace with your registered User model name
            required: true
        },
        // A member's rating waits ("pending") until an admin approves it from MADP (app/admin/ratings.js, contract
        // 1.12.0); only approved ones are in the public list. Rows saved before this have no status: an admin added
        // them and they were already shown, so they count as approved.
        status: { type: String, enum: ["pending", "approved", "rejected"] },
        decidedAt: { type: Date },
        // "madp:<admin>" when decided from MADP
        decidedBy: { type: String, trim: true, maxlength: 120 },
        reason: { type: String, trim: true, maxlength: 500 }
    }),
    [],
    {},
    {
        auditEnforce: true,
        multitenant: true,
        softDelete: false,
        timestamps: true
    }
)
export default testimonialsSchema.model()
