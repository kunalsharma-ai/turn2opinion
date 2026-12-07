// Turns a public enquiry (Live help, Contact page) into support-ticket fields (issue #93). Pure, so it can be tested.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The ticket fields for an enquiry body, or throws a message the visitor can act on. Exported for tests. */
export function enquiryTicket(body = {}) {
    const name = text(body.name, 100);
    const email = text(body.email, 120).toLowerCase();
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 2000) : "";
    if (name.length < 2) throw new Error("Enter your name.");
    if (!EMAIL_RE.test(email)) throw new Error("Enter a valid email address.");
    if (message.length < 3) throw new Error("Type your question.");
    const topic = text(body.topic, 80) || "Website enquiry";
    const source = text(body.source, 40) || "contact-page";
    const extra = [
        ["Phone", text(body.phone, 30)],
        ["Country", text(body.country, 60)],
        ["Page", text(body.page, 200)],
        ["Sent from", source === "live-chat" ? "Live help" : "Contact page"]
    ]
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}: ${v}`)
        .join("\n");
    return {
        subject: `${topic} (${source === "live-chat" ? "Live help" : "Contact page"})`,
        description: extra ? `${message}\n\n${extra}` : message,
        category: "enquiry",
        department: "support",
        tags: [source],
        priority: "normal",
        issueRaisedBy: { name, email }
    };
}
