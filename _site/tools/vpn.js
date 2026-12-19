/* VPN Dashboard.
 *
 * Draws what /api/vpn/summary returns. The Worker behind that path (source in
 * infra/vpn-stats/worker/src/index.js) verifies the sign-in token and the
 * account on every call, so nothing in this file is an authorization
 * boundary. Every value from the server is written with textContent or as an
 * SVG attribute set by this code, never as markup.
 */
(function () {
  'use strict';

  var API = '/api/vpn/summary';
  var REQUEST_TIMEOUT_MS = 20000;
  var AUTO_REFRESH_MS = 2 * 60 * 1000;
  var PAGE_ROWS = 25;
  /* Data colors identify a server in the chart. They carry meaning, so they
     stay fixed rather than following the theme accent. */
  var SERVER_COLORS = ['#2E8B57', '#4682B4', '#CC7000', '#6A0DAD', '#CC0000', '#87CEEB'];
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var root = document.getElementById('vpn-dashboard');
  if (!root) return;

  function $(id) { return document.getElementById(id); }

  var ui = {
    message: $('vpn-message'),
    account: $('vpn-account'),
    auth: $('vpn-auth'),
    google: $('vpn-signin-google'),
    github: $('vpn-signin-github'),
    content: $('vpn-content'),
    refresh: $('vpn-refresh'),
    updated: $('vpn-updated'),
    servers: $('vpn-servers'),
    chart: $('vpn-chart'),
    legend: $('vpn-legend'),
    trafficTotal: $('vpn-traffic-total'),
    sessions: $('vpn-sessions'),
    countries: $('vpn-countries'),
    clients: $('vpn-clients'),
    topDestinations: $('vpn-top-destinations'),
    recentDestinations: $('vpn-recent-destinations'),
    rejects: $('vpn-rejects'),
    audit: $('vpn-audit'),
    rangeButtons: Array.prototype.slice.call(root.querySelectorAll('.vpn-range [data-days]'))
  };

  var state = { user: null, days: 7, request: 0, timer: null, data: null };

  /* ------------------------------ formatting ------------------------------ */

  function setStatus(text, tone) {
    ui.message.textContent = text || '';
    if (tone) ui.message.setAttribute('data-tone', tone);
    else ui.message.removeAttribute('data-tone');
  }

  function bytes(value) {
    var n = Number(value) || 0;
    var units = ['B', 'KB', 'MB', 'GB', 'TB'];
    var i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
    return (i === 0 ? String(Math.round(n)) : n.toFixed(n < 10 ? 2 : 1)) + ' ' + units[i];
  }

  function duration(seconds) {
    var s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s < 60) return s + ' s';
    var m = Math.floor(s / 60);
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60);
    var rest = m % 60;
    if (h < 48) return h + ' h' + (rest ? ' ' + rest + ' min' : '');
    return Math.floor(h / 24) + ' d ' + (h % 24) + ' h';
  }

  function when(ts) {
    if (!Number.isFinite(ts) || ts <= 0) return '';
    try {
      return new Date(ts * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (error) {
      return '';
    }
  }

  function ago(ts, now) {
    if (!Number.isFinite(ts)) return 'never';
    var diff = Math.max(0, now - ts);
    if (diff < 90) return 'just now';
    return duration(diff) + ' ago';
  }

  var regionNames = null;
  try { regionNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (error) { regionNames = null; }

  function country(code) {
    if (typeof code !== 'string' || !/^[A-Z]{2}$/.test(code)) return code ? String(code) : 'Unknown';
    var name = '';
    try { name = regionNames ? regionNames.of(code) : ''; } catch (error) { name = ''; }
    return name && name !== code ? name + ' (' + code + ')' : code;
  }

  function serverName(id) {
    var list = state.data && state.data.servers ? state.data.servers : [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i].host;
    return String(id || '');
  }

  function serverColor(id) {
    var list = state.data && state.data.servers ? state.data.servers : [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return SERVER_COLORS[i % SERVER_COLORS.length];
    return '#888888';
  }

  /* ------------------------------ DOM helpers ------------------------------ */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function empty(container, text) {
    container.replaceChildren(el('p', 'tool-note', text));
  }

  /* columns: [{ label, value(row) -> string, numeric }] */
  function table(container, columns, rows, emptyText) {
    if (!rows || rows.length === 0) { empty(container, emptyText || 'Nothing recorded in this period.'); return; }
    var shown = PAGE_ROWS;
    var wrap = el('div', 'vpn-table-wrap');
    var tableNode = el('table', 'vpn-table');
    var thead = el('thead');
    var headRow = el('tr');
    columns.forEach(function (column) {
      var th = el('th', column.numeric ? 'vpn-num' : '', column.label);
      th.scope = 'col';
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    var tbody = el('tbody');
    tableNode.appendChild(thead);
    tableNode.appendChild(tbody);
    wrap.appendChild(tableNode);
    var more = el('button', 'tool-button vpn-more', '');
    more.type = 'button';

    function draw() {
      var fragment = document.createDocumentFragment();
      rows.slice(0, shown).forEach(function (row) {
        var tr = el('tr');
        columns.forEach(function (column) {
          var value = column.value(row);
          var td = el('td', column.numeric ? 'vpn-num' : '');
          if (column.server) {
            var dot = el('span', 'vpn-dot');
            dot.style.backgroundColor = serverColor(row.server);
            td.appendChild(dot);
            td.appendChild(document.createTextNode(value));
          } else {
            td.textContent = value === undefined || value === null ? '' : String(value);
          }
          tr.appendChild(td);
        });
        fragment.appendChild(tr);
      });
      tbody.replaceChildren(fragment);
      more.hidden = rows.length <= shown;
      more.textContent = 'Show ' + Math.min(PAGE_ROWS, rows.length - shown) + ' more of ' + (rows.length - shown);
    }

    more.addEventListener('click', function () { shown += PAGE_ROWS; draw(); });
    draw();
    container.replaceChildren(wrap, more);
  }

  var SERVER_COLUMN = { label: 'Server', server: true, value: function (r) { return serverName(r.server); } };

  /* ------------------------------ rendering ------------------------------ */

  function renderServers(data) {
    var latestById = {};
    (data.latest || []).forEach(function (h) { latestById[h.server] = h; });
    var todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    var todaySeconds = Math.floor(todayStart.getTime() / 1000);
    var today = {};
    (data.hourly || []).forEach(function (row) {
      if (row.hour + 3600 <= todaySeconds) return;
      var t = today[row.server] || (today[row.server] = { up: 0, down: 0 });
      t.up += row.up;
      t.down += row.down;
    });
    var fragment = document.createDocumentFragment();
    (data.servers || []).forEach(function (server) {
      var h = latestById[server.id];
      var card = el('article', 'vpn-card');
      card.style.borderTopColor = serverColor(server.id);
      var head = el('div', 'vpn-card-head');
      head.appendChild(el('h3', 'vpn-card-title', server.host));
      var ok = h && !h.stale && h.xray_ok === 1 && h.nginx_ok === 1;
      var pill = el('span', 'vpn-state ' + (!h ? 'is-unknown' : ok ? 'is-ok' : 'is-bad'), !h ? 'No data yet' : h.stale ? 'Not reporting' : ok ? 'Running' : 'Service down');
      head.appendChild(pill);
      card.appendChild(head);
      var facts = el('dl', 'vpn-facts');
      function fact(label, value) {
        facts.appendChild(el('dt', '', label));
        facts.appendChild(el('dd', '', value));
      }
      var t = today[server.id] || { up: 0, down: 0 };
      fact('Region', server.region);
      fact('Today', bytes(t.down) + ' down, ' + bytes(t.up) + ' up');
      if (h) {
        var online = 0;
        (h.online || []).forEach(function (u) { online += (u.ips || []).length; });
        fact('Online now', online === 0 ? 'Nobody' : online + (online === 1 ? ' address' : ' addresses'));
        fact('Last report', ago(h.ts, data.now));
        fact('Uptime', duration(h.uptime_s));
        fact('Load', h.load1 === null ? 'n/a' : String(h.load1));
        fact('Memory', h.mem_pct === null ? 'n/a' : h.mem_pct + '%');
        fact('Disk', h.disk_pct === null ? 'n/a' : h.disk_pct + '%');
        fact('Certificate', h.cert_days === null ? 'n/a' : h.cert_days + ' days left');
        fact('Software', h.xray_version || 'n/a');
      }
      card.appendChild(facts);
      fragment.appendChild(card);
    });
    ui.servers.replaceChildren(fragment);
  }

  function renderChart(data) {
    var hourly = data.hourly || [];
    var byHour = data.days <= 1;
    var buckets = new Map();
    var start = new Date((data.now - data.days * 86400) * 1000);
    if (byHour) start.setMinutes(0, 0, 0); else start.setHours(0, 0, 0, 0);
    var cursor = new Date(start.getTime());
    var end = new Date(data.now * 1000);
    while (cursor <= end) {
      buckets.set(cursor.getTime(), {});
      if (byHour) cursor.setHours(cursor.getHours() + 1); else cursor.setDate(cursor.getDate() + 1);
    }
    var totalUp = 0;
    var totalDown = 0;
    hourly.forEach(function (row) {
      var d = new Date(row.hour * 1000);
      if (byHour) d.setMinutes(0, 0, 0); else d.setHours(0, 0, 0, 0);
      var bucket = buckets.get(d.getTime());
      if (!bucket) return;
      bucket[row.server] = (bucket[row.server] || 0) + row.up + row.down;
      totalUp += row.up;
      totalDown += row.down;
    });
    ui.trafficTotal.textContent = bytes(totalDown) + ' down, ' + bytes(totalUp) + ' up';
    var keys = Array.from(buckets.keys());
    var max = 0;
    keys.forEach(function (k) {
      var sum = 0;
      Object.keys(buckets.get(k)).forEach(function (s) { sum += buckets.get(k)[s]; });
      max = Math.max(max, sum);
    });
    var width = 720;
    var height = 220;
    var padLeft = 64;
    var padBottom = 28;
    var plotW = width - padLeft - 8;
    var plotH = height - padBottom - 12;
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.setAttribute('class', 'vpn-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Traffic per ' + (byHour ? 'hour' : 'day') + ' for each server');
    function line(y, label) {
      var l = document.createElementNS(SVG_NS, 'line');
      l.setAttribute('x1', padLeft); l.setAttribute('x2', width - 8);
      l.setAttribute('y1', y); l.setAttribute('y2', y);
      l.setAttribute('class', 'vpn-grid');
      svg.appendChild(l);
      var t = document.createElementNS(SVG_NS, 'text');
      t.setAttribute('x', padLeft - 6); t.setAttribute('y', y + 4);
      t.setAttribute('text-anchor', 'end');
      t.setAttribute('class', 'vpn-axis');
      t.textContent = label;
      svg.appendChild(t);
    }
    for (var g = 0; g <= 4; g += 1) line(12 + plotH - (plotH * g) / 4, max ? bytes((max * g) / 4) : (g === 0 ? '0' : ''));
    var slot = plotW / Math.max(1, keys.length);
    var barW = Math.max(2, slot * 0.7);
    var servers = (data.servers || []).map(function (s) { return s.id; });
    var labelEvery = Math.max(1, Math.ceil(keys.length / 10));
    keys.forEach(function (k, index) {
      var x = padLeft + index * slot + (slot - barW) / 2;
      var y = 12 + plotH;
      servers.forEach(function (id) {
        var value = buckets.get(k)[id] || 0;
        if (!value || !max) return;
        var h = (value / max) * plotH;
        y -= h;
        var rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', x.toFixed(1));
        rect.setAttribute('y', y.toFixed(1));
        rect.setAttribute('width', barW.toFixed(1));
        rect.setAttribute('height', Math.max(1, h).toFixed(1));
        rect.setAttribute('fill', serverColor(id));
        var title = document.createElementNS(SVG_NS, 'title');
        title.textContent = serverName(id) + ', ' + new Date(k).toLocaleString(undefined, byHour ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric' }) + ', ' + bytes(value);
        rect.appendChild(title);
        svg.appendChild(rect);
      });
      if (index % labelEvery === 0) {
        var t = document.createElementNS(SVG_NS, 'text');
        t.setAttribute('x', (padLeft + index * slot + slot / 2).toFixed(1));
        t.setAttribute('y', height - 8);
        t.setAttribute('text-anchor', 'middle');
        t.setAttribute('class', 'vpn-axis');
        t.textContent = new Date(k).toLocaleString(undefined, byHour ? { hour: '2-digit' } : { month: 'short', day: 'numeric' });
        svg.appendChild(t);
      }
    });
    ui.chart.replaceChildren(svg);
    var legend = document.createDocumentFragment();
    (data.servers || []).forEach(function (s) {
      var item = el('span', 'vpn-legend-item');
      var dot = el('span', 'vpn-dot');
      dot.style.backgroundColor = serverColor(s.id);
      item.appendChild(dot);
      item.appendChild(document.createTextNode(s.host));
      legend.appendChild(item);
    });
    ui.legend.replaceChildren(legend);
  }

  function locations(list) {
    if (!list || list.length === 0) return '';
    return list.map(function (l) { return (l.ip || 'address removed') + (l.country ? ' (' + l.country + ')' : ''); }).join(', ');
  }

  function render(data) {
    state.data = data;
    var account = data.account || {};
    ui.account.textContent = 'Signed in with ' + (account.provider === 'github.com' ? 'GitHub' : 'Google') + (account.email ? ' as ' + account.email : '') + '.';
    ui.account.hidden = false;
    ui.updated.textContent = 'Updated ' + new Date(data.now * 1000).toLocaleTimeString();
    renderServers(data);
    renderChart(data);
    table(ui.sessions, [
      SERVER_COLUMN,
      { label: 'User', value: function (r) { return r.user; } },
      { label: 'Started', value: function (r) { return when(r.start); } },
      { label: 'Ended', value: function (r) { return data.now - r.end < 600 ? 'Active' : when(r.end); } },
      { label: 'Length', numeric: true, value: function (r) { return duration(r.end - r.start); } },
      { label: 'Down', numeric: true, value: function (r) { return bytes(r.down); } },
      { label: 'Up', numeric: true, value: function (r) { return bytes(r.up); } },
      { label: 'From', value: function (r) { return locations(r.locations); } }
    ], data.sessions, 'No sessions in this period.');
    table(ui.countries, [
      SERVER_COLUMN,
      { label: 'Country', value: function (r) { return country(r.country); } },
      { label: 'Tunnels', numeric: true, value: function (r) { return r.tunnels; } },
      { label: 'Data sent', numeric: true, value: function (r) { return bytes(r.bytes); } },
      { label: 'Last seen', value: function (r) { return when(r.last_ts); } }
    ], data.countries, 'No connections in this period.');
    table(ui.clients, [
      SERVER_COLUMN,
      { label: 'Address', value: function (r) { return r.ip || 'Removed after 7 days'; } },
      { label: 'Country', value: function (r) { return country(r.country); } },
      { label: 'Tunnels', numeric: true, value: function (r) { return r.tunnels; } },
      { label: 'Tunnel time', numeric: true, value: function (r) { return duration(r.dur_total); } },
      { label: 'Longest', numeric: true, value: function (r) { return duration(r.dur_max); } },
      { label: 'Data sent', numeric: true, value: function (r) { return bytes(r.bytes); } },
      { label: 'First seen', value: function (r) { return when(r.first_ts); } },
      { label: 'Last seen', value: function (r) { return when(r.last_ts); } }
    ], data.clients, 'No client addresses in this period.');
    var destinationColumns = [
      SERVER_COLUMN,
      { label: 'User', value: function (r) { return r.user; } },
      { label: 'Domain', value: function (r) { return r.host; } },
      { label: 'Port', numeric: true, value: function (r) { return r.port + '/' + r.network; } },
      { label: 'Connections', numeric: true, value: function (r) { return r.count; } },
      { label: 'Last', value: function (r) { return when(r.last_ts); } }
    ];
    table(ui.topDestinations, destinationColumns, data.topDestinations, 'No domains recorded in this period.');
    table(ui.recentDestinations, destinationColumns, data.recentDestinations, 'No domains recorded in this period.');
    table(ui.rejects, [
      SERVER_COLUMN,
      { label: 'Address', value: function (r) { return r.ip || 'Removed after 7 days'; } },
      { label: 'Reason', value: function (r) { return r.reason; } },
      { label: 'Count', numeric: true, value: function (r) { return r.count; } },
      { label: 'Last', value: function (r) { return when(r.last_ts); } }
    ], data.rejects, 'No refused connections in this period.');
    table(ui.audit, [
      { label: 'When', value: function (r) { return when(r.ts); } },
      { label: 'Outcome', value: function (r) { return r.outcome; } },
      { label: 'Account', value: function (r) { return r.uid || 'none'; } },
      { label: 'Address', value: function (r) { return r.ip || ''; } }
    ], data.refusedAccess, 'No refused sign-ins.');
  }

  /* ------------------------------ data ------------------------------ */

  function load() {
    var user = window.siteAuth && window.siteAuth.user();
    if (!user || typeof user.getIdToken !== 'function') return;
    var ticket = ++state.request;
    ui.refresh.disabled = true;
    if (!state.data) setStatus('Loading the dashboard.');
    user.getIdToken().then(function (token) {
      var controller = new AbortController();
      var timer = window.setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS);
      /* A unique URL per call, because the edge cache keys on the URL. */
      var url = API + '?days=' + state.days + '&_=' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      return fetch(url, {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: controller.signal
      }).then(function (response) {
        return response.text().then(function (raw) {
          var body = null;
          try { body = raw ? JSON.parse(raw) : null; } catch (error) { body = null; }
          if (!response.ok) {
            var failure = new Error((body && typeof body.message === 'string' && body.message) || 'The request failed (' + response.status + ').');
            failure.status = response.status;
            throw failure;
          }
          if (!body || !Array.isArray(body.servers)) throw new Error('The dashboard returned an unexpected answer.');
          return body;
        });
      }).finally(function () { window.clearTimeout(timer); });
    }).then(function (data) {
      if (ticket !== state.request || !state.user) return;
      render(data);
      ui.content.hidden = false;
      setStatus('');
    }).catch(function (error) {
      if (ticket !== state.request) return;
      if (error && error.status === 403) {
        ui.content.hidden = true;
        state.data = null;
        setStatus('This account does not have access to the VPN dashboard.', 'error');
        return;
      }
      setStatus(error && error.name === 'AbortError' ? 'The request took too long. Try again.' : (error && error.message) || 'Something went wrong. Try again.', 'error');
    }).finally(function () {
      if (ticket === state.request) ui.refresh.disabled = false;
    });
  }

  function schedule() {
    window.clearInterval(state.timer);
    state.timer = window.setInterval(function () {
      if (document.visibilityState === 'visible' && state.user) load();
    }, AUTO_REFRESH_MS);
  }

  /* ------------------------------ wiring ------------------------------ */

  ui.rangeButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      var days = Number(button.getAttribute('data-days'));
      if (![1, 7, 30].includes(days)) return;
      state.days = days;
      ui.rangeButtons.forEach(function (b) { b.setAttribute('aria-pressed', b === button ? 'true' : 'false'); });
      load();
    });
  });
  ui.refresh.addEventListener('click', load);

  function signIn(provider, trigger) {
    if (!window.siteAuth) return;
    trigger.disabled = true;
    Promise.resolve().then(function () { return window.siteAuth.signIn(provider); }).catch(function () {
      trigger.disabled = false;
    });
  }
  ui.google.addEventListener('click', function () { signIn('google.com', ui.google); });
  ui.github.addEventListener('click', function () { signIn('github.com', ui.github); });

  if (!window.siteAuth) {
    setStatus('Sign-in is not available on this page.', 'error');
    return;
  }

  function onIdentity(user) {
    var previous = state.user;
    state.user = user;
    if (!user) {
      state.request += 1;
      state.data = null;
      ui.content.hidden = true;
      ui.account.hidden = true;
      ui.auth.hidden = false;
      ui.google.disabled = false;
      ui.github.disabled = false;
      setStatus('Sign in with the owner account to see the dashboard.');
      return;
    }
    ui.auth.hidden = true;
    if (previous && previous.uid === user.uid && state.data) return;
    load();
    schedule();
  }

  window.siteAuth.ready().catch(function () { return null; }).then(function () {
    window.siteAuth.onChange(onIdentity);
  });
})();
