import { API } from "./index.js";

/** The team can open what a member got (member/sentMail.js). Loaded late: the models need this folder first. Nobody waits for it. */
const remember = (headers, to, subject, content, answer) => void import("../member/sentMail.js").then((m) => m.keep(headers?.origin, to, subject, content, answer)).catch((e) => console.error("sent mail not kept:", e.message));

async function sendMail(headers, to, subject, content, cc = null, bcc = null, attachments = null) {
    const emailAPI = new API({
        baseURL: `http://email:3000`,
        headers
    })
    const answer = await emailAPI.post(`/email`, {
        to,
        subject,
        content,
        cc,
        bcc,
        attachments
    });
    remember(headers, to, subject, content, answer);
    return answer;
}
export default sendMail;