'use strict';

function s(v) {
  return v === undefined || v === null ? '' : String(v).trim();
}

const PERSONAL_DOMAINS = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|protonmail|proton|gmx|mail|comcast|sbcglobal|att|verizon|bellsouth|optonline|pm)\.(com|net|org|me)$/i;

function emailMeta(email) {
  const m = /@([^>\s]+)$/.exec(s(email).toLowerCase());
  if (!m) return { personal: false, domain: '', company: false };
  const domain = m[1];
  const personal = PERSONAL_DOMAINS.test(domain);
  return { personal, domain, company: !personal && !!domain };
}

function stripFromAnswer(t) {
  return s(t).replace(/\s*\(from answer\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
}

function statedTitle(r) {
  return stripFromAnswer(r.title);
}

function titleFromAnswer(r) {
  return /\(from answer\)/i.test(s(r.title)) || /title taken from the answer, not the title field/i.test(s(r.reason));
}

function orgName(r) {
  return stripFromAnswer(r.organization);
}

function rolePhrase(r) {
  const t = statedTitle(r) || s(r.linkedin_title);
  const org = orgName(r);
  if (t && org) {
    const orgKey = org.toLowerCase().slice(0, Math.min(16, org.length));
    if (orgKey && t.toLowerCase().includes(orgKey)) return t;
    return `${t} at ${org}`;
  }
  if (t) return t;
  if (org) return `a role at ${org}`;
  return '';
}

function watchKind(r) {
  const blob = `${s(r.lane_reason)} ${s(r.reason)} ${s(r.title)} ${s(r.linkedin_title)} ${s(r.organization)} ${s(r.category)} ${s(r.watch_category)} ${s(r.enrichment_notes)} ${s(r.email)}`;
  if (/\bagent\b|agency|athlete management|player management|athlete NIL|representation|\bNIL\b/i.test(blob)) {
    return { noun: 'athlete-representation services', label: 'agent / athlete representation', agent: true };
  }
  if (/lending|lender|mortgage|loan officer/i.test(blob)) {
    return { noun: 'lending services', label: 'lending professional' };
  }
  if (/real estate|realtor|realty/i.test(blob)) {
    return { noun: 'real estate services', label: 'real estate professional' };
  }
  if (/insurance/i.test(blob)) {
    return { noun: 'insurance services', label: 'insurance professional' };
  }
  if (/wealth|financial advisor|financial adviser|financial consult|financial planner|financial (group|education|services)|morgan ?stanley|merrill|edward ?jones|wfafinet|ameriprise|northwestern ?mutual/i.test(blob)) {
    return { noun: 'wealth management or financial advisory services', label: 'wealth manager / financial advisor' };
  }
  if (/investment product|annuit|private placement|fund sales/i.test(blob)) {
    return { noun: 'investment products', label: 'investment-products professional' };
  }
  if (/sports management/i.test(blob)) {
    return { noun: 'athlete-representation services', label: 'agent / athlete representation', agent: true };
  }
  return { noun: 'professional services', label: '', generic: true };
}

const WATCH_RULE = 'Watch Category: never auto-approved; filter-line call before approval. Not request more info and not a deny: the approve or deny call stands on fit.';

// Watch Category section for the drawer: the exact category, why, the fit outcome line,
// and what to confirm on the filter-line call (framework items + applicant-specific items).
function watchFilterLine(r, opts) {
  if (s(r.lane) !== 'WATCH CATEGORY') return null;
  const o = opts || {};
  const w = watchKind(r);
  const title = statedTitle(r);
  const li = s(r.linkedin_title);
  const org = orgName(r);
  const role = rolePhrase(r);
  const em = emailMeta(r.email);
  const reason = s(r.reason);
  const category = w.generic ? 'Watch Category' : `Watch Category — ${w.label}`;
  const notes = s(r.enrichment_notes).split(/;\s*/)[0];
  let why = w.generic
    ? `${role ? `${role}: ` : ''}the record falls in a Framework watch category (wealth, financial advice, insurance, agents, real estate, lending or investment products).`
    : `${role ? `${role}` : 'This applicant'} works in ${w.noun}${org && !role.includes(org) ? ` at ${org}` : ''}, a Framework watch category.`;
  if (notes && /confirmed|verified|linkedin/i.test(notes) && !why.includes(notes)) why += ` ${notes.replace(/\.?$/, '.')}`;
  let outcome;
  if (o.endorsed) outcome = 'Endorsed → Qualified Lead; filter-line call before admission.';
  else if (s(r.recommendation) === 'Approved') outcome = 'Approve on fit → filter-line call before admission.';
  else outcome = 'Deny on fit (filter-line call only if PAC wants to reconsider).';
  const points = [
    'They understand the Circle is a community where members deliver for athletes.',
    `They can name 12-month commitments that aren’t sales of their own ${w.noun} (mentoring, intros, hiring, hosting).`,
    'They accept the social contract: privacy, and no soliciting PAC athletes as clients.',
    'They understand business may follow but isn’t the purpose.',
  ];
  if (w.agent) points.push('Representation: confirm certification status (e.g. NFLPA or state NIL registration).');
  // applicant-specific items
  const fromAnswer = titleFromAnswer(r);
  if (em.personal && fromAnswer) {
    points.push(`Personal ${em.domain} email and the title was taken from the application answer${li ? ` (LinkedIn lists ${li})` : ''}: confirm current title and company.`);
  } else if (em.personal) {
    points.push(`Personal ${em.domain} email rather than a company domain: confirm the current company${org ? ` (${org})` : ''}.`);
  } else if (fromAnswer) {
    points.push(`The title was taken from the application answer${li ? ` (LinkedIn lists ${li})` : ''}: confirm current title.`);
  }
  if (!title && !li) points.push(`The title field is blank${org ? ` (only ${org} is listed)` : ''}: confirm current job title and decision authority.`);
  if (/below the explicit C-suite|seniority|junior|manager|coordinator|associate/i.test(`${reason} ${title}`)) {
    points.push(`Confirm seniority and decision authority${role ? ` as ${role}` : ''}.`);
  }
  if (isFounder(r) || /scale unconfirmed|unconfirmed scale|without a C-suite title or clear scale|small\/early/i.test(reason)) {
    points.push(`Confirm company scale${org ? ` for ${org}` : ''} (approximate revenue, team size, or institutional funding).`);
  }
  return { title: 'Watch Category — filter-line call before approval', category, why, outcome, points, rule: WATCH_RULE };
}

function watchTooltip(r) {
  const w = watchKind(r);
  return w.generic ? WATCH_RULE : WATCH_RULE.replace('Watch Category:', `Watch Category (${w.label}):`);
}

function athleteBg(r) {
  const reason = stripFromAnswer(s(r.reason));
  const m = /Athlete background \(([^)]+)\)/i.exec(reason);
  if (m) return stripFromAnswer(m[1]);
  if (s(r.athlete_routing) && !/^no$|^n\/a$/i.test(r.athlete_routing)) return stripFromAnswer(r.athlete_routing);
  const lr = s(r.lane_reason);
  if (lr) {
    const x = lr.split('—')[0].trim();
    if (x && !/^athletes and former/i.test(x)) return x;
  }
  const t = statedTitle(r);
  if (t && /athlete|olymp|golf|retired|ex-pro|former pro/i.test(t)) return t;
  return 'a current or former professional athlete background';
}

function isFounder(r) {
  const blob = `${statedTitle(r)} ${s(r.linkedin_title)} ${s(r.reason)} ${s(r.credential)}`;
  return /\bfounders?\b|\bco-founders?\b|\bcofounders?\b|\bowners?\b/i.test(blob);
}

function failedGateNotes(r) {
  const failed = (r.gates || []).filter((g) => !g.pass);
  const em = emailMeta(r.email);
  const notes = [];
  failed.forEach((g) => {
    if (g.gate === 1) notes.push('confidence is under the 80% Auto-Approve Ready line');
    else if (g.gate === 2) {
      if (r.title_enriched && s(r.linkedin_title) && !statedTitle(r)) {
        notes.push('the qualifying title was verified via LinkedIn / public web, not stated on the application');
      } else if (titleFromAnswer(r)) {
        notes.push('the title was taken from the application answer, not the title field');
      } else {
        notes.push('the senior-title Auto-Approve Ready criterion was not met');
      }
    } else if (g.gate === 3) {
      if (em.personal) notes.push(`the email is a personal ${em.domain} address, not a company domain`);
      else if (!orgName(r)) notes.push('the organization is not clearly named');
      else notes.push('named organization + company email was not fully met');
    } else if (g.gate === 4) {
      notes.push('the record is in a Watch Category, which requires a filter-line conversation before approval');
    } else if (g.gate === 5) {
      notes.push('there is an athlete-facing practitioner or consultant signal');
    } else if (g.gate === 6) {
      notes.push('an athlete-background signal still needs membership routing');
    } else if (g.gate === 7) {
      notes.push('the application has a selling or self-serving signal');
    } else if (g.gate === 8) {
      notes.push('company scale is not yet confirmed');
    } else if (g.gate === 9) {
      notes.push('the application is thin or missing key information');
    } else if (g.gate === 10) {
      notes.push('the deal board shows a stay-away, do-not-solicit, or duplicate flag');
    }
  });
  return notes;
}

function cleanReferralSource(src) {
  const t = s(src);
  if (!t) return '';
  if (/Origin:\s*BLC|BLC Invitee/i.test(t)) return 'BLC invite';
  if (/endorsed_by|referral_name|endorsement_code|Deal:|Contact:|Audit:/i.test(t)) return '';
  return t;
}

function referrerLine(r) {
  const who = s(r.referrer) || s(r.endorsed_by);
  if (!who) return '';
  if (/^BLC Invitee$/i.test(who)) return 'Listed as a BLC invitee.';
  const src = cleanReferralSource(r.referral_source);
  return src ? `Referred / endorsed by ${who} (${src}).` : `Referred / endorsed by ${who}.`;
}

function giveFirstLine(r) {
  const blob = `${s(r.reason)} ${s(r.answer_excerpt)} ${s(r.contribution)}`;
  if (/give-first/i.test(blob)) {
    return 'The application shows give-first contribution intent toward athletes.';
  }
  return '';
}

function execCredential(r) {
  return /ceo|chief executive|chief operating|chief financial|chief marketing|coo\b|cfo\b|cmo\b|cto\b|\bpresident\b|\bpartner\b|managing director|\bvp\b|vice president|co-founder|founder &/i.test(
    `${statedTitle(r)} ${s(r.linkedin_title)}`
  );
}

function autoLine(r) {
  if (r.auto_approve) {
    return 'Auto-Approve Ready: all 10 gate criteria passed in shadow mode.';
  }
  const notes = failedGateNotes(r);
  if (notes.length) {
    return `Not Auto-Approve Ready: ${notes.join('; ')}.`;
  }
  return '';
}

function credentialBullet(r) {
  const stated = statedTitle(r);
  const li = s(r.linkedin_title);
  const org = orgName(r);
  const fromAnswer = titleFromAnswer(r);
  if (li && (r.title_enriched || !stated || (stated && li.toLowerCase() !== stated.toLowerCase()))) {
    let line = `Qualifying credential verified via LinkedIn / public web: ${li}.`;
    if (!stated) {
      line += org
        ? ` The application listed ${org} but left the title field blank.`
        : ' The application title field was blank.';
    } else if (fromAnswer) {
      line += ` The application answer (not the title field) described the role as ${stated}${org ? ` at ${org}` : ''}.`;
    } else if (stated.toLowerCase() !== li.toLowerCase()) {
      line += ` The application stated ${stated}${org ? ` at ${org}` : ''}.`;
    }
    return line;
  }
  if (stated) {
    const src = fromAnswer ? 'taken from the application answer' : 'stated on the application';
    return `Qualifying credential ${src}: ${stated}${org ? ` at ${org}` : ''}.`;
  }
  if (org) return `Organization on the application: ${org} (no title was stated).`;
  return '';
}

function stageIsStayAway(r) {
  const st = `${s(r.stage)} ${s(r.reason)} ${s(r.outcome_group)}`.toLowerCase();
  return /stay away|do not solicit/.test(st);
}

function buildApprove(r) {
  const points = [];
  const cred = credentialBullet(r);
  if (cred) points.push(cred);
  const ref = referrerLine(r);
  if (ref) points.push(ref);
  const em = emailMeta(r.email);
  if (em.company) {
    points.push(`Company-domain email (${s(r.email)}), which supports an established-organization signal.`);
  } else if (em.personal) {
    points.push(`Email is a personal ${em.domain} address, so the organization-email signal is weaker.`);
  }
  const auto = autoLine(r);
  if (auto) points.push(auto);
  const gf = giveFirstLine(r);
  if (gf) points.push(gf);
  if (!points.length) {
    const role = rolePhrase(r);
    points.push(role
      ? `Approved on fit: ${role} meets the Executive Circle seniority bar.`
      : 'Approved on fit based on a qualifying senior executive credential.');
  }
  return { heading: 'What identified them as Approve', why_held: '', points };
}

function practitionerLabel(r) {
  const blob = `${s(r.reason)} ${s(r.title)} ${s(r.linkedin_title)} ${s(r.organization)} ${s(r.category)}`;
  if (/flexib/i.test(blob) || /coach/i.test(blob)) return 'coach';
  if (/trainer|training/i.test(blob)) return 'trainer';
  if (/\bpt\b|physio|physical therap|bodyworker|chiro/i.test(blob)) return 'trainer / physical-therapy practitioner';
  if (/real estate|realtor/i.test(blob)) return 'real estate practitioner';
  if (/wealth|financial advisor|financial consult|insurance/i.test(blob)) return 'wealth / advisory practitioner';
  if (/media|production|branding and marketing|studios/i.test(blob)) return 'media / production practitioner';
  if (/consult/i.test(blob)) return 'consultant';
  return 'athlete-facing service practitioner';
}

function buildDeny(r) {
  const points = [];
  const reason = s(r.reason);
  const title = statedTitle(r);
  const org = orgName(r);
  const role = rolePhrase(r);
  const li = s(r.linkedin_title);
  const em = emailMeta(r.email);

  if (stageIsStayAway(r)) {
    const stage = /do not solicit/i.test(`${s(r.stage)} ${reason}`) ? 'Do NOT Solicit' : 'Stay Away';
    points.push(`The deal is in ${stage} on the deal board, which is an automatic decline.`);
  }
  if (/student or collegiate|student email|likely student|\bstudent\b/i.test(`${reason} ${s(r.email)} ${title} ${org}`)) {
    const where = org || title || 'the application';
    points.push(`Student or early-career / collegiate profile (${where}). Students are declined for Executive Circle.`);
  } else if (/early-career|seeking to learn|individual contributor with no authority/i.test(reason)) {
    points.push(`${role || 'This applicant'} is early-career or an individual contributor without stated decision authority.`);
  }

  if (/practitioner|athlete-facing|coaching practice/i.test(reason) || /rule 1/i.test(reason)) {
    const kind = practitionerLabel(r);
    const at = org ? ` at ${org}` : role ? ` (${role})` : '';
    points.push(`${kind.charAt(0).toUpperCase() + kind.slice(1)}${at} without established senior C-suite or partner scale.`);
  }

  if (/below the seniority floor|no P&L or company leadership|no explicit approval credential in the title|Manager, Coordinator, Associate|no ownership or P&L/i.test(reason)) {
    const t = title || li || 'The stated role';
    points.push(`${t}${org ? ` at ${org}` : ''} is below the Executive Circle seniority floor — no P&L ownership, referral, or senior LinkedIn leadership was found.`);
  }

  if (/self-serving|selling|client-acquisition|fundraising|weak or self-serving intent/i.test(reason)) {
    let line = 'The application shows selling, client-acquisition, fundraising, or other self-serving intent rather than give-first contribution to athletes.';
    const ctx = /the value answer is (just |only )?['“”']([^'“”']+)['“”']/i.exec(reason);
    if (ctx) line += ` The value answer was “${ctx[2]}.”`;
    points.push(line);
  }

  if (/no stated title/i.test(reason) || (!title && !li)) {
    const bits = [];
    bits.push(org
      ? `No stated title or role on the application (a company name alone — ${org} — is not an approval credential)`
      : 'No stated title or role on the application');
    if (em.personal) bits.push(`personal ${em.domain} email`);
    if (!li) bits.push('no senior executive profile found via public lookup');
    else bits.push(`public lookup found: ${li}`);
    points.push(`${bits.join('; ')}.`);
  }

  if (/duplicate or resubmission/i.test(reason)) {
    points.push('This appears to be a duplicate or resubmission of an existing deal-board record.');
  }
  if (/not a genuine application/i.test(reason)) {
    points.push('The submission does not read as a genuine Executive Circle application.');
  }

  // de-dupe similar bullets
  const uniq = [];
  const seen = new Set();
  points.forEach((p) => {
    const key = p.toLowerCase().slice(0, 80);
    if (seen.has(key)) return;
    seen.add(key);
    uniq.push(p);
  });
  if (!uniq.length) {
    uniq.push(role
      ? `${role} does not meet the Executive Circle fit bar on the information in this record.`
      : 'The record does not show a qualifying Executive Circle credential or give-first fit.');
  }
  return { heading: 'What identified them as Deny', why_held: '', points: uniq };
}

function buildMoreInfo(r) {
  const points = [];
  const reason = s(r.reason);
  const title = statedTitle(r);
  const org = orgName(r);
  const role = rolePhrase(r);
  const li = s(r.linkedin_title);
  const lane = s(r.lane);
  const whyParts = [];

  if (lane === 'WATCH CATEGORY') {
    const w = watchKind(r);
    const who = s(r.name) || 'This applicant';
    const where = w.generic
      ? (role || org || 'this record')
      : (org ? `${w.label} at ${org}` : (role ? `${w.label} (${role})` : w.label));
    if (w.generic) {
      whyParts.push(`${who} (${where}) is in a PAC Watch Category, so a filter-line conversation is required before approval even if the credential looks senior.`);
    } else {
      whyParts.push(`${who} is in a PAC Watch Category as a ${where}. The Framework requires a filter-line conversation before approval, even if the credential looks senior.`);
    }
    if (role) points.push(`Confirm the current role: ${role}.`);
    else points.push(`Confirm the current role and authority${org ? ` at ${org}` : ''}.`);
    points.push(`Confirm concrete give-first commitments over the next 12 months that are not selling their own ${w.noun}.`);
    points.push('Confirm they accept PAC’s no-solicitation social contract.');
    if (w.agent) {
      points.push('For agents: confirm certification / official representation status.');
    }
    if (!title && !li) {
      points.push(`The title field is blank${org ? ` (only ${org} is listed)` : ''}. Confirm current job title and decision authority.`);
    } else if (!org) {
      points.push(`The organization is not clearly named${title ? ` (title listed as ${title})` : ''}. Confirm the current company and role.`);
    }
    if (isFounder(r) || /scale unconfirmed|unconfirmed scale|without a C-suite title or clear scale|small\/early/i.test(reason)) {
      points.push(`Confirm company scale${org ? ` for ${org}` : ''} (approximate revenue, team size, or institutional funding).`);
    }
    if (w.generic && /practitioner|athlete-facing/i.test(reason) && org) {
      points.push(`Confirm whether ${org} is an unsized athlete-facing practice or has established senior / partner scale.`);
    }
  } else if (lane === 'ATHLETE ROUTING') {
    const bg = athleteBg(r);
    const hasExec = execCredential(r) || isFounder(r);
    whyParts.push(`Athlete background spotted: ${bg}. They are directed to Athlete / Signature membership review first, and there is no separate executive credential at scale for the Circle.`);
    points.push(`Verify PAC Athlete / Signature membership eligibility first (${bg}).`);
    if (hasExec) {
      points.push(`They also appear to hold an executive or owner credential (${role || li || title}). Confirm whether they prefer Executive Circle or Signature membership.`);
    } else {
      points.push('If they also hold executive credentials that were not stated here, confirm those and whether they prefer Executive Circle or Signature membership.');
    }
  } else if (/below the explicit C-suite/i.test(reason)) {
    whyParts.push(`${role || 'The stated role'} looks plausible but sits below the explicit C-suite / partner bar, so authority needs to be confirmed on the call.`);
    if (li && (!title || li.toLowerCase() !== title.toLowerCase())) {
      whyParts.push(`Public LinkedIn lists ${li}.`);
    }
    points.push(`Confirm the current title, organization, and decision authority${role ? ` for ${role}` : ''}.`);
    if (isFounder(r) || org) {
      points.push(`Confirm company scale${org ? ` for ${org}` : ''} (approximate revenue, team size, or institutional funding).`);
    }
    points.push('Ask how they plan to contribute to athletes over the next 12 months (specific give-first commitments).');
  } else if (isFounder(r) || /owner\/founder credential|scale unconfirmed/i.test(reason)) {
    const who = role || (org ? `Founder / owner of ${org}` : 'This founder / owner');
    whyParts.push(`${who}: company scale is unconfirmed, so this is a close call rather than a firm approval.`);
    if (li && statedTitle(r) && li.toLowerCase() !== statedTitle(r).toLowerCase()) {
      whyParts.push(`Public LinkedIn lists ${li}.`);
    }
    points.push(`Confirm company scale for ${org || 'the stated company'} (approximate revenue, team size, or institutional funding).`);
    points.push(`Confirm decision authority in the stated role${title ? ` (${title})` : ''}.`);
    points.push('Confirm specific 12-month give-first commitments to athletes.');
  } else if (!title || /no stated title|unclear title|title field/i.test(reason)) {
    const missing = [];
    if (!title) missing.push('current job title and decision authority');
    if (!org) missing.push('organization');
    whyParts.push(`The application is missing a clear ${missing.join(' and ') || 'title or role'}, so there is not yet a confirmed approval credential.`);
    if (!title) points.push(`Confirm current job title and decision authority${org ? ` at ${org}` : ''}.`);
    if (!org) points.push('Confirm the current organization.');
    points.push('Ask how they plan to contribute to athletes over the next 12 months (specific give-first commitments).');
  } else {
    whyParts.push('The file has a real credential signal, but a key fit question is still open, so this is a close call rather than a firm approve or deny.');
    points.push(`Confirm the current role and decision authority${role ? ` (${role})` : ''}.`);
    if (/scale unconfirmed|unconfirmed scale/i.test(reason) || org) {
      points.push(`Confirm company scale${org ? ` for ${org}` : ''} (approximate revenue, team size, or institutional funding).`);
    }
    points.push('Confirm specific 12-month give-first commitments to athletes.');
  }

  if (/self-serving|selling|client-acquisition|i am in the 1%/i.test(reason)) {
    points.push('On the call, specifically test give-first intent versus selling or client-acquisition — the application answer currently reads as self-serving.');
    if (!whyParts.length) whyParts.push('The application answer currently reads as self-serving, so give-first intent is the open question.');
  }

  // v8 discovery needs, tailored (skip generic-only leftovers already covered)
  if (s(r.discovery_needs)) {
    s(r.discovery_needs)
      .split(/;\s*/)
      .map((x) => x.trim())
      .filter(Boolean)
      .forEach((need) => {
        const low = need.toLowerCase();
        if (/filter-line/i.test(need) && points.some((p) => /no-solicitation|filter-line|give-first commitments/i.test(p))) return;
        if (/catalog commitments/i.test(need) && points.some((p) => /12-month/i.test(p))) return;
        if (/what decisions they make/i.test(need) && points.some((p) => /decision authority/i.test(p))) return;
        if (/current title, company/i.test(need) && points.some((p) => /current job title/i.test(p))) return;
        if (/social contract/i.test(need) && points.some((p) => /social contract/i.test(p))) return;
        // tailor generic discovery lines
        if (/catalog commitments/i.test(need)) {
          points.push(`Confirm specific 12-month give-first commitments to athletes${org ? ` from ${role || org}` : ''}.`);
        } else if (/what decisions they make/i.test(need)) {
          points.push(`Confirm what decisions they make or directly influence${role ? ` as ${role}` : ''}.`);
        } else if (/current title, company/i.test(need)) {
          points.push('Confirm current title, company, and decision authority — the application does not make these clear.');
        } else if (/social contract/i.test(need)) {
          points.push('Walk through PAC’s no-solicitation social contract and agree concrete commitments.');
        } else {
          points.push(need.replace(/they\b/g, role || 'this applicant'));
        }
      });
  }

  const uniq = [];
  const seen = new Set();
  points.forEach((p) => {
    const key = p.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    uniq.push(p);
  });

  return {
    heading: 'What to request / verify',
    why_held: whyParts.join(' '),
    points: uniq,
  };
}

function recOf(r) {
  if (r.recommendation) return r.recommendation;
  return s(r.decision);
}

function isBorderline(r) {
  return r.borderline === true || s(r.strength) === 'Borderline';
}

// Decisions are binary. A Borderline row still gets an approve or deny rationale; the close-call
// reason (what kept it from being firm) and what to confirm on the call are added alongside.
function identifyDecision(r) {
  const rec = recOf(r);
  let base = null;
  if (rec === 'Approved') base = buildApprove(r);
  else if (rec === 'Denied') base = buildDeny(r);
  if (!base) return null;
  if (!isBorderline(r)) return base;
  const close = buildMoreInfo(r);
  const lean = rec === 'Approved' ? 'approve' : 'deny';
  let why = s(close.why_held);
  if (!why) {
    why = rec === 'Approved'
      ? 'The credential clears the bar, but scale or authority is not fully confirmed, so this is a borderline approve.'
      : 'There is some credential signal, but not enough confirmed executive scale or authority for the Circle, so this is a borderline deny.';
  }
  if (!statedTitle(r) && !/title/i.test(why)) why += ' The title field was blank, which keeps this borderline.';
  return {
    heading: `${base.heading} (borderline ${lean})`,
    why_label: 'Why it’s borderline',
    why_held: why,
    points: base.points,
    confirm: (close.points || []).slice(0, 4),
  };
}

module.exports = { identifyDecision, recOf, watchFilterLine, watchTooltip, WATCH_RULE };
