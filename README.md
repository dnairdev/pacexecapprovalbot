# PACExecApproval

Private, read-only, password-protected dashboard for PAC Executive Circle applicant decisions
(fit pre-approval only: no background-check or red-flag data; PAC’s PCFI identity check and team background check run after a pre-approval). Node 20 + Express, plain HTML/CSS/JS, no build step.

## Views

| View | Source CSV | Rows |
| --- | --- | --- |
| Unreviewed (default) | `exec_circle_revised_decisions_latest.csv`, rows at `App Submitted` | 55 |
| All Decisions | `exec_circle_revised_decisions_latest.csv` | 247 evaluated (already-advanced relationship records excluded) |
| Calibration Audit | `exec_circle_all_approvals_2026-12-01.csv` | 443 (historical benchmark across decided deals) |
| Historical Applicants | `exec_circle_decisions_v8.csv` | 36 |
| BLC Invitees | `blc_invitee_decisions_v8.csv` | 375 |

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
| `ALLOWED_EMAILS` | no | Comma-separated, case-insensitive. Default `diya@proathletecommunity.com`. |
| `SESSION_SECRET` | in production | Random per-process fallback only when `NODE_ENV` is not `production`. |
| `NODE_ENV` | no | `production` enables secure cookies and HSTS. |
| `PORT` | no | Default 3000 (Render sets it). |

## Security

- CSVs in `data/` are loaded server-side only and are never served statically; all data is behind authenticated `/api/*`.
- Signed `httpOnly`, `sameSite=lax` session cookie (`secure` in production / HTTPS), 12-hour lifetime.
- Constant-time password comparison, in-memory login rate limiting (5 failures / 15 min per IP and per email).
- `X-Robots-Tag: noindex, nofollow`, `/robots.txt` disallows everything, strict CSP.
- `/healthz` is the only unauthenticated endpoint besides the sign-in page.

## Updating data

Replace the CSV files in `data/` (keep file names and headers), commit, and push. Render redeploys automatically.

The Unreviewed and All Decisions views read `data/exec_circle_revised_decisions_latest.csv`
(Dec 1 rescore + Dec 2 applications + referral / LinkedIn enrichment). Already-advanced
outbound / relationship records are excluded from evaluation. All Decisions shows Bot Decision
and Confidence side-by-side with PAC Decision (Approved / Denied / Pending, derived from the
current board stage), plus live Bot vs PAC agreement on decided deals. The Lane column shows
only the routing categories defined in PAC’s Executive Circle Qualification Framework:
`WATCH CATEGORY` and `ATHLETE ROUTING` (the Framework section “Athletes and Former Athletes”),
with the specific reason under the pill. Other rows have no lane pill. Auto-Approve Ready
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

PAC overrides: when a `request more_info` hold is later Approved by the PAC team on the deal board, the table shows `approve` with a `PAC OVERRIDE` tag and the drawer preserves the original hold rationale. Stages in the CSV are refreshed from the deal board (read-only).

The **Methodology** tab documents the fit-only scoring rules, the 10-point Auto-Approve Ready gate, the operational
lanes, and accuracy against human PAC decisions.

## Deploy on Render

`render.yaml` defines the `pacexecapprovalbot` web service (Node, starter plan, Virginia). When creating the Blueprint,
set `DASHBOARD_PASSWORD` and `ALLOWED_EMAILS`; `SESSION_SECRET` is generated automatically.
