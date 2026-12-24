import express from "express";
import { Response as responseController } from "../../controller/index.js";
import { expressRoute, expressView, isAuthenticated, fsLogger, Mutate } from "../../utils/index.js"
import { paginate } from "../../utils/paginate.js"
import { requireMember, requireAdmin } from "../../utils/access.js";
Date.prototype.resetTime = function (type = "start") {
    if (type === "end") {
        this.setHours(23);
        this.setMinutes(59);
        this.setSeconds(59);
    } else {
        this.setHours(0);
        this.setMinutes(0);
        this.setSeconds(0);
    }
}
const router = express.Router();
router
    .route('/')
    .get(expressRoute(
        async req => {
            // Read all entries
            let message = "";
            let data = await responseController.list({ user: req.user._id })
            // ?limit= pages the list (utils/paginate.js); without it the whole list, as before
            return { message, data: req.query?.limit ? paginate(req, Mutate(data)) : data };
        },
        responseController
    ))
    .post(expressRoute(
        async req => {
            let message = "";
            const { dateRange, status,["survey.slug"]:slug } = req.body;
            let filters = { status }
            if(slug)filters["survey.slug"]=slug;
            if (Boolean(dateRange) && Boolean(dateRange instanceof Array) && dateRange.length === 2) {
                const start = new Date(dateRange[0]);
                const end = new Date(dateRange[1]);
                start.resetTime("start");
                end.resetTime("end");
                filters = {
                    ...filters,
                    createdAt: {
                        $gte: start,
                        $lte: end
                    }
                }
            }
            let data = await responseController.list({ ...filters, user: req.user._id })
            return { message, data: req.query?.limit ? paginate(req, Mutate(data)) : data };
        },
        responseController
    ))
    .put(expressRoute(
        async req => {
            // Create new entry
            throw new Error("under development")
            let message = "";
            let data = await responseController.create(req.body);
            return { message, data };
        },
        responseController
    ))
router
    .route('/:id')
    // A member may read only their own response; admins may read any. Changing or deleting a response is admin only:
    // points come from completed responses, so a member editing one could give themselves points.
    .get(requireMember, expressRoute(
        async req => {
            // read single entry
            let message = "";
            let data = await responseController.read(req.params.id);
            if (!req.isAdmin && String(data?.user?._id ?? data?.user ?? "") !== String(req.user._id)) throw new Error("Response not found");
            return { message, data };
        },
        responseController
    ))
    .put(requireAdmin, expressRoute(
        async req => {
            // update single entry
            let message = "";
            let data = await responseController.update(req.params.id, req.body)
            return { message, data };
        },
        responseController
    ))
    .delete(requireAdmin, expressRoute(
        async req => {
            // delete single entry
            let message = "";
            let data = await responseController.delete(req.params.id)
            return { message, data };
        },
        responseController
    ))
export default router;