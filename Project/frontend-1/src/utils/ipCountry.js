// The visitor's country from their IP (issue #61): GET /api/v1/get-country answers {"ip": "...", "country": "in"}.
// The code arrives in lower case, while every country and dial-code picker on the site uses upper-case ISO codes
// ("IN"), so a raw "in" matched nothing and the pickers stayed empty. Asked once per page load and shared.
//
// Issue #92: the dial code still stayed empty for some visitors, because the lookup can fail, time out, or answer
// with nothing usable (a private/proxy IP, "unknown", "XX", a country name, or the code under another key). The
// answer is now read from any of those shapes, and when the IP gives nothing the device's time zone (then its
// language region) is used instead, so a country is always preselected. It stays a starting point only: people
// can pick another country.
import { useEffect, useState } from "react";
import { api } from "./api.js";
import { countryFromAnswer, deviceCountry } from "./countryGuess.js";

export { normCountry, countryFromAnswer, deviceCountry } from "./countryGuess.js";

let pending = null;
let known = "";

/** The visitor's country ("IN"): from the IP, else from the device. '' only when nothing is known. Never throws. */
export function ipCountry() {
  if (!pending) {
    pending = api
      .get("/api/v1/get-country", { timeoutMs: 8000 })
      .then((r) => countryFromAnswer(r))
      .catch(() => "")
      .then((c) => {
        if (!c) pending = null; // the IP lookup is asked again next time; the device guess is used meanwhile
        return (known = c || deviceCountry());
      });
  }
  return pending;
}

/** The visitor's country for a form default: '' until the lookup answers. */
export function useIpCountry() {
  const [c, setC] = useState(known);
  useEffect(() => {
    let live = true;
    ipCountry().then((v) => live && v && setC(v));
    return () => {
      live = false;
    };
  }, []);
  return c;
}
