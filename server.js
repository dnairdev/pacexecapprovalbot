'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { parse } = require('csv-parse/sync');
const { identifyDecision, watchFilterLine, watchTooltip } = require('./identify');
const { deriveDecisionReason, reasonKey, BANNED: REASON_BANNED } = require('./reasons');

// ---------------------------------------------------------------------------
// Configuration (fail closed)
// ---------------------------------------------------------------------------
const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = parseInt(process.env.PORT, 10) || 3000;

const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD;
if (!DASHBOARD_PASSWORD) {
  console.error('FATAL: DASHBOARD_PASSWORD is not set. Refusing to start.');
  process.exit(1);
}

let SESSION_SECRET = process.env.SESSION_SECRET;
if (!SESSION_SECRET) {
  if (IS_PROD) {
    console.error('FATAL: SESSION_SECRET is required when NODE_ENV=production. Refusing to start.');
    process.exit(1);
  }
  SESSION_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('SESSION_SECRET not set; using a random per-process secret (non-production only).');
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const COOKIE_NAME = 'pacexec_session';

// ---------------------------------------------------------------------------
// Data loading (server side only; never served statically)
// ---------------------------------------------------------------------------
const DATA_DIR = path.join(__dirname, 'data');
// Latest revised decisions (Dec 1 rescore + Dec 2 applications + referral / LinkedIn enrichment)
const REVISED_FILE = 'exec_circle_revised_decisions_latest.csv';

// Only allow plain https LinkedIn profile links through to the browser.
function safeLinkedIn(v) {
  const t = s(v);
  if (!t) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (!/(^|\.)linkedin\.com$/i.test(u.hostname)) return '';
    u.protocol = 'https:';
    return u.toString();
  } catch (e) {
    return '';
  }
}
function enrichmentFields(r) {
  const title = s(r.stated_title);
  const liTitle = s(r.linkedin_title);
  return {
    referrer: s(r.referrer),
    referral_source: s(r.referral_source),
    linkedin_url: safeLinkedIn(r.linkedin_url),
    linkedin_title: liTitle,
    enrichment_status: s(r.enrichment_status) || 'Board Only',
    identity_flag: s(r.identity_flag),
    enrichment_notes: s(r.enrichment_notes),
    title_enriched: !!liTitle && liTitle.toLowerCase() !== title.toLowerCase(),
    pre_decision: s(r.pre_enrichment_decision),
    pre_strength: s(r.pre_enrichment_strength),
    pre_confidence: num(r.pre_enrichment_confidence_pct),
    pre_lane: s(r.pre_enrichment_lane),
    ...wealthFields(r),
    ...docFields(r),
    ...redFlagFields(r),
  };
}

// Company scale / market cap and public net-worth context (fit context for Business Impact and Influence only).
function safeUrls(v) {
  return s(v).split(/\s*[;,]\s*|\s+/).map((u) => u.trim())
    .filter((u) => /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s<>"']*)?$/i.test(u)).slice(0, 8);
}
// Red-flag report (public sources: criminal, fraud/regulatory, negative press). Blank = not checked yet.
const RED_FLAG_STATUSES = ['Clear', 'Flag', 'Possible match'];
function redFlagFields(r) {
  const v = s(r.red_flag_status).toLowerCase();
  const status = v === 'flag' ? 'Flag' : v.indexOf('possible') === 0 ? 'Possible match' : v === 'clear' ? 'Clear' : '';
  return { red_flag_status: status, red_flag_summary: s(r.red_flag_summary), red_flag_sources: safeUrls(r.red_flag_sources) };
}
// Auto Deny / Auto Approve label and the framework's own wording (CSV is the source; blank = no label / no quote).
// Stored in the easy_label column; older values "Easy Deny"/"Easy Approve" map to the Auto names.
const AUTO_LABEL_MAP = { 'auto deny': 'Auto Deny', 'easy deny': 'Auto Deny', 'auto approve': 'Auto Approve', 'easy approve': 'Auto Approve' };
function docFields(r) {
  const lab = s(r.easy_label || r.auto_label).toLowerCase().replace(/[\s_-]+/g, ' ');
  const easy = AUTO_LABEL_MAP[lab] || '';
  const quotes = s(r.doc_quote).split(/\s*\|\|\s*/).filter(Boolean).map((x) => {
    const i = x.indexOf(' :: ');
    return i < 0 ? { section: '', text: x } : { section: x.slice(0, i).trim(), text: x.slice(i + 4).trim() };
  });
  return { easy_label: easy, doc_quotes: quotes, doc_quote_text: quotes.map((q) => (q.section ? q.section + ': ' : '') + q.text).join(' | ') };
}

function wealthFields(r) {
  const cap = s(r.company_market_cap);
  const scale = s(r.company_scale);
  const isPublic = cap && !/^private$/i.test(cap) && !/^not a company/i.test(cap);
  let company_line = '';
  if (isPublic) company_line = cap;
  else if (cap || scale) company_line = [cap, scale && scale !== 'Unknown' ? scale : (cap ? 'scale unknown' : '')].filter(Boolean).join(' · ');
  return {
    company_market_cap: cap,
    company_scale: scale,
    company_public: !!isPublic,
    company_line,
    net_worth_estimate: s(r.net_worth_estimate),
    wealth_sources: safeUrls(r.wealth_sources),
  };
}

function readCsv(file) {
  const text = fs.readFileSync(path.join(DATA_DIR, file), 'utf8');
  return parse(text, {
    columns: true,
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: false,
  });
}
const s = (v) => (v === undefined || v === null ? '' : String(v).trim());
const num = (v) => {
  const n = parseFloat(s(v));
  return Number.isFinite(n) ? n : null;
};

const GATE_LABELS = {
  1: 'Confidence at least 80%',
  2: 'Senior title',
  3: 'Named organization + company email',
  4: 'Not a watch category',
  5: 'Not practitioner / consultant',
  6: 'Athlete signal handled',
  7: 'Not selling / self-serving',
  8: 'Established / confirmed scale',
  9: 'Sufficient information',
  10: 'Not stay-away / do-not-solicit / duplicate',
};
const GATE_COUNT = 10;

function gateBreakdown(failedList) {
  const failed = new Set(
    s(failedList)
      .split(/[,;\s]+/)
      .map((x) => parseInt(x, 10))
      .filter((n) => n >= 1 && n <= GATE_COUNT)
  );
  const out = [];
  for (let i = 1; i <= GATE_COUNT; i++) {
    out.push({ gate: i, label: GATE_LABELS[i], pass: !failed.has(i) });
  }
  return out;
}

function isRelationshipLane(lane) {
  return /relationship/i.test(s(lane));
}

// Decisions are binary: approve or deny. Borderline is a confidence tag, not a third outcome.
function binaryDecision(decision) {
  const d = s(decision);
  if (/^approv/i.test(d)) return 'Approved';
  if (/^den/i.test(d)) return 'Denied';
  // Any unresolved legacy value (e.g. "Request More Info") leans deny until re-scored.
  return d ? 'Denied' : '';
}
function recOf(decision) {
  return binaryDecision(decision);
}

function pacDecision(stage) {
  const t = s(stage);
  const low = t.toLowerCase();
  if (t === 'App Submitted') return 'Pending';
  if (/exec circle won|won \(merged|verbal committ|decision pending|aligning|qualified lead|meeting scheduled|rescheduling|comped/.test(low)) {
    return 'Approved';
  }
  if (low === 'denied' || low.startsWith('denied') || low === 'stay away' || low === 'do not solicit') {
    return 'Denied';
  }
  if (/outreach|connected|nurture/.test(low)) return 'In pipeline';
  if (/deleted|merged|moved to another/.test(low)) return 'Closed';
  return t ? 'Closed' : '';
}

function pacMatch(rec, pac) {
  if (pac !== 'Approved' && pac !== 'Denied') return '';
  if ((rec === 'Approved' && pac === 'Approved') || (rec === 'Denied' && pac === 'Denied')) return 'Match';
  return 'Diff';
}

// Only the two routing categories defined in the PAC Executive Circle Qualification Framework.
const WATCH_RE = /wealth|financial advisor|insurance|real estate|lending|mortgage|player agency|athlete agency|athlete management|watch category/i;
const ATHLETE_RE = /olympian|\boly\b|national-team|national team|former pro|ex-pro|retired athlete|professional (golf|athlete)|athlete routing|pro athlete/i;

// Athlete Routing is about the applicant being an athlete, not about athletes as clients, investors or audience.
// 1) Trust an explicit athlete-routing call in lane_original (set at scoring time).
// 2) Otherwise require an affirmative routing call in the reason (e.g. "Athlete Routing first (rule 6)") with no
//    negation ("no athlete routing", "athlete routing removed", "not a pro athlete"...), or an OLY post-nominal.
//    Bio keywords like "former NBA player" or "pro athletes" are not used: they often describe clients, investors
//    or contacts. The stored lane column alone is not enough either: older syncs copied the old keyword match into it.
const ATHLETE_AFFIRM_RE = /athlete routing (comes first|first|applies)|goes to athlete routing|routes? (him |her |them )?to athlete\s*\/\s*signature|directed to athlete membership/i;
const ATHLETE_NEG_RE = /\bno athlete routing|athlete routing removed|not (treated as|trigger) athlete routing|does not trigger athlete routing|route to athlete routing only if|so no (athlete )?routing|not a pro (athlete|or national-team athlete)|is amateur,? so/i;

function isAthleteLane(r) {
  const orig = s(r.lane_original || r.orig_lane);
  if (/athlete routing|athletes and former/i.test(orig)) return true;
  const reason = s(r.reason);
  if (ATHLETE_NEG_RE.test(reason)) return false;
  if (/(^|\s)OLY(\s|$)/.test(s(r.name))) return true;
  return ATHLETE_AFFIRM_RE.test(reason);
}

function isWatchLane(r) {
  const orig = s(r.lane_original || r.orig_lane || r.lane);
  const blob = `${s(r.reason)} ${s(r.title)} ${s(r.linkedin_title)} ${s(r.category)}`;
  return /watch category/i.test(orig) || WATCH_RE.test(blob);
}

function displayLane(r) {
  // Doc-defined routing only. Stay Away / Do NOT Solicit is a deal-board stage and a red flag, not a lane.
  // ATHLETE ROUTING is shown only when the applicant is confirmed to be a current or former PROFESSIONAL athlete.
  // That confirmation is a per-person verified flag in the data file (athlete_pro_verified = Yes, with the evidence
  // in athlete_pro_evidence). An upstream "Human Review (Athlete Routing)" tag, a bio keyword, or an athlete
  // answer is only a candidate: without the verified flag there is no pill, and the row is not re-routed to Watch.
  if (r.athlete_pro_verified) return 'ATHLETE ROUTING';
  if (isAthleteLane(r)) return '';
  if (isWatchLane(r)) return 'WATCH CATEGORY';
  return '';
}

function laneReason(r) {
  const lane = r.lane || displayLane(r);
  const blob = `${s(r.reason)} ${s(r.title)} ${s(r.linkedin_title)} ${s(r.name)} ${s(r.organization)} ${s(r.category)}`;
  if (lane === 'WATCH CATEGORY') {
    if (/real estate|realtor|mortgage/i.test(blob)) return 'Real estate professional — filter-line conversation before approval';
    if (/insurance/i.test(blob)) return 'Insurance professional — filter-line conversation before approval';
    if (/wealth|financial advisor|financial adviser|financial consult/i.test(blob)) return 'Wealth manager / financial advisor — filter-line conversation before approval';
    if (/agent|agency|athlete management|player management/i.test(blob)) return 'Agent / athlete management — filter-line conversation before approval';
    return 'Watch category — filter-line conversation before approval';
  }
  if (lane === 'ATHLETE ROUTING') {
    if (r.athlete_pro_evidence) return `Confirmed professional athlete — ${r.athlete_pro_evidence}; directed to Athlete / Signature membership review first`;
    if (/olympian|\boly\b/i.test(blob)) return 'Olympian — directed to Athlete / Signature membership review first';
    if (/national-team|national team/i.test(blob)) return 'National-team athlete — directed to Athlete / Signature membership review first';
    if (/former pro|ex-pro|retired athlete|retired /i.test(blob)) return 'Former professional athlete — may choose Executive Circle or Signature membership';
    if (/pro athlete|professional (golf|athlete)|current .*athlete|athlete routing/i.test(blob)) {
      return 'Current or former professional athlete — directed to Athlete / Signature membership review first';
    }
    return 'Athletes and Former Athletes — directed to Athlete / Signature membership review first';
  }
  return '';
}

const OUTLOOKS = ['Approve once confirmed', 'Could flip to approve', 'Likely stays deny'];
const FLIP_RE = /could flip|would flip|flip to approve|could move to approve|would (be an )?approve if|approve if (he|she|they)|upgrade to approve/i;
function deriveOutlook(row) {
  if (row.recommendation === 'Approved') return OUTLOOKS[0];
  if (FLIP_RE.test(`${row.reason} ${row.enrichment_notes || ''}`)) return OUTLOOKS[1];
  return OUTLOOKS[2];
}

function loadAll() {
  // Loaded only to enrich Unreviewed / All Decisions (email_type, category, title_bucket,
  // endorsed, endorsed_by, record_source, answer_excerpt). Not served as its own view.
  const auditRaw = readCsv('exec_circle_all_approvals_2026-12-01.csv');
  const revisedRaw = readCsv(REVISED_FILE);

  const auditById = new Map(auditRaw.map((r) => [s(r.deal_id), r]));
  const revisedRawEval = revisedRaw.filter((r) => !isRelationshipLane(r.lane) && !isRelationshipLane(r.lane_original));

  const revised = revisedRawEval.map((r) => {
    const a = auditById.get(s(r.deal_id)) || {};
    const origLane = s(r.lane_original) || s(r.lane);
    const row = {
      id: s(r.deal_id),
      deal_id: s(r.deal_id),
      name: s(r.name),
      email: s(r.email),
      organization: s(r.organization),
      industry: s(r.industry) || 'Unknown',
      title: s(r.stated_title),
      stage: s(r.current_board_stage),
      stage_at_scoring: s(r.stage_at_scoring),
      scored_on: s(r.scored_on),
      decision: binaryDecision(r.revised_decision),
      decision_raw: s(r.revised_decision),
      strength: s(r.revised_strength),
      confidence: num(r.revised_confidence_pct),
      auto_approve: s(r.auto_approve_ready) === 'Yes',
      lane_original: origLane,
      lane: s(r.lane),
      change: s(r.decision_change),
      old_decision: s(r.old_decision),
      old_strength: s(r.old_strength),
      old_confidence: num(r.old_confidence_pct),
      reason: s(r.revised_reason),
      athlete_pro_verified: /^(yes|y|true)$/i.test(s(r.athlete_pro_verified)),
      athlete_pro_evidence: s(r.athlete_pro_evidence),
      gates: gateBreakdown(r.gate_criteria_failed),
      gates_failed_count: gateBreakdown(r.gate_criteria_failed).filter((g) => !g.pass).length,
      // enrichment from the calibration audit when the deal appears there
      email_type: s(a.email_type),
      category: s(a.category),
      title_bucket: s(a.title_bucket),
      endorsed: s(a.endorsed),
      endorsed_by: s(a.endorsed_by),
      record_source: s(a.record_source),
      answer_excerpt: s(a.application_answer_excerpt),
      ...enrichmentFields(r),
    };
    row.enrichment_changed = /\(enrichment\)/i.test(row.change);
    row.flipped = /^Flipped/i.test(row.change);
    row.changed = row.change !== '' && !/^Unchanged/i.test(row.change);
    row.borderline = row.strength === 'Borderline' || (row.decision_raw && !/^(approv|den)/i.test(row.decision_raw));
    if (row.borderline && row.strength !== 'Borderline') row.strength = 'Borderline';
    row.recommendation = row.decision;
    row.pre_binary_decision = s(r.pre_binary_decision);
    row.pre_binary_strength = s(r.pre_binary_strength);
    row.pre_binary_confidence = num(r.pre_binary_confidence_pct);
    row.lane = displayLane(row);
    row.lane_reason = laneReason(row);
    row.pac_decision = s(r.pac_decision) || pacDecision(row.stage);
    // Endorsement rule: a named endorser sends the applicant straight to Qualified Lead (Approve, firm).
    // The CSV holds the flipped call; the pre_endorsement_* columns keep the original fit call.
    row.endorsed_override = s(r.endorsed_override) === 'Yes';
    if (row.endorsed_override) {
      row.endorser = s(r.endorser);
      row.endorsement_note = s(r.endorsement_note);
      row.fit_decision = s(r.pre_endorsement_decision) || row.decision;
      row.fit_strength = s(r.pre_endorsement_strength) || row.strength;
      row.fit_confidence = num(r.pre_endorsement_confidence_pct);
      row.fit_reason = s(r.pre_endorsement_reason);
      row.fit_recommendation = recOf(row.fit_decision);
      row.fit_borderline = row.fit_strength === 'Borderline';
      row.recommendation = 'Approved';
      row.override_note = `Endorsed by ${row.endorser} — goes straight to Qualified Lead.`;
      const fitRow = { ...row, decision: row.fit_decision, strength: row.fit_strength, borderline: row.fit_borderline, reason: row.fit_reason || row.reason, recommendation: row.fit_recommendation };
      const ident = identifyDecision(fitRow);
      row.identify = ident ? { ...ident, heading: `Original fit rationale — ${row.fit_recommendation === 'Approved' ? 'approve' : 'deny'}${row.fit_strength && row.fit_strength !== 'Borderline' ? ` (${row.fit_strength.toLowerCase()})` : ''}` } : null;
      row.bot_recommendation = row.fit_recommendation;
      row.pac_override = false;
      row.pac_match = pacMatch(row.recommendation, row.pac_decision);
      return row;
    }
    // Keep the bot's original hold rationale; build it before any PAC override changes the recommendation.
    row.identify = identifyDecision(row);
    row.bot_recommendation = row.recommendation;
    // PAC OVERRIDE only where the bot leaned deny on a borderline case and the PAC team approved.
    row.pac_override = row.borderline && row.recommendation === 'Denied' && row.pac_decision === 'Approved';
    if (row.pac_override) {
      // The PAC team approved a held applicant on the deal board: show approve + PAC OVERRIDE.
      row.recommendation = 'Approved';
      row.auto_approve = false;
      row.override_note = 'Approved by the PAC team on the deal board — overrides the bot’s deny.';
      if (row.identify) row.identify = { ...row.identify, heading: 'Original deny — what the bot saw' };
    }
    row.pac_match = pacMatch(row.recommendation, row.pac_decision);
    return row;
  });

  // Call outlook for Pending borderline close calls: CSV value wins; otherwise derive from the lean.
  for (const row of revised) {
    row.call_outlook = '';
    row.call_outlook_note = '';
  }
  // Auto labels only apply while a deal is still at App Submitted; a PAC decision makes the label moot.
  for (const row of revised) if (row.stage !== 'App Submitted') row.easy_label = '';
  const rawById = new Map(revisedRawEval.map((r) => [s(r.deal_id), r]));
  for (const row of revised) {
    const raw = rawById.get(row.deal_id) || {};
    if (row.stage !== 'App Submitted' || !row.borderline || row.endorsed_override) continue;
    row.call_outlook = s(raw.call_outlook) || deriveOutlook(row);
    row.call_outlook_note = s(raw.call_outlook_note);
  }

  // Watch Category: never auto-approved; filter-line call before approval. The approve/deny call stands on fit.
  for (const row of revised) {
    if (row.lane !== 'WATCH CATEGORY') continue;
    row.watch = watchFilterLine(row, { endorsed: row.endorsed_override });
    row.lane_tooltip = watchTooltip(row);
    if (row.watch && row.watch.category !== 'Watch Category') {
      const label = row.watch.category.replace(/^Watch Category — /, '');
      row.lane_reason = `${label.charAt(0).toUpperCase()}${label.slice(1)} — filter-line call before approval`;
    } else {
      row.lane_reason = 'Watch category — filter-line call before approval';
    }
  }

  // Plain-English reason shown next to every decision. The data file's decision_reason column is used when it was
  // written for the same outcome (decision_reason_key); a blank, stale or hedging-worded value is re-derived.
  for (const row of revised) {
    const raw = rawById.get(row.deal_id) || {};
    const stored = s(raw.decision_reason);
    const key = s(raw.decision_reason_key);
    const usable = stored && (!key || key === reasonKey(row)) && !REASON_BANNED.test(stored);
    row.decision_reason = usable ? stored : deriveDecisionReason(row);
  }

  const unreviewed = revised.filter((r) => r.stage === 'App Submitted');

  return {
    unreviewed,
    revised,
  };
}

const DATA = loadAll();

// ---------------------------------------------------------------------------
// View definitions (columns used for CSV export of the filtered view)
// ---------------------------------------------------------------------------
const REVISED_COLS = [
  ['deal_id', 'Deal ID'], ['name', 'Name'], ['email', 'Email'], ['organization', 'Organization'], ['industry', 'Industry'],
  ['title', 'Title'], ['stage', 'Board Stage'], ['scored_on', 'Scored On'], ['lane', 'Lane'], ['lane_reason', 'Lane Reason'],
  ['decision', 'Decision'], ['recommendation', 'Bot Decision'], ['decision_reason', 'Decision Reason'], ['pac_decision', 'PAC Decision'], ['pac_match', 'Bot vs PAC'], ['pac_override', 'PAC Override'], ['endorsed_override', 'Endorsed → Qualified Lead'], ['endorser', 'Endorser'], ['bot_recommendation', 'Original Fit Call'], ['strength', 'Strength'], ['easy_label', 'Auto Label'], ['confidence', 'Confidence %'],
  ['auto_approve', 'Auto-Approve Ready'], ['gates_failed', 'Gates Failed'],
  ['reason', 'Scoring Notes'], ['athlete_pro_evidence', 'Athlete Pro Evidence'],
  ['referrer', 'Referrer / Endorser'], ['referral_source', 'Referral Source'], ['linkedin_url', 'LinkedIn URL'],
  ['linkedin_title', 'LinkedIn / Web Title'], ['enrichment_status', 'Enrichment Status'], ['identity_flag', 'Contact Note'],
  ['enrichment_notes', 'Enrichment Notes'],
  ['company_market_cap', 'Company Market Cap'], ['company_scale', 'Company Scale'], ['net_worth_estimate', 'Net Worth Estimate'], ['wealth_sources', 'Wealth Sources'], ['doc_quote_text', 'Framework Wording'],
  ['red_flag_status', 'Red Flags'], ['red_flag_summary', 'Red Flag Summary'], ['red_flag_sources', 'Red Flag Sources'],
];
const VIEWS = {
  unreviewed: { title: 'Unreviewed', rows: DATA.unreviewed, cols: REVISED_COLS, kind: 'revised', file: 'unreviewed' },
  revised: { title: 'All Decisions', rows: DATA.revised, cols: REVISED_COLS, kind: 'revised', file: 'all-decisions' },
};

const LANES = [
  'WATCH CATEGORY',
  'ATHLETE ROUTING',
];

function searchText(r) {
  return [r.name, r.email, r.organization, r.industry, r.title, r.deal_id, r.reason, r.decision_reason, r.lane, r.referrer, r.linkedin_title, r.pac_decision, r.red_flag_summary]
    .join(' ').toLowerCase();
}
for (const v of Object.values(VIEWS)) for (const r of v.rows) Object.defineProperty(r, '_q', { value: searchText(r), enumerable: false });

function distinct(rows, key) {
  return [...new Set(rows.map((r) => r[key]).filter(Boolean))].sort();
}

function applyFilters(viewKey, query) {
  const view = VIEWS[viewKey];
  const q = s(query.q).toLowerCase();
  const f = (k) => s(query[k]);
  return view.rows.filter((r) => {
    if (q && !r._q.includes(q)) return false;
    if (f('decision')) {
      const rec = r.recommendation || r.decision;
      if (rec !== f('decision')) return false;
    }
    const en = f('enrich');
    if (en) {
      if (en === 'has_ref' && !r.referrer) return false;
      if (en === 'missing_ref' && r.referrer) return false;
      if (en === 'flagged' && !r.identity_flag) return false;
      if (en === 'title_enriched' && !r.title_enriched) return false;
      if (en === 'enrich_changed' && !r.enrichment_changed) return false;
      if (en === 'endorsed' && !r.endorsed_override) return false;
      if (en === 'borderline' && !r.borderline) return false;
      if ((en === 'autolabel_any' || en === 'easy_any') && !r.easy_label) return false;
      if ((en === 'autolabel_deny' || en === 'easy_deny') && r.easy_label !== 'Auto Deny') return false;
      if ((en === 'autolabel_approve' || en === 'easy_approve') && r.easy_label !== 'Auto Approve') return false;
      if (en === 'outlook_any' && !r.call_outlook) return false;
      if (en === 'outlook_approve' && r.call_outlook !== OUTLOOKS[0]) return false;
      if (en === 'outlook_flip' && r.call_outlook !== OUTLOOKS[1]) return false;
      if (en === 'outlook_deny' && r.call_outlook !== OUTLOOKS[2]) return false;
    }
    if (f('industry') && r.industry !== f('industry')) return false;
    if (f('redflag')) {
      if (f('redflag') === '__none') { if (r.red_flag_status) return false; }
      else if (r.red_flag_status !== f('redflag')) return false;
    }
    if (f('strength') && r.strength !== f('strength')) return false;
    if (view.kind === 'revised') {
      if (f('lane') && r.lane !== f('lane')) return false;
      if (f('match') && r.pac_match !== f('match')) return false;
      const ch = f('change');
      if (ch === '__any') { if (!r.changed) return false; }
      else if (ch === '__flipped') { if (!r.flipped) return false; }
      else if (ch && r.change !== ch) return false;
      if (f('stage') && r.stage !== f('stage')) return false;
    }
    return true;
  });
}

function pct(n, d) {
  return d ? Math.round((1000 * n) / d) / 10 : null;
}

function enrichSummary(rows) {
  return {
    has_referrer: rows.filter((r) => r.referrer).length,
    title_enriched: rows.filter((r) => r.title_enriched).length,
    identity_flagged: rows.filter((r) => r.identity_flag).length,
    enrichment_changed: rows.filter((r) => r.enrichment_changed).length,
    web_enriched: rows.filter((r) => r.enrichment_status && r.enrichment_status !== 'Board Only').length,
  };
}

function summarize(viewKey) {
  const view = VIEWS[viewKey];
  const rows = view.rows;
  const recOf = (r) => r.recommendation || r.decision;
  const approved = rows.filter((r) => recOf(r) === 'Approved').length;
  const denied = rows.filter((r) => recOf(r) === 'Denied').length;
  const borderline = rows.filter((r) => r.borderline).length;
  const base = { total: rows.length, approved, denied, borderline };
  base.outlook = Object.fromEntries(OUTLOOKS.map((o) => [o, rows.filter((r) => r.call_outlook === o).length]));
  if (view.kind === 'revised') {
    base.auto_approve = rows.filter((r) => r.auto_approve).length;
    base.flipped = rows.filter((r) => r.flipped).length;
    base.changed = rows.filter((r) => r.changed).length;
    base.enrichment = enrichSummary(rows);
    const decided = rows.filter((r) => r.pac_decision === 'Approved' || r.pac_decision === 'Denied');
    const matched = decided.filter((r) => r.pac_match === 'Match');
    base.agreement = {
      matched: matched.length,
      decided: decided.length,
      pct: pct(matched.length, decided.length),
      overrides: rows.filter((r) => r.pac_override).length,
      endorsed: rows.filter((r) => r.endorsed_override).length,
      pac_approved: decided.filter((r) => r.pac_decision === 'Approved').length,
      pac_denied: decided.filter((r) => r.pac_decision === 'Denied').length,
    };
  }
  return base;
}

function facetsFor(viewKey) {
  const view = VIEWS[viewKey];
  const rows = view.rows;
  return {
    lanes: LANES.filter((l) => rows.some((r) => r.lane === l)),
    changes: distinct(rows, 'change'),
    stages: distinct(rows, 'stage'),
    industries: distinct(rows, 'industry'),
  };
}

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------
function sha256(x) {
  return crypto.createHash('sha256').update(String(x)).digest();
}
function safeEqual(a, b) {
  // hash both so lengths always match; timingSafeEqual is constant-time
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}
function isValidEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const t = email.trim().toLowerCase();
  if (!t || t.length > 254 || /\s/.test(t)) return false;
  // Practical format check: local@domain with a dot in the domain.
  return /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/i.test(t);
}
function sign(payload) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
}
function makeToken(email) {
  const body = Buffer.from(JSON.stringify({ e: email, x: Date.now() + SESSION_TTL_MS })).toString('base64url');
  return `${body}.${sign(body)}`;
}
function readToken(token) {
  if (!token || typeof token !== 'string') return null;
  const i = token.indexOf('.');
  if (i < 1) return null;
  const body = token.slice(0, i);
  const sig = token.slice(i + 1);
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p || typeof p.e !== 'string' || typeof p.x !== 'number' || p.x < Date.now()) return null;
    if (!isValidEmail(p.e)) return null;
    return { email: p.e.trim().toLowerCase() };
  } catch (_) {
    return null;
  }
}
function parseCookies(header) {
  const out = {};
  String(header || '')
    .split(';')
    .forEach((part) => {
      const i = part.indexOf('=');
      if (i < 0) return;
      const k = part.slice(0, i).trim();
      if (!k) return;
      try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch (_) { /* ignore */ }
    });
  return out;
}
function cookieOptions(req, maxAge) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD || req.secure,
    path: '/',
    maxAge,
  };
}

// in-memory login rate limiting (per IP and per email)
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;
const failures = new Map(); // key -> {count, first}
function failKey(k) {
  const now = Date.now();
  const e = failures.get(k);
  if (!e || now - e.first > FAIL_WINDOW_MS) return null;
  return e;
}
function isLimited(keys) {
  return keys.some((k) => {
    const e = failKey(k);
    return e && e.count >= MAX_FAILS;
  });
}
function recordFail(keys) {
  const now = Date.now();
  for (const k of keys) {
    const e = failKey(k);
    if (e) e.count += 1;
    else failures.set(k, { count: 1, first: now });
  }
}
function clearFails(keys) {
  keys.forEach((k) => failures.delete(k));
}
setInterval(() => {
  const now = Date.now();
  for (const [k, e] of failures) if (now - e.first > FAIL_WINDOW_MS) failures.delete(k);
}, 5 * 60 * 1000).unref();

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  );
  if (IS_PROD) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
});

app.get('/healthz', (req, res) => res.status(200).type('text/plain').send('OK'));
app.get('/favicon.ico', (req, res) => res.status(204).end());
app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));

app.use((req, res, next) => {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  req.user = readToken(token);
  next();
});

function requireAuth(req, res, next) {
  if (req.user) return next();
  res.setHeader('Cache-Control', 'no-store');
  if (req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'Authentication required' });
  return res.redirect(302, '/login');
}

const PUBLIC = path.join(__dirname, 'public');
const sendPublic = (file, type) => (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.type(type).sendFile(path.join(PUBLIC, file));
};

// public assets (sign-in page only)
app.get('/login', (req, res, next) => (req.user ? res.redirect(302, '/') : next()), sendPublic('login.html', 'html'));
app.get('/styles.css', sendPublic('styles.css', 'css'));
app.get('/login.js', sendPublic('login.js', 'js'));

// authenticated app shell
app.get('/', requireAuth, sendPublic('app.html', 'html'));
app.get('/app.js', requireAuth, sendPublic('app.js', 'js'));

app.use('/api', express.json({ limit: '4kb' }));

app.post('/api/login', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const email = s(body.email).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  const ip = req.ip || 'unknown';
  const keys = [`ip:${ip}`, `em:${email}`];

  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }
  if (isLimited(keys)) {
    res.setHeader('Retry-After', String(Math.ceil(FAIL_WINDOW_MS / 1000)));
    return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  }
  const pwOk = safeEqual(password, DASHBOARD_PASSWORD);
  if (!pwOk) {
    recordFail(keys);
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  clearFails(keys);
  res.cookie(COOKIE_NAME, makeToken(email), cookieOptions(req, SESSION_TTL_MS));
  return res.json({ ok: true, email });
});

app.post('/api/logout', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.clearCookie(COOKIE_NAME, { ...cookieOptions(req), maxAge: undefined });
  res.json({ ok: true });
});

app.use('/api', requireAuth);
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/api/me', (req, res) => res.json({ email: req.user.email }));

app.get('/api/views', (req, res) => {
  res.json(
    Object.entries(VIEWS).map(([key, v]) => ({ key, title: v.title, count: v.rows.length, summary: summarize(key) }))
  );
});

function getView(req, res) {
  const v = VIEWS[req.params.view];
  if (!v) {
    res.status(404).json({ error: 'Unknown view' });
    return null;
  }
  return v;
}

app.get('/api/views/:view', (req, res) => {
  const v = getView(req, res);
  if (!v) return;
  const rows = applyFilters(req.params.view, req.query);
  res.json({
    key: req.params.view,
    title: v.title,
    kind: v.kind,
    total: v.rows.length,
    count: rows.length,
    summary: summarize(req.params.view),
    facets: facetsFor(req.params.view),
    rows,
  });
});

function csvCell(value) {
  let t = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; // neutralize spreadsheet formulas
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

app.get('/api/export/:view', (req, res) => {
  const v = getView(req, res);
  if (!v) return;
  const rows = applyFilters(req.params.view, req.query);
  const lines = [v.cols.map(([, label]) => csvCell(label)).join(',')];
  for (const r of rows) {
    lines.push(
      v.cols
        .map(([key]) => {
          if (key === 'gates_failed') return csvCell(r.gates.filter((g) => !g.pass).map((g) => g.gate).join(' '));
          if (Array.isArray(r[key])) return csvCell(r[key].join(' ; '));
          if (typeof r[key] === 'boolean') return csvCell(r[key] ? 'Yes' : 'No');
          return csvCell(r[key]);
        })
        .join(',')
    );
  }
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="pacexec-${v.file}-${stamp}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((req, res) => {
  if (!req.user) return res.status(404).type('text/plain').send('Not found');
  return res.status(404).type('text/plain').send('Not found');
});

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Bad request' });
  console.error('Unhandled error:', err && err.message);
  res.status(500).json({ error: 'Server error' });
});

app.listen(PORT, () => {
  console.log(`PACExecApproval listening on port ${PORT} (${IS_PROD ? 'production' : 'development'}); ` +
    `rows: unreviewed=${DATA.unreviewed.length} revised=${DATA.revised.length}`);
});
