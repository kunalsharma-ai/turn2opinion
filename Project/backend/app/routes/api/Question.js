import express from "express";
import { Question as questionController, Option as optionController } from "../../controller/index.js";
import { expressRoute, expressView, isAuthenticated, fsLogger, Mutate } from "../../utils/index.js"
import { requireAdmin } from "../../utils/access.js";
import { questionFor, markHidden } from "../../student/service.js";
import { memo } from "../../utils/memo.js";
// Question definitions change only when an admin edits the bank: answers are kept for a few minutes per brand
// (memo "bank:" keys, cleared on any bank write, routes/index.js). GET / (every question with its option count)
// counted all 300,000 options on each call.
const QUESTION_TTL = 5 * 60 * 1000;
// Reading is public. Creating, changing and deleting is for admins only.

const router = express.Router();
router
    .route('/')
    .get(expressRoute(
        async req => {
            // Read all entries
            let message = "";

            let data = await memo(`bank:qall:${req.origin ?? ""}`, QUESTION_TTL, async () => {
                let optionStatus = await optionController.summary();
                return Mutate(await questionController.list()).map(elm => {
                    return {
                        ...elm,
                        count: optionStatus[elm.name] ?? 0
                    }
                })
            })
            return { message, data };
        },
        questionController
    ))
    .post(
        isAuthenticated,
        expressRoute(
            async req => {
                optionController.request = req;
                let message = "";
                const student = await questionFor(req, req.body?.name); // a question of app/student, never in the bank
                if (student) return { message, data: student };
                const query = { ...req.body, category: req.user.category };
                let data = await memo(`bank:q:${req.origin ?? ""}:${JSON.stringify(query)}`, QUESTION_TTL, async () => Mutate(await questionController.list(query)))
                data = await markHidden(req, data);
                return { message, data };
            },
            questionController
        ))
    .put(requireAdmin, expressRoute(
        async req => {
            // Create new entry
            let message = "";
            let data = await questionController.create(req.body);
            return { message, data };
        },
        questionController
    ))
router
    .route('/:id')
    .get(expressRoute(
        async req => {
            // read single entry
            let message = "";
            let data = await questionController.read(req.params.id);
            return { message, data };
        },
        questionController
    ))
    .put(requireAdmin, expressRoute(
        async req => {
            // update single entry
            let message = "";
            let data = await questionController.update(req.params.id, req.body)
            return { message, data };
        },
        questionController
    ))
    .patch(requireAdmin, expressRoute(
        async req => {
            // update single entry
            let message = "";
            let data = await questionController.deleteParent(req.params.id)
            return { message, data };
        },
        questionController
    ))
    .delete(requireAdmin, expressRoute(
        async req => {
            // delete single entry
            let message = "";
            let data = await questionController.delete(req.params.id)
            return { message, data };
        },
        questionController
    ))
export default router;