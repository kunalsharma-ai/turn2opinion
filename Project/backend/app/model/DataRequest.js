import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// A member's request to delete their account and data, or to deactivate it for 30/60/90 days, put it on hold, or
// reactivate it (member/accountActions.js, POST /api/v1/auth/delete). Same shape as the MFR backend's DataRequest, so
// MADP's Data requests screen reads all three panels the same way. Nothing is deleted by the code: the team reviews
// each request (legal hold, a Teen's guardian) and carries it out by hand, then marks it done.
export default mongooseModel(
    "DataRequest",
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        kind: { type: String, enum: ["delete", "deactivate", "hold", "reactivate"], default: "delete" },
        days: { type: Number },                                      // deactivate: 30, 60 or 90
        status: { type: String, enum: ["requested", "approved", "rejected", "done", "cancelled"], default: "requested" },
        reason: { type: String, trim: true, maxlength: 500 },
        open: { type: Boolean, default: true },
        note: { type: String, trim: true, maxlength: 300 },           // shown to the member
        adminNote: { type: String, trim: true, maxlength: 1000, select: false },
        history: [{ status: String, at: { type: Date, default: Date.now }, by: String, _id: false }],
    },
    [[{ user: 1, kind: 1, origin: 1 }, { unique: true, partialFilterExpression: { open: true } }], [{ status: 1, createdAt: 1 }]]
);
