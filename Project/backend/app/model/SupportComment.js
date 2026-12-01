import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

export default mongooseModel(
    "SupportComment",
    {
        ticketNo: {
            type: String,
            trim: true
        },
        type: {
            type: String,
            trim: true,
            lowercase: true
        },
        message: {
            type: String
        },
        attachments: [{
            type: String
        }],
        // MADP console (issue #134): who wrote it when it came from the console ("agent"); a "note" is internal and
        // never shown to the member
        author: {
            kind: { type: String, enum: ["agent", "member", null], default: null },
            name: { type: String, trim: true },
            actor: { type: String, select: false },
        }
    }
)