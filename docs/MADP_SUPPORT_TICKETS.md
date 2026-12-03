# Automated support tickets with MADP

Members raise tickets on the Support page; MADP's automated support (rule-based, no AI) answers most of them in
seconds from the member's own data and sends the rest to a person in the MADP console. MADP side:
`docs/SUPPORT_AUTOMATION.md` in kunalsharma-ai/MADP (MADP Panel API Contract 1.6.0).

## What this backend serves

| Who calls | Route | Code |
|---|---|---|
| MADP (admin token, like every `/api/v1/admin` route) | `GET /api/v1/admin/support/members/:id/snapshot?survey_ref=` | `app/admin/support.js` (`admin.support.status`) |
| MADP | `POST /api/v1/admin/support/actions` | `app/admin/support.js` (`admin.support.actions`) |
| The member's browser (signed-in member) | `/api/v1/helpdesk/*` | `app/routes/api/Helpdesk.js`, `app/member/helpdesk.js` |

Contract discovery (`GET /api/v1/contract`) now says 1.6.0 and lists both support capabilities.

**Snapshot**: account status, masked e-mail, points balance and the payout threshold (Category), the survey the member
picked (status in MADP's words: complete, screened_out, over_quota, incomplete, invited), what was expected and
credited for it, profile completion and owed profile rewards, the last 90 days of the points ledger and referrals.
This panel has no redemptions, so `redemption` is always null.

**Actions** (one at a time, with an idempotency key kept in `SupportAutoAction`; a repeat returns the first result):

| Action | On this panel |
|---|---|
| `CREDIT_POINTS` | Only for a survey with a completion record, and only what is still owed (survey points minus what the member already has for it). A `support` Rewards row. |
| `CREDIT_BONUS` | Profile completion rewards that are owed (the same Rewards rows the member area credits). |
| `SEND_RESET_LINK`, `RESEND_OTP` | The panel's own password reset / verification e-mail. Adults only: a teen account goes to a person. |
| `UNSUBSCRIBE_EMAILS` | Marketing consent off (with history), as the member's own setting would. |
| `RESEND_VOUCHER`, `REOPEN_REDEMPTION`, `SEND_FRESH_SURVEY_LINK`, `SEND_CHANGE_CONTACT_LINK` | Not on this panel: answers `{ ok: false, detail }` and MADP hands the ticket to a person. |

## Switching the help desk on

The member's browser never calls MADP. This backend calls MADP's Ticket API, signed with the panel's ticket key. Set in
the backend's server environment (never in the repository):

```
MADP_SUPPORT_URL=https://<MADP address>     # no path
MADP_SUPPORT_KEY=<Support settings -> Panel ticket keys in MADP, shown once>
MADP_SUPPORT_PANEL=t2o                      # this panel's code in MADP
```

Without `MADP_SUPPORT_URL` and `MADP_SUPPORT_KEY` the Support page keeps the panel's own tickets (`/api/v1/support`),
exactly as before. With them, the Contact Support tab shows Help Centre search, Raise a ticket, My tickets and the
conversation with "Did this solve it?".

Tests: `test/madpSupport.test.js` (needs MongoDB; MADP is a local fake that checks the signature).
