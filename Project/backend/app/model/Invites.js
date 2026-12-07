import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

export default mongooseModel(
    "Invites",
    {
        invitedBy: {
            type: String,
            required: true
        },
        email: {
            type: String,
            required: true,
            trim: true,
            lowercase: true
        }
    },
    // a member's invitations (GET /me/invite, Referrals and Activity)
    [[{ invitedBy: 1, origin: 1 }]])
    