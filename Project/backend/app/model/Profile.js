import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

export default mongooseModel(
    "Profile",
    {
        name: {
            type: String,
            required: true,
            trim: true,
            lowercase: true
        },
        slug: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        icon: {
            type: String,
        },
        pages:[],
        // when a profile made in MADP was first switched on; null until then, missing on every other profile
        openedAt: { type: Date },
        category: {
            type: String,
            required: true,
            trim: true,
            lowercase: true
        },
        points:{
            type:Number,
            min:[0,"at least zero points required in each profile"],
            default:50
        },
        // A primary ("About you") profile: members complete every primary profile first, then all other profiles
        // unlock together. No default on purpose: a profile saved before this flag existed has no value, and the
        // member area then falls back to the default primary slugs (basic, educational, financial, professional).
        primary: {
            type: Boolean
        },
        // MADP super admin console: about how many minutes the profile takes (set on the Profiles screen)
        estimatedMinutes: { type: Number, default: null, min: 1 },
    },
    [
        [
            {
                name: 1,
                category: 1,
                origin: 1
            },
            {
                unique: true
            }
        ],
        [
            {
                slug: 1,
                category: 1,
                origin: 1
            },
            {
                unique: true
            }
        ]
    ],

)