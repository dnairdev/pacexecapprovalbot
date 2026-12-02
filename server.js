'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { parse } = require('csv-parse/sync');
const { identifyDecision } = require('./identify');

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

// Audit file lists failed gates by text ("G2 senior title; G9 thin info") for gates 2-10.
function gatesFromText(text) {
  const failed = [];
  s(text)
    .split(';')
    .forEach((part) => {
      const m = /^G(\d+)/.exec(part.trim());
      if (m) failed.push(parseInt(m[1], 10));
    });
  const set = new Set(failed);
  const out = [];
  for (let i = 2; i <= GATE_COUNT; i++) out.push({ gate: i, label: GATE_LABELS[i], pass: !set.has(i) });
  return out;
}


function isRelationshipLane(lane) {
  return /relationship/i.test(s(lane));
}

function recOf(decision, strength) {
  return s(strength) === 'Borderline' ? 'Request more info' : s(decision);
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

function isAthleteLane(r) {
  const orig = s(r.lane_original || r.orig_lane || r.lane);
  const blob = `${s(r.reason)} ${s(r.title)} ${s(r.name)} ${s(r.linkedin_title)}`;
  return /athlete routing|athletes and former/i.test(orig) || ATHLETE_RE.test(blob);
}

function isWatchLane(r) {
  const orig = s(r.lane_original || r.orig_lane || r.lane);
  const blob = `${s(r.reason)} ${s(r.title)} ${s(r.linkedin_title)} ${s(r.category)}`;
  return /watch category/i.test(orig) || WATCH_RE.test(blob);
}

function displayLane(r) {
  // Doc-defined routing only. Stay Away / Do NOT Solicit is a deal-board stage and a red flag, not a lane.
  if (isAthleteLane(r)) return 'ATHLETE ROUTING';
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

function loadAll() {
  const auditRaw = readCsv('exec_circle_all_approvals_2026-12-01.csv');
  const revisedRaw = readCsv(REVISED_FILE);
  const v8Raw = readCsv('exec_circle_decisions_v8.csv');
  const blcRaw = readCsv('blc_invitee_decisions_v8.csv');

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
      title: s(r.stated_title),
      stage: s(r.current_board_stage),
      stage_at_scoring: s(r.stage_at_scoring),
      scored_on: s(r.scored_on),
      decision: s(r.revised_decision),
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
    row.recommendation = row.strength === 'Borderline' ? 'Request more info' : row.decision;
    row.lane = displayLane(row);
    row.lane_reason = laneReason(row);
    row.pac_decision = s(r.pac_decision) || pacDecision(row.stage);
    // Keep the bot's original hold rationale; build it before any PAC override changes the recommendation.
    row.identify = identifyDecision(row);
    row.bot_recommendation = row.recommendation;
    row.pac_override = row.recommendation === 'Request more info' && row.pac_decision === 'Approved';
    if (row.pac_override) {
      // The PAC team approved a held applicant on the deal board: show approve + PAC OVERRIDE.
      row.recommendation = 'Approved';
      row.auto_approve = false;
      row.override_note = 'Approved by the PAC team on the deal board — overrides the initial request more_info hold.';
      if (row.identify) row.identify = { ...row.identify, heading: 'Original hold — what the bot wanted to verify' };
    }
    row.pac_match = pacMatch(row.recommendation, row.pac_decision);
    return row;
  });

  const unreviewed = revised.filter((r) => r.stage === 'App Submitted');
  const revisedEvalById = new Map(revised.map((r) => [r.deal_id, r]));

  const audit = auditRaw.map((r) => {
    const rv = revisedEvalById.get(s(r.deal_id));
    return {
      id: s(r.deal_id),
      deal_id: s(r.deal_id),
      name: s(r.name),
      email: s(r.email),
      organization: s(r.organization),
      title: s(r.title),
      title_bucket: s(r.title_bucket),
      stage: s(r.board_stage),
      outcome_group: s(r.outcome_group),
      email_type: s(r.email_type),
      category: s(r.category),
      endorsed: s(r.endorsed),
      endorsed_by: s(r.endorsed_by),
      record_source: s(r.record_source),
      duplicate_email: s(r.duplicate_email),
      bot_decision: s(r.bot_decision),
      bot_confidence: num(r.bot_confidence_pct),
      gate1: s(r.gate1_conf80),
      v2_pass: s(r.v2_gates_2to10_pass) === 'Yes',
      v21_pass: s(r.recommended_gates_2to10_pass) === 'Yes',
      v2_failed: s(r.v2_gates_failed),
      v21_failed: s(r.recommended_gates_failed),
      v2_gates: gatesFromText(r.v2_gates_failed),
      v21_gates: gatesFromText(r.recommended_gates_failed),
      answer_excerpt: s(r.application_answer_excerpt),
      // revised decision (when available) — rv is already a mapped row
      decision: rv ? s(rv.decision) : '',
      strength: rv ? s(rv.strength) : '',
      confidence: rv ? rv.confidence : null,
      auto_approve: rv ? !!rv.auto_approve : false,
      lane: rv ? s(rv.lane) : '',
      lane_reason: rv ? s(rv.lane_reason) : '',
      change: rv ? s(rv.change) : '',
      old_decision: rv ? s(rv.old_decision) : '',
      old_strength: rv ? s(rv.old_strength) : '',
      old_confidence: rv ? rv.old_confidence : null,
      reason: rv ? s(rv.reason) : '',
      gates: rv ? (rv.gates || []) : [],
      ...(rv ? {
        referrer: rv.referrer,
        referral_source: rv.referral_source,
        linkedin_url: rv.linkedin_url,
        linkedin_title: rv.linkedin_title,
        enrichment_status: rv.enrichment_status,
        identity_flag: rv.identity_flag,
        enrichment_notes: rv.enrichment_notes,
        title_enriched: rv.title_enriched,
        pre_decision: rv.pre_decision,
        pre_strength: rv.pre_strength,
        pre_confidence: rv.pre_confidence,
        pre_lane: rv.pre_lane,
      } : enrichmentFields({})),
      recommendation: rv ? rv.recommendation : '',
      pac_override: rv ? !!rv.pac_override : false,
      override_note: rv ? rv.override_note || '' : '',
      bot_recommendation: rv ? rv.bot_recommendation : '',
      identify: rv ? rv.identify : null,
    };
  });

  const mapV8 = (list, prefix) =>
    list.map((r, i) => ({
      id: `${prefix}-${i}`,
      name: s(r.name),
      email: s(r.email),
      organization: s(r.organization),
      title: s(r.stated_title),
      credential: s(r.credential),
      in_scope_group: s(r.in_scope_group),
      watch_category: s(r.watch_category),
      contribution: s(r.contribution),
      influence: s(r.influence),
      network: s(r.network),
      business_impact: s(r.business_impact),
      experience: s(r.experience),
      weighted_score: num(r.weighted_score),
      fit_signals: s(r.fit_raising_signals),
      athlete_routing: s(r.athlete_routing),
      framework_outcome: s(r.framework_outcome),
      decision: s(r.final_decision),
      strength: s(r.borderline).toLowerCase() === 'yes' ? 'Borderline' : 'Firm',
      confidence: num(r.confidence_pct),
      reason: s(r.rationale),
      discovery_needs: s(r.discovery_call_needs),
      change_from_v7: s(r.change_from_v7),
      flipped: s(r.decision_flipped_from_v7).toLowerCase() === 'yes',
      recommendation: (s(r.borderline).toLowerCase() === 'yes' ? 'Request more info' : s(r.final_decision)),
      // NOTE: the red_flags column is intentionally not loaded (fit-only dashboard)
    })).map((row) => {
      row.identify = identifyDecision(row);
      return row;
    });

  return {
    unreviewed,
    revised,
    audit,
    applicants: mapV8(v8Raw, 'app'),
    blc: mapV8(blcRaw, 'blc'),
  };
}

const DATA = loadAll();

// ---------------------------------------------------------------------------
// View definitions (columns used for CSV export of the filtered view)
// ---------------------------------------------------------------------------
const REVISED_COLS = [
  ['deal_id', 'Deal ID'], ['name', 'Name'], ['email', 'Email'], ['organization', 'Organization'],
  ['title', 'Title'], ['stage', 'Board Stage'], ['scored_on', 'Scored On'], ['lane', 'Lane'], ['lane_reason', 'Lane Reason'],
  ['decision', 'Decision'], ['recommendation', 'Bot Decision'], ['pac_decision', 'PAC Decision'], ['pac_match', 'Bot vs PAC'], ['pac_override', 'PAC Override'], ['strength', 'Strength'], ['confidence', 'Confidence %'],
  ['auto_approve', 'Auto-Approve Ready'], ['gates_failed', 'Gates Failed'],
  ['reason', 'Reason'],
  ['referrer', 'Referrer / Endorser'], ['referral_source', 'Referral Source'], ['linkedin_url', 'LinkedIn URL'],
  ['linkedin_title', 'LinkedIn / Web Title'], ['enrichment_status', 'Enrichment Status'], ['identity_flag', 'Contact Note'],
  ['enrichment_notes', 'Enrichment Notes'],
];
const AUDIT_COLS = [
  ['deal_id', 'Deal ID'], ['name', 'Name'], ['email', 'Email'], ['organization', 'Organization'],
  ['title', 'Title'], ['title_bucket', 'Title Bucket'], ['stage', 'Board Stage'], ['outcome_group', 'Outcome Group'],
  ['category', 'Category'], ['email_type', 'Email Type'], ['endorsed', 'Endorsed'], ['endorsed_by', 'Endorsed By'],
  ['record_source', 'Record Source'], ['bot_decision', 'Bot Decision'], ['bot_confidence', 'Bot Confidence %'],
  ['gate1', 'Gate 1 (Conf >= 80)'], ['v2_pass', 'V2 Gates 2-10 Pass'], ['v2_failed', 'V2 Gates Failed'],
  ['v21_pass', 'V2.1 Gates 2-10 Pass'], ['v21_failed', 'V2.1 Gates Failed'],
  ['referrer', 'Referrer / Endorser'], ['referral_source', 'Referral Source'], ['linkedin_url', 'LinkedIn URL'],
  ['linkedin_title', 'LinkedIn / Web Title'], ['enrichment_status', 'Enrichment Status'], ['identity_flag', 'Contact Note'],
  ['enrichment_notes', 'Enrichment Notes'],
];
const V8_COLS = [
  ['name', 'Name'], ['email', 'Email'], ['organization', 'Organization'], ['title', 'Title'],
  ['in_scope_group', 'In-Scope Group'], ['credential', 'Credential'], ['decision', 'Decision'], ['strength', 'Strength'],
  ['confidence', 'Confidence %'], ['weighted_score', 'Weighted Score'], ['framework_outcome', 'Framework Outcome'],
  ['contribution', 'Contribution'], ['influence', 'Influence'], ['network', 'Network'],
  ['business_impact', 'Business Impact'], ['experience', 'Experience'], ['fit_signals', 'Fit-Raising Signals'],
  ['athlete_routing', 'Athlete Routing'], ['change_from_v7', 'Change From V7'], ['flipped', 'Flipped From V7'],
  ['reason', 'Rationale'], ['discovery_needs', 'Discovery Call Needs'],
];

const VIEWS = {
  unreviewed: { title: 'Unreviewed', rows: DATA.unreviewed, cols: REVISED_COLS, kind: 'revised', file: 'unreviewed' },
  revised: { title: 'All Decisions', rows: DATA.revised, cols: REVISED_COLS, kind: 'revised', file: 'all-decisions' },
  audit: { title: 'Calibration Audit', rows: DATA.audit, cols: AUDIT_COLS, kind: 'audit', file: 'calibration-audit' },
  applicants: { title: 'Historical Applicants', rows: DATA.applicants, cols: V8_COLS, kind: 'v8', file: 'historical-applicants' },
  blc: { title: 'BLC Invitees', rows: DATA.blc, cols: V8_COLS, kind: 'v8', file: 'blc-invitees' },
};

const LANES = [
  'WATCH CATEGORY',
  'ATHLETE ROUTING',
];

function searchText(r) {
  return [r.name, r.email, r.organization, r.title, r.deal_id, r.reason, r.lane, r.referrer, r.linkedin_title, r.pac_decision]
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
    if (en && view.kind !== 'v8') {
      if (en === 'has_ref' && !r.referrer) return false;
      if (en === 'missing_ref' && r.referrer) return false;
      if (en === 'flagged' && !r.identity_flag) return false;
      if (en === 'title_enriched' && !r.title_enriched) return false;
      if (en === 'enrich_changed' && !r.enrichment_changed) return false;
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
    } else if (view.kind === 'audit') {
      if (f('outcome_group') && r.outcome_group !== f('outcome_group')) return false;
      if (f('stage') && r.stage !== f('stage')) return false;
      if (f('v2') && (r.v2_pass ? 'pass' : 'fail') !== f('v2')) return false;
      if (f('v21') && (r.v21_pass ? 'pass' : 'fail') !== f('v21')) return false;
      if (f('bot') && r.bot_decision !== f('bot')) return false;
    } else if (view.kind === 'v8') {
      const fl = f('flipped');
      if (fl === 'yes' && !r.flipped) return false;
      if (fl === 'no' && r.flipped) return false;
      if (f('scope') && r.in_scope_group !== f('scope')) return false;
    }
    return true;
  });
}

function pct(n, d) {
  return d ? Math.round((1000 * n) / d) / 10 : null;
}

function auditSummary(rows) {
  const by = {};
  for (const r of rows) by[r.outcome_group] = (by[r.outcome_group] || 0) + 1;
  const isG = (r, p) => r.outcome_group.startsWith(p);
  const organic = rows.filter((r) => isG(r, 'Approved - organic'));
  const early = rows.filter((r) => isG(r, 'Approved - early'));
  const comped = rows.filter((r) => isG(r, 'Approved - comped'));
  const denied = rows.filter((r) => isG(r, 'Denied'));
  const unrev = rows.filter((r) => isG(r, 'Unreviewed'));
  const positives = organic.concat(early); // all non-comped approvals
  const gate = (key) => {
    const tp = positives.filter((r) => r[key]).length;
    const fp = denied.filter((r) => r[key]).length;
    const compedPass = comped.filter((r) => r[key]).length;
    return {
      true_positives: tp,
      false_positives: fp,
      positives: positives.length,
      recall_pct: pct(tp, positives.length),
      precision_pct: pct(tp, tp + fp),
      comped_pass: compedPass,
      unreviewed_pass: unrev.filter((r) => r[key]).length,
      total_pass: rows.filter((r) => r[key]).length,
    };
  };
  return {
    total: rows.length,
    decided: rows.length - unrev.length,
    unreviewed: unrev.length,
    by_outcome: by,
    organic: organic.length,
    early: early.length,
    comped: comped.length,
    denied: denied.length,
    v2: gate('v2_pass'),
    v21: gate('v21_pass'),
  };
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
  const recOf = (r) => r.recommendation || (r.strength === 'Borderline' ? 'Request more info' : r.decision);
  const approved = rows.filter((r) => recOf(r) === 'Approved').length;
  const denied = rows.filter((r) => recOf(r) === 'Denied').length;
  const more_info = rows.filter((r) => recOf(r) === 'Request more info').length;
  const base = { total: rows.length, approved, denied, more_info };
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
      pac_approved: decided.filter((r) => r.pac_decision === 'Approved').length,
      pac_denied: decided.filter((r) => r.pac_decision === 'Denied').length,
    };
  } else if (view.kind === 'audit') {
    base.audit = auditSummary(rows);
  } else {
    base.borderline = rows.filter((r) => r.strength === 'Borderline').length;
    base.flipped = rows.filter((r) => r.flipped).length;
  }
  return base;
}

function facetsFor(viewKey) {
  const view = VIEWS[viewKey];
  const rows = view.rows;
  if (view.kind === 'revised') {
    return {
      lanes: LANES.filter((l) => rows.some((r) => r.lane === l)),
      changes: distinct(rows, 'change'),
      stages: distinct(rows, 'stage'),
    };
  }
  if (view.kind === 'audit') {
    return {
      outcome_groups: distinct(rows, 'outcome_group'),
      stages: distinct(rows, 'stage'),
      bot: distinct(rows, 'bot_decision'),
    };
  }
  return { scopes: distinct(rows, 'in_scope_group') };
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
    `rows: unreviewed=${DATA.unreviewed.length} revised=${DATA.revised.length} audit=${DATA.audit.length} ` +
    `applicants=${DATA.applicants.length} blc=${DATA.blc.length}`);
});
