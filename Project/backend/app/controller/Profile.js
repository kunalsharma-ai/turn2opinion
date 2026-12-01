import { CrudController } from "../utils/index.js";
import { Profile as profileModel } from "../model/index.js";

class ProfileController extends CrudController {

  async list(q = {}, populateFields = null, sort = {}, project = "+sortOrder +isActive") {
    

    return await super.list(q, populateFields, sort, project)
  }
  async status() {
    const userID = this?.request?.user?._id?.toString();
    // Only the member's own segment (b2c = Consumer, minor = Teen). Profiles of different segments share slugs
    // (basic, educational, lifestyle-food...) and were grouped together by slug, so a Teen's Basic also counted
    // the Consumer-only questions (email, phone, income...) that Teens are never asked, and could never reach 100%.
    // Same for the panel: the other brands keep their own profiles under the same slugs.
    const category = this?.request?.user?.category;
    const origin = this?.request?.origin;
    let temp = await profileModel.aggregate([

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
          questionNames: {
            $reduce: {
              input: "$pages",
              initialValue: [],
              in: { $concatArrays: ["$$value", "$$this"] }
            }
          }
        }
      },

      {
        $lookup: {
          from: "Question",
          localField: "questionNames",
          foreignField: "name",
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
                    { $eq: ["$question", "$$qName"] },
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
          as: "parentChain"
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
          answeredNames: "$allUserAnswers.question"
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
          completion: 1
        }
      },
      {
        $group: {
          _id: null,
          data: {
            $push: {
              k: "$slug",
              v: "$completion"
            }
          }
        }
      },
      {
        $replaceRoot: {
          newRoot: { $arrayToObject: "$data" }
        }
      }
    ])
    // console.log({temp,user:this.request.user});
    // console.log(temp)
    // throw new Error("under development")
    if (temp instanceof Array && temp.length === 1) return temp[0];
    return temp;
  }
}

export default new ProfileController(profileModel);
