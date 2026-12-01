import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

export default mongooseModel(
  "Category",
  {
    name: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    termsMessage: {
      type: String,
    },
    thresholdPoints: {
      type: Number,
      default: 15000,
    },
    qualityScoreScale: {
      type: Number,
      default: 200,
    },
    // MADP console (issue #134): signupOpen, countries, minAge, coreProfiles, theme. Unset = as before.
    settings: { type: mongoose.Schema.Types.Mixed, default: undefined },
    terms: [
      {
        name: {
          type: String,
          required: true,
          lowercase: true,
          trim: true,
        },
        body: {
          type: String,
          required: true,
        },
        isRequired: {
          type: Boolean,
          required: true,
          default: false,
        },
      },
    ],
  },
  [
    [
      {
        name: 1,
        origin: 1,
      },
      {
        unique: true,
      },
    ],
  ],
);
