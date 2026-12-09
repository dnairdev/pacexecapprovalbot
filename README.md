# PACExecApproval

Private, read-only, password-protected dashboard for PAC Executive Circle applicant decisions
(fit pre-approval only: no background-check or red-flag data; PAC’s PCFI identity check and team background check run after a pre-approval). Node 20 + Express, plain HTML/CSS/JS, no build step.

## Views

| View | Source CSV | Notes |
| --- | --- | --- |
| Unreviewed (default) | `exec_circle_revised_decisions_latest.csv`, rows still at `App Submitted` | Live review queue |
| All Decisions | `exec_circle_revised_decisions_latest.csv` | All evaluated applicants (already-advanced relationship records excluded) |
| Methodology | — | Scoring rules, auto-approve gate, lanes, and accuracy vs. human PAC decisions |

Click any row for the detail drawer. "Export CSV" downloads the currently filtered view.

## Run locally

```bash
npm ci
DASHBOARD_PASSWORD='choose-a-password' npm start   # http://localhost:3000
```

## Environment variables

| Name | Required | Notes |
| --- | --- | --- |
| `DASHBOARD_PASSWORD` | yes | The server refuses to start without it. |
| `SESSION_SECRET` | in production | Random per-process fallback only when `NODE_ENV` is not `production`. |
| `NODE_ENV` | no | `production` enables secure cookies and HSTS. |
| `PORT` | no | Default 3000 (Render sets it). |

## Security

- CSVs in `data/` are loaded server-side only and are never served statically; all data is behind authenticated `/api/*`.
- Signed `httpOnly`, `sameSite=lax` session cookie (`secure` in production / HTTPS), 12-hour lifetime.
- Any valid email address can sign in with the shared dashboard password. Constant-time password comparison, in-memory login rate limiting (5 failures / 15 min per IP and per email).
- `X-Robots-Tag: noindex, nofollow`, `/robots.txt` disallows everything, strict CSP.
- `/healthz` is the only unauthenticated endpoint besides the sign-in page.

## Updating data

Replace the CSV files in `data/` (keep file names and headers), commit, and push. Render redeploys automatically.

The Unreviewed and All Decisions views read `data/exec_circle_revised_decisions_latest.csv`
(Dec 1 rescore + later applications + referral / LinkedIn enrichment). Already-advanced
outbound / relationship records are excluded from evaluation. `exec_circle_all_approvals_2026-12-01.csv`
is still loaded server-side to enrich those rows (email type, category, title bucket, endorsement,
record source, and application-answer excerpt) and is not shown as its own tab. All Decisions shows Bot Decision
and Confidence side-by-side with PAC Decision (Approved / Denied / Pending, derived from the
current board stage), plus live Bot vs PAC agreement on decided deals. The Lane column shows
only the routing categories defined in PAC’s Executive Circle Qualification Framework:
`WATCH CATEGORY` and `ATHLETE ROUTING` (the Framework section “Athletes and Former Athletes”),
with the specific reason in the row tooltip and the detail drawer. Other rows have no lane pill. Auto-Approve Ready
remains an `AUTO` tag on the Bot Decision, not a lane. Stay Away / Do NOT Solicit is a
deal-board stage and a Framework red flag, not a lane.

Enrichment columns:

| Column | Meaning |
| --- | --- |
| `referrer` | Referrer / endorser consolidated from the Deal Board deal and all associated contacts (`endorsed_by`, `referral_name`, `exec_circle_origin`, endorsement codes) |
| `referral_source` | Where each referral came from, e.g. `Deal: endorsed_by`, `Contact: referral_name`, `Origin: Chip Chat Intro` |
| `linkedin_url` | LinkedIn profile from the Deal Board contact or public web search |
| `linkedin_title` | Current role from public LinkedIn / web search (fit-only: role and scale) |
| `enrichment_status` | `Verified Match`, `Title Updated`, `Not Found`, or `Board Only` |
| `identity_flag` | Lightweight contact note (e.g. two contacts on a deal, or an email domain that differs from a LinkedIn employer). Informational only — PCFI verifies identity downstream, so this never blocks a fit pre-approval. |
| `enrichment_notes` | One-line summary of what the referral fields and web search found |
| `lane` | Doc-defined routing category only: `WATCH CATEGORY` or `ATHLETE ROUTING` (blank otherwise) |
| `lane_reason` | Specific watch-category or athlete-routing reason shown in the row tooltip and detail drawer |
| `lane_original` | Prior operational lane, kept for audit |
| `pac_decision` | PAC Decision derived from current board stage: Approved, Denied, Pending, In pipeline, or Closed |

Binary decisions: every evaluated applicant is `approve` or `deny`; there is no request-more-info outcome. `Borderline` strength is shown as a muted `BORDERLINE` tag next to the pill, and the drawer explains why it was a close call and what to confirm on the call. A blank title caps confidence at 55% Borderline but still picks a lean. Rows that were previously resolved from a request-more-info value keep their prior call in `pre_binary_decision`, `pre_binary_strength`, `pre_binary_confidence_pct` and `pre_binary_reason`.

Watch Category: wealth managers, financial advisors, insurance, agents and athlete representation, real estate, lending and investment-product professionals are never auto-approved and get a filter-line call before approval. This is not request more info and not a deny: the approve or deny call stands on fit. The drawer shows a "Watch Category — filter-line call before approval" section with the exact category, why, the outcome line ("Approve on fit → filter-line call before admission" or "Deny on fit (filter-line call only if PAC wants to reconsider)") and what to confirm on the call; the lane pill tooltip carries the same rule.

Call outlook: Pending borderline close calls carry a `call_outlook` tag (Approve once confirmed / Could flip to approve / Likely stays deny) with a `call_outlook_note` on what to confirm. The CSV value wins; otherwise it is derived from the lean (borderline approve → Approve once confirmed; borderline deny → Likely stays deny, or Could flip to approve when the reason says a call could flip it). The approve or deny call itself is unchanged.

PAC overrides: when the bot leaned deny on a borderline case and the PAC team approved it on the deal board, the table shows `approve` with a `PAC OVERRIDE` tag and the drawer preserves the original rationale. Any other disagreement is shown as a plain mismatch. Stages in the CSV are refreshed from the deal board (read-only).

Endorsed → Qualified Lead: anyone with a named endorser (endorsed_by, referral_name, exec_circle_origin, the endorsement question, or a submitted endorsement code — not the member's own issued code) is set to `approve` (firm) and goes straight to Qualified Lead, overriding fit scoring and any hold or deny. Only Stay Away / Do NOT Solicit overrides an endorsement. The CSV keeps the original call in `pre_endorsement_decision`, `pre_endorsement_strength`, `pre_endorsement_confidence_pct` and `pre_endorsement_reason`, with `endorsed_override`, `endorser` and `endorsement_note`. The table shows an `ENDORSED` tag and the drawer preserves the original fit rationale.

The **Methodology** tab documents the fit-only scoring rules, the 10-point Auto-Approve Ready gate, the operational
lanes, and accuracy against human PAC decisions.

## Deploy on Render

`render.yaml` defines the `pacexecapprovalbot` web service (Node, starter plan, Virginia). When creating the Blueprint,
set `DASHBOARD_PASSWORD`; `SESSION_SECRET` is generated automatically.

## Company & wealth context

The decisions CSV carries four context columns, shown in the drawer's "Company & wealth context" section and included in CSV exports:

- `company_market_cap`: `ticker (company) · cap · as-of date` for public companies, otherwise `Private` (or `Not a company` for schools).
- `company_scale`: for private companies, the best public scale signal (revenue, valuation, funding, or headcount band) with its source, otherwise `Unknown`.
- `net_worth_estimate`: only from a real public source (rich lists, a reported exit price, filings, or press), given as a range with its source, otherwise `Not public`. Never inferred from a title.
- `wealth_sources`: the https URLs used (`;`-separated).

Every Pending row is backfilled; other rows only have `company_market_cap` where the employer is clearly public. These are context for Business Impact and Influence only. Wealth alone is never the reason to approve, and the columns do not change any decision.
