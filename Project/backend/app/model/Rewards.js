import mongoose from "mongoose";
import { MongooseModel } from "express-web-tools";

let schema = new MongooseModel(
    "Rewards",
    mongoose.Schema({
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        },
        category: {
            type: String,
            required: true
        },
        points: {
            type: Number,
            required: true
        },
        remarks: {
            type: String
        },
        title: {
            type: String
        },
        status: {
            type: String,
            default: "credited"
        }
    }),
    [
        // one profile-completion credit per member and profile (see utils/profileRewards.js)
        [
            { user: 1, origin: 1, category: 1, remarks: 1 },
            { unique: true, partialFilterExpression: { category: "profile" } }
        ],
        // one social media credit per MADP transaction id (member/socialRewardsPanel.js)
        [
            { origin: 1, category: 1, remarks: 1 },
            { unique: true, name: "one_social_transaction", partialFilterExpression: { category: "social_reward" } }
        ],
        // changed-since feed (routes/api/Changes.js), same index as the MFR and MHO backends
        [{ origin: 1, updatedAt: 1, _id: 1 }],
        // a member's credits (GET /me/rewards, /me/points): the unique index above is partial and can't serve it
        [{ user: 1, origin: 1, createdAt: -1 }]
    ],
    null,
    {
        auditEnforce: true,
        multitenant: true,
        softDelete: false,
        timestamps: true
    }
)

const Rewards = schema.model();
export default Rewards;