'use strict';

// Plain-English "why APPROVE / why DENY" for one applicant.
// Used as the fallback whenever the data file has no stored decision_reason for a row
// (or the stored one was written for a different outcome, e.g. a PAC override arrived later).
// Rules: lead with the deciding fact, no internal rule or gate numbers, no hedging words.

const BANNED = /\b(borderline|leans?|leaning|likely|request more info|more info needed|hubspot|rules? \d+|gates? \d+)\b/i;

function s(v) {
  return v === undefined || v === null ? '' : String(v).trim();
}

function tidy(t) {
  return s(t)
    .replace(/\s*\((?:from answer|rules? \d+[^)]*|gates? \d+[^)]*)\)/gi, '')
    .replace(/[;,]\s*(?:rules?|gates?) \d+(?: and \d+)?/gi, '')
    .replace(/\bFLIPPED to (Approve|Deny):\s*/i, '')
    .replace(/\bStays (Deny|Approve)(, (Borderline|Firm))?\.?/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;])/g, '$1')
    .trim();
}

function sentence(t) {
  let x = tidy(t).replace(/[\s;,:]+$/, '');
  if (!x) return '';
  x = x.charAt(0).toUpperCase() + x.slice(1);
  return /[.!?]$/.test(x) ? x : `${x}.`;
}

function firstSentences(t, n) {
  const parts = tidy(t).split(/(?<=[.!?])\s+(?=[A-Z])/).filter((x) => x && !BANNED.test(x));
  return parts.slice(0, n).join(' ');
}

function clip(t, max) {
  const x = s(t);
  if (x.length <= max) return x;
  const cut = x.slice(0, max);
  const i = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf(', '));
  return `${(i > max * 0.5 ? cut.slice(0, i) : cut.replace(/\s+\S*$/, '')).replace(/[.,;:\s]+$/, '')}.`;
}

function cleanOrg(t) {
  const x = stripAns(t);
  return /^(self[- ]?employed|n\/a|none|unknown|freelance|independent|not working)\.?$/i.test(x) ? '' : x;
}

function stripAns(t) {
  return s(t).replace(/\s*\(from answer\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
}

function role(r) {
  const t = stripAns(r.title) || s(r.linkedin_title).split(';')[0].trim();
  const org = cleanOrg(r.organization);
  if (t && org) {
    return t.toLowerCase().includes(org.toLowerCase().slice(0, 14)) ? t : `${t} at ${org}`;
  }
  return t || (org ? `a role at ${org}` : '');
}

// Drop tails that only restate "no title"; reword the "already denied" note.
function usefulTail(x) {
  const f = tidy(x);
  if (!f) return '';
  if (/^already in denied stage\.?$/i.test(f)) return 'The PAC team has already denied this deal on the deal board.';
  if (/repeat submission|duplicate or resubmission/i.test(f) && /no title|no company/i.test(f)) return 'This is also a repeat submission.';
  if (/(^|, |; )no (company or )?title\.?$/i.test(f) || /^no (company|title)/i.test(f) || /^(personal email only|lists .* with no title)/i.test(f)) return '';
  return f;
}

// Useful enrichment fact: skip bare "Board only" notes and notes that only describe how the record was found.
function enrichFact(r) {
  const n = s(r.enrichment_notes);
  if (!n || /^board only/i.test(n)) return '';
  const first = firstSentences(n, 1);
  if (/^(no linkedin|linkedin on record|blank title|form title|email is|contact phone|one contact)/i.test(first)) return '';
  return usefulTail(first);
}

// "Context: ..." tail of the stored reason, when it adds something beyond restating the missing title.
function contextTail(r) {
  const m = /Context:\s*(.+)$/i.exec(s(r.reason));
  if (!m) return '';
  return usefulTail(m[1]);
}

function sellingAnswer(r) {
  return /self-serving|weak or self|selling/i.test(`${s(r.reason)} ${((r.identify || {}).points || []).join(' ')}`);
}

function denyReason(r) {
  const title = stripAns(r.title);
  const org = cleanOrg(r.organization);
  const rs = s(r.reason);
  const ro = role(r);
  const fact = enrichFact(r);

  if (/do not solicit|stay away/i.test(`${s(r.stage)} ${rs}`) && /do not solicit/i.test(rs)) {
    const dup = /duplicate|resubmission/i.test(rs) ? ' It is also a duplicate or resubmission.' : '';
    return `Already sitting in Do Not Solicit on the deal board, which is an automatic decline.${dup}`;
  }
  if (/^athlete background/i.test(rs) || /athlete background \(/i.test(rs.slice(0, 60))) {
    return `${sentence(`${ro || 'Athlete background only'} is not an executive credential`)} ${fact ? sentence(fact) : 'The application shows an athlete background rather than a senior business role.'}`.trim();
  }
  if (!title && !/linkedin/i.test(s(r.linkedin_title)) && /no stated title|no title/i.test(rs)) {
    const ctx = fact || contextTail(r);
    const head = org ? `No title or role given for ${org}, so there is no executive credential to approve on` : 'No title or role given, so there is no executive credential to approve on';
    const sell = sellingAnswer(r) ? '; the answer reads as selling or self-interest rather than giving to athletes' : '';
    return `${head}${sell}.${ctx ? ` ${sentence(ctx)}` : ''}`;
  }
  if (/below the seniority floor/i.test(rs)) {
    const t = title || 'This role';
    return `${t}${org ? ` at ${org}` : ''} is below the executive level: no ownership, P&L or company leadership shown, so no authority to create opportunity for athletes.${fact ? ` ${sentence(fact)}` : ''}`;
  }
  // Free-form stored rationale: use its deciding sentence(s).
  const body = firstSentences(rs.replace(/^Enrichment flip:\s*/i, '').replace(/\s*Prior:.*$/i, ''), 2);
  if (body) return clip(sentence(body), 330);
  return `${ro ? `${ro}: ` : ''}no executive credential on record, so this is a deny.`;
}

function approveReason(r) {
  const rs = s(r.reason);
  const en = s(r.enrichment_notes);
  const pts = ((r.identify || {}).points || []);
  const lead = pts[0] ? tidy(pts[0]) : '';
  const ro = role(r);
  const title = stripAns(r.title);
  const org = cleanOrg(r.organization);
  const at = title ? `${title}${org ? ` at ${org}` : ''}` : ro;

  // A public lookup upgraded a blank or understated title: say what was found.
  if (/^FLIPPED to Approve/i.test(en)) {
    const f = firstSentences(en.replace(/^FLIPPED to Approve[^:]*:\s*/i, ''), 1);
    if (f) return clip(sentence(f), 330);
  }
  if (/owner\/founder credential/i.test(rs)) {
    return `${at || 'Owner or founder'} is an owner credential, which is enough to approve; company scale is unconfirmed and is the main thing to check on the call.`;
  }
  if (/plausible senior role/i.test(rs)) {
    return `${at || 'A senior role'} counts as a senior-level role for now; decision authority is still to be confirmed on the call.`;
  }
  if (/senior credential as stated/i.test(rs)) {
    return `${at || 'Senior title'} is a senior title stated on the application${/Influence and Business Impact strong/i.test(rs) ? ', with strong influence and business impact' : ''}.`;
  }
  if (lead && /qualifying credential/i.test(lead)) {
    const cred = lead.replace(/^Qualifying credential (?:stated on the application|verified via LinkedIn \/ public web):\s*/i, '').replace(/\.\s*(The application.*)?$/i, '');
    return clip(`Public sources confirm a senior role: ${cred.replace(/\.+$/, '')}.`, 330);
  }
  const body = firstSentences(rs.replace(/^Enrichment flip:\s*/i, '').replace(/\s*Prior:.*$/i, ''), 2);
  if (body) return clip(sentence(body), 330);
  return `${ro ? `${ro}: ` : ''}senior credential on record.`;
}

function deriveDecisionReason(r) {
  const approved = r.recommendation === 'Approved';
  const ro = role(r);
  let out;
  if (r.endorsed_override) {
    const who = s(r.endorser) || 'a PAC member';
    const fit = s(r.fit_decision);
    out = `Endorsed by ${who}, so this goes straight to Qualified Lead.`;
    if (/^den/i.test(fit)) out += ` On fit alone ${ro ? `(${ro}) ` : ''}it would have been a deny.`;
  } else if (r.pac_override) {
    const orig = denyReason({ ...r, recommendation: 'Denied' });
    out = `PAC approved this applicant on the deal board, overriding the original deny. Original concern: ${orig.charAt(0).toLowerCase()}${orig.slice(1)}`;
    out = clip(out, 420);
  } else {
    out = approved ? approveReason(r) : denyReason(r);
  }
  out = out.replace(/\s+/g, ' ').trim();
  if (BANNED.test(out)) {
    // never show internal / hedging wording: fall back to a plain generic line
    out = approved
      ? `${ro ? `${ro}: ` : ''}senior credential on record.`
      : `${ro ? `${ro}: ` : ''}no executive credential on record.`;
  }
  return out;
}

// Which outcome a stored reason was written for; used to ignore a stored reason that has gone stale.
function reasonKey(r) {
  return `${r.recommendation === 'Approved' ? 'Approved' : 'Denied'}|${r.endorsed_override ? 'endorsed' : r.pac_override ? 'pac' : 'bot'}`;
}

module.exports = { deriveDecisionReason, reasonKey, BANNED };
