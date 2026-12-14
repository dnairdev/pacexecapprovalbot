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
    return r.recommendation || r.decision || '';
  }
  function decisionPill(d) {
    if (!d) return h('span', { class: 'pill rec none', text: '—' });
    if (d === 'Approved') return h('span', { class: 'pill rec approve', text: 'APPROVE' });
    if (d === 'Denied') return h('span', { class: 'pill rec deny', text: 'DENY' });
    return h('span', { class: 'pill rec info', text: String(d).toUpperCase() });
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
    return h('span', { class: 'pill lane ' + x[1], title: 'Routing lane, not a decision' + (reason ? ' — ' + reason : ''), text: x[0] });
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
  function industryCell(r) {
    var v = r.industry || 'Unknown';
    return h('span', { class: 'chip ind' + (v === 'Unknown' ? ' unk' : ''), title: v, text: v });
  }
  function recCell(r) {
    var rec = recKind(r);
    var kids = [decisionPill(rec)];
    if (r.endorsed_override && rec === 'Approved') kids.push(h('span', { class: 'auto endorsed', title: 'Endorsed by ' + (r.endorser || 'a named endorser') + ' — goes straight to Qualified Lead', text: 'ENDORSED' }));
    else if (r.auto_approve && rec === 'Approved') kids.push(h('span', { class: 'auto', text: 'AUTO' }));
    else if (r.pac_override && rec === 'Approved') kids.push(h('span', { class: 'auto override', title: 'Approved by the PAC team on the deal board — overrides the bot’s deny', text: 'PAC OVERRIDE' }));
    var wrap = h('div', { class: 'recwrap' }, kids);
    var extra = [];
    if (r.easy_label) extra.push(easyPill(r));
    if (!extra.length) return wrap;
    return h('div', { class: 'recstack' }, [wrap].concat(extra));
  }
  function easyPill(r) {
    return h('span', { class: 'easy ' + (r.easy_label === 'Auto Approve' ? 'ok' : 'deny'), title: r.easy_label + ' — an obvious call; the drawer shows the framework wording behind it. Separate from the AUTO / Auto-Approve Ready gate.', text: r.easy_label.toUpperCase() });
  }
  function docSec(r) {
    var qs = r.doc_quotes || [];
    if (!qs.length) return null;
    var kids = [];
    if (r.easy_label) kids.push(h('div', { class: 'easy-line' }, [easyPill(r), h('span', { class: 'ol-text', text: r.easy_label === 'Auto Approve' ? 'An obvious approve under the framework.' : 'An obvious deny under the framework.' })]));
    qs.forEach(function (q) {
      kids.push(h('blockquote', { class: 'docq' }, [
        h('p', { text: q.text }),
        q.section ? h('div', { class: 'docq-src', text: 'PAC Executive Circle Qualification Framework · ' + q.section }) : null
      ].filter(Boolean)));
    });
    kids.push(h('div', { class: 'muted wnote', text: 'Exact wording from the framework doc. The approve or deny call itself is unchanged.' }));
    return sec('What the framework says', h('div', { class: 'docbox' }, kids));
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
    var shown = d === 'Approved' ? 'APPROVE' : d === 'Denied' ? 'DENY' : d;
    return h('div', { class: 'pacwrap', title: r.pac_match ? ('Bot vs PAC: ' + r.pac_match) : '' }, [
      h('span', { class: cls, text: shown || '—' })
    ]);
  }
  function confCell(r) { return h('div', { class: 'conf', text: pctText(r.confidence) }); }
  function reasonCell(r) {
    return h('div', { class: 'reason-cell', title: r.decision_reason || '', text: r.decision_reason || '—' });
  }
  function laneCell(r) { return lanePill(r.lane, r.lane_tooltip || r.lane_reason); }
  function redFlagPill(st, tip) {
    if (!st) return h('span', { class: 'rf none', title: 'Red-flag check not run yet', text: '—' });
    var cls = st === 'Flag' ? 'flag' : st === 'Possible match' ? 'maybe' : 'clear';
    return h('span', { class: 'rf ' + cls, title: tip || st, text: st === 'Possible match' ? 'POSSIBLE' : st.toUpperCase() });
  }
  function redFlagCell(r) { return redFlagPill(r.red_flag_status, r.red_flag_summary); }
  function redFlagSec(r) {
    if (!r.red_flag_status && !r.red_flag_summary) return null;
    var kids = [
      h('div', { class: 'wline' }, [h('span', { class: 'wk', text: 'Status' }), h('span', null, [redFlagPill(r.red_flag_status, '')])]),
      h('div', { class: 'wline' }, [h('span', { class: 'wk', text: 'Finding' }), h('span', { class: 'wv', text: r.red_flag_summary || 'None found' })])
    ];
    var links = srcLinks(r.red_flag_sources);
    if (links) kids.push(h('div', { class: 'wline' }, [h('span', { class: 'wk', text: 'Sources' }), links]));
    kids.push(h('div', { class: 'muted wnote', text: 'Free public sources only: news, DOJ and state AG releases, court records, SEC, FINRA BrokerCheck, CFTC, licensing boards, OFAC. A Possible match is a namesake not tied to this applicant; only a Confirmed serious flag affects an Approve.' }));
    return sec('Red flags', h('div', { class: 'wealth redflags' }, kids));
  }

  var queueCols = [
    { label: 'When', td: 'col-when', w: '85px', render: whenCell },
    { label: 'Applicant', td: 'col-who', render: applicantCell },
    { label: 'Industry', td: 'col-ind', w: '190px', title: 'The applicant’s industry, from their company and role', render: industryCell },
    { label: 'Decision', td: 'col-rec', w: '150px', title: 'The bot’s decision: APPROVE or DENY', render: recCell },
    { label: 'Reason', td: 'col-reason', w: '260px', title: 'Why the decision is APPROVE or DENY, in plain words', render: reasonCell },
    { label: 'Lane (routing)', td: 'col-lane', w: '135px', title: 'Routing lane, not a decision', render: laneCell },
    { label: 'Red flags', td: 'col-rf', w: '100px', title: 'Public-source red-flag check: criminal records, fraud or regulatory actions, negative press', render: redFlagCell },
    { label: 'Confidence', td: 'col-conf', w: '90px', render: confCell },
    { label: 'PAC Decision', td: 'col-pac', w: '100px', title: 'What the PAC team decided on the deal board', render: pacCell }
  ];
  var unreviewedCols = queueCols;
  var allDecisionCols = queueCols;
  var revisedCols = queueCols;

  var VIEWS = [
    {
      key: 'unreviewed', nav: 'Unreviewed', title: 'Unreviewed',
      navSub: function (c) { return c + ' awaiting review'; },
      subtitle: 'Pending applications at the App Submitted stage, scored with the fit-only framework.',
      cols: unreviewedCols, kind: 'revised', filters: ['decision', 'industry', 'lane', 'redflag', 'enrich']
    },
    {
      key: 'revised', nav: 'All Decisions', title: 'All Decisions',
      navSub: function (c) { return c + ' evaluated applicants'; },
      subtitle: 'Evaluated applicants only. Already-advanced outbound / relationship records are excluded.',
      cols: allDecisionCols, kind: 'revised', filters: ['decision', 'industry', 'lane', 'redflag', 'match', 'enrich']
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
      class: 'search', type: 'search', id: 'q', placeholder: 'Search name, email, organization, industry, title…', autocomplete: 'off',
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
      if (name === 'decision') node = sel('decision', 'All decisions', [{ value: 'Approved', text: 'Approve' }, { value: 'Denied', text: 'Deny' }], v);
      if (name === 'industry') node = sel('industry', 'All industries', opts(fx.industries), v);
      if (name === 'lane') node = sel('lane', 'All lanes (routing)', opts(fx.lanes), v);
      if (name === 'redflag') node = sel('redflag', 'Red flags: any', [{ value: 'Flag', text: 'Flag' }, { value: 'Possible match', text: 'Possible match' }, { value: 'Clear', text: 'Clear' }, { value: '__none', text: 'Not checked' }], v);
      if (name === 'match') node = sel('match', 'Bot vs PAC: any', [{ value: 'Match', text: 'Match' }, { value: 'Diff', text: 'Diff' }], v);
      if (name === 'enrich') node = sel('enrich', 'Referral / Enrichment: All', [
        { value: 'has_ref', text: 'Has Referrer' }, { value: 'missing_ref', text: 'Missing Referrer' },
        { value: 'endorsed', text: 'Endorsed → Qualified Lead' },
        { value: 'autolabel_any', text: 'Auto calls (any)' }, { value: 'autolabel_deny', text: 'Auto Deny' }, { value: 'autolabel_approve', text: 'Auto Approve' },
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

  // ---------- agreement / enrichment strip (All Decisions and Unreviewed) ----------
  function renderCalib(d) {
    var box = $('calib'); clear(box);
    if (cfg().kind === 'revised' && d.summary) {
      box.classList.remove('hidden');
      if (cfg().key === 'revised' && d.summary.agreement && d.summary.agreement.decided) {
        var ag = d.summary.agreement;
        var pct = ag.pct == null ? '—' : ag.pct + '%';
        box.appendChild(h('span', { class: 'lead', text: 'Bot vs PAC agreement: ' + ag.matched + '/' + ag.decided + ' (' + pct + ') on decided deals' }));
        box.appendChild(h('span', null, [h('b', { text: String(ag.overrides || 0) }), ' PAC overrides (bot said deny, then approved by the PAC team)']));
      }
      if (d.summary.agreement && d.summary.agreement.endorsed) {
        box.appendChild(h('span', null, [h('b', { text: String(d.summary.agreement.endorsed) }), ' endorsed → Qualified Lead']));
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
    box.classList.add('hidden');
  }

  // ---------- table ----------
  function renderTable(d) {
    var c = cfg(), t = $('tbl'); clear(t);
    t.appendChild(h('colgroup', null, c.cols.map(function (col) {
      return h('col', col.w ? { style: 'width:' + col.w } : null);
    })));
    t.appendChild(h('thead', null, [h('tr', null, c.cols.map(function (col) { return h('th', { class: col.td || '', title: col.title || '', text: col.label }); }))]));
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
  function srcLinks(urls) {
    if (!urls || !urls.length) return null;
    return h('span', { class: 'wsrc' }, urls.map(function (u, i) {
      var host = u.replace(/^https:\/\/(www\.)?/i, '').split('/')[0];
      return h('a', { href: u, target: '_blank', rel: 'noopener noreferrer nofollow', class: 'extlink', text: host + ' ↗' });
    }));
  }
  function wealthSec(r) {
    if (!r.company_line && !r.net_worth_estimate) return null;
    var nw = r.net_worth_estimate || 'Not public';
    var kids = [
      h('div', { class: 'wline' }, [h('span', { class: 'wk', text: 'Company' }), h('span', { class: 'wv' + (r.company_public ? ' pub' : ''), text: r.company_line || 'Unknown' })]),
      h('div', { class: 'wline' }, [h('span', { class: 'wk', text: 'Net worth' }), h('span', { class: 'wv' + (/^not public$/i.test(nw) ? ' muted' : ''), text: nw })])
    ];
    var links = srcLinks(r.wealth_sources);
    if (links) kids.push(h('div', { class: 'wline' }, [h('span', { class: 'wk', text: 'Sources' }), links]));
    kids.push(h('div', { class: 'muted wnote', text: 'Context for Business Impact and Influence only. Wealth alone is never the reason to approve.' }));
    return sec('Company & wealth context', h('div', { class: 'wealth' }, kids));
  }
  function contactSec(r) {
    return sec('Contact & application', kv([
      ['Name', r.name], ['Email', r.email], ['Organization', r.organization], ['Industry', r.industry || 'Unknown'], ['Title', r.title],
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
  function endorsedSec(r) {
    if (!r.endorsed_override) return null;
    var fit = r.bot_recommendation === 'Approved' ? 'approve' : 'deny';
    var fitConf = r.fit_confidence === null || r.fit_confidence === undefined ? '' : ' at ' + r.fit_confidence + '%';
    var kids = [
      h('b', { text: 'Endorsed by ' + (r.endorser || 'a named endorser') + ' — goes straight to Qualified Lead.' }),
      h('span', { text: ' An endorsement overrides fit scoring and any deny. Original fit call: ' }),
      h('code', { text: fit + (r.fit_strength && r.fit_strength !== 'Borderline' ? ' (' + r.fit_strength.toLowerCase() + ')' : '') + fitConf }),
      h('span', { text: '. The original fit rationale is preserved below.' + (r.stage ? ' Current board stage: ' + r.stage + '.' : '') })
    ];
    if (r.endorsement_note) kids.push(h('div', { class: 'muted', style: 'margin-top:8px;font-size:12.5px', text: 'Context · ' + r.endorsement_note }));
    return sec('Endorsed → Qualified Lead', h('div', { class: 'override-note' }, kids));
  }
  function overrideSec(r) {
    if (!r.pac_override) return null;
    var stage = r.stage ? ' Current board stage: ' + r.stage + '.' : '';
    return sec('PAC Team Override', h('div', { class: 'override-note' }, [
      h('b', { text: 'Approved by the PAC team on the deal board — overrides the bot’s ' }),
      h('code', { text: 'deny' }),
      h('b', { text: '.' }),
      h('span', { text: stage + ' The bot’s original rationale is preserved below.' })
    ]));
  }
  function watchSec(r) {
    var w = r.watch;
    if (!w) return null;
    var cls = /^Approve|^Endorsed/.test(w.outcome) ? 'approve' : 'deny';
    return sec(w.title, h('div', { class: 'watch-note' }, [
      h('div', { class: 'watch-outcome ' + cls, text: w.outcome }),
      h('p', { class: 'why' }, [h('b', { text: w.category + ' · ' }), w.why]),
      h('p', { class: 'why watch-sub' }, [h('b', { text: 'Confirm on the filter-line call' })]),
      h('ul', null, w.points.map(function (pt) { return h('li', { text: pt }); })),
      h('div', { class: 'muted watch-rule', text: 'Not request more info and not a deny — the approve or deny call stands on fit. Watch-category applicants are never auto-approved.' })
    ]));
  }
  function identifySec(r) {
    var id = r.identify;
    if (!id || !id.points || !id.points.length) return null;
    var kids = [];
    if (id.why_held) {
      kids.push(h('p', { class: 'why' }, [
        h('b', { text: (id.why_label || 'Why this is a close call') + ' · ' }),
        id.why_held
      ]));
    }
    kids.push(h('ul', null, id.points.map(function (pt) { return h('li', { text: pt }); })));
    if (id.confirm && id.confirm.length) {
      kids.push(h('p', { class: 'why', style: 'margin-top:10px' }, [h('b', { text: 'Worth confirming on the call' })]));
      kids.push(h('ul', null, id.confirm.map(function (pt) { return h('li', { text: pt }); })));
    }
    return sec(id.heading, h('div', { class: 'identify' }, kids));
  }
  function verdictBlock(r) {
    var rec = recKind(r);
    var kind = rec === 'Approved' ? 'approve' : rec === 'Denied' ? 'deny' : 'none';
    var badges = [];
    if (r.endorsed_override && rec === 'Approved') badges.push(h('span', { class: 'auto endorsed', title: 'Endorsed by ' + (r.endorser || 'a named endorser') + ' — goes straight to Qualified Lead', text: 'ENDORSED → QUALIFIED LEAD' }));
    else if (r.auto_approve && rec === 'Approved') badges.push(h('span', { class: 'auto', text: 'AUTO' }));
    else if (r.pac_override && rec === 'Approved') badges.push(h('span', { class: 'auto override', text: 'PAC OVERRIDE' }));
    if (r.easy_label) badges.push(easyPill(r));
    var conf = r.confidence === null || r.confidence === undefined ? '' : r.confidence + '%';
    var kids = [
      h('div', { class: 'vline' }, [
        h('span', { class: 'vlabel', text: 'Decision' }),
        decisionPill(rec),
        conf ? h('span', { class: 'vconf' }, [h('b', { text: conf }), ' confidence']) : null
      ].concat(badges).filter(Boolean))
    ];
    if (state.view === 'revised') {
      kids.push(h('div', { class: 'vline vpac' }, [
        h('span', { class: 'vlabel', text: 'PAC Decision' }),
        pacCell(r),
        r.pac_match ? h('span', { class: 'chip ' + (r.pac_match === 'Match' ? 'green' : 'red'), text: r.pac_match === 'Match' ? 'Same as Decision' : 'Differs from Decision' }) : null
      ].filter(Boolean)));
    }
    return h('div', { class: 'verdict ' + kind }, kids);
  }
  function drawerRevised(r) {
    var kids = [verdictBlock(r)];
    if (r.decision_reason) {
      var isApprove = recKind(r) === 'Approved';
      kids.push(h('div', { class: 'why-reason ' + (isApprove ? 'approve' : 'deny') }, [
        h('div', { class: 'why-reason-t', text: isApprove ? 'Why APPROVE' : 'Why DENY' }),
        h('p', { class: 'why-reason-p', text: r.decision_reason })
      ]));
    }
    var routeKids = [h('div', { class: 'box' }, [
      h('div', { class: 't', text: 'Lane — routing only, not a decision' }),
      h('div', null, [r.lane ? lanePill(r.lane, r.lane_tooltip || r.lane_reason) : h('span', { class: 'muted', text: 'No routing lane' })]),
      r.lane_reason ? h('div', { class: 'muted', style: 'margin-top:10px;font-size:12.5px;line-height:1.45', text: r.lane_reason }) : null
    ].filter(Boolean))];
    if (state.view !== 'revised') {
      routeKids.push(h('div', { class: 'box' }, [
        h('div', { class: 't', text: 'Auto-Approve gate' }),
        h('div', null, [boolPill(r.auto_approve, 'Passed', 'Not passed')]),
        h('div', { class: 'muted', style: 'margin-top:10px;font-size:12.5px;line-height:1.45', text: 'A check that all 10 gates pass for the AUTO label. It is not the decision; the decision is shown above.' })
      ]));
    }
    kids.push(sec('Routing & gate', h('div', { class: 'compare' }, routeKids)));
    var rfSec = redFlagSec(r);
    if (rfSec) kids.push(rfSec);
    var dsec = docSec(r);
    if (dsec) kids.push(dsec);
    var wsec = wealthSec(r);
    if (wsec) kids.push(wsec);
    var enSec = endorsedSec(r);
    if (enSec) kids.push(enSec);
    var ovSec = overrideSec(r);
    if (ovSec) kids.push(ovSec);
    var wSec = watchSec(r);
    if (wSec) kids.push(wSec);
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
  var lastFocus = null;
  function openDrawer(r, tr) {
    var c = cfg();
    state.selected = r.id;
    Array.prototype.forEach.call(document.querySelectorAll('#tbl tbody tr'), function (x) { x.classList.toggle('sel', x === tr); });
    $('d-title').textContent = r.name || '—';
    $('d-sub').textContent = [r.email, r.organization, r.industry && r.industry !== 'Unknown' ? r.industry : ''].filter(Boolean).join(' · ') || dash(r.title);
    var body = $('d-body'); clear(body);
    var kids = drawerRevised(r);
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
      ['Client acquisition & athlete-facing practitioners', 'Deny unless an established C-suite / partner with clear scale and give-first commitments.'],
      ['Owners & founders', 'Auto-eligible only with a C-suite title (e.g. Founder & CEO) on a company domain and no small / early-stage signal. Owner or Founder alone is a close call (approve or deny on the evidence) with company size or revenue to confirm on the call.'],
      ['Seniority floor', 'Manager, Coordinator, Associate and PM titles are a Deny without P&L, a referral, or a senior LinkedIn role. Students always Decline.'],
      ['Thin info', 'Never approve on a company name alone. A blank title caps confidence at 55%, but the decision is still approve or deny.'],
      ['Contribution', 'A missing answer is neutral (settle it on the call), but one-word or self-serving answers ("networking", "exposure") are weak intent.'],
      ['Athlete routing first', 'Athlete Routing is shown only when the applicant is confirmed to be a current or former professional athlete (for example a professional-league player, an Olympian or a pro world champion). Amateur, college, competitive-only or national-team-only athletes, people who manage or represent athletes, and unverified athlete claims do not get the pill. Each pill is backed by a verified flag and a one-line source note in the data.'],
      ['Already-advanced relationship records', 'Outbound / relationship records that have already advanced on the Deal Board are excluded from evaluation. They are not rescored in Unreviewed or All Decisions.'],
      ['Full referral & endorsement reading', 'Read endorsed_by, referral_name, exec_circle_origin, the endorsement question and endorsement_code_submitted across the deal and all associated contacts. endorsement_code_issued is the member’s own code and does not count as an endorsement.'],
      ['Endorsed → Qualified Lead', 'Anyone with a named endorser goes straight to Qualified Lead: approve (firm), overriding fit scoring and any deny, including close calls, Watch Category and Athlete Routing. The lane pill stays, a code/name mismatch is shown as context, and the original fit rationale is kept in the drawer. Only Stay Away / Do NOT Solicit overrides an endorsement.'],
      ['Stay-away list', 'Anyone in Stay Away or Do NOT Solicit is declined.'],
      ['Fit-only LinkedIn / web enrichment & contact notes', 'Enrich blank, stale or below-floor titles from LinkedIn / web strictly for role and scale. Never use post-decision notes as fit evidence. Contact or LinkedIn discrepancies are logged as lightweight informational notes in the detail drawer; they do not block a fit pre-approval, because PAC’s PCFI identity check verifies identity downstream.']
    ],
    gate: ['Confidence at least 80%', 'Senior title (C-suite, President, Partner / MD, SVP+)', 'Named organization + company email domain',
      'Not a watch category (wealth, insurance, agency, real estate, lending)', 'Not a practitioner / consultant selling to athletes',
      'Athlete signal handled (routed to athlete review first)', 'Not selling / self-serving intent', 'Established / confirmed scale',
      'Sufficient information on the record', 'Not stay-away, do-not-solicit or a duplicate'],
    lanes: [
      ['WATCH CATEGORY', 'peri', 'Watch Categories', 'From the PAC Executive Circle Qualification Framework: “Wealth managers, financial advisors, insurance professionals, agents, and real estate professionals are scored like every other candidate… every candidate in these categories gets the filter-line conversation with a membership manager before approval, even if they meet an approval credential.” The specific watch category is shown in the row tooltip and the detail drawer.'],
      ['ATHLETE ROUTING', 'peri', 'Athletes and Former Athletes', 'Shown only for applicants confirmed to be current or former professional athletes. From the Framework section “Athletes and Former Athletes”: someone who qualifies for PAC athlete membership but not the Circle “is directed to athlete membership”; someone who qualifies for both “may choose either Executive Circle or Signature membership.” The specific athlete rule is shown in the row tooltip and the detail drawer. Stay Away / Do NOT Solicit is a deal-board stage and a red flag in the Framework, not a lane.']
    ],
    recs: [
      ['approve', 'approve', 'Firm Approve at 80–95% confidence when a C-suite, President, Founder & CEO, Partner/MD/GP, SVP/EVP, Executive Director, or VP/Director role is clear on the board or verified on LinkedIn, with no watch-category or unconfirmed-scale flag. Contact or LinkedIn discrepancies do not block pre-approval. AUTO appears only when all 10 Auto-Approve Ready gates pass (shadow mode).'],
      ['deny', 'deny', 'Firm Deny at 80–95% confidence for Stay Away / Do NOT Solicit, students, athlete-facing practitioners without senior scale, junior or non-executive roles with no referral, and one-word or self-serving answers with no executive profile.']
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
      h('p', { class: 'mnote', text: 'PACExecApproval is a fit pre-approval step. It scores whether someone can create real opportunities and will give first. Already-advanced outbound / relationship records are excluded from evaluation because they have already moved forward on the Deal Board. The Lane (routing) column shows only the routing categories defined in PAC’s Executive Circle Qualification Framework — Watch Categories and Athletes and Former Athletes — with the specific reason in the row tooltip and the detail drawer. A lane tells the team where to route the applicant; it is never the decision. The Decision column (APPROVE or DENY) is the decision. Other rows have no lane pill. Pre-approved applicants then go through PAC’s downstream PCFI identity check and the team background check. Contact or LinkedIn discrepancies are noted for that later step; they do not block a fit pre-approval. No background or conduct checks are part of scoring here.' })
    ]));
    m.appendChild(mCard('5 weighted dimensions', [h('div', { class: 'mdims' }, METHOD.dims.map(function (d) {
      return h('div', { class: 'mdim' }, [
        h('div', { class: 'mdk' }, [h('span', { text: d[0] }), h('b', { text: d[1] + '%' })]),
        h('div', { class: 'mbar' }, [h('span', { style: 'width:' + (d[1] * 4) + '%' })])
      ]);
    }))]));
    m.appendChild(mCard(METHOD.rules.length + ' calibration rules (Dec 2026)', [h('ol', { class: 'mrules' }, METHOD.rules.map(function (r) {
      return h('li', null, [h('b', { text: r[0] + '. ' }), r[1]]);
    }))], 'wide'));
    m.appendChild(mCard('10-point Auto-Approve Ready gate', [
      h('p', { class: 'mnote', style: 'margin-top:0', text: 'Shadow mode \u00b7 requires \u2265 80% confidence \u00b7 never auto-deny. Every check must pass.' }),
      h('div', { class: 'gates' }, METHOD.gate.map(function (g, i) {
        return h('div', { class: 'gate pass' }, [h('span', { class: 'gi', text: '\u2713' }), h('span', null, [h('span', { class: 'gn', text: 'G' + (i + 1) + ' ' }), g])]);
      }))
    ]));
    m.appendChild(mCard('Framework routing lanes (routing only, not decisions)', [h('div', { class: 'mlanes' }, METHOD.lanes.map(function (l) {
      return h('div', { class: 'mlane' }, [h('span', { class: 'pill lane ' + l[1], text: l[0] }), h('div', null, [h('b', { text: l[2] }), h('p', { text: l[3] })])]);
    }))]));
    m.appendChild(mCard('Watch Category — filter-line call before approval', [
      h('p', { class: 'mnote', style: 'margin-top:0', text: 'Wealth managers, financial advisors, insurance professionals, agents and athlete representation, real estate, lending and investment-product professionals are scored on fit like everyone else, but they are never auto-approved and always get a filter-line call with a membership manager before approval. This is not request more info and it is not a deny: the approve or deny call stands on fit. Approve rows read “Approve on fit → filter-line call before admission”; deny rows read “Deny on fit (filter-line call only if PAC wants to reconsider)”.' }),
      h('ol', { class: 'mrules' }, [
        'They understand the Circle is a community where members deliver for athletes.',
        'They can name 12-month commitments that aren’t sales of their own services (mentoring, intros, hiring, hosting).',
        'They accept the social contract: privacy, and no soliciting PAC athletes as clients.',
        'They understand business may follow but isn’t the purpose.',
        'Agents and representation: certification status (e.g. NFLPA or state NIL registration).'
      ].map(function (x) { return h('li', { text: x }); })),
      h('p', { class: 'mnote', text: 'The drawer adds applicant-specific items where the record supports them, such as company scale, seniority, or a personal email with the title taken from the application answer.' })
    ], 'wide'));
    m.appendChild(mCard('Auto calls and framework wording', [
      h('p', { class: 'mnote', style: 'margin-top:0', text: 'Only obvious calls get a label: AUTO DENY or AUTO APPROVE. Every other applicant has no label, including firm denies that are not obvious and all close calls. A label never changes the decision.' }),
      h('p', { class: 'mnote', text: 'AUTO APPROVE is a judgement label for an obvious approve. It is separate from the AUTO pill and Auto-Approve Ready, which mean all 10 gates in the shadow-mode Auto-Approve Ready gate passed.' }),
      h('p', { class: 'mnote', text: 'The drawer’s “What the framework says” section quotes the PAC Executive Circle Qualification Framework word for word: the Decline standard, the red flags (selling to athletes, cannot name a contribution), the athlete-membership rule, or the unclear-founder case, whichever actually fits the applicant.' })
    ], 'wide'));
    m.appendChild(mCard('Decisions are binary', [
      h('p', { class: 'mnote', style: 'margin-top:0', text: 'Every evaluated applicant gets one binary decision: APPROVE or DENY. There is no request more_info outcome. Close calls are not tagged on the dashboard; the confidence % shows how sure the decision is, and a blank title caps confidence at 55% but the decision is still approve or deny. When the bot decided deny and the PAC team approved on the deal board, the dashboard shows approve (PAC OVERRIDE) and keeps the original rationale in the drawer; any other disagreement is simply a mismatch. Anyone with a named endorser is shown as approve (ENDORSED) and goes straight to Qualified Lead — unless they are in Stay Away / Do NOT Solicit.' }),
      h('p', { class: 'mnote', text: 'Company market cap (public companies) or best public scale signal (private companies), and a net-worth estimate only where a real public source exists, are shown in the drawer as context for Business Impact and Influence. Wealth alone is never the reason to approve, and no number is ever inferred from a title.' }),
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
        h('span', null, [' Auto-Approve Ready precision: ', h('b', { text: '100% (6/6)' }), ' in the scored set and ', h('b', { text: '97.4% (38/39)' }), ' across all 300 non-comped decided deals.'])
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
