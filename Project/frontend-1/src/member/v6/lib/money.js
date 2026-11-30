// Money range options shown in a country's currency. Shared by the v6 question flow (member profiles and
// surveys) and the public questionnaires (guardian onboarding, issue #64). No other imports, so a public page
// can use it without pulling in the member app.
import { CURRENCY } from '../currency.js';

const NUM = '(\\d[\\d,]*(?:\\.\\d+)?)';
// Money option labels the bank uses ("up to 30000", "30000 - 49999", "250000 and above", "Less than 500", "25000 or more").
// Anything else (hours, minutes, percentages, labels that already carry a symbol) does not match and is shown as sent.
const MONEY = [
  [new RegExp(`^up to\\s*${NUM}$`, 'i'), (f, a) => `Up to ${f(a)}`, () => 0],
  [new RegExp(`^(?:less than|under|below)\\s*${NUM}$`, 'i'), (f, a) => `Less than ${f(a)}`, () => 0],
  [new RegExp(`^${NUM}\\s*(?:-|–|—|to)\\s*${NUM}$`, 'i'), (f, a, b) => `${f(a)} – ${f(b)}`, (a) => a],
  [new RegExp(`^${NUM}\\s*(?:and above|and over|\\+)$`, 'i'), (f, a) => `${f(a)} and above`, (a) => a],
  [new RegExp(`^${NUM}\\s*or more$`, 'i'), (f, a) => `${f(a)} or more`, (a) => a],
  [new RegExp(`^(?:more than|over|above)\\s*${NUM}$`, 'i'), (f, a) => `More than ${f(a)}`, (a) => a],
  [new RegExp(`^${NUM}$`), (f, a) => f(a), (a) => a],
];
const num = (x) => Number(String(x).replace(/,/g, ''));
function parseMoney(label) {
  const l = String(label ?? '').trim();
  for (const [re, fmt, rank] of MONEY) {
    const m = l.match(re);
    if (m) return { fmt, rank: rank(num(m[1])), a: num(m[1]), b: m[2] !== undefined ? num(m[2]) : undefined };
  }
  return null;
}

/** The currency of a member's country (ISO alpha-2), or undefined. */
export const currencyOf = (country) => CURRENCY[String(country || '').toUpperCase()];

/**
 * A money range option shown in the member's local currency (issue #43, same rules as the old site's toMoneyRange):
 * "30000 - 49999" -> "₹30,000 – ₹49,999", "up to 30000" -> "Up to ₹30,000", "250000 and above" -> "₹2,50,000 and above".
 */
export function moneyLabel(label, country, locale) {
  const cur = currencyOf(country);
  const p = cur && parseMoney(label);
  if (!p) return label;
  let nf;
  try {
    nf = new Intl.NumberFormat(locale, { style: 'currency', currency: cur, maximumFractionDigits: 0 });
  } catch {
    return label;
  }
  return p.fmt((n) => nf.format(n), p.a, p.b);
}

/** Money options in ascending order (lowest range first), like the old site's sortRange. Left as sent unless every option is a money range. */
export function sortMoney(list) {
  const l = Array.isArray(list) ? list : [];
  const ranks = l.map((o) => parseMoney(o?.label));
  if (!l.length || ranks.some((r) => !r)) return l;
  return l.map((o, i) => [o, ranks[i].rank, i]).sort((x, y) => x[1] - y[1] || x[2] - y[2]).map((x) => x[0]);
}
