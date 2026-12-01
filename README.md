# PACExecApproval

Private, read-only, password-protected dashboard for PAC Executive Circle applicant decisions
(fit-only: no background-check or red-flag data). Node 20 + Express, plain HTML/CSS/JS, no build step.

## Views

| View | Source CSV | Rows |
| --- | --- | --- |
| Unreviewed (default) | `exec_circle_revised_decisions_2026-12-01.csv`, rows at `App Submitted` | 47 |
| Revised Decisions | `exec_circle_revised_decisions_2026-12-01.csv` | 322 |
| Calibration Audit | `exec_circle_all_approvals_2026-12-01.csv` | 443 |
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

## Deploy on Render

`render.yaml` defines the `pacexecapprovalbot` web service (Node, starter plan, Virginia). When creating the Blueprint,
set `DASHBOARD_PASSWORD` and `ALLOWED_EMAILS`; `SESSION_SECRET` is generated automatically.
