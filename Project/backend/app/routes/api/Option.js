import express from "express";
import { Option as optionController } from "../../controller/index.js";
import { expressRoute, expressView, isAuthenticated, fsLogger,Mutate } from "../../utils/index.js"
import { requireAdmin } from "../../utils/access.js";
import { identify, optionsFor, withStudentStatus } from "../../student/service.js";
import { memo } from "../../utils/memo.js";
import { paginate } from "../../utils/paginate.js";
// Option lists are read on every question screen and change only when an admin edits the bank: each list is kept
// for a few minutes per brand (memo "bank:" keys, cleared on any bank write, routes/index.js). Very long lists
// (all 129,000 cities with no state picked) are answered but not kept. ?limit= pages a list (utils/paginate.js).
const OPTION_TTL = 5 * 60 * 1000;
const keepList = (list) => !Array.isArray(list) || list.length <= 20000;
const optKey = (req, ...parts) => `bank:opt:${req.origin ?? ""}:${parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p ?? null))).join(":")}`;
// Reading is public. Creating, changing and deleting is for admins only.

const router = express.Router();
router
    .route('/')
    .get(async (req, res) => { res.json({ status: "success", message: "Not implemented" }) })
    .post(
        isAuthenticated,
        expressRoute(
            async req => {
                // Read all entries matching filter
                let message = "";
                let filters=Object.fromEntries(Object.entries({ question: req.params.parent, ...req.body }).map(val=>{
                    if(val[1] instanceof Array)
                        return [val[0],{$in:val[1]}]
                    return val;
                }))
                
                let data = await memo(optKey(req, "*", filters), OPTION_TTL, async () => Mutate(await optionController.list(filters)), { keep: keepList })
                return { message, data: paginate(req, data) };
            },
            optionController
        )
    )
    .put(async (req, res) => { res.json({ status: "success", message: "Not implemented" }) })
    .patch(async (req, res) => { res.json({ status: "success", message: "Not implemented" }) })
    .delete(async (req, res) => { res.json({ status: "success", message: "Not implemented" }) })
router
    .route('/:parent')
    .all(identify(isAuthenticated))
    .get(expressRoute(
        async req => {
            // Read all entries
            let message = "";
            const parent = req.params.parent;
            const student = await optionsFor(req, parent); // a list of app/student that hangs on no other answer
            if (student) return { message, data: student };
            let data = await memo(optKey(req, parent), OPTION_TTL, async () => {
                let list = Mutate(await optionController.list({ question: parent }))
                switch (parent) {
                    case "country":
                        list = list.map(cn => {
                            cn["img"] = `/images/flags/${String(cn.value).toLowerCase()}.svg`
                            return cn;
                        })
                        break;
                }
                return list;
            }, { keep: keepList })
            data = await withStudentStatus(req, parent, data);
            return { message, data: paginate(req, data) };
        },
        optionController
    ))
    .post(expressRoute(
        async req => {
            // Read all entries matching filter
            let message = "";

            const student = await optionsFor(req, req.params.parent, req.body); // a list of app/student
            if (student) return { message, data: student };
            const filters = { question: req.params.parent, ...req.body };
            let data = await memo(optKey(req, req.params.parent, req.body), OPTION_TTL, async () => Mutate(await optionController.list(filters)), { keep: keepList })
            data = await withStudentStatus(req, req.params.parent, data);
            return { message, data: paginate(req, data) };
        },
        optionController
    ))
    .put(requireAdmin, expressRoute(
        async req => {
            // Create new entry
            let message = "";
            let data = await optionController.create({ question: req.params.parent, ...req.body })
            console.log(data)
            return { message, data };
        },
        optionController
    ))
router
    .route('/:parent/:id')
    .get(expressRoute(
        async req => {
            // read single entry
            let message = "";
            let data = await optionController.read(req.params.id);
            return { message, data };
        },
        optionController
    ))
    .put(requireAdmin, expressRoute(
        async req => {
            // update single entry
            let message = "";
            let data = await optionController.update(req.params.id, req.body)
            return { message, data };
        },
        optionController
    ))
    .delete(requireAdmin, expressRoute(
        async req => {
            // delete single entry
            let message = "";
            let data = await optionController.delete(req.params.id)
            return { message, data };
        },
        optionController
    ))
export default router;