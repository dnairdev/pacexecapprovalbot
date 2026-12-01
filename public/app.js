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
  function decisionPill(d, s) {
    if (!d) return h('span', { class: 'pill rec none', text: '—' });
    var lower = d === 'Approved' ? 'approve' : d === 'Denied' ? 'deny' : d.toLowerCase();
    return h('span', { class: 'pill rec ' + (d === 'Approved' ? 'approve' : d === 'Denied' ? 'deny' : 'info'), text: lower });
  }
  function strengthTag(s) {
    if (!s) return null;
    return h('span', { class: 'chip ' + (s === 'Firm' ? '' : 'amber'), style: 'margin-left:8px', text: s.toLowerCase() });
  }
  function laneLabel(l) {
    if (l === 'Auto-Approve Ready') return ['AUTO-APPROVE', 'emerald'];
    if (l === 'Suggested Deny') return ['SUGGESTED DENY', 'neutral'];
    if (l.indexOf('Relationship') >= 0) return ['RELATIONSHIP', 'orange'];
    if (l.indexOf('Watch') >= 0) return ['WATCH CATEGORY', 'peri'];
    if (l.indexOf('Athlete') >= 0) return ['ATHLETE ROUTING', 'peri'];
    if (l.indexOf('Human Review') >= 0) return ['HUMAN REVIEW', 'peri'];
    return [l.toUpperCase(), 'gray'];
  }
  function lanePill(l) {
    if (!l) return h('span', { class: 'pill lane gray', text: '—' });
    var x = laneLabel(l);
    return h('span', { class: 'pill lane ' + x[1], title: l, text: x[0] });
  }
  function changePill(c) {
    if (!c) return h('span', { class: 'chip', text: '—' });
    if (/^Unchanged/i.test(c)) return h('span', { class: 'chip', text: 'unchanged' });
    var cls = /Approved -> Denied/.test(c) ? 'red' : /Denied -> Approved/.test(c) ? 'green' : 'amber';
    return h('span', { class: 'chip ' + cls, text: c.replace(' -> ', ' → ') });
  }
  function boolPill(v, yes, no) {
    return h('span', { class: 'chip ' + (v ? 'green' : ''), text: v ? yes : no });
  }
  function stagePill(s) { return h('span', { class: 'chip', text: dash(s) }); }

  // ---------- table cells ----------
  function stageCell(r) { return h('div', { class: 'stage', text: dash(r.stage) }); }
  function applicantCell(r) {
    var sub = r.title || r.organization || '';
    if (r.title && r.organization) sub = r.title + ' · ' + r.organization;
    return h('div', { class: 'who' }, [
      h('div', { class: 'nm', text: r.name || '—' }),
      h('div', { class: 'em', title: r.email || '', text: r.email || '—' }),
      h('div', { class: 'org', title: sub, text: sub || '—' })
    ]);
  }
  function recCell(r) {
    var kids = [decisionPill(r.decision)];
    if (r.auto_approve) kids.push(h('span', { class: 'auto', text: 'AUTO' }));
    if (r.decision && r.strength === 'Borderline') kids.push(h('span', { class: 'bl', text: 'borderline' }));
    return h('div', { class: 'recwrap' }, kids);
  }
  function confCell(r) { return h('div', { class: 'conf', text: pctText(r.confidence) }); }
  function reasonCell(r) { return h('div', { class: 'reason trunc', title: r.reason || '', text: r.reason || '—' }); }
  function laneCell(r) { return lanePill(r.lane); }

  var revisedCols = [
    { label: 'Board stage', render: stageCell },
    { label: 'Applicant', render: applicantCell },
    { label: 'Lane', render: laneCell },
    { label: 'Recommendation', render: recCell },
    { label: 'Confidence', render: confCell },
    { label: 'Reason', render: reasonCell, td: 'reason-td' }
  ];
  var v8Cols = [
    { label: 'Board stage', render: function (r) { return h('div', { class: 'stage', text: r.stage || dash(r.in_scope_group) }); } },
    { label: 'Applicant', render: applicantCell },
    { label: 'Framework', render: function (r) {
      var f = r.framework_outcome || '';
      return h('span', { class: 'pill lane peri', title: f, text: (f || '—').toUpperCase() });
    } },
    { label: 'Recommendation', render: recCell },
    { label: 'Confidence', render: confCell },
    { label: 'Reason', render: reasonCell, td: 'reason-td' }
  ];
  var auditCols = [
    { label: 'Board stage', render: stageCell },
    { label: 'Applicant', render: applicantCell },
    { label: 'Lane', render: function (r) {
      if (r.lane) return lanePill(r.lane);
      return h('span', { class: 'pill lane gray', title: r.outcome_group, text: dash((r.outcome_group || '').split(' (')[0]).toUpperCase() });
    } },
    { label: 'Recommendation', render: function (r) {
      var d = r.decision || r.bot_decision;
      return recCell({ decision: d, strength: r.decision ? r.strength : '', auto_approve: false });
    } },
    { label: 'Confidence', render: function (r) { return confCell({ confidence: r.decision ? r.confidence : r.bot_confidence }); } },
    { label: 'Reason', render: function (r) {
      var txt = r.reason || (r.v21_pass ? 'Passes V2.1 gates 2–10' : r.v21_failed ? 'Failed: ' + r.v21_failed : r.outcome_group);
      return h('div', { class: 'reason trunc', title: txt, text: dash(txt) });
    }, td: 'reason-td' }
  ];

  var VIEWS = [
    {
      key: 'unreviewed', nav: 'Unreviewed', title: 'Unreviewed',
      navSub: function (c) { return c + ' awaiting review'; },
      subtitle: 'Applications still at the App Submitted stage, scored with the revised fit-only framework.',
      cols: revisedCols, kind: 'revised', filters: ['decision', 'lane', 'change']
    },
    {
      key: 'revised', nav: 'Revised Decisions', title: 'Revised Decisions',
      navSub: function (c) { return 'All ' + c + ' scored applicants'; },
      subtitle: 'Every deal scored with the revised framework, with the lane assignment and any change from the prior decision.',
      cols: revisedCols, kind: 'revised', filters: ['decision', 'lane', 'change']
    },
    {
      key: 'audit', nav: 'Calibration Audit', title: 'Calibration Audit',
      navSub: function (c, s) { return s ? s.audit.decided + ' decided + ' + s.audit.unreviewed + ' unreviewed' : c + ' deals'; },
      subtitle: 'All decided deals plus the unreviewed queue, checked against the V2 and V2.1 all-approvals gates.',
      cols: auditCols, kind: 'audit', filters: ['outcome_group', 'v2', 'v21', 'bot'], calib: true
    },
    {
      key: 'applicants', nav: 'Applicants', title: 'Applicants',
      navSub: function () { return 'Historical Executive Circle'; },
      subtitle: 'Prior applicant decisions (v8 framework).',
      cols: v8Cols, kind: 'v8', filters: ['decision', 'strength', 'flipped']
    },
    {
      key: 'blc', nav: 'BLC Invitees', title: 'BLC Invitees',
      navSub: function () { return 'BLC invitee evaluations'; },
      subtitle: 'Decisions for BLC invitees (v8 framework).',
      cols: v8Cols, kind: 'v8', filters: ['decision', 'strength', 'flipped', 'scope']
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
      }, [h('span', { class: 'nt', text: v.nav }), h('span', { class: 'ns', text: c === undefined ? '' : v.navSub(c, navSummary[v.key]) })]));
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
      if (name === 'decision') node = sel('decision', 'All decisions', opts(['Approved', 'Denied']), v);
      if (name === 'strength') node = sel('strength', 'Firm + borderline', opts(['Firm', 'Borderline']), v);
      if (name === 'lane') node = sel('lane', 'All lanes', opts(fx.lanes), v);
      if (name === 'change') {
        var co = [{ value: '__any', text: 'Any change' }, { value: '__flipped', text: 'Flipped decisions only' }]
          .concat((fx.changes || []).map(function (x) { return { value: x, text: x.replace(' -> ', ' → ') }; }));
        node = sel('change', 'All decision changes', co, v);
      }
      if (name === 'outcome_group') node = sel('outcome_group', 'All outcome groups', opts(fx.outcome_groups), v);
      if (name === 'v2') node = sel('v2', 'V2 gate: any', [{ value: 'pass', text: 'V2 gates pass' }, { value: 'fail', text: 'V2 gates fail' }], v);
      if (name === 'v21') node = sel('v21', 'V2.1 gate: any', [{ value: 'pass', text: 'V2.1 gates pass' }, { value: 'fail', text: 'V2.1 gates fail' }], v);
      if (name === 'bot') node = sel('bot', 'Bot decision: any', opts(fx.bot), v);
      if (name === 'flipped') node = sel('flipped', 'Flipped vs v7: any', [{ value: 'yes', text: 'Flipped from v7' }, { value: 'no', text: 'Not flipped' }], v);
      if (name === 'scope') node = sel('scope', 'All scope groups', opts(fx.scopes), v);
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
    t.appendChild(h('thead', null, [h('tr', null, c.cols.map(function (col) { return h('th', { text: col.label }); }))]));
    var body = h('tbody');
    if (!d.rows.length) {
      body.appendChild(h('tr', null, [h('td', { colspan: String(c.cols.length) }, [h('div', { class: 'empty', text: 'No rows match the current search and filters.' })])]));
    }
    d.rows.forEach(function (r) {
      var tr = h('tr', { tabindex: '0', 'data-id': r.id, class: state.selected === r.id ? 'sel' : '' },
        c.cols.map(function (col) { return h('td', { class: col.td || '' }, [col.render(r)]); }));
      tr.addEventListener('click', function () { openDrawer(r, tr); });
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(r, tr); } });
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
  function decisionBox(title, decision, strength, conf) {
    return h('div', { class: 'box' }, [
      h('div', { class: 't', text: title }),
      h('div', null, [decisionPill(decision), strengthTag(strength)]),
      h('div', { class: 'cf' }, [conf === null || conf === undefined ? '—' : conf + '%', h('small', { text: ' confidence' })])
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

  function drawerRevised(r) {
    var kids = [];
    kids.push(sec('Decision: old vs revised', h('div', { class: 'compare' }, [
      decisionBox('Old decision', r.old_decision, r.old_strength, r.old_confidence),
      decisionBox('Revised decision', r.decision, r.strength, r.confidence)
    ])));
    kids.push(sec('Lane & change', kv([
      ['Lane', lanePill(r.lane)], ['Decision change', changePill(r.change)],
      ['Auto-approve ready', boolPill(r.auto_approve, 'Yes', 'No')]
    ])));
    kids.push(contactSec(r));
    kids.push(sec('Deal', kv([
      ['Current board stage', r.stage], ['Stage at scoring', r.stage_at_scoring], ['Scored on', r.scored_on],
      ['Category', r.category], ['Title bucket', r.title_bucket], ['Email type', r.email_type],
      ['Endorsed', r.endorsed], ['Endorsed by', r.endorsed_by], ['Record source', r.record_source]
    ])));
    kids.push(sec('Gate pass / fail', gatesNode(r.gates)));
    if (r.answer_excerpt) kids.push(sec('Application answer', h('div', { class: 'reason-box', text: r.answer_excerpt })));
    kids.push(sec('Full reasoning', h('div', { class: 'reason-box', text: dash(r.reason) })));
    return kids;
  }
  function drawerAudit(r) {
    var kids = [];
    if (r.decision) {
      kids.push(sec('Decision: old vs revised', h('div', { class: 'compare' }, [
        decisionBox('Old decision', r.old_decision, r.old_strength, r.old_confidence),
        decisionBox('Revised decision', r.decision, r.strength, r.confidence)
      ])));
      kids.push(sec('Lane & change', kv([['Lane', lanePill(r.lane)], ['Decision change', changePill(r.change)]])));
    } else {
      kids.push(sec('Revised decision', h('div', { class: 'muted', text: 'This deal was not scored in the revised decisions file.' })));
    }
    kids.push(sec('Calibration', kv([
      ['Outcome group', r.outcome_group], ['Board stage', r.stage],
      ['Bot decision', r.bot_decision ? h('span', null, [decisionPill(r.bot_decision), strengthTag(null)]) : 'Not bot-scored'],
      ['Bot confidence', pctText(r.bot_confidence)], ['Gate 1 (conf ≥ 80%)', r.gate1],
      ['V2 gates 2–10', boolPill(r.v2_pass, 'Pass', 'Fail')], ['V2.1 gates 2–10', boolPill(r.v21_pass, 'Pass', 'Fail')]
    ])));
    kids.push(contactSec(r));
    kids.push(sec('Deal', kv([
      ['Category', r.category], ['Title bucket', r.title_bucket], ['Email type', r.email_type],
      ['Endorsed', r.endorsed], ['Endorsed by', r.endorsed_by], ['Record source', r.record_source],
      ['Duplicate email', r.duplicate_email]
    ])));
    kids.push(sec('V2 gates 2–10 (pass / fail)', gatesNode(r.v2_gates)));
    kids.push(sec('V2.1 gates 2–10 (pass / fail)', gatesNode(r.v21_gates)));
    if (r.answer_excerpt) kids.push(sec('Application answer', h('div', { class: 'reason-box', text: r.answer_excerpt })));
    if (r.reason) kids.push(sec('Full reasoning', h('div', { class: 'reason-box', text: r.reason })));
    return kids;
  }
  function drawerV8(r) {
    var kids = [];
    kids.push(sec('Decision', h('div', { class: 'compare' }, [
      decisionBox('Final decision (v8)', r.decision, r.strength, r.confidence),
      h('div', { class: 'box' }, [
        h('div', { class: 't', text: 'Framework' }),
        h('div', null, [h('span', { class: 'pill gray', text: dash(r.framework_outcome) })]),
        h('div', { class: 'cf' }, [r.weighted_score === null ? '—' : r.weighted_score.toFixed(2), h('small', { text: ' weighted score' })])
      ])
    ])));
    kids.push(sec('Change from v7', kv([['Flipped', boolPill(r.flipped, 'Yes', 'No')], ['Detail', r.change_from_v7]])));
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
    kids.push(sec('Full reasoning', h('div', { class: 'reason-box', text: dash(r.reason) })));
    if (r.discovery_needs) kids.push(sec('Discovery call needs', h('div', { class: 'reason-box', text: r.discovery_needs })));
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
    state.selected = null;
    $('drawer').classList.remove('open'); $('scrim').classList.remove('open');
    $('drawer').setAttribute('aria-hidden', 'true');
    Array.prototype.forEach.call(document.querySelectorAll('#tbl tbody tr.sel'), function (x) { x.classList.remove('sel'); });
    if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
  }

  // ---------- load ----------
  function load(full) {
    var my = ++state.seq;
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
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });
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
