# Backend dependencies (not built)

Round 15 changed no backend code. Everything in the member area and the new registration flow uses
APIs that already exist. The items below are things the design would use if the API offered them.
Today each one is handled on the device or hidden.

| # | Need | What the frontend does today | Backend change that would enable it |
| --- | --- | --- | --- |
| 1 | Redeem points | "Redeem" links to the existing My account page, and only once the payout milestone is reached | A redemption endpoint (choose method, amount, confirm) |
| 2 | Pending points | Not shown. Only earned, redeemed and total are shown. | `pendingPoints` on `GET /me/points` |
| 3 | Notification read/unread | Read state is kept on the device (`t2o_member_read_alerts`) | A `read` flag on alerts, plus `PATCH /alerts/:id` |
| 4 | Appearance, sound and language on every device | Stored on the device only | A preferences field on the user, e.g. `PATCH /me {preferences}` |
| 5 | Achievements | Derived from real data on the device (first survey, profile complete, 10 surveys, quality 90 %, first referral, payout milestone, 50 surveys) | An achievements store, if badges should be awarded or counted server-side |
| 6 | Referral rewards | The page says rewards follow the programme rules. No amount is promised. | Crediting points when a referred member qualifies |
| 7 | Invite email | Uses `POST /me/invite` as is | The invite email links to `/?ref=` but registration reads `?ref=…&signup`. Its subject line should also be checked. |
| 8 | Support tickets | Links to the existing support page | The support ticket email goes to a test Gmail address. It should go to the support inbox. |
| 9 | Remove profile photo | Sends `PUT /me {profilePicture: null}`. Not verified against the API. | Confirm that `null` clears the photo, or add a delete call |
| 10 | Password before email check | Kept as is. Email is confirmed first, then the password is set. | Accepting a password at `PUT /user` would need a backend change, so the flow keeps the email step |
| 11 | More Professional sign-up fields | Only questions that already exist in the profile bank are offered (`empstat`, `industry`, `add-seniority`) | New answer keys, if more are wanted |
| 12 | Consent record details | `PUT /me {terms}` stores the consent ids only (the same as the agreement pages) | Store version, time and IP per consent, as is already done for Teens |
| 13 | Quality score history | The Quality page shows the current score and an honest “history isn’t recorded yet” state | A dated score history, e.g. `GET /me/quality-history` |
| 14 | Referral participation | The referral journey shows Invited, Joined and Activated. Participated and Reward are labelled “Not shown yet” and “Programme rules”. | A per-referral survey count and reward status |

## Engagement features (Round 17)

These are built as full UI with preview data (`data/engage.js`). On the live site each one is
switched off by `engageOn(id)` and renders nothing, so members never see a feature that cannot work.
When an API ships: add an adapter in `data/source.js`, have `engageData()` read it, and add the id to
`LIVE` in `data/engage.js`. Instant alerts by WhatsApp is the one exception: it already works through
the existing communication-methods answer.

| # | Feature (`id`) | Who | What the frontend does today | Backend change that would enable it |
| --- | --- | --- | --- | --- |
| 15 | Daily streak (`streak`) | All | Preview only. Shows the last 7 days, best streak and a "claim bonus" button. | Record one qualifying action per day (survey opened or poll vote), return `{days, best, week[7], bonus, claimedToday}`, and credit the bonus points on claim |
| 16 | Quick Opinion polls (`polls`) | All | Preview only. One-tap vote, then animated results. The vote is kept on the device. | Poll storage per audience (Consumer, Professional, Teen), one vote per member, `POST /polls/:id/vote` and live result totals |
| 17 | Your impact stories (`stories`) | All | Preview only. Cards that link a survey to a change a brand made. | A small content store of approved stories (survey, change, date, audience), edited by the research team |
| 18 | Monthly goal bonus (`goal`) | All | Progress is real (this month's completed surveys from the activity feed). Target and bonus are preview values. | A monthly target per member type and crediting the bonus once when it is reached |
| 19 | Push notifications (`push`) | Consumer, Professional | Preview only, the toggle is kept on the device. WhatsApp is live through `communication-methods`. Teens get email and dashboard only. | Web push subscription storage and sending a push when a well-matched survey opens. WhatsApp sending for new matches also needs to be confirmed on the backend. |
| 20 | Gem tiers Bronze to Diamond (`tiers`) | Consumer | The tier is computed on the device from completed surveys (0 / 5 / 15 / 30 / 60). Perks are listed but not applied. | Tier stored on the member, plus the perks themselves: tier-based survey targeting and faster redemption |
| 21 | Product testing (`tests`) | Consumer | Preview only. Product cards with an Apply button. | Product test campaigns, applications, selection and shipping status |
| 22 | Lucky spin and prize draws (`spin`) | Consumer | Preview only. One spin per completed profile; the result is picked on the device. | Server-side spin allowance and prize choice (never on the device), crediting the prize, and written prize-draw rules checked by legal for each country |
| 23 | Referral leaderboard (`leaderboard`) | Consumer | Preview only. Monthly podium plus the member's rank. Only first names and an initial are shown. | Monthly qualified-referral counts with privacy-safe names, prize rules and prize crediting |
| 24 | Expert badges by industry (`experts`) | Professional | Preview only. Gold / Silver / Bronze per industry with what each level unlocks. | Studies completed per industry, badge levels, and invitations to paid interviews and focus groups for qualifying members |
| 25 | Anonymous benchmark report (`benchmark`) | Professional | Preview only. The member's answers next to peer averages. | Aggregated peer results by industry and company size, with a minimum group size so no one can be identified |
| 26 | Charity donations (`donate`) | Professional | Preview only. Three causes and an amount slider, open from 500 points. | A donation redemption type, a list of partner charities and donation receipts |
| 27 | LinkedIn certificates (`certs`) | Professional | Preview only. The "Add to LinkedIn" button uses LinkedIn's public add-to-profile link. | Certificate records with an id and a public verification page the LinkedIn entry can point to |
| 28 | Teen learning badges (`learning`) | Teen | Preview only. Short lessons; reading one earns the badge on the device. | Store earned learning badges per Teen |
| 29 | Season challenges (`season`) | Teen | Preview only. A season with three challenges and progress. | Seasons, challenges, progress tracking and points for completed challenges |
| 30 | Teen-only polls (`polls`) | Teen | Same as item 16, shown with a Teen-only label. | Polls limited to Teen members, results shared back only to Teens |
| 31 | Guardian summary email (`summary`) | Teen | Preview only. Shows what the guardian receives: totals only, never answers. | A weekly or monthly summary email to the consenting guardian, and a way for the guardian to change how often |
| 32 | Guardian-approved gift cards (`giftcards`) | Teen | Preview only. Teens pick a gift card (no cash), the request waits for the guardian. | A gift card catalogue, a redemption request, a guardian approval email with Yes / No (like the consent email), and delivery once approved |

## Section-page engagement (Round 18)

Built in `components/Grow.jsx`. Features marked **Live** use only data the site already has, or keep
the member's choice on their device, so they show on the live site today. The rest are preview only
(hidden by `engageOn`) until their API exists.

| # | Feature (`id`) | Page | Status today | Backend change that would enable it |
| --- | --- | --- | --- | --- |
| 33 | Savings goal (`savings`) | Rewards | **Live.** The goal is kept on the device (`t2o_member_goal`), and the survey countdown uses the member's average points per survey. | Optional: store the goal on the member so it follows them across devices |
| 34 | Points forecast (`forecast`) | Rewards | **Live.** Uses points earned per week over the last 8 weeks. | None |
| 35 | Bonus weekends and double-points surveys (`bonus`) | Rewards, dashboards | Preview only: a banner with a live countdown | Bonus campaigns (multiplier, start, end, eligible surveys) and crediting the extra points |
| 36 | Points expiry reminders (`expiry`) | Rewards | Preview only | Only if points are given an expiry rule: the next expiring amount and date, plus a reminder email |
| 37 | Score boosters (`boosters`; estimates `boostPts`) | Quality score | **Live** task list (open profiles, phone number, unfinished surveys, practice). The "+N" score estimates are preview only. | The real effect of each task on the quality score |
| 38 | Monthly quality report card (`report`) | Quality score | Preview only. The live site keeps the "history isn't recorded yet" state. | Monthly score snapshots (see item 13) and completed and screened-out counts per month |
| 39 | Attention-check practice (`practice`) | Quality score | **Live.** Nothing is sent or scored. | None |
| 40 | Trusted Member badge at 180+ (`trusted`) | Quality score | Preview only | A Trusted flag and priority targeting for invites |
| 41 | Share cards: WhatsApp, Instagram story, QR (`share`) | Referrals | **Live.** The QR code is generated in the browser (`components/qr.js`, no library), and the story image is drawn on a canvas. | None |
| 42 | Referral milestones at 1, 3, 5 and 10 friends (`refMilestones`) | Referrals | Preview only. Not shown to Teens. | Milestone rules and crediting (see items 6 and 14) |
| 43 | Nudge a friend (`nudge`) | Referrals | Preview only. Not shown to Teens. | Whether a referred friend has completed a survey, plus a rate-limited reminder email |
| 44 | Teen invites with guardian OK (`teenInvite`) | Referrals | **Live.** Share buttons stay disabled until the Teen confirms a guardian said OK. There are no rewards and no milestones. | None. A guardian-side approval could be added later. |
| 45 | Year in review (`wrapped`) | Activity | **Live**, from the activity feed. The impact line shows only when impact stories exist (item 17). | None |
| 46 | Activity heatmap (`heatmap`) | Activity | **Live**, from the activity feed | None |
| 47 | Category filter and screen-out explainer (`screenout`) | Activity | **Live.** The category comes from `survey.surveyCategory` when the response API includes it; otherwise the filter hides itself. | Include `survey.surveyCategory` in `POST /api/v1/response` results, if it is not already there |
| 48 | Member level card download (`levelcard`) | My account | **Live.** Shows first name and last initial only. | None |
| 49 | Profile freshness (`freshness`) | My account | Preview only | A last-updated date per profile in `POST /api/v1/profile` |
| 50 | Linked accounts, Google and phone (`linked`) | My account | Preview only | Google sign-in and phone (OTP) login linked to the member |
| 51 | Survey preferences (`prefs`) | Settings | Preview only | Store preferred length, topics to avoid and best time, and use them in survey matching |
| 52 | Quiet hours and digest (`quiet`) | Settings | Preview only | Store them and have email, WhatsApp and push sending respect them |
| 53 | Data and privacy centre (`datacentre`; full copy `dataFull`) | Settings | **Live**: who-sees-what, plus a JSON download of the account data the page already holds. "Full copy with answers" is preview only. | A full data-export request that includes survey answers |

## Round 19: Profiles and Surveys pages

Both pages run on existing endpoints (see README, "APIs used"). Nothing new is required; these are
points to confirm or small improvements:

| # | Item | Status today | Backend change |
| --- | --- | --- | --- |
| 54 | Profile and survey answers | **Live** on `POST /api/v1/question`, `/api/v1/option`, `/api/v1/validation`, `POST /api/v1/me`, `PATCH /api/v1/me/profile` | None |
| 55 | Opening and finishing a survey | **Live** on `PUT` / `PATCH /api/v1/me/survey` | None |
| 56 | Phone format | Saved as digits with country code (for example `919810012345`), the format `react-phone-input-2` sends today | Confirm the format |
| 57 | Money ranges (`isMoney`) | Labels like `300001 - 600000`, `up to 30000`, `250000 and above`, `Less than 500` are shown in the member's currency (country list as the old site) and sorted lowest first; hours, minutes, percentages and labels that already carry a symbol are shown as sent | None |
| 58 | Kingdom buildings | One building per profile on `GET /api/v1/profile`, raised when its status reaches 100. Treasury shows the real points and quality score | None |
| 59 | Survey feedback column (`svfeedback`) | Preview only (gem rating kept on the device) | An endpoint to store a 1-5 rating and comment per response |
| 60 | Profile length | Minutes shown as questions ÷ 7 | Optional: a real median time per profile |
| 61 | Sequential unlocking (v6) | Done in the browser from profile status: surveys open one at a time after Basic + Educational | Optional: enforce the same order on the server if members must not open a later profile by direct API call |
| 62 | Survey order | The order `GET /api/v1/profile` returns | Optional: an explicit display order per profile |

The live site also needs one routing change: see `README.md`, "Going live needs one gateway rule".

## Round 20: approved consent pages (Consumer v1.1.0, Professional v1.0.0, Teen v1.1.0)

The three delivered consent packages now are the Consent & Terms step of Consumer and Professional registration
and the guardian's consent part of `/parent-consent/`. Saving uses the same calls as before, so nothing new is stored:

| # | Item | Status today | Backend change |
| --- | --- | --- | --- |
| 63 | Consumer / Professional choices | **Live**: the ids of the boxes ticked go to `PUT /api/v1/me { terms }` (earlier records kept, this agreement's ids replaced) | None |
| 64 | Teen guardian consent | **Live**: `PUT /api/v1/user/parent-consent/:user` with `termsRead`, `declaration` and `selections` (participation, privacy, contact required; studyContact, recording, sensitive optional) | None |
| 65 | The package's consent record (record id, terms version, sections opened, language, time zone, timestamp per choice) | Shown to the member as their receipt, **not stored**: the API keeps only the ticked ids | A field or table to keep the full record if Legal needs it as evidence |
| 66 | Declining the agreement | Consumer / Professional: the account is closed with `DELETE /api/v1/me` (as before). Teen: the guardian's "No" path is unchanged | None |
| 67 | Legal text | Kept exactly as delivered. It names the legal operator and uses "minor" inside the legal clauses; Legal should confirm the operator name, effective dates and versions before launch | Legal review |

## Round 21: Help centre (`/member/help/`)

Help is a new member page (sidebar, header "?" button, phone bottom bar, phone menu and Jump to). It has
searchable FAQs and step-by-step guides for every feature, tailored to Consumer, Professional and Teen, and
"Still need help? Ask us" with a topic list ending in **Other**. Queries use the existing support-ticket API,
with the same request shapes as the old `/member/support` page, which Help replaces.

| # | Item | Status today | Backend change |
| --- | --- | --- | --- |
| 68 | Raise a query | **Live**: while `GET /api/v1/helpdesk/status` says enabled (MADP linked), `POST /api/v1/helpdesk/tickets { category, message }` (MADP automation first, then the team's Ticket desk); otherwise `PUT /api/v1/support { subject, description, category: <topic>, department: "member-help", priority: "normal", tags: ["help-centre", <type>] }` | None |
| 69 | My queries | **Live**: help desk tickets from `GET /api/v1/helpdesk/tickets` (thread `GET /api/v1/helpdesk/tickets/:no`) while linked, plus `POST /api/v1/support { "issueRaisedBy.email": <member email> }` (same filter as the old page), replies from `GET /api/v1/support/:id/reply` | None |
| 70 | Ticket emails | The "ticket created" email to the member is sent to a **hard-coded test Gmail address** in `backend/app/routes/api/Support.js`, not to the member (the member's address is commented out). Help tells members the reply comes by email | Send to `issueRaisedBy.email` before launch |
| 71 | Ticket privacy | `GET /api/v1/support`, `POST /api/v1/support` with any filter and `GET /api/v1/support/:id` return any member's tickets to any signed-in user | Limit members to their own tickets (admins excepted) |
| 72 | Member replies on a ticket | Not offered: `PUT /api/v1/support/:id/reply` sets the ticket status from the body, so a member reply without a status would clear it. Members raise a new query instead | Optional: a member reply endpoint that keeps the status |
| 73 | "Was this helpful?" votes on answers | Shown on the page only, not stored | Optional: an endpoint to count votes per answer |
| 74 | Answers about features not live yet (gift cards for Teens, donations, certificates, guardian summary) | Hidden automatically until the feature is switched on in `data/engage.js` | None |

Going live: add `/member/help/` to the gateway rule in `README.md`. `/member/support` can redirect to `/member/help/#help-ask`.

## Round 22: live points, compact heroes, 100% profiles

Every section hero now greets the member by name and shows live points and quality score; the header pills
count up and show "+N" whenever a number goes up. The member area refreshes `/me` quietly after each finished
profile or survey, so the numbers move as soon as the backend changes them.

| # | Item | Status today | Backend change |
| --- | --- | --- | --- |
| 75 | Points for completing a profile | The backend awards **no points** when a profile reaches 100%, so the header and hero only move when the balance from the API changes. The preview adds 50 points per finished profile to show the animation | Award points on profile completion (amount per profile) if wanted |
| 76 | Points for a finished internal survey | The thank-you card shows "+N points" from the survey's `points`; the balance moves once the backend credits it | None (credit as today) |
| 77 | Profile completion | Hidden follow-up questions are now saved as empty answers when a page is passed, matching `Profile.js status()`, so every profile can reach 100% | None |

## Round 23: payment methods in My account

"Manage payment methods" used to leave the new member area for the old `/member/myaccount` page (and in the preview it only showed a note). Payment methods now live on My account (`/member/profile/#payments`).

| # | Item | Status today | Backend change |
| --- | --- | --- | --- |
| 78 | Payment methods | **Live**, same calls as the old page: `GET /api/v1/option/payment-method`, `POST /api/v1/me { questions: [payment-method-*] }`, `PATCH /api/v1/me/answer { <key>: value }` and `payment-method-primary` | None |

## Round 23: real reward sync (small backend change)

Kunal's redesign brief asked for real, server-backed reward sync. Item 75 above is now done in the backend.

| # | Item | Status | Change |
| --- | --- | --- | --- |
| 79 | Profile completion points | **Done**. `PATCH /api/v1/me/profile` credits each profile that reaches 100% once, using the profile's own `points` (default 50), as a `Rewards` row `{ category: "profile", remarks: <slug> }`. Upsert with `$setOnInsert` and a unique partial index, so repeats, edits and two tabs never double credit. The response `data` lists the profiles credited by that save | `backend/app/utils/profileRewards.js`, `routes/api/Me.js`, `model/Rewards.js`, tests in `backend/test/profileRewards.test.js` |
| 80 | Balance | `GET /api/v1/me/points` adds `rewardPoints` (credited Rewards) to `totalPoints`. A member with no completed survey gets 0 instead of an error | Same files |
| 81 | Earning history | `GET /api/v1/me/rewards` returns the credited history (was hard-coded zeros) | Same files |
| 82 | Survey completion ownership | `PATCH /api/v1/me/survey` only completes the caller's own response | `routes/api/Me.js` |
| 83 | Quality score | No rule changes it per profile or survey today (`User.qualityScore` is only set by staff). The UI refreshes it after every reward but no longer promises "+1 quality" | Optional: a quality rule, if wanted |
| 84 | Members who finished profiles before this change | Credited on their next profile save (any page) | Optional: a one-off backfill script |
