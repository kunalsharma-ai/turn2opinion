import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// The student questions as MADP set them (Panel API Contract 1.28.0, admin.students), one document per brand. No document =
// switched off (app/student/service.js).
export default mongooseModel(
    "StudentSetting",
    {
        enabled: { type: Boolean, default: false },
        off: { type: [String], default: undefined }, // question names not asked
        labels: { type: mongoose.Schema.Types.Mixed }, // { question: wording }
        added: { type: [mongoose.Schema.Types.Mixed], default: undefined }, // answers approved from "Other": { question, scope, label, at, by }
        rejected: { type: [mongoose.Schema.Types.Mixed], default: undefined }, // { question, scope, label, at, by }
        updatedBy: { type: String },
        changedAt: { type: Date },
    },
    [[{ origin: 1 }, { unique: true, name: "origin_unique" }]]
);
