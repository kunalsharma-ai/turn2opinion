// Change of e-mail address, the two links in the change-email mails (issue #68). They pointed at
// /auth/change-email on the old member app, which is no longer served, so they opened a 404 page.
//   ?confcode=<token>   mail 1, sent to the CURRENT address: POST /api/v1/change-email { token }
//                       -> the backend sends a verification link to the NEW address
//   ?updatecode=<token> mail 2, sent to the NEW address: PATCH /api/v1/change-email { token }
//                       -> the address is changed; the member signs in again with it
// Served at /change-email/ (new mails) and /auth/change-email/ (mails already sent). Same API calls as before.
import { useEffect, useRef, useState } from "react";
import { Link } from "../router/Router.jsx";
import { api, failureMessage } from "../utils/api.js";
import { Breadcrumbs } from "../components/Common.jsx";
import Icon from "../components/Icon.jsx";
import { WelcomePortal } from "./Login.jsx";

const ACCOUNT = "/member/settings/";

export default function ChangeEmail() {
  const [state, setState] = useState("working"); // working | sent | changed | error
  const [msg, setMsg] = useState("");
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return; // each link works once: never send it twice
    once.current = true;
    const qs = new URLSearchParams(window.location.search);
    const conf = qs.get("confcode");
    const upd = qs.get("updatecode");
    if (!conf && !upd) {
      setMsg(
        "This link is incomplete. Please open it again from the email, or start the change again in your account settings.",
      );
      return setState("error");
    }
    (async () => {
      try {
        const res = upd
          ? await api.patch("/api/v1/change-email", { token: upd })
          : await api.post("/api/v1/change-email", { token: conf });
        if (res?.status === "success") {
          if (upd) {
            // the sign-in belongs to the old address: sign in again with the new one
            try {
              localStorage.removeItem("token");
            } catch {
              /* ignore */
            }
          }
          setMsg(res.message || "");
          return setState(upd ? "changed" : "sent");
        }
        setMsg(res?.message || failureMessage(res));
        setState("error");
      } catch (e) {
        setMsg(
          e?.network
            ? "We couldn’t reach Turn2Opinion. Check your connection and open the link again."
            : "Something went wrong. Please open the link again.",
        );
        setState("error");
      }
    })();
  }, []);

  const head = {
    working: [
      "Checking your link",
      "One moment while we confirm your request.",
    ],
    sent: ["Almost done", "Now confirm your new address."],
    changed: [
      "Email address changed",
      "Sign in with your new address from now on.",
    ],
    error: ["This link didn’t work", "Nothing was changed on your account."],
  }[state];

  return (
    <section className="login aud-consumer">
      <div className="login-bg" aria-hidden="true" />
      <div className="wrap login-grid">
        <div className="login-art">
          <Breadcrumbs
            items={[
              { label: "Login", to: "/login/" },
              { label: "Change email" },
            ]}
          />
          <h1>Change your email address</h1>
          <p className="login-tag">
            For your security we confirm the change on both your old and your
            new address.
          </p>
          <WelcomePortal />
        </div>

        <div className="login-card" aria-live="polite">
          <div className="login-card-glow" aria-hidden="true" />
          <span
            className={`padlock ${state === "changed" ? "is-open" : ""}`}
            aria-hidden="true"
          >
            <span className="pl-shackle" />
            <span className="pl-body">
              <Icon
                name={
                  state === "changed"
                    ? "check"
                    : state === "error"
                      ? "x"
                      : "mail"
                }
                size={18}
              />
            </span>
          </span>
          <h2>{head[0]}</h2>
          <p className="login-sub">{head[1]}</p>

          {state === "working" && <p className="login-sub">Please wait…</p>}

          {state === "sent" && (
            <div className="sent">
              <div className="sent-plane" aria-hidden="true">
                <Icon name="mail" size={40} />
              </div>
              <p>
                {msg ||
                  "We have sent a verification link to your new email address. Open it to finish the change."}
              </p>
              <p className="join-alt">
                Can’t find it? Check the spam or junk folder of the new address.
                The link works for 24 hours.
              </p>
            </div>
          )}

          {state === "changed" && (
            <div className="sent">
              <div className="sent-plane" aria-hidden="true">
                <Icon name="check" size={40} />
              </div>
              <p>
                {msg ||
                  "Your email has been successfully updated. Now you can log in with your new email address."}
              </p>
              <Link
                to="/login/"
                className="btn btn-primary btn-block btn-lg"
                style={{ color: "#fff" }}
              >
                Log in <Icon name="arrow" size={18} />
              </Link>
            </div>
          )}

          {state === "error" && (
            <>
              <p className="form-alert" role="alert">
                {msg}
              </p>
              <Link
                to={ACCOUNT}
                className="btn btn-primary btn-block btn-lg"
                style={{ color: "#fff" }}
              >
                Go to account settings <Icon name="arrow" size={18} />
              </Link>
              <p className="join-alt">
                <Link to="/login/">Back to login</Link>
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
