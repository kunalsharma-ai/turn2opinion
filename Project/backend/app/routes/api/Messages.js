// Member Messages (/api/v1/messages): conversations with the team, answered from MADP's Ticket desk, and portal
// messages MADP sent (app/member/messages.js). Members only, and only their own.
import express from "express";
import * as M from "../../member/messages.js";

const router = express.Router();

const send = (fn) => async (req, res) => {
    try {
        const data = await fn(req, res);
        res.set("Cache-Control", "no-store");
        return res.json({ status: "success", message: "", data });
    } catch (e) {
        if (e instanceof M.MessagesError) return res.status(e.status).json({ status: "error", code: e.code, message: e.message });
        console.log("messages error", e?.message);
        return res.status(500).json({ status: "error", code: "server", message: "Something went wrong" });
    }
};

router.get("/", send(M.inbox));
router.get("/unread", send(M.unread));
router.post("/conversations", send(M.start));
router.get("/conversations/:no", send(M.thread));
router.post("/conversations/:no/reply", send(M.reply));
router.post("/announcements/:id/read", send(M.readAnnouncement));

export default router;
