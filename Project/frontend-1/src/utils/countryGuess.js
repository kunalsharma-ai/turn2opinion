// Pure helpers behind ipCountry.js (issue #92), kept apart so they can be tested without a browser.
import { COUNTRIES } from "../data/countries.js";
import { TZ_COUNTRY } from "../member/v6/lib/validate/tz-country.js";

const byName = (v) => {
  const s = String(v || "").trim().toLowerCase();
  return s.length > 2 ? COUNTRIES.find((x) => x.n.toLowerCase() === s)?.c || "" : "";
};

/** Upper-case ISO alpha-2 code the site knows, or ''. Also accepts a country name ("India"). */
export function normCountry(v) {
  const c = String(v || "")
    .trim()
    .toUpperCase();
  if (/^[A-Z]{2}$/.test(c) && COUNTRIES.some((x) => x.c === c)) return c;
  return byName(v);
}

/** The country code in a get-country answer, whatever shape it comes in. */
export function countryFromAnswer(r) {
  if (!r) return "";
  if (typeof r === "string") return normCountry(r);
  const d = r.data && typeof r.data === "object" ? r.data : {};
  for (const v of [r.country, r.countryCode, r.country_code, r.code, d.country, d.countryCode, d.country_code, r.result?.country]) {
    const c = normCountry(typeof v === "object" && v ? v.code || v.iso || v.name : v);
    if (c) return c;
  }
  return "";
}

/** Best guess from the device: its time zone, then the region of its language ("en-IN"). '' if neither helps. */
export function deviceCountry() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const c = normCountry(TZ_COUNTRY[tz]);
    if (c) return c;
  } catch {
    /* no Intl */
  }
  try {
    const langs = typeof navigator !== "undefined" ? navigator.languages || [navigator.language] : [];
    for (const l of langs) {
      const c = normCountry(String(l || "").split(/[-_]/)[1]);
      if (c) return c;
    }
  } catch {
    /* ignore */
  }
  return "";
}
