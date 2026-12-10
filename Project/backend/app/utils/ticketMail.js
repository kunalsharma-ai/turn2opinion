// Support ticket e-mails ("Support Ticket Created" / "Updated", to the member and the team), shared by the member
// Help centre (/api/v1/support), the public Live help / Contact enquiries (/api/v1/enquiry) and the MADP help desk
// (/api/v1/helpdesk/tickets).
//
// Issue #119: the request waited for every e-mail (the member's, then each team member's, one by one) before it
// answered. The mail service has no time limit, so on a slow day the visitor's browser gave up after 15 seconds and
// said "The server took too long" although the ticket was saved and the e-mail arrived. The ticket is the answer:
// e-mails now go out after the reply, in the background (sendTicketMailLater).
// Issue #120: tickets raised through MADP's help desk sent no e-mail from this panel, and MADP holds its own member
// e-mails until its sending switches are on, so members got nothing. They now get the same "Ticket Created" e-mail.
import { getMailer, sendMail } from "./index.js";
import { teamRecipients } from "./supportAccess.js";

/**
 * Member + team e-mails for a ticket. Never throws: each send is tried on its own and a failure is only logged, so a
 * saved ticket or reply is always answered as a success (issue #102).
 */
export async function mailTicket(origin, name, userSubject, teamSubject, vars, memberEmail, teamMembers) {
    const headers = { origin, "content-type": "application/json" };
    if (memberEmail) {
        try {
            const m = await getMailer("support", `${name}-user`, vars);
            await sendMail(headers, memberEmail, userSubject, m.data);
        } catch (e) {
            console.error(`support: ${name} member e-mail failed`, e?.message);
        }
    }
    let to = [];
    try {
        to = teamRecipients(typeof teamMembers === "function" ? await teamMembers() : teamMembers);
    } catch (e) {
        console.error(`support: ${name} team list failed`, e?.message);
    }
    if (!to.length) return;
    let toTeam;
    try {
        toTeam = await getMailer("support", `${name}-team`, vars);
    } catch (e) {
        console.error(`support: ${name} team e-mail failed`, e?.message);
        return;
    }
    for (const addr of to) {
        try {
            await sendMail(headers, addr, teamSubject, toTeam.data);
        } catch (e) {
            console.error(`support: ${name} team e-mail to one recipient failed`, e?.message);
        }
    }
}

const pending = new Set();

/** mailTicket without waiting for it: the caller answers at once (issue #119). */
export function sendTicketMailLater(...args) {
    const p = mailTicket(...args).catch((e) => console.error("support: ticket e-mail failed", e?.message));
    pending.add(p);
    p.finally(() => pending.delete(p));
    return p;
}

/** Resolves once every background ticket e-mail started so far has finished (tests). */
export async function ticketMailsSettled() {
    while (pending.size) await Promise.allSettled([...pending]);
}
