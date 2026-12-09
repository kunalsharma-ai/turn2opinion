import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// An admin's hold on one ledger entry (a completed survey response or a Rewards row) while it is reviewed, e.g. a
// suspected speeder. Same record as the MFR backend's PointsHold (app/model/PointsHold.js there), added Dec 2026 so
// MADP's Points approvals & holds works on this panel too. The entry itself is never changed: while an open hold
// exists, MADP's ledger shows it "on hold" and its points are left out of the member's balance. Releasing the hold
// (releasedAt) gives them back. Additive only.
export default mongooseModel(
    "PointsHold",
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        source: { type: String, enum: ["survey", "reward"], required: true },
        entry: { type: mongoose.Schema.Types.ObjectId, required: true },
        reason: { type: String, trim: true, maxlength: 500 },
        // shown to the member; never the internal reason
        memberNote: { type: String, trim: true, maxlength: 200 },
        expectedBy: Date,
        releasedAt: Date,
        outcome: { type: String, enum: ["released", "reversed", null], default: null },
    },
    [
        [{ user: 1, releasedAt: 1 }],
        [{ entry: 1, source: 1, origin: 1 }],
    ]
);
