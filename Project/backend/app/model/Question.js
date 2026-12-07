import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";
const string = {
  type: String,
  trim: true,
  lowercase: true,
};
export default mongooseModel(
  "Question",
  {
    name: {
      ...string,
      required: true,
    },
    label: {
      ...string,
      required: true,
      lowercase: false,
    },
    type: {
      ...string,
      required: true,
      // enum:["open end single line","open end multiline","checkbox","radio","select-single","select-multiple","phone","email","zipcode","document"]
    },
    parent: {
      ...string,
    },
    description: {
      type: String,
    },
    category: [
      {
        ...string,
        required: true,
      },
    ],
    adminLabel: {
      type: String,
    },
    icon: {
      type: String,
      default: null,
    },
    iconspecs: {
      color: {
        type: String,
        default: "#000000",
      },
    },
    isMoney: {
      type: Boolean,
      default: false,
    },
    isRequired: {
      type: Boolean,
      default: true,
    },
    isEditable: {
      type: Boolean,
      default: true,
    },
    hasOthers: {
      type: Boolean,
      default: false,
    },
    hasNone: {
      type: Boolean,
      default: false,
    },
    hasSkip: {
      type: Boolean,
      default: false,
    },
    size: {
      type: String,
      default: "6",
    },
    maxSelections: {
      type: String,
      default: "0",
    },
        // MADP super admin console (question bank editor): subject for the teen guardrails, who answers it on a teen
        // profile, and wording per language other than English ({ hi: { label, description } })
        topic: { type: String, trim: true, lowercase: true },
        answeredBy: { type: String, enum: ["teen", "parent", "both"] },
        translations: { type: mongoose.Schema.Types.Mixed, default: undefined },
  },
  [
    [
      {
        name: 1,
        category: 1,
        origin: 1,
      },
      {
        unique: true,
      },
    ],
    // follow-up questions ($graphLookup on parent in controller/Question.js children())
    [{ parent: 1 }],
  ],
);
