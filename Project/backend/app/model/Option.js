import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

export default mongooseModel(
    "Option",
    {
        question: {
            type: String
        },
        label: {
            type: String
        },
        value: {
            type: String
        },
        parentValue: [{
            type: String
        }],
        isSelected:{
            type:Boolean,
            default:false
        },
        isExclusive:{
            type:Boolean,
            default:false
        },
        describeLabel:{
            type:String,
            default:""
        },
        // MADP super admin console: countries an option is limited to (ISO codes) and its label per language
        countries: [{ type: String, lowercase: true, trim: true }],
        translations: { type: mongoose.Schema.Types.Mixed, default: undefined },
    },
    [
        [
            {
                question: 1,
                value: 1,
                origin: 1,
                label:1
            },
            {
                unique: 1
            }
        ]
    ]
)