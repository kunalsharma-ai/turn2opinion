// The answers a member sent for one survey, as they are kept on that survey's response (Response.answers).
// Only the survey's own questions are kept (plus their "please specify" text); an empty answer and the
// calculated `age` are left out, as before. Nothing here touches profile answers.
const blank = (v) => v == null || v === "" || (Array.isArray(v) && !v.length);

export function surveyAnswers(questions, body = {}) {
    const out = {};
    for (const name of Array.isArray(questions) ? questions : []) {
        if (name === "age") continue;
        if (!blank(body[name])) out[name] = body[name];
        const spec = `${name}_specify`;
        if (!blank(body[spec])) out[spec] = body[spec];
    }
    return out;
}
