(function () {
  'use strict';

  // ---------- tiny DOM helpers (no innerHTML with data) ----------
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function $(id) { return document.getElementById(id); }
  function dash(v) { return v === null || v === undefined || v === '' ? '—' : String(v); }
  function pctText(v) { return v === null || v === undefined ? '—' : v + '%'; }

  // ---------- pills ----------
  function recKind(r) {
    if (r.recommendation) return r.recommendation;
    if (r.strength === 'Borderline') return 'Request more info';
    return r.decision || '';
  }
  function decisionPill(d) {
    if (!d) return h('span', { class: 'pill rec none', text: '—' });
    if (d === 'Request more info' || d === 'request more_info') {
      return h('span', { class: 'pill rec info', text: 'request more_info' });
    }
    if (d === 'Approved') return h('span', { class: 'pill rec approve', text: 'approve' });
    if (d === 'Denied') return h('span', { class: 'pill rec deny', text: 'deny' });
    return h('span', { class: 'pill rec info', text: String(d).toLowerCase() });
  }
  function strengthTag(s) {
    if (!s) return null;
    return h('span', { class: 'chip ' + (s === 'Firm' ? '' : 'amber'), style: 'margin-left:8px', text: s.toLowerCase() });
  }
  var LANE_COLORS = {
    'WATCH CATEGORY': 'peri',
    'ATHLETE ROUTING': 'peri'
  };
  function laneLabel(l) {
    if (!l) return ['—', 'gray'];
    return [l, LANE_COLORS[l] || 'gray'];
  }
  function lanePill(l, reason) {
    if (!l) return h('span', { class: 'lane-empty', text: '—' });
    var x = laneLabel(l);
    return h('span', { class: 'pill lane ' + x[1], title: reason || l, text: x[0] });
  }
  function boolPill(v, yes, no) {
    return h('span', { class: 'chip ' + (v ? 'green' : ''), text: v ? yes : no });
  }
  function stagePill(s) { return h('span', { class: 'chip', text: dash(s) }); }

  // ---------- table cells ----------
  function formatWhen(iso) {
    if (!iso) return '—';
    var raw = String(iso).trim();
    var d = new Date(/T/.test(raw) ? raw : raw.length === 10 ? raw + 'T12:00:00' : raw);
    if (isNaN(d.getTime())) return raw;
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var now = new Date();
    var startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var startThen = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var days = Math.round((startToday - startThen) / 86400000);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    return months[d.getMonth()] + ' ' + d.getDate();
  }
  function whenCell(r) {
    var iso = r.scored_on || r.created_at || r.when || '';
    return h('div', { class: 'when', title: iso || '', text: formatWhen(iso) });
  }
  function applicantCell(r) {
    var sub = r.title || r.organization || '';
    if (r.title && r.organization) sub = r.title + ' · ' + r.organization;
    return h('div', { class: 'who' }, [
      h('div', { class: 'nm', title: r.name || '', text: r.name || '—' }),
      h('div', { class: 'em', title: r.email || '', text: r.email || '—' }),
      h('div', { class: 'org', title: sub, text: sub || '—' })
    ]);
  }
  function recCell(r) {
    var rec = recKind(r);
    var kids = [decisionPill(rec)];
    if (r.auto_approve && rec === 'Approved') kids.push(h('span', { class: 'auto', text: 'AUTO' }));
    else if (r.pac_override && rec === 'Approved') kids.push(h('span', { class: 'auto override', title: 'Approved by the PAC team on the deal board — overrides the initial request more_info hold', text: 'PAC OVERRIDE' }));
    return h('div', { class: 'recwrap' }, kids);
  }
  function pacValue(r) {
    if (r.pac_decision) return r.pac_decision;
    var st = r.stage || '';
    var low = st.toLowerCase();
    if (st === 'App Submitted') return 'Pending';
    if (/exec circle won|won \(merged|verbal committ|decision pending|aligning|qualified lead|meeting scheduled|rescheduling|comped/.test(low)) return 'Approved';
    if (low === 'denied' || low.indexOf('denied') === 0 || low === 'stay away' || low === 'do not solicit') return 'Denied';
    if (/outreach|connected|nurture/.test(low)) return 'In pipeline';
    if (/deleted|merged|moved to another/.test(low)) return 'Closed';
    if ((r.outcome_group || '').indexOf('Approved') === 0) return 'Approved';
    if ((r.outcome_group || '').indexOf('Denied') === 0) return 'Denied';
    if ((r.outcome_group || '').indexOf('Unreviewed') === 0) return 'Pending';
    return '';
  }
  function pacCell(r) {
    var d = pacValue(r);
    var cls = 'pac muted';
    if (d === 'Approved') cls = 'pac approve';
    else if (d === 'Denied') cls = 'pac deny';
    else if (d === 'Pending') cls = 'pac pending';
    return h('div', { class: 'pacwrap', title: r.pac_match ? ('Bot vs PAC: ' + r.pac_match) : '' }, [
      h('span', { class: cls, text: d || '—' })
    ]);
  }
  function confCell(r) { return h('div', { class: 'conf', text: pctText(r.confidence) }); }
  function laneCell(r) { return lanePill(r.lane, r.lane_reason); }

  var queueCols = [
    { label: 'When', td: 'col-when', w: '85px', render: whenCell },
    { label: 'Applicant', td: 'col-who', render: applicantCell },
    { label: 'Lane', td: 'col-lane', w: '150px', render: laneCell },
    { label: 'Recommendation', td: 'col-rec', w: '184px', render: recCell },
    { label: 'Confidence', td: 'col-conf', w: '105px', render: confCell },
    { label: 'PAC Decision', td: 'col-pac', w: '120px', render: pacCell }
  ];
  var unreviewedCols = queueCols;
  var allDecisionCols = queueCols;
  var revisedCols = queueCols;
  var v8Cols = [
    { label: 'When', td: 'col-when', w: '85px', render: whenCell },
    { label: 'Applicant', td: 'col-who', render: applicantCell },
    { label: 'Lane', td: 'col-lane', w: '150px', render: function (r) {
      var f = r.framework_outcome || '';
      if (!f) return lanePill('', '');
      return h('span', { class: 'pill lane peri', title: f, text: f });
    } },
    { label: 'Recommendation', td: 'col-rec', w: '184px', render: recCell },
    { label: 'Confidence', td: 'col-conf', w: '105px', render: confCell },
    { label: 'PAC Decision', td: 'col-pac', w: '120px', render: pacCell }
  ];
  var auditCols = [
    { label: 'When', td: 'col-when', w: '85px', render: whenCell },
    { label: 'Applicant', td: 'col-who', render: applicantCell },
    { label: 'Lane', td: 'col-lane', w: '150px', render: function (r) { return lanePill(r.lane, r.lane_reason); } },
    { label: 'Recommendation', td: 'col-rec', w: '184px', render: function (r) {
      var d = r.decision || r.bot_decision;
      return recCell({ decision: d, strength: r.decision ? r.strength : '', auto_approve: false, recommendation: r.decision ? recKind(r) : d });
    } },
    { label: 'Confidence', td: 'col-conf', w: '105px', render: function (r) { return confCell({ confidence: r.decision ? r.confidence : r.bot_confidence }); } },
    { label: 'PAC Decision', td: 'col-pac', w: '120px', render: pacCell }
  ];

  var VIEWS = [
    {
      key: 'unreviewed', nav: 'Unreviewed', title: 'Unreviewed',
      navSub: function (c) { return c + ' awaiting review'; },
      subtitle: 'Pending applications at the App Submitted stage, scored with the fit-only framework.',
      cols: unreviewedCols, kind: 'revised', filters: ['decision', 'lane', 'enrich']
    },
    {
      key: 'revised', nav: 'All Decisions', title: 'All Decisions',
      navSub: function (c) { return c + ' evaluated applicants'; },
      subtitle: 'Evaluated applicants only. Already-advanced outbound / relationship records are excluded.',
      cols: allDecisionCols, kind: 'revised', filters: ['decision', 'lane', 'match', 'enrich']
    },
    {
      key: 'audit', nav: 'Calibration Audit', title: 'Calibration Audit',
      navSub: function (c, s) { return s ? s.audit.decided + ' decided + ' + s.audit.unreviewed + ' unreviewed' : c + ' deals'; },
      subtitle: 'Historical benchmark across decided deals (including relationship-sourced records not evaluated in All Decisions), checked against the V2 and V2.1 all-approvals gates.',
      cols: auditCols, kind: 'audit', filters: ['outcome_group', 'v2', 'v21', 'bot', 'enrich'], calib: true
    },
    {
      key: 'applicants', nav: 'Applicants', title: 'Applicants',
      navSub: function () { return 'Historical Executive Circle'; },
      subtitle: 'Prior applicant decisions (v8 framework).',
      cols: v8Cols, kind: 'v8', filters: ['decision', 'strength']
    },
    {
      key: 'blc', nav: 'BLC Invitees', title: 'BLC Invitees',
      navSub: function () { return 'BLC invitee evaluations'; },
      subtitle: 'Decisions for BLC invitees (v8 framework).',
      cols: v8Cols, kind: 'v8', filters: ['decision', 'strength', 'scope']
    },
    {
      key: 'methodology', nav: 'Methodology', title: 'Methodology',
      navSub: function () { return 'Scoring rules & auto-approve gate'; },
      subtitle: 'How PACExecApproval scores Executive Circle applicants: fit-only rules, the auto-approve gate, lanes, and accuracy against human PAC decisions.',
      kind: 'static', filters: []
    }
  ];

  // ---------- state ----------
  var state = { view: 'unreviewed', q: '', f: {}, data: null, selected: null, seq: 0 };
  var counts = {};
  function cfg() { return VIEWS.filter(function (v) { return v.key === state.view; })[0]; }

  function api(path) {
    return fetch(path, { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(function (r) {
      if (r.status === 401) { window.location.replace('/login'); throw new Error('unauthenticated'); }
      if (!r.ok) throw new Error('Request failed (' + r.status + ')');
      return r.json();
    });
  }
  function qs() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    Object.keys(state.f).forEach(function (k) { if (state.f[k]) p.set(k, state.f[k]); });
    var s = p.toString();
    return s ? '?' + s : '';
  }

  // ---------- nav ----------
  var navSummary = {};
  function renderNav() {
    var nav = $('nav'); clear(nav);
    VIEWS.forEach(function (v) {
      var c = counts[v.key];
      nav.appendChild(h('button', {
        type: 'button', class: v.key === state.view ? 'active' : '',
        onclick: function () { switchView(v.key); }
      }, [h('span', { class: 'nt', text: v.nav }), h('span', { class: 'ns', text: v.kind === 'static' ? v.navSub() : (c === undefined ? '' : v.navSub(c, navSummary[v.key])) })]));
    });
  }
  function switchView(key) {
    state.view = key; state.q = ''; state.f = {}; state.data = null;
    closeDrawer(); renderNav(); load(true);
  }

  // ---------- toolbar ----------
  function sel(name, label, options, value) {
    var s = h('select', { 'aria-label': label, onchange: function (e) { state.f[name] = e.target.value; load(); } },
      [h('option', { value: '', text: label })].concat(options.map(function (o) {
        return h('option', { value: o.value, text: o.text, selected: o.value === value });
      })));
    s.value = value || '';
    return s;
  }
  function opts(list) { return (list || []).map(function (x) { return { value: x, text: x }; }); }

  function renderToolbar(d) {
    var c = cfg(), tb = $('toolbar');
    var existing = tb.getAttribute('data-view');
    if (existing === state.view && tb.firstChild) { updateCount(d); return; }
    clear(tb); tb.setAttribute('data-view', state.view);
    var search = h('input', {
      class: 'search', type: 'search', id: 'q', placeholder: 'Search name, email, organization, title…', autocomplete: 'off',
      value: state.q
    });
    var t;
    search.addEventListener('input', function () {
      clearTimeout(t);
      t = setTimeout(function () { state.q = search.value.trim(); load(); }, 180);
    });
    tb.appendChild(search);
    var fx = d.facets || {};
    c.filters.forEach(function (name) {
      var node = null, v = state.f[name];
      if (name === 'decision') node = sel('decision', 'All decisions', opts(['Approved', 'Denied', 'Request more info']), v);
      if (name === 'strength') node = sel('strength', 'All strengths', opts(['Firm', 'Borderline']), v);
      if (name === 'lane') node = sel('lane', 'All lanes', opts(fx.lanes), v);
      if (name === 'match') node = sel('match', 'Bot vs PAC: any', [{ value: 'Match', text: 'Match' }, { value: 'Diff', text: 'Diff' }], v);
      if (name === 'outcome_group') node = sel('outcome_group', 'All outcome groups', opts(fx.outcome_groups), v);
      if (name === 'v2') node = sel('v2', 'V2 gate: any', [{ value: 'pass', text: 'V2 gates pass' }, { value: 'fail', text: 'V2 gates fail' }], v);
      if (name === 'v21') node = sel('v21', 'V2.1 gate: any', [{ value: 'pass', text: 'V2.1 gates pass' }, { value: 'fail', text: 'V2.1 gates fail' }], v);
      if (name === 'bot') node = sel('bot', 'Bot decision: any', opts(fx.bot), v);
      if (name === 'scope') node = sel('scope', 'All scope groups', opts(fx.scopes), v);
      if (name === 'enrich') node = sel('enrich', 'Referral / Enrichment: All', [
        { value: 'has_ref', text: 'Has Referrer' }, { value: 'missing_ref', text: 'Missing Referrer' },
        { value: 'flagged', text: 'Contact Note' }, { value: 'title_enriched', text: 'Title Enriched' }
      ], v);
      if (node) tb.appendChild(node);
    });
    tb.appendChild(h('button', { class: 'btn ghost', type: 'button', onclick: function () {
      state.q = ''; state.f = {}; tb.removeAttribute('data-view'); renderToolbar(state.data); load();
    }, text: 'Clear' }));
    tb.appendChild(h('button', { class: 'btn', type: 'button', id: 'export', onclick: exportCsv, text: 'Export CSV' }));
    tb.appendChild(h('span', { class: 'result-count', id: 'rc' }));
    updateCount(d);
  }
  function updateCount(d) {
    var rc = $('rc'); if (!rc || !d) return;
    rc.textContent = d.count === d.total ? '' : 'filtered from ' + d.total;
  }

  function exportCsv() {
    var btn = $('export'); btn.disabled = true;
    fetch('/api/export/' + encodeURIComponent(state.view) + qs(), { credentials: 'same-origin' })
      .then(function (r) {
        if (r.status === 401) { window.location.replace('/login'); throw new Error('unauthenticated'); }
        if (!r.ok) throw new Error('Export failed');
        var cd = r.headers.get('Content-Disposition') || '';
        var m = /filename="([^"]+)"/.exec(cd);
        return r.blob().then(function (b) { return { blob: b, name: m ? m[1] : 'pacexec-export.csv' }; });
      })
      .then(function (x) {
        var url = URL.createObjectURL(x.blob);
        var a = document.createElement('a'); a.href = url; a.download = x.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      })
      .catch(function (e) { if (e.message !== 'unauthenticated') alert(e.message); })
      .then(function () { btn.disabled = false; });
  }

  // ---------- calibration summary (inline, Calibration Audit only) ----------
  function gateSpan(label, g, hl) {
    return h('span', { class: hl ? 'hl' : '' }, [
      label + ': ', h('b', { text: g.true_positives + '/' + g.positives }), ' caught · recall ',
      h('b', { text: pctText(g.recall_pct) }), ' · precision ', h('b', { text: pctText(g.precision_pct) }),
      ' · ' + g.false_positives + ' false positive' + (g.false_positives === 1 ? '' : 's')
    ]);
  }
  function renderCalib(d) {
    var box = $('calib'); clear(box);
    if (cfg().kind === 'revised' && d.summary) {
      box.classList.remove('hidden');
      if (cfg().key === 'revised' && d.summary.agreement && d.summary.agreement.decided) {
        var ag = d.summary.agreement;
        var pct = ag.pct == null ? '—' : ag.pct + '%';
        box.appendChild(h('span', { class: 'lead', text: 'Bot vs PAC agreement: ' + ag.matched + '/' + ag.decided + ' (' + pct + ') on decided deals' }));
        box.appendChild(h('span', null, [h('b', { text: String(ag.overrides || 0) }), ' PAC overrides (held, then approved by the PAC team)']));
      }
      if (d.summary.enrichment) {
        var e = d.summary.enrichment;
        if (cfg().key !== 'revised') box.appendChild(h('span', { class: 'lead', text: 'Referral & enrichment' }));
        box.appendChild(h('span', null, [h('b', { text: String(e.has_referrer) }), ' with referrer']));
        box.appendChild(h('span', null, [h('b', { text: String(e.web_enriched) }), ' web-enriched']));
        box.appendChild(h('span', null, [h('b', { text: String(e.title_enriched) }), ' title enriched']));
        box.appendChild(h('span', null, [h('b', { text: String(e.identity_flagged) }), ' with a contact note']));
      }
      return;
    }
    if (!cfg().calib) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var a = d.summary.audit;
    box.appendChild(h('span', { class: 'lead', text: 'All-approvals gate' }));
    box.appendChild(gateSpan('V2 gates 2–10', a.v2, false));
    box.appendChild(gateSpan('V2.1 gates 2–10', a.v21, true));
    box.appendChild(h('span', { text: 'Non-comped approvals only (' + a.organic + ' organic + ' + a.early + ' early); ' + a.comped + ' comped excluded.' }));
  }

  // ---------- table ----------
  function renderTable(d) {
    var c = cfg(), t = $('tbl'); clear(t);
    t.appendChild(h('colgroup', null, c.cols.map(function (col) {
      return h('col', col.w ? { style: 'width:' + col.w } : null);
    })));
    t.appendChild(h('thead', null, [h('tr', null, c.cols.map(function (col) { return h('th', { class: col.td || '', text: col.label }); }))]));
    var body = h('tbody');
    if (!d.rows.length) {
      body.appendChild(h('tr', { class: 'empty-row' }, [h('td', { colspan: String(c.cols.length) }, [h('div', { class: 'empty', text: 'No rows match the current search and filters.' })])]));
    }
    d.rows.forEach(function (r) {
      var tr = h('tr', { tabindex: '0', 'data-id': r.id, class: state.selected === r.id ? 'sel' : '' },
        c.cols.map(function (col) { return h('td', { class: col.td || '' }, [col.render(r)]); }));
      tr.addEventListener('click', function () { openDrawer(r, tr); });
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(r, tr); }
      });
      body.appendChild(tr);
    });
    t.appendChild(body);
  }

  // ---------- drawer ----------
  function kv(pairs) {
    var g = h('div', { class: 'kv' });
    pairs.forEach(function (p) {
      var val = p[1];
      g.appendChild(h('div', { class: 'k', text: p[0] }));
      g.appendChild(h('div', { class: 'v' }, [val instanceof Node ? val : document.createTextNode(dash(val))]));
    });
    return g;
  }
  function sec(title, node) { return h('div', { class: 'sec' }, [h('h4', { text: title }), node]); }
  function decisionBox(title, r) {
    var rec = recKind(r);
    return h('div', { class: 'box' }, [
      h('div', { class: 't', text: title }),
      h('div', null, [decisionPill(rec),
        r.auto_approve && rec === 'Approved' ? h('span', { class: 'auto', text: 'AUTO' }) : null,
        r.pac_override && rec === 'Approved' ? h('span', { class: 'auto override', text: 'PAC OVERRIDE' }) : null].filter(Boolean)),
      h('div', { class: 'cf' }, [r.confidence === null || r.confidence === undefined ? '—' : r.confidence + '%', h('small', { text: ' confidence' })])
    ]);
  }
  function gatesNode(gates, note) {
    if (!gates || !gates.length) return h('div', { class: 'muted', text: note || 'No gate breakdown available for this record.' });
    var failed = gates.filter(function (g) { return !g.pass; }).length;
    return h('div', null, [
      h('div', { class: 'muted', style: 'margin-bottom:8px;font-size:12.5px', text: (gates.length - failed) + ' passed · ' + failed + ' failed' }),
      h('div', { class: 'gates' }, gates.map(function (g) {
        return h('div', { class: 'gate ' + (g.pass ? 'pass' : 'fail') }, [
          h('span', { class: 'gi', text: g.pass ? '✓' : '✕' }),
          h('span', null, [h('span', { class: 'gn', text: 'G' + g.gate + ' ' }), g.label])
        ]);
      }))
    ]);
  }
  function contactSec(r) {
    return sec('Contact & application', kv([
      ['Name', r.name], ['Email', r.email], ['Organization', r.organization], ['Title', r.title],
      r.deal_id ? ['Deal ID', r.deal_id] : null
    ].filter(Boolean)));
  }

  function linkNode(url) {
    if (!url || !/^https:\/\/([a-z0-9-]+\.)*linkedin\.com\//i.test(url)) return null;
    return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer nofollow', class: 'extlink', text: url.replace(/^https:\/\/(www\.)?/i, '') + ' ↗' });
  }
  function statusChip(st) {
    var cls = (st === 'Title Updated' || st === 'Verified Match') ? 'green' : '';
    return h('span', { class: 'chip ' + cls, text: st || 'Board Only' });
  }
  function enrichSec(r) {
    var kids = [];
    if (r.identity_flag) {
      kids.push(h('div', { class: 'notebox' }, [h('b', { text: 'Contact note · ' }), r.identity_flag]));
    }
    kids.push(kv([
      ['Referrer / Endorser', r.referrer ? h('span', { class: 'mp ref', text: r.referrer }) : 'None on Deal Board'],
      ['Referral source', r.referral_source],
      ['Board title', r.title],
      ['LinkedIn / Web title', r.linkedin_title],
      ['LinkedIn profile', linkNode(r.linkedin_url) || '—'],
      ['Enrichment status', statusChip(r.enrichment_status)]
    ]));
    if (r.enrichment_notes) kids.push(h('div', { class: 'reason-box', style: 'margin-top:12px', text: r.enrichment_notes }));
    return sec('Enrichment & Referral', h('div', null, kids));
  }
  function overrideSec(r) {
    if (!r.pac_override) return null;
    var stage = r.stage ? ' Current board stage: ' + r.stage + '.' : '';
    return sec('PAC Team Override', h('div', { class: 'override-note' }, [
      h('b', { text: 'Approved by the PAC team on the deal board — overrides the initial ' }),
      h('code', { text: 'request more_info' }),
      h('b', { text: ' hold.' }),
      h('span', { text: stage + ' The bot’s original hold rationale is preserved below.' })
    ]));
  }
  function identifySec(r) {
    var id = r.identify;
    if (!id || !id.points || !id.points.length) return null;
    var kids = [];
    if (id.why_held) {
      kids.push(h('p', { class: 'why' }, [
        h('b', { text: "Why it's held · " }),
        id.why_held
      ]));
    }
    kids.push(h('ul', null, id.points.map(function (pt) { return h('li', { text: pt }); })));
    return sec(id.heading, h('div', { class: 'identify' }, kids));
  }
  function drawerRevised(r) {
    var kids = [];
    var decisionKids = [decisionBox(state.view === 'revised' ? 'Bot Decision' : 'Recommendation', r)];
    if (state.view === 'revised') {
      decisionKids.push(h('div', { class: 'box' }, [
        h('div', { class: 't', text: 'PAC Decision' }),
        h('div', null, [pacCell(r)]),
        h('div', { class: 'cf', style: 'font-size:14px;margin-top:12px' }, [
          lanePill(r.lane, r.lane_reason),
          r.pac_match ? h('span', { class: 'chip ' + (r.pac_match === 'Match' ? 'green' : 'red'), style: 'margin-left:8px', text: r.pac_match }) : null
        ].filter(Boolean)),
        r.lane_reason ? h('div', { class: 'muted', style: 'margin-top:10px;font-size:12.5px;line-height:1.45', text: r.lane_reason }) : null
      ].filter(Boolean)));
    } else {
      decisionKids.push(h('div', { class: 'box' }, [
        h('div', { class: 't', text: 'Lane' }),
        h('div', null, [lanePill(r.lane, r.lane_reason)]),
        r.lane_reason ? h('div', { class: 'muted', style: 'margin-top:10px;font-size:12.5px;line-height:1.45', text: r.lane_reason }) : null,
        h('div', { class: 'cf', style: 'font-size:14px;margin-top:12px' }, [
          boolPill(r.auto_approve, 'Auto-Approve Ready', 'Not auto-approve ready')
        ])
      ].filter(Boolean)));
    }
    kids.push(sec('Decision', h('div', { class: 'compare' }, decisionKids)));
    var ovSec = overrideSec(r);
    if (ovSec) kids.push(ovSec);
    var idSec = identifySec(r);
    if (idSec) kids.push(idSec);
    kids.push(enrichSec(r));
    kids.push(contactSec(r));
    kids.push(sec('Deal', kv([
      ['Current board stage', r.stage], ['Stage at scoring', r.stage_at_scoring], ['Scored on', r.scored_on],
      ['Category', r.category], ['Title bucket', r.title_bucket], ['Email type', r.email_type],
      ['Endorsed', r.endorsed], ['Endorsed by', r.endorsed_by], ['Record source', r.record_source]
    ])));
    kids.push(sec('Gate pass / fail', gatesNode(r.gates)));
    if (r.answer_excerpt) kids.push(sec('Application answer', h('div', { class: 'reason-box', text: r.answer_excerpt })));
    return kids;
  }
  function drawerAudit(r) {
    var kids = [];
    if (r.decision) {
      kids.push(sec('Decision', h('div', { class: 'compare' }, [
        decisionBox('Recommendation', r),
        h('div', { class: 'box' }, [
          h('div', { class: 't', text: 'Lane' }),
          h('div', null, [lanePill(r.lane, r.lane_reason)]),
          r.lane_reason ? h('div', { class: 'muted', style: 'margin-top:10px;font-size:12.5px;line-height:1.45', text: r.lane_reason }) : null
        ].filter(Boolean))
      ])));
    } else {
      kids.push(sec('Decision', h('div', { class: 'muted', text: 'This deal was not scored in the decisions file.' })));
    }
    var ovSecA = overrideSec(r);
    if (ovSecA) kids.push(ovSecA);
    var idSecA = identifySec(r);
    if (idSecA) kids.push(idSecA);
    kids.push(sec('Calibration', kv([
      ['Outcome group', r.outcome_group], ['Board stage', r.stage],
      ['Bot decision', r.bot_decision ? h('span', null, [decisionPill(r.bot_decision), strengthTag(null)]) : 'Not bot-scored'],
      ['Bot confidence', pctText(r.bot_confidence)], ['Gate 1 (conf ≥ 80%)', r.gate1],
      ['V2 gates 2–10', boolPill(r.v2_pass, 'Pass', 'Fail')], ['V2.1 gates 2–10', boolPill(r.v21_pass, 'Pass', 'Fail')]
    ])));
    kids.push(enrichSec(r));
    kids.push(contactSec(r));
    kids.push(sec('Deal', kv([
      ['Category', r.category], ['Title bucket', r.title_bucket], ['Email type', r.email_type],
      ['Endorsed', r.endorsed], ['Endorsed by', r.endorsed_by], ['Record source', r.record_source],
      ['Duplicate email', r.duplicate_email]
    ])));
    kids.push(sec('V2 gates 2–10 (pass / fail)', gatesNode(r.v2_gates)));
    kids.push(sec('V2.1 gates 2–10 (pass / fail)', gatesNode(r.v21_gates)));
    if (r.answer_excerpt) kids.push(sec('Application answer', h('div', { class: 'reason-box', text: r.answer_excerpt })));
    return kids;
  }
  function drawerV8(r) {
    var kids = [];
    kids.push(sec('Decision', h('div', { class: 'compare' }, [
      decisionBox('Recommendation', r),
      h('div', { class: 'box' }, [
        h('div', { class: 't', text: 'Framework' }),
        h('div', null, [h('span', { class: 'pill gray', text: dash(r.framework_outcome) })]),
        h('div', { class: 'cf' }, [r.weighted_score === null ? '—' : r.weighted_score.toFixed(2), h('small', { text: ' weighted score' })])
      ])
    ])));
    var idSecV = identifySec(r);
    if (idSecV) kids.push(idSecV);
    kids.push(contactSec(r));
    kids.push(sec('Profile', kv([
      ['Credential', r.credential], ['In-scope group', r.in_scope_group], ['Watch category', r.watch_category],
      ['Athlete routing', r.athlete_routing], ['Fit-raising signals', r.fit_signals]
    ])));
    var rt = [['Contribution', r.contribution], ['Influence', r.influence], ['Network', r.network],
      ['Business impact', r.business_impact], ['Experience', r.experience]];
    kids.push(sec('Fit ratings', h('div', { class: 'ratings' }, rt.map(function (x) {
      return h('div', { class: 'rate' }, [h('div', { class: 'rk', text: x[0] }), h('div', { class: 'rv', text: dash(x[1]) })]);
    }))));
    kids.push(sec('Gate pass / fail', h('div', { class: 'muted', text: 'Gate breakdown is not part of the v8 framework; see weighted score and ratings above.' })));
    return kids;
  }

  var lastFocus = null;
  function openDrawer(r, tr) {
    var c = cfg();
    state.selected = r.id;
    Array.prototype.forEach.call(document.querySelectorAll('#tbl tbody tr'), function (x) { x.classList.toggle('sel', x === tr); });
    $('d-title').textContent = r.name || '—';
    $('d-sub').textContent = [r.email, r.organization].filter(Boolean).join(' · ') || dash(r.title);
    var body = $('d-body'); clear(body);
    var kids = c.kind === 'revised' ? drawerRevised(r) : c.kind === 'audit' ? drawerAudit(r) : drawerV8(r);
    kids.forEach(function (k) { body.appendChild(k); });
    body.scrollTop = 0;
    lastFocus = tr || null;
    $('drawer').classList.add('open'); $('scrim').classList.add('open');
    $('drawer').setAttribute('aria-hidden', 'false');
    $('d-close').focus();
  }
  function closeDrawer() {
    $('drawer').classList.remove('open'); $('scrim').classList.remove('open');
    $('drawer').setAttribute('aria-hidden', 'true');
    if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
  }
  function moveSelection(dir) {
    var d = state.data;
    if (!d || !d.rows || !d.rows.length || cfg().kind === 'static') return;
    var rows = d.rows;
    var idx = -1;
    if (state.selected) {
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i].id) === String(state.selected)) { idx = i; break; }
      }
    }
    if (dir > 0) idx = Math.min(rows.length - 1, idx + 1);
    else idx = Math.max(0, idx < 0 ? 0 : idx - 1);
    var r = rows[idx];
    var tr = document.querySelector('#tbl tbody tr[data-id="' + String(r.id).replace(/"/g, '') + '"]');
    openDrawer(r, tr);
    if (tr && tr.scrollIntoView) tr.scrollIntoView({ block: 'nearest' });
  }

  // ---------- methodology (static) ----------
  var METHOD = {
    questions: [
      ['Can they create real opportunities?', 'Influence, network and business impact that can open doors for athletes after sport.'],
      ['Will they deliver (give-first)?', 'Concrete commitments of time, expertise or introductions, not a pitch for their own services.']
    ],
    dims: [['Community Contribution', 25], ['Influence', 25], ['Network', 18], ['Business Impact', 17], ['Experience', 15]],
    rules: [
      ['Client acquisition & athlete-facing practitioners', 'Lean Decline (Borderline) unless an established C-suite / partner with clear scale and give-first commitments.'],
      ['Owners & founders', 'Auto-eligible only with a C-suite title (e.g. Founder & CEO) on a company domain and no small / early-stage signal. Owner or Founder alone stays Request More Info so company size or revenue can be confirmed on the call.'],
      ['Seniority floor', 'Manager, Coordinator, Associate and PM titles lean Decline without P&L, a referral, or a senior LinkedIn role. Students always Decline.'],
      ['Thin info', 'Never approve on a company name alone. A blank title caps confidence at 55% Borderline.'],
      ['Contribution', 'A missing answer is neutral (settle it on the call), but one-word or self-serving answers ("networking", "exposure") are weak intent.'],
      ['Athlete routing first', 'Current / former pro, Olympian or national-team athletes route to Athlete / Signature review first. Amateur sport (e.g. inter-county GAA) does not.'],
      ['Already-advanced relationship records', 'Outbound / relationship records that have already advanced on the Deal Board are excluded from evaluation. They are not rescored in Unreviewed or All Decisions. Calibration Audit keeps the historical benchmark across decided deals.'],
      ['Full referral & endorsement reading', 'Read endorsed_by, referral_name, exec_circle_origin and endorsement_code_issued across the deal and all associated contacts. Warm intros from PAC leaders make Network Strong.'],
      ['Stay-away list', 'Anyone in Stay Away or Do NOT Solicit is declined.'],
      ['Fit-only LinkedIn / web enrichment & contact notes', 'Enrich blank, stale or below-floor titles from LinkedIn / web strictly for role and scale. Never use post-decision notes as fit evidence. Contact or LinkedIn discrepancies are logged as lightweight informational notes in the detail drawer; they do not block a fit pre-approval, because PAC’s PCFI identity check verifies identity downstream.']
    ],
    gate: ['Confidence at least 80%', 'Senior title (C-suite, President, Partner / MD, SVP+)', 'Named organization + company email domain',
      'Not a watch category (wealth, insurance, agency, real estate, lending)', 'Not a practitioner / consultant selling to athletes',
      'Athlete signal handled (routed to athlete review first)', 'Not selling / self-serving intent', 'Established / confirmed scale',
      'Sufficient information on the record', 'Not stay-away, do-not-solicit or a duplicate'],
    lanes: [
      ['WATCH CATEGORY', 'peri', 'Watch Categories', 'From the PAC Executive Circle Qualification Framework: “Wealth managers, financial advisors, insurance professionals, agents, and real estate professionals are scored like every other candidate… every candidate in these categories gets the filter-line conversation with a membership manager before approval, even if they meet an approval credential.” The table shows the specific watch category under the pill.'],
      ['ATHLETE ROUTING', 'peri', 'Athletes and Former Athletes', 'From the Framework section “Athletes and Former Athletes”: someone who qualifies for PAC athlete membership but not the Circle “is directed to athlete membership”; someone who qualifies for both “may choose either Executive Circle or Signature membership.” The table shows the specific athlete rule under the pill. Stay Away / Do NOT Solicit is a deal-board stage and a red flag in the Framework, not a lane.']
    ],
    recs: [
      ['approve', 'approve', 'Firm Approve at 80–95% confidence when a C-suite, President, Founder & CEO, Partner/MD/GP, SVP/EVP, Executive Director, or VP/Director role is clear on the board or verified on LinkedIn, with no watch-category or unconfirmed-scale flag. Contact or LinkedIn discrepancies do not block pre-approval. AUTO appears only when all 10 Auto-Approve Ready gates pass (shadow mode).'],
      ['deny', 'deny', 'Firm Deny at 80–95% confidence for Stay Away / Do NOT Solicit, students, athlete-facing practitioners without senior scale, junior or non-executive roles with no referral, and one-word or self-serving answers with no executive profile.'],
      ['request more_info', 'info', 'Reserved for genuinely on-the-fence fit cases: watch categories with real seniority, solo or small founders with unconfirmed scale, athlete routing, and blank or unclear titles.']
    ],
    accuracy: [
      ['Old rules', '75.8%', '160 / 211 human decisions matched', ''],
      ['Dec 1 calibrated', '95.3%', '201 / 211 human decisions matched', ''],
      ['With referral & LinkedIn enrichment', '~98.1–98.6%', '207–208 / 211 human decisions matched', 'hl']
    ]
  };
  function mCard(title, body, extra) {
    return h('section', { class: 'mcard' + (extra ? ' ' + extra : '') }, [h('h3', { text: title })].concat(body));
  }
  function renderMethodology() {
    var m = $('method');
    if (m.firstChild) return;
    m.appendChild(mCard('Two core questions & fit-only scope', [
      h('div', { class: 'mq' }, METHOD.questions.map(function (q, i) {
        return h('div', { class: 'mqi' }, [h('span', { class: 'mnum', text: String(i + 1) }), h('div', null, [h('b', { text: q[0] }), h('p', { text: q[1] })])]);
      })),
      h('p', { class: 'mnote', text: 'PACExecApproval is a fit pre-approval step. It scores whether someone can create real opportunities and will give first. Already-advanced outbound / relationship records are excluded from evaluation because they have already moved forward on the Deal Board. The Lane column shows only the routing categories defined in PAC’s Executive Circle Qualification Framework — Watch Categories and Athletes and Former Athletes — with the specific reason in the row tooltip and the detail drawer. Other rows have no lane pill. Pre-approved applicants then go through PAC’s downstream PCFI identity check and the team background check. Contact or LinkedIn discrepancies are noted for that later step; they do not block a fit pre-approval. No background or conduct checks are part of scoring here.' })
    ]));
    m.appendChild(mCard('5 weighted dimensions', [h('div', { class: 'mdims' }, METHOD.dims.map(function (d) {
      return h('div', { class: 'mdim' }, [
        h('div', { class: 'mdk' }, [h('span', { text: d[0] }), h('b', { text: d[1] + '%' })]),
        h('div', { class: 'mbar' }, [h('span', { style: 'width:' + (d[1] * 4) + '%' })])
      ]);
    }))]));
    m.appendChild(mCard('10 calibration rules (Dec 2026)', [h('ol', { class: 'mrules' }, METHOD.rules.map(function (r) {
      return h('li', null, [h('b', { text: r[0] + '. ' }), r[1]]);
    }))], 'wide'));
    m.appendChild(mCard('10-point Auto-Approve Ready gate', [
      h('p', { class: 'mnote', style: 'margin-top:0', text: 'Shadow mode \u00b7 requires \u2265 80% confidence \u00b7 never auto-deny. Every check must pass.' }),
      h('div', { class: 'gates' }, METHOD.gate.map(function (g, i) {
        return h('div', { class: 'gate pass' }, [h('span', { class: 'gi', text: '\u2713' }), h('span', null, [h('span', { class: 'gn', text: 'G' + (i + 1) + ' ' }), g])]);
      }))
    ]));
    m.appendChild(mCard('Framework routing categories', [h('div', { class: 'mlanes' }, METHOD.lanes.map(function (l) {
      return h('div', { class: 'mlane' }, [h('span', { class: 'pill lane ' + l[1], text: l[0] }), h('div', null, [h('b', { text: l[2] }), h('p', { text: l[3] })])]);
    }))]));
    m.appendChild(mCard('Recommendations are binary', [
      h('p', { class: 'mnote', style: 'margin-top:0', text: 'The table shows one crisp recommendation: approve, deny, or request more_info. request more_info is reserved for genuinely ambiguous cases — not for clear approvals or clear denials. When the PAC team approves a held applicant on the deal board, the dashboard shows the PAC override as approve (PAC OVERRIDE) and keeps the original hold rationale in the drawer.' }),
      h('div', { class: 'mlanes', style: 'margin-top:12px' }, METHOD.recs.map(function (l) {
        return h('div', { class: 'mlane' }, [
          h('span', { class: 'pill rec ' + l[1], text: l[0] }),
          h('div', null, [h('p', { style: 'margin:0', text: l[2] })])
        ]);
      }))
    ], 'wide'));
    m.appendChild(mCard('Accuracy vs. human PAC decisions', [
      h('div', { class: 'macc' }, METHOD.accuracy.map(function (a) {
        return h('div', { class: 'maccs ' + a[3] }, [h('div', { class: 'mk', text: a[0] }), h('div', { class: 'mv', text: a[1] }), h('div', { class: 'ms', text: a[2] })]);
      })),
      h('div', { class: 'mauto' }, [
        h('span', { class: 'auto', style: 'margin-left:0', text: 'AUTO' }),
        h('span', null, [' Auto-Approve Ready precision: ', h('b', { text: '100% (6/6)' }), ' in the scored set and ', h('b', { text: '97.4% (38/39)' }), ' across all 300 non-comped decided deals. Calibration Audit remains the historical benchmark across decided deals, including relationship-sourced records that All Decisions no longer evaluates.'])
      ])
    ], 'wide'));
  }

  // ---------- load ----------
  function showStatic(on) {
    $('strip').classList.toggle('hidden', on);
    $('tblwrap').classList.toggle('hidden', on);
    $('method').classList.toggle('hidden', !on);
    if (on) $('calib').classList.add('hidden');
  }
  function load(full) {
    var my = ++state.seq;
    var c0 = cfg();
    if (c0.kind === 'static') {
      $('title').textContent = c0.title;
      $('subtitle').textContent = c0.subtitle;
      document.title = c0.title + ' · PACExecApproval';
      showStatic(true); renderMethodology(); renderNav();
      return;
    }
    showStatic(false);
    api('/api/views/' + encodeURIComponent(state.view) + qs()).then(function (d) {
      if (my !== state.seq) return;
      state.data = d;
      counts[state.view] = d.total; navSummary[state.view] = d.summary;
      var c = cfg();
      $('title').textContent = c.title;
      $('subtitle').textContent = c.subtitle;
      $('evalcount').textContent = d.count + ' evaluations';
      document.title = c.title + ' · PACExecApproval';
      renderNav();
      if (full) { $('toolbar').removeAttribute('data-view'); }
      renderCalib(d); renderToolbar(d); renderTable(d);
    }).catch(function (e) {
      if (e.message === 'unauthenticated') return;
      clear($('tbl'));
      $('tbl').appendChild(h('tbody', null, [h('tr', null, [h('td', null, [h('div', { class: 'empty', text: 'Could not load data: ' + e.message })])])]));
    });
  }

  function signOut() {
    fetch('/api/logout', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(function () { window.location.replace('/login'); });
  }

  $('d-close').addEventListener('click', closeDrawer);
  $('scrim').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeDrawer(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    e.preventDefault();
    moveSelection(e.key === 'ArrowDown' ? 1 : -1);
  });
  $('signout').addEventListener('click', signOut);
  $('refresh').addEventListener('click', function () { load(); });

  renderNav();
  api('/api/me').then(function (m) { $('me').textContent = m.email; }).catch(function () {});
  api('/api/views').then(function (vs) {
    vs.forEach(function (v) { counts[v.key] = v.count; navSummary[v.key] = v.summary; });
    renderNav();
  }).catch(function () {});
  load(true);
})();
