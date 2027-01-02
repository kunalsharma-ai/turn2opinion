import { CrudController } from "../utils/index.js";
import { Profile as profileModel, Question as questionModel, Answers as answerModel } from "../model/index.js";
import { profileStatus } from "../utils/profileStatus.js";
import { studentOf } from "../student/service.js";

/** The Question filter for what the question screen can ask a member of this segment and brand (POST /api/v1/question
 *  reads only active, not deleted questions of the request's brand that are tagged for the member's segment). */
export function askableQuestions(category, origin) {
  return {
    isActive: { $ne: false },
    isDeleted: { $ne: true },
    ...(category ? { category } : {}),
    ...(origin ? { origin } : {})
  };
}

/** The aggregation behind ProfileController.status(): { [slug]: completion 0-100 } for one member, or with detail
 *  { [slug]: { completion, pending: [question names still missing an answer] } }. */
export function statusPipeline(userID, category, origin, detail = false) {
  const askable = askableQuestions(category, origin);
  return [

      {
        $match: {
          isActive: true,
          isDeleted: false,
          ...(category ? { category } : {}),
          ...(origin ? { origin } : {})
        }
      },

      {
        $addFields: {
          // Each page is [title, question, question...]: the title is not a question and is never asked
          // (issue #75: a question saved under a page's title name would be counted and could never be answered).
          questionNames: {
            $reduce: {
              input: "$pages",
              initialValue: [],
              in: { $concatArrays: ["$$value", { $slice: ["$$this", 1, 100000] }] }
            }
          }
        }
      },
      {
        $addFields: {
          // question names are kept lower case and trimmed (Question.name); a page that lists "Rural " still means "rural"
          questionNames: { $map: { input: "$questionNames", as: "n", in: { $toLower: { $trim: { input: { $toString: "$$n" } } } } } }
        }
      },

      {
        // Issue #75: only the questions the question screen can ask this member: active, not deleted, this brand
        // and this segment, one per name (the same filter as POST /api/v1/question). Before, every Question with the
        // name counted, from any brand or segment, deleted or not; one the member is never asked kept the profile
        // under 100% although every answer was saved.
        $lookup: {
          from: "Question",
          let: { names: "$questionNames" },
          pipeline: [
            { $match: { $expr: { $in: ["$name", "$$names"] }, ...askable } },
            { $sort: { _id: 1 } },
            { $group: { _id: "$name", doc: { $first: "$$ROOT" } } },
            { $replaceRoot: { newRoot: "$doc" } }
          ],
          as: "questions"
        }
      },

      { $unwind: "$questions" },

      {
        $lookup: {
          from: "Answer",
          let: { qName: "$questions.name" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: [{ $toLower: { $trim: { input: "$question" } } }, "$$qName"] },
                    { $eq: ["$user", userID] }
                  ]
                }
              }
            }
          ],
          as: "answerDoc"
        }
      },

      {
        $graphLookup: {
          from: "Question",
          startWith: "$questions.parent",
          connectFromField: "parent",
          connectToField: "name",
          as: "parentChain",
          // the same questions as above: a parent this member is never asked does not hold its follow-ups back
          restrictSearchWithMatch: askable
        }
      },

      {
        $addFields: {
          parentNames: "$parentChain.name"
        }
      },

      {
        $lookup: {
          from: "Answer",
          pipeline: [
            { $match: { user: userID } },
            { $project: { _id: 0, question: 1 } }
          ],
          as: "allUserAnswers"
        }
      },
      {
        $addFields: {
          answeredNames: { $map: { input: "$allUserAnswers.question", as: "n", in: { $toLower: { $trim: { input: "$$n" } } } } }
        }
      },

      {
        $addFields: {
          isApplicable: {
            $cond: [
              { $eq: ["$questions.parent", null] },
              true,
              {
                $setIsSubset: [
                  "$parentNames",
                  "$answeredNames"
                ]
              }
            ]
          }
        }
      },
      {
        $addFields: {
          isFilled: {
            $and: [
              "$isApplicable",
              { $gt: [{ $size: "$answerDoc" }, 0] }
            ]
          }
        }
      },
      {
        $group: {
          _id: "$slug",
          totalApplicable: {
            $sum: { $cond: ["$isApplicable", 1, 0] }
          },
          totalFilled: {
            $sum: { $cond: ["$isFilled", 1, 0] }
          },
          // issue #72: every question of the profile, and how many of them have a saved answer (an empty answer
          // counts: the question screen saves a question that does not apply as empty)
          totalQuestions: { $sum: 1 },
          totalAnswered: {
            $sum: { $cond: [{ $gt: [{ $size: "$answerDoc" }, 0] }, 1, 0] }
          },
          // issue #75: the questions that still hold the profile under 100% (they apply and have no saved answer)
          pending: {
            $push: { $cond: [{ $and: ["$isApplicable", { $not: ["$isFilled"] }] }, "$questions.name", "$$REMOVE"] }
          }
        }
      },

      {
        $addFields: {
          completion: {
            $cond: [
              { $eq: ["$totalApplicable", 0] },
              // No question applies to this member (issue #72: the Teen Health profile only holds follow-ups of a
              // question Teens are never asked). Once the member has been through it (every question saved,
              // empty or not) it is complete; before that it is 0, as before.
              {
                $cond: [
                  { $and: [{ $gt: ["$totalQuestions", 0] }, { $eq: ["$totalAnswered", "$totalQuestions"] }] },
                  100,
                  0
                ]
              },
              {
                $round: [
                  {
                    $multiply: [
                      { $divide: ["$totalFilled", "$totalApplicable"] },
                      100
                    ]
                  },
                  0
                ]
              }
            ]
          }
        }
      },

      {
        $project: {
          _id: 0,
          slug: "$_id",
          completion: 1,
          pending: 1
        }
      },
      {
        $group: {
          _id: null,
          data: {
            $push: {
              k: "$slug",
              v: detail ? { completion: "$completion", pending: "$pending" } : "$completion"
            }
          }
        }
      },
      {
        $replaceRoot: {
          newRoot: { $arrayToObject: "$data" }
        }
      }
  ];
}

class ProfileController extends CrudController {

  async list(q = {}, populateFields = null, sort = {}, project = "+sortOrder +isActive") {
    

    return await super.list(q, populateFields, sort, project)
  }
  /** detail: { [slug]: { completion, pending } } instead of { [slug]: completion } */
  async status(detail = false) {
    const userID = this?.request?.user?._id?.toString();
    // Only the member's own segment (b2c = Consumer, minor = Teen). Profiles of different segments share slugs
    // (basic, educational, lifestyle-food...) and were grouped together by slug, so a Teen's Basic also counted
    // the Consumer-only questions (email, phone, income...) that Teens are never asked, and could never reach 100%.
    // Same for the panel: the other brands keep their own profiles under the same slugs.
    const category = this?.request?.user?.category;
    const origin = this?.request?.origin;
    // The same count, worked out in Node from three indexed reads (utils/profileStatus.js): the aggregation below
    // scanned the whole Answer collection once per question and kept the server near 200% CPU. Set
    // PROFILE_STATUS_PIPELINE=1 to go back to the aggregation.
    if (process.env.PROFILE_STATUS_PIPELINE !== "1")
      return profileStatus({ userID, category, origin, detail, askable: askableQuestions, student: await studentOf({ user: this.request?.user, origin }) }, { Profile: profileModel, Question: questionModel, Answer: answerModel });
    let temp = await profileModel.aggregate(statusPipeline(userID, category, origin, detail))
    // console.log({temp,user:this.request.user});
    // console.log(temp)
    // throw new Error("under development")
    if (temp instanceof Array && temp.length === 1) return temp[0];
    return temp;
  }
}

export default new ProfileController(profileModel);
