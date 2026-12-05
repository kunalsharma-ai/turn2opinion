# Automated support tickets with MADP

Members raise tickets on the Support page; MADP's automated support (rule-based, no AI) answers most of them in
seconds from the member's own data and sends the rest to a person in the MADP console. MADP side:
`docs/SUPPORT_AUTOMATION.md` in kunalsharma-ai/MADP (MADP Panel API Contract 1.6.0, and 1.8.0 for the link).

## What this backend serves

| Who calls | Route | Code |
|---|---|---|
| MADP (admin token, like every `/api/v1/admin` route) | `GET /api/v1/admin/support/members/:id/snapshot?survey_ref=` | `app/admin/support.js` (`admin.support.status`) |
| MADP | `POST /api/v1/admin/support/actions` | `app/admin/support.js` (`admin.support.actions`) |
| The member's browser (signed-in member) | `/api/v1/helpdesk/*` | `app/routes/api/Helpdesk.js`, `app/member/helpdesk.js` |

Contract discovery (`GET /api/v1/contract`) now says 1.8.0 and lists the three support capabilities.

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

Nothing to set on this server. MADP links the help desk itself, over the same panel token it already uses for every
other admin route (Panel API Contract 1.8.0, `admin.support.link`):

| Who calls | Route | Code |
|---|---|---|
| MADP (admin token) | `GET /api/v1/admin/support/link` | `app/admin/supportLink.js`: `{linked, source: "madp"\|"env"\|null, madp_url, panel_code, key_last4, linked_at}`, never the key |
| MADP (admin token) | `PUT /api/v1/admin/support/link` with `{madp_url, panel_code, key}` | Stores MADP's address, this brand's code in MADP and the key the help desk signs with (`SupportLink`, one per brand) |

MADP checks the link every few minutes and sends it again when anything differs (a new key, a new address), so the
only step at deploy is: deploy this image, then press **Check contract** on MADP's Panel connections. Within a few
minutes the Contact Support tab shows Help Centre search, Raise a ticket, My tickets and the conversation with "Did
this solve it?". `madp_url` must be https (http only to a local or internal name such as `http://madp-api:4000`).

The member's browser never calls MADP: this backend calls MADP's Ticket API, signed with that key.

**Older set-ups** that put these in the server's environment keep working until MADP links the brand (the link then
wins, and the variables can be removed):

```
MADP_SUPPORT_URL=https://<MADP address>     # no path
MADP_SUPPORT_KEY=<the panel's ticket key from MADP>
MADP_SUPPORT_PANEL=t2o                      # this panel's code in MADP
```

With neither a link nor these, the Support page keeps the panel's own tickets (`/api/v1/support`), exactly as before.

Tests: `test/madpSupport.test.js` (needs MongoDB; MADP is a local fake that checks the signature), including the
link over the token.
