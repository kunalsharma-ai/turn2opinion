// The visitor's country from their IP (issue #61): GET /api/v1/get-country answers {"ip": "...", "country": "in"}.
// The code arrives in lower case, while every country and dial-code picker on the site uses upper-case ISO codes
// ("IN"), so a raw "in" matched nothing and the pickers stayed empty. Asked once per page load and shared.
import { useEffect, useState } from "react";
import { api } from "./api.js";
import { COUNTRIES } from "../data/countries.js";

let pending = null;
let known = "";

/** Upper-case ISO alpha-2 code the site knows, or ''. */
export function normCountry(v) {
  const c = String(v || "")
    .trim()
    .toUpperCase();
  return /^[A-Z]{2}$/.test(c) && COUNTRIES.some((x) => x.c === c) ? c : "";
}

/** The visitor's country ("IN"), or '' when the lookup fails. Never throws. */
export function ipCountry() {
  if (!pending) {
    pending = api
      .get("/api/v1/get-country", { timeoutMs: 8000 })
      .then((r) => (known = normCountry(r?.country || r?.data?.country)))
      .catch(() => {
        pending = null; // a failed lookup is asked again next time
        return "";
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
