'use strict';
const $ = s => document.querySelector(s);
const STALE = 180, STALE_FIELD = 1200; // seconds without a location (field staff report every 15 min)

/** Build an element. Text is always set as text, never as HTML. */
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return e;
}
const fmt = (ts, o) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...o }).format(ts * 1000);
const clock = ts => fmt(ts, { hour: '2-digit', minute: '2-digit', hour12: false });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

let toastTimer;
function toast(msg) {
  $('#toast').textContent = msg;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 4000);
}

// the same files are served by the Pi and by GitHub Pages; the data always comes from the Pi
const API = location.hostname === 'cijos.github.io' ? 'https://raspberrypi.tail45ab80.ts.net/fieldmate/api/' : 'api/';
const KEY = 'fieldmate_admin';

async function api(path, body, raw) {
  let r;
  const headers = {}, token = localStorage.getItem(KEY);
  if (token && path !== 'login') headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    r = await fetch(API + path, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
  } catch { throw new Error('No connection to the server'); }
  if (raw && r.ok) return r.blob();
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== 'login') showLogin();
  if (!r.ok) throw new Error(j.error || 'Server error');
  return j;
}
/** Run an action and show any error. */
const act = fn => async ev => { ev?.preventDefault?.(); try { await fn(ev); } catch (e) { toast(e.message); } };

// ---------------------------------------------------------------- login, tabs
let tab = 'map', timer, role = 'admin';
const isAdmin = () => role === 'admin';
function showLogin() {
  localStorage.removeItem(KEY);
  clearCustomers();
  clearTimeout(timer);
  $('#app').hidden = true;
  $('#login').hidden = false;
}
$('#login').onsubmit = act(async () => {
  const f = $('#login');
  const r = await api('login', { user: f.user.value.trim(), password: f.password.value });
  localStorage.setItem(KEY, r.token);
  tab = 'map';
  f.password.value = '';
  start();
});
$('#logout').onclick = act(async () => { await api('logout', {}); showLogin(); });

const loaders = { map: () => { map?.invalidateSize(); }, history: loadHistory, customers: () => loadCustomers(), attendance: loadAttendance, staff: loadStaff, settings: () => isAdmin() ? Promise.all([loadStaff(), loadAccounts()]) : null, about: () => {}, faq: () => {} };
function show(name) {
  if (!isAdmin() && document.querySelector(`nav [data-tab="${name}"]`)?.classList.contains('admin-only')) name = 'map';
  tab = name;
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('on', b.dataset.tab === name);
  for (const m of document.querySelectorAll('main')) m.hidden = m.id !== 'tab-' + name;
  act(loaders[name])();
}
document.querySelectorAll('nav button').forEach(b => { b.onclick = () => show(b.dataset.tab); });

// ------------------------------------------------------------------- live map
let map, fitted = false;
const pins = new Map();

function pinIcon(cls, label, lift = 0) {
  return L.divIcon({ className: '', iconSize: [0, 0],
    html: el('div', { className: 'pin ' + cls }, el('b', {}, el('span', { textContent: label })), el('i', { className: lift ? "line" : "", style: lift ? `height:${6 + lift}px` : "" })) });
}
/** Raise the labels of people standing close together, so that all stay readable. */
function stack() {
  const placed = [];
  for (const p of pins.values()) {
    const at = map.latLngToContainerPoint(p.getLatLng()), w = 12 + Math.min(p.label.length, 24) * 4.5;
    let y = at.y;
    for (let hit; (hit = placed.find(q => Math.abs(q.x - at.x) < q.w + w && Math.abs(q.y - y) < 25));) y = hit.y - 26;
    placed.push({ x: at.x, y, w });
    const lift = Math.round(at.y - y), sig = p.cls + p.label + lift;
    if (p.sig !== sig) { p.sig = sig; p.setIcon(pinIcon(p.cls, p.label, lift)); }
  }
}
function state(s, now) {
  if (!s.loc) return ['stale', s.phone ? 'No location yet' : 'No phone'];
  if (/leave$/i.test(s.att.status)) return ['stale', 'On leave'];
  if (s.att.out && !s.fast) return ['stale', 'Checked out ' + clock(s.att.out.ts)];
  // office staff are located only around check-in and check-out: show where they were then
  if (s.kind === 'office' && !s.fast && !s.loc.unsure && s.loc.ts >= Date.parse(today() + 'T00:00:00+05:30') / 1000)
    return s.loc.office ? ['in', 'In office at ' + clock(s.loc.ts)] : ['away', 'Away at ' + clock(s.loc.ts)];
  if (now - s.loc.ts > (s.kind === 'field' && !s.fast ? STALE_FIELD : STALE)) return ['stale', 'Last seen ' + ago(now - s.loc.ts)];
  if (s.loc.unsure) return ['stale', 'GPS unsure'];
  return s.loc.office ? ['in', 'In office'] : ['away', 'Away'];
}
function ago(s) {
  if (s < 60) return s + ' s ago';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  return s < 86400 ? Math.floor(s / 3600) + ' h ago' : Math.floor(s / 86400) + ' d ago';
}
const far = m => m < 1000 ? m + ' m' : (m / 1000).toFixed(1) + ' km';

async function poll() {
  clearTimeout(timer);
  let ok = true;
  try { draw(await api('live')); }
  catch (e) { ok = $('#login').hidden; $('#summary').textContent = e.message; }
  if (ok) timer = setTimeout(poll, document.hidden ? 30000 : 5000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden) poll(); });

let people = [], office, lastLive;
// Live map filter by staff type (all / office / field), remembered in this browser
const KIND_KEY = 'fieldmate_mapkind', KIND_NAME = { office: 'Office staff', field: 'Field staff' };
let mapKind = KIND_NAME[localStorage.getItem(KIND_KEY)] ? localStorage.getItem(KIND_KEY) : 'all';
$('#mkind').value = mapKind;
$('#mkind').onchange = () => {
  mapKind = $('#mkind').value;
  localStorage.setItem(KIND_KEY, mapKind);
  fitted = false;
  if (lastLive) draw(lastLive);
};
function draw(d) {
  lastLive = d;
  people = d.staff;
  office = d.office;
  $('#pending').hidden = !d.pending;
  $('#pending').textContent = d.pending;
  if (!map) {
    map = L.map('map').setView([d.office.lat, d.office.lon], 17);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
    map.on('zoomend', stack);
    L.circle([d.office.lat, d.office.lon], { radius: d.office.radius, color: '#14804a', weight: 2, fillOpacity: .12 }).addTo(map);
    L.marker([d.office.lat, d.office.lon], { icon: pinIcon('office', 'Office'), interactive: false, keyboard: false }).addTo(map);
  }
  const seen = new Set(), pts = [[d.office.lat, d.office.lon]];
  const count = { in: 0, away: 0, stale: 0 };
  const shown = mapKind === 'all' ? d.staff : d.staff.filter(s => s.kind === mapKind);
  const rows = shown.map(s => {
    const [cls, label] = state(s, d.now);
    count[cls]++;
    if (s.loc) {
      const at = [s.loc.lat, s.loc.lon];
      seen.add(s.id); pts.push(at);
      let p = pins.get(s.id);
      if (!p) { p = L.marker(at, { title: s.name, icon: pinIcon(cls, s.name) }).addTo(map); pins.set(s.id, p); }
      p.setLatLng(at);
      p.cls = cls; p.label = s.name;
      const pop = el('div', {}, el('strong', { textContent: s.name }), el('div', { textContent: `${label}, ${far(s.loc.dist)} from office` }),
        el('div', { textContent: `${clock(s.loc.ts)}, accurate to ${Math.round(s.loc.acc)} m` }));
      p.getPopup() ? p.setPopupContent(pop) : p.bindPopup(pop);
    }
    return person(s, d, cls, label);
  });
  for (const [id, p] of pins) if (!seen.has(id)) { p.remove(); pins.delete(id); }
  stack();
  if (!fitted && pts.length > 1) { fitted = true; map.fitBounds(pts, { padding: [60, 60], maxZoom: 17 }); }
  // keep keyboard focus across the redraw
  const key = document.activeElement?.dataset?.key;
  $('#people').replaceChildren(...rows);
  if (key) document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
  quietAlerts(d.staff.filter(s => s.quiet));
  $('#summary').textContent = (KIND_NAME[mapKind] ? KIND_NAME[mapKind] + ': ' : '') + `${count.in} in office, ${count.away} away, ${count.stale} no signal` +
    (d.working ? '' : '. Outside work hours: showing last known places.');
}

// ------------------------------------------------- field staff without a location for an hour
const quietText = q => `No location since ${clock(q.since)}${q.today ? '' : ' (none today)'}: ` +
  (q.online ? 'phone online, location (GPS) probably off' : 'phone not reaching the server (no internet or switched off)');
const told = new Set();
function quietAlerts(list) {
  $('#quiet').hidden = !list.length;
  $('#quiet').textContent = list.length ? `${list.length} field staff without a location for an hour: ${list.map(s => s.name).join(', ')}` : '';
  $('#alerts').hidden = !('Notification' in window) || Notification.permission !== 'default';
  for (const s of list) {
    const key = s.id + '-' + s.quiet.since;
    if (told.has(key)) continue;
    told.add(key);
    if ('Notification' in window && Notification.permission === 'granted')
      new Notification('FieldMate: ' + s.name, { body: quietText(s.quiet), tag: 'quiet-' + s.id });
  }
}
$('#alerts').onclick = async () => { await Notification.requestPermission(); $('#alerts').hidden = Notification.permission !== 'default'; };

function person(s, d, cls, label) {
  const a = s.att;
  const name = el('button', { className: 'name', textContent: `${s.name} (${s.emp_id})` });
  name.dataset.key = 'n' + s.id;
  name.onclick = () => { if (s.loc) { map.setView([s.loc.lat, s.loc.lon], 17); pins.get(s.id)?.openPopup(); } };
  const bits = [s.kind === 'field' ? 'Field' : 'Office', 'Attendance: ' + a.status];
  if (a.in) bits.push('in ' + clock(a.in.ts));
  if (a.out) bits.push('out ' + clock(a.out.ts));
  const bits2 = [];
  if (s.loc) bits2.push(far(s.loc.dist) + ' from office', 'updated ' + ago(Math.max(0, d.now - s.loc.ts)));
  if (s.battery !== null) bits2.push('battery ' + s.battery + '%');
  const bar = el('div', { className: 'bar' });
  const fast = (secs, text) => {
    const b = el('button', { textContent: text });
    b.dataset.key = 'f' + s.id + '-' + secs;
    b.onclick = act(async () => { await api('fast', { id: s.id, secs }); await poll(); });
    return b;
  };
  if (s.fast) {
    const l = s.fast.left;
    bar.append(el('span', { textContent: l === null ? `Asking for every ${s.fast.secs} s…`
      : `Every ${s.fast.secs} s, ${Math.floor(l / 60)}:${String(l % 60).padStart(2, '0')} left` }), fast(0, 'Stop'));
  } else if (isAdmin() && d.working && s.phone && s.kind === 'field' && !s.att.out) bar.append(el('span', { className: 'muted', textContent: 'Refresh every' }), fast(5, '5 s'), fast(10, '10 s'));
  const h = el('button', { textContent: 'History' });
  h.dataset.key = 'h' + s.id;
  h.onclick = () => { hist.id = s.id; hist.day = today(); show('history'); };
  if (isAdmin()) bar.append(h);
  if (isAdmin() && s.phone) {
    if (s.locate?.waiting) bar.append(el('span', { textContent: d.working ? 'Checking location…' : 'Checking location, can take 5 minutes…' }));
    else {
      const b = el('button', { textContent: 'Check location now' });
      b.dataset.key = 'l' + s.id;
      b.onclick = act(async () => { await api('locate', { id: s.id }); await poll(); });
      bar.append(b);
      if (s.locate) bar.append(el('span', { className: 'warn', textContent: `No answer to the ${clock(s.locate.ts)} check` }));
    }
  }
  return el('div', { className: 'person' },
    el('div', { className: 'top' }, name, el('span', { className: 'state ' + cls, textContent: label })),
    el('div', { className: 'muted', textContent: bits.join(' · ') }),
    bits2.length > 0 && el('div', { className: 'muted', textContent: bits2.join(' · ') }),
    (s.loc?.mock || a.flags.length > 0) && el('div', { className: 'warn', textContent: a.flags.join(', ') || 'Fake GPS' }),
    s.quiet && el('div', { className: 'bad', textContent: quietText(s.quiet) }),
    bar.childNodes.length > 0 && bar);
}

// -------------------------------------------------------------------- history
const hist = { id: null, day: null, points: [], seq: 0 };
let hmap, hlayer, hdot;
$('#hwho').onchange = () => { hist.id = +$('#hwho').value; act(loadHistory)(); };
$('#hday').onchange = () => { hist.day = $('#hday').value; act(loadHistory)(); };
$('#hreload').onclick = act(loadHistory);

function span(a, b) {
  const m = Math.round((b - a) / 60);
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60 ? m % 60 + ' min' : '');
}
async function loadHistory() {
  if (!people.length) people = (await api('live')).staff;
  if (!people.length) { $('#hsum').textContent = 'Add an employee first.'; return; }
  if (!people.some(p => p.id === hist.id)) hist.id = people[0].id;
  hist.day ||= today();
  const seq = ++hist.seq;
  let r;
  try { r = await api(`history?id=${hist.id}&d=${hist.day}`); }
  catch (e) {
    if (hist.day !== today()) { hist.day = today(); return loadHistory(); }      // that day has just been removed
    throw e;
  }
  if (seq !== hist.seq) return;                          // a newer choice was made meanwhile
  $('#hwho').replaceChildren(...people.map(p => el('option', { value: p.id, textContent: `${p.name} (${p.emp_id})` })));
  $('#hwho').value = hist.id;
  $('#hday').replaceChildren(...r.days.slice().reverse().map(d => el('option', { value: d.day,
    textContent: (d.day === today() ? 'Today' : fmt(Date.parse(d.day) / 1000, { weekday: 'short', day: 'numeric', month: 'short' })) + (d.off ? ' (off)' : '') })));
  $('#hday').value = hist.day;

  if (!hmap) {
    hmap = L.map('hmap').setView([office?.lat ?? 10.46502, office?.lon ?? 76.2580147], 15);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(hmap);
    if (office) {
      L.circle([office.lat, office.lon], { radius: office.radius, color: '#14804a', weight: 2, fillOpacity: .12 }).addTo(hmap);
      L.marker([office.lat, office.lon], { icon: pinIcon('office', 'Office'), interactive: false, keyboard: false }).addTo(hmap);
    }
    hlayer = L.layerGroup().addTo(hmap);
  }
  hmap.invalidateSize();
  hlayer.clearLayers();
  hdot = null;
  hist.points = r.points;

  // the route: solid where locations came in, dotted across gaps
  let line = [];
  const flush = () => { if (line.length > 1) L.polyline(line, { color: '#1d5fb8', weight: 4, opacity: .8 }).addTo(hlayer); };
  r.points.forEach((p, i) => {
    const prev = r.points[i - 1];
    if (prev && p[0] - prev[0] > 600) {
      flush();
      L.polyline([[prev[1], prev[2]], [p[1], p[2]]], { color: '#6b7280', weight: 3, dashArray: '3 8' }).addTo(hlayer);
      line = [];
    }
    line.push([p[1], p[2]]);
  });
  flush();

  let n = 0;
  const unnamed = [];
  $('#hlist').replaceChildren(...r.segments.map(s => {
    const when = s.from === s.to ? clock(s.from) : `${clock(s.from)} to ${clock(s.to)} (${span(s.from, s.to)})`;
    const li = el('li', { className: s.type });
    if (s.type === 'move') li.append(el('div', { textContent: 'Travelled ' + far(s.metres) }));
    else if (s.type === 'gap') li.append(el('div', { className: 'muted', textContent: 'No location received' }));
    else {
      const cls = s.office ? 'in' : 'away', k = ++n, title = s.office ? 'Office' : far(s.dist) + ' from office';
      const m = L.marker([s.lat, s.lon], { icon: pinIcon(cls, String(k)), title: `${k}. ${title}, ${when}` }).addTo(hlayer);
      const place = el('span', { className: 'muted' }), place2 = el('div');
      if (!s.office) unnamed.push({ s, place, place2 });
      m.bindPopup(el('div', {}, el('strong', { textContent: title }), place2, el('div', { textContent: when })));
      li.append(el('span', { className: 'num ' + cls }, el('span', { textContent: k })),
        el('button', { className: 'name', textContent: title, onclick: () => { hmap.setView([s.lat, s.lon], 17); m.openPopup(); scrub(s.from); } }),
        ' ', place, ' ', el('a', { href: `https://www.google.com/maps?q=${s.lat.toFixed(6)},${s.lon.toFixed(6)}`, target: '_blank', rel: 'noreferrer', textContent: 'Map' }));
    }
    li.append(el('div', { className: 'muted', textContent: when }));
    return li;
  }));

  const a = r.att, bits = [a.status];
  if (a.in) bits.push('in ' + clock(a.in.ts));
  if (a.out) bits.push('out ' + clock(a.out.ts));
  if (r.points.length) bits.push('travelled ' + far(r.metres));
  $('#hsum').textContent = r.points.length ? bits.join(' · ') : 'No locations on this day. ' + bits.join(' · ');
  const t = $('#htime');
  $('#hscrub').hidden = r.points.length < 2;
  if (r.points.length) {
    t.min = 0;
    t.max = r.points.length - 1;
    hmap.fitBounds(r.points.map(p => [p[1], p[2]]), { padding: [60, 60], maxZoom: 17 });
    scrub(r.points.at(-1)[0]);
  }
  nameStops(unnamed, seq);
}
/** Fill in place names one by one; the timeline is usable meanwhile. */
async function nameStops(list, seq) {
  for (const { s, place, place2 } of list) {
    if (seq !== hist.seq || tab !== 'history') return;
    try {
      const { name } = await api('place', { lat: s.lat, lon: s.lon });
      if (name) { place.textContent = `(${name})`; place2.textContent = name; }
    } catch { return; }
  }
}
/** Move the dot to where the employee was at a time. */
function scrub(ts) {
  const i = hist.points.findIndex(p => p[0] >= ts);
  $('#htime').value = i < 0 ? hist.points.length - 1 : i;
  moveDot();
}
function moveDot() {
  const p = hist.points[+$('#htime').value];
  if (!p) return;
  $('#hat').textContent = 'At ' + clock(p[0]);
  $('#htime').setAttribute('aria-valuetext', clock(p[0]));
  if (hdot) hdot.setLatLng([p[1], p[2]]);
  else hdot = L.circleMarker([p[1], p[2]], { radius: 8, color: '#fff', weight: 3, fillColor: '#b42318', fillOpacity: 1 }).addTo(hlayer);
  hdot.bringToFront();
}
$('#htime').oninput = () => { moveDot(); if (hdot) hmap.panInside(hdot.getLatLng(), { padding: [40, 40] }); };

// ----------------------------------------------------------------- attendance
const CLS = { 'Present': 's-present', 'Field duty': 's-field', 'Half day': 's-half', 'Absent': 's-away', 'Planned leave': 's-leave', 'Unplanned leave': 's-leave',
  'Away': 's-away', 'No signal': 's-nosignal', 'Leave': 's-leave' };
const SHORT = { 'Present': 'P', 'Field duty': 'F', 'Half day': 'HD', 'Absent': 'AB', 'Planned leave': 'PL', 'Unplanned leave': 'UL',
  'Holiday': 'H', 'Day off': 'O', 'Not started': '·', '-': '', 'Away': 'A', 'No signal': 'N', 'Leave': 'L' };
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
let mode = 'day';
$('#by-day').onclick = () => { mode = 'day'; act(loadAttendance)(); };
$('#by-month').onclick = () => { mode = 'month'; act(loadAttendance)(); };
$('#day').onchange = $('#month').onchange = act(loadAttendance);

// A check-in or check-out: time, then where. At the office just "Office"; elsewhere the place name, linked to the map.
const atOffice = x => x.place === 'Office' || (x.office === true && x.place !== 'WFH');
function where(x) {
  if (x.how === 'office') return 'by office';
  if (atOffice(x)) return 'Office';
  if (x.lat === undefined) return x.office === null ? 'no location' : x.place === 'WFH' ? 'WFH' : 'away';   // older days: no position kept
  return (x.name || 'away') + (x.place === 'WFH' ? ' (WFH)' : '');
}
function punch(x) {                         // as text (month grid hover)
  if (!x) return '-';
  return `${clock(x.ts)} · ${where(x)}` + (x.how === 'auto' ? ' (automatic)' : '');
}
function punchCell(x, unnamed) {            // as a table cell (day view)
  if (!x) return el('td', { textContent: '-' });
  const td = el('td', {}, clock(x.ts) + ' · ');
  if (x.lat === undefined || atOffice(x) || x.how === 'office') {
    td.append(where(x) + (x.how === 'auto' ? ' (automatic)' : ''));
    return td;
  }
  const a = el('a', { href: `https://www.google.com/maps?q=${x.lat},${x.lon}`, target: '_blank', rel: 'noreferrer',
    textContent: x.name || 'Map', title: `${x.lat}, ${x.lon}` });
  td.append(a);
  if (x.place === 'WFH') td.append(' ', el('span', { className: 'muted', textContent: '(WFH)' }));
  if (!x.name) unnamed.push({ x, a });
  return td;
}
let attSeq = 0;
/** Place names not saved yet: one at a time (OpenStreetMap allows one lookup a second). */
async function namePunches(list, seq) {
  for (const { x, a } of list) {
    if (seq !== attSeq || tab !== 'attendance') return;
    try {
      const { name } = await api('place', { lat: x.lat, lon: x.lon });
      if (name) a.textContent = x.name = name;
    } catch { return; }
  }
}
async function loadAttendance() {
  $('#day').value ||= today();
  $('#month').value ||= today().slice(0, 7);
  $('#day').max = addDays(today(), 62);              // planned leave can be marked ahead
  const month = mode === 'month';
  $('#by-day').classList.toggle('on', !month);
  $('#by-month').classList.toggle('on', month);
  $('#day').hidden = month;
  $('#month').hidden = $('#legend').hidden = !month;
  const t = $('#att'), m = month ? $('#month').value : $('#day').value.slice(0, 7);
  $('#csv').onclick = act(async () => {
    const url = URL.createObjectURL(await api('month.csv?m=' + m, undefined, true));
    el('a', { href: url, download: `attendance-${m}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
  const row = (tag, ...c) => el('tr', {}, ...c.filter(x => x !== false).map(x => x instanceof Node ? x : el(tag, { textContent: x })));
  if (month) {
    const r = await api('month?m=' + m);
    t.className = 'grid';
    t.replaceChildren(row('th', 'Employee', ...r.days.map(d => +d.slice(8)), 'Days'), ...r.rows.map(p => {
      let n = 0;
      const cells = r.days.map(d => {
        const a = p.days[d];
        if (a.in) n += a.status === 'Half day' ? 0.5 : 1;
        return el('td', { className: CLS[a.status] || 's-off', textContent: SHORT[a.status] + (a.flags.length ? '•' : ''),
          title: [`${d}: ${a.status}`, a.in && 'In ' + punch(a.in), a.out && 'Out ' + punch(a.out), ...a.flags].filter(Boolean).join('\n') });
      });
      return row('td', `${p.name} (${p.emp_id})`, ...cells, n);
    }));
  } else {
    const d = $('#day').value, r = await api('day?d=' + d), seq = ++attSeq, unnamed = [];
    t.className = '';
    t.replaceChildren(row('th', 'ID', 'Name', 'Type', 'Status', 'In', 'Out', 'Notes', ...(isAdmin() && !r.off ? [''] : [])), ...r.rows.map(p => {
      const a = p.days[d];
      const changed = a.flags.some(f => / by office|said on the phone/.test(f)) || a.out?.how === 'office';
      return row('td', p.emp_id, p.name, p.kind === 'field' ? 'Field' : 'Office',
        el('td', { className: CLS[a.status] || 's-off', textContent: a.status }), punchCell(a.in, unnamed), punchCell(a.out, unnamed),
        el('td', { className: 'notes warn', textContent: a.flags.join(', ') }),
        isAdmin() && !r.off && el('td', {}, el('button', { textContent: 'Change', onclick: () => adjust(p, d, a, changed) })));
    }));
    namePunches(unnamed, seq);
  }
}

let adjusting;
function adjust(p, day, a, changed) {
  adjusting = { p, day };
  const f = $('#adj form');
  $('#adjwho').textContent = `${p.name}, ${fmt(Date.parse(day) / 1000, { weekday: 'short', day: 'numeric', month: 'short' })}` +
    (a.in ? `, checked in ${clock(a.in.ts)}` : ', not checked in');
  const future = day > today();
  for (const k of ['out', 'full', 'unplanned']) f.querySelector(`[value=${k}]`).parentNode.hidden = future;
  f.kind.value = changed ? 'none' : future ? 'planned' : a.in ? 'out' : 'unplanned';
  f.time.value = day === today() ? clock(Date.now() / 1000) : '';
  f.note.value = '';
  $('#adjnone').hidden = !changed;
  $('#adjerr').textContent = '';
  $('#adj').showModal();
}
$('#adjcancel').onclick = () => $('#adj').close();
$('#adj form').onsubmit = async ev => {
  ev.preventDefault();
  const f = ev.target;
  try {
    await api('adjust', { id: adjusting.p.id, day: adjusting.day, kind: f.kind.value, time: f.time.value, note: f.note.value });
    $('#adj').close();
    toast({ none: 'Change undone.', out: 'Saved. The phone stops sharing location for the rest of the day.',
      planned: 'Saved. The phone does not share location that day.', unplanned: 'Saved. The phone stops sharing location for the day.' }[f.kind.value] || 'Saved.');
    await loadAttendance();
  } catch (e) { $('#adjerr').textContent = e.message; }
};

// ------------------------------------------------------------ staff, settings
async function loadStaff() {
  const r = await api('staff');
  const device = (d, action) => act(async () => { await api('device', { id: d.id, action }); await loadStaff(); poll(); });
  const reqs = [];
  // "1.7.2 · Android 14"; an older app than the one offered is marked
  const older = (a, b) => (a || '').split('.').map(Number).some((x, i, l) => {
    const y = (b || '').split('.').map(Number);
    return l.slice(0, i).every((v, j) => v === y[j]) && x < (y[i] ?? 0);
  });
  // the version phones should be on, and how many approved phones are behind it
  const phones = r.staff.flatMap(p => p.devices).filter(d => d.status === 'approved');
  const behind = r.latest ? phones.filter(d => !d.app || older(d.app, r.latest)).length : 0;
  $('#latest').replaceChildren(...(r.latest ? ['Latest version: ', el('strong', { textContent: r.latest }),
    behind ? el('span', { className: 'warn', textContent: ` · ${behind} phone${behind > 1 ? 's' : ''} not updated yet` }) : ' · all phones up to date'] : []));
  const ver = d => {
    if (!d) return el('td', { textContent: '-' });
    if (!d.app) return el('td', { className: 'muted', textContent: 'Before 1.7.2', title: 'Phones say their version from app 1.7.2 on' });
    const old = r.latest && older(d.app, r.latest);
    return el('td', { className: old ? 'warn' : '', textContent: `${d.app} · Android ${d.os}`,
      title: old ? `Update ${r.latest} is waiting on this phone` : '' });
  };
  const rows = r.staff.map(s => {
    for (const d of s.devices.filter(d => d.status === 'pending')) {
      reqs.push(el('div', { className: 'request' }, el('span', { className: 'code', textContent: d.code }),
        el('span', { textContent: `${s.name} (${s.emp_id}) on ${d.model || 'a phone'}, ${clock(d.created)}. Approve only if the phone shows this code.` }),
        el('button', { className: 'primary', textContent: 'Approve', onclick: device(d, 'approve') }),
        el('button', { textContent: 'Reject', onclick: device(d, 'remove') })));
    }
    const phone = s.devices.find(d => d.status === 'approved');
    const reset = el('button', { textContent: 'Reset phone' });
    reset.onclick = () => {                               // second click confirms
      if (reset.textContent === 'Reset phone') reset.textContent = 'Really reset?';
      else device(phone, 'remove')();
    };
    return el('tr', { className: s.active ? '' : 'inactive' },
      ...[s.emp_id, s.name, s.kind === 'field' ? 'Field' : 'Office', s.active ? 'Active' : 'Inactive',
        phone ? phone.model || 'Phone' : 'Not logged in'].map(x => el('td', { textContent: x })), ver(phone),
      el('td', {}, el('div', { className: 'bar', style: 'margin:0;flex-wrap:nowrap' }, el('button', { textContent: 'Edit', onclick: () => edit(s) }),
        phone && reset,
        phone && s.kind === 'field' && el('button', { textContent: 'Diagnostics', title: 'Why locations may be missing (app 1.9.0+)', onclick: act(() => diagnose(s)) }))));
  });
  $('#requests').replaceChildren(...reqs);
  await loadLeaves();
  $('#stafflist').replaceChildren(el('tr', {}, ...['ID', 'Name', 'Type', 'Status', 'Phone', 'App · Android', ''].map(x => el('th', { textContent: x }))), ...rows);
  if (!$('#formcfg').contains(document.activeElement)) showForm(r.form);
  $('#holidays').replaceChildren(...Object.entries(r.holidays).map(([day, note]) => el('li', {},
    el('span', { textContent: fmt(Date.parse(day) / 1000, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + (note ? ': ' + note : '') }),
    el('button', { textContent: 'Remove', onclick: act(async () => { await api('holiday', { day, remove: true }); await loadStaff(); }) }))));
}

// leave asked for from the phones
async function loadLeaves() {
  const r = await api('leaves');
  const decide = (l, action) => act(async () => { await api('leave', { id: l.id, action }); await loadLeaves(); poll(); });
  const day = d => fmt(Date.parse(d) / 1000, { weekday: 'short', day: 'numeric', month: 'short' });
  const wait = r.leaves.filter(l => l.status === 'pending'), ok = r.leaves.filter(l => l.status === 'approved');
  $('#leaves').replaceChildren(
    ...(wait.length ? [el('h3', { textContent: 'Leave requests' })] : []),
    ...wait.map(l => el('div', { className: 'request' },
      el('span', { textContent: `${l.name} (${l.emp_id}): ${l.kind === 'half' ? 'half day' : 'full day'} on ${day(l.day)}${l.reason ? ' – ' + l.reason : ''}` }),
      el('button', { className: 'primary', textContent: 'Approve', onclick: decide(l, 'approve') }),
      el('button', { textContent: 'Reject', onclick: decide(l, 'reject') }))),
    ...(ok.length ? [el('details', {}, el('summary', { textContent: `Approved leave to come (${ok.length})` }),
      el('ul', { className: 'plain' }, ...ok.map(l => el('li', {},
        el('span', { textContent: `${day(l.day)}: ${l.name}, ${l.kind === 'half' ? 'half day' : 'full day'}${l.reason ? ' – ' + l.reason : ''}` }),
        el('button', { textContent: 'Cancel', onclick: decide(l, 'cancel') })))))] : []));
}

let editing;
function edit(s) {
  editing = s;
  const f = $('#edit form');
  $('#edit h2').textContent = s ? 'Edit employee' : 'Add employee';
  f.emp_id.value = s?.emp_id ?? '';
  f.elements.name.value = s?.name ?? '';
  f.kind.value = s?.kind ?? 'field';
  f.active.checked = s ? !!s.active : true;
  $('#edit').showModal();
}
$('#add').onclick = () => edit(null);
$('#cancel').onclick = () => $('#edit').close();
$('#edit form').onsubmit = act(async () => {
  const f = $('#edit form');
  await api('staff', { id: editing?.id, emp_id: f.emp_id.value, name: f.elements.name.value, kind: f.kind.value, active: f.active.checked });
  $('#edit').close();
  await loadStaff();
  poll();
});
$('#holiday').onsubmit = act(async () => {
  const f = $('#holiday');
  await api('holiday', { day: f.day.value, note: f.note.value });
  f.reset();
  await loadStaff();
});
$('#password').onsubmit = act(async () => {
  const f = $('#password');
  await api('password', { old: f.old.value, new: f.elements.new.value });
  f.reset();
  toast('Password changed. Please log in again.');
  showLogin();
});

// ------------------------------------------------------------- dashboard accounts
let editAcc;
async function loadAccounts() {
  const r = await api('accounts');
  $('#accounts').replaceChildren(el('tr', {}, ...['User name', 'Access', 'Added', ''].map(x => el('th', { textContent: x }))),
    ...r.accounts.map(a => el('tr', {}, el('td', { textContent: a.name }), el('td', { textContent: a.role === 'admin' ? 'Admin' : 'View only' }),
      el('td', { textContent: fmt(a.created, { day: 'numeric', month: 'short', year: 'numeric' }) }),
      el('td', {}, el('button', { textContent: 'Edit', onclick: () => editAccount(a) })))));
  if (!r.accounts.length) $('#accounts').append(el('tr', {}, el('td', { colSpan: 4, className: 'muted', textContent: 'No extra accounts yet.' })));
}
function editAccount(a) {
  editAcc = a;
  const f = $('#aedit form');
  $('#aedit h2').textContent = a ? 'Edit account' : 'Add account';
  f.elements.name.value = a?.name ?? '';
  f.role.value = a?.role ?? 'viewer';
  f.password.value = '';
  f.password.required = !a;
  f.password.placeholder = a ? 'Leave empty to keep it' : '';
  $('#aerr').textContent = '';
  $('#adel').hidden = !a;
  $('#adel').textContent = 'Delete';
  $('#aedit').showModal();
}
$('#aadd').onclick = () => editAccount(null);
$('#acancel').onclick = () => $('#aedit').close();
$('#aedit form').onsubmit = async ev => {
  ev.preventDefault();
  const f = ev.target;
  try {
    await api('account', { ...(editAcc && { id: editAcc.id }), name: f.elements.name.value.trim(), role: f.role.value, password: f.password.value });
    $('#aedit').close();
    toast(editAcc && f.password.value ? 'Saved. That account must log in again.' : 'Saved.');
    await loadAccounts();
  } catch (e) { $('#aerr').textContent = e.message; }
};
$('#adel').onclick = async () => {
  if ($('#adel').textContent === 'Delete') { $('#adel').textContent = 'Really delete?'; return; }
  try {
    await api('account/delete', { id: editAcc.id });
    $('#aedit').close();
    toast(editAcc.name + ' deleted and logged out.');
    await loadAccounts();
  } catch (e) { $('#aerr').textContent = e.message; }
};

async function start() {
  let me;
  try { me = await api('me'); } catch (e) { if ($('#login').hidden) { toast(e.message); setTimeout(start, 5000); } return; }
  role = me.role;
  document.body.dataset.role = role;
  $('#whoami').textContent = `Logged in as ${me.name}${isAdmin() ? '' : ' (view only)'}.`;
  $('#pwuser').value = me.name;
  $('#login').hidden = true;
  $('#app').hidden = false;
  show(tab);
  await poll();
}
setInterval(() => { if (!$('#app').hidden && tab === 'staff' && !$('#edit').open && !document.activeElement?.closest('table')) act(loadStaff)(); }, 10000);

/** About → What's new: the releases in changes.js, newest first; the three newest open, the rest folded. */
function renderChanges() {
  if (typeof CHANGES === 'undefined') return;
  const current = $('.ver')?.textContent.trim();
  const label = { new: 'New', fix: 'Fix', changed: 'Changed' };
  const when = d => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const release = c => el('div', { className: 'release' },
    el('h3', {}, c.v === 'Dashboard' ? 'Dashboard update' : 'Version ' + c.v, el('span', { className: 'muted', textContent: ' · ' + when(c.date) }),
      c.v === current ? el('span', { className: 'tag current', textContent: 'Current' }) : null),
    el('ul', {}, ...c.items.map(([k, t]) => el('li', {}, el('span', { className: 'tag ' + k, textContent: label[k] || k }), ' ' + t))));
  const older = CHANGES.slice(3);
  $('#changes').replaceChildren(...CHANGES.slice(0, 3).map(release),
    ...(older.length ? [el('details', {}, el('summary', { textContent: `Earlier versions (${older.length})` }), ...older.map(release))] : []));
}
renderChanges();

/** FAQ (admins): topics of fold-out questions from faq.js; the search keeps matching ones, opened. **x** shows in bold. */
function renderFaq(q = '') {
  if (typeof FAQ === 'undefined') return;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rich = t => t.split('**').map((s, i) => i % 2 ? el('b', { textContent: s }) : s);
  const topics = FAQ.map(({ topic, items }) => {
    const hits = items.filter(([qq, a]) => words.every(w => (topic + ' ' + qq + ' ' + a).toLowerCase().includes(w)));
    return hits.length ? [el('h3', { textContent: topic }), ...hits.map(([qq, a]) =>
      el('details', { className: 'faq', open: words.length > 0 }, el('summary', { textContent: qq }), el('p', {}, ...rich(a))))] : [];
  }).flat();
  $('#faq').replaceChildren(...(topics.length ? topics : [el('p', { className: 'muted', textContent: 'No question matches. Try other words.' })]));
}
$('#faqq').oninput = e => renderFaq(e.target.value);
renderFaq();

// ------------------------------------------------------- phone diagnostics (admins, field phones on 1.9.0+)
let diagWho = null;
/** What in the phone's last power snapshot can stop locations, and what to change on the phone. */
const DIAG_PROBLEMS = [
  ['optimised', 'yes', 'Battery optimisation is on for FieldMate', 'Phone setup → "Let the app run in the background" → Allow'],
  ['restricted', 'yes', 'Background use is restricted', 'App info → Battery → Unrestricted / Allow background activity'],
  ['saver', 'on', 'Battery saver is on', 'Turn off battery saver, or exclude FieldMate from it'],
  ['always', 'no', 'Location is not allowed all the time', 'App info → Permissions → Location → Allow all the time'],
  ['gps', 'off', 'Location (GPS) is off', 'Turn on Location'],
  ['bucket', 'rare', 'Android rarely lets FieldMate run', 'Open FieldMate daily; allow background use'],
  ['bucket', 'restricted', 'Android has restricted FieldMate', 'App info → Battery → Unrestricted'],
];
const EVENT_LABEL = { start: 'App started', exit: 'App ended', service: 'Tracking', fix: 'Location', late: 'Late location', nudge: 'Wake-up',
  watchdog: 'Check', sync: 'Upload', state: 'Phone state', screen: 'Screen', doze: 'Deep sleep', saver: 'Battery saver' };

async function diagnose(s, day = today()) {
  diagWho = s;
  const r = await api(`phonelog?id=${s.id}&d=${day}`);
  $('#diagwho').textContent = s.name;
  $('#diagday').value = day;
  const words = Object.fromEntries((r.state?.detail || '').split(' ').filter(Boolean).map(w => w.split('=')));
  const bad = DIAG_PROBLEMS.filter(([k, v]) => words[k] === v);
  const late = r.entries.filter(x => x.event === 'late').length, kills = r.entries.filter(x => x.event === 'exit').length;
  $('#diagsum').replaceChildren(
    !r.since ? el('p', { className: 'muted', textContent: 'No diagnostics from this phone yet. It needs FieldMate 1.9.0 or later; on the phone, About → Send log now sends it at once.' })
      : el('div', {},
        r.state && el('p', { className: 'muted', textContent: `Phone state at ${clock(r.state.ts)} on ${fmt(r.state.ts, { day: 'numeric', month: 'short' })}: battery ${words.battery ?? '?'}%${words.charging === 'yes' ? ' (charging)' : ''}, screen ${words.screen}, deep sleep ${words.doze}.` }),
        ...(bad.length ? bad.map(([, , what, fix]) => el('p', { className: 'warn', textContent: `${what}. Fix: ${fix}.` }))
          : [el('p', { textContent: 'Nothing in the phone settings is blocking locations.' })]),
        r.exit && el('p', { className: 'muted', textContent: `Last time the app ended: ${r.exit.detail}, ${fmt(r.exit.ts, { day: 'numeric', month: 'short' })} ${clock(r.exit.ts)}.` }),
        el('p', { className: 'muted', textContent: `This day: ${r.entries.length} entries, ${late} late location${late === 1 ? '' : 's'}, ${kills} app kill${kills === 1 ? '' : 's'}. Logs are kept ${r.keep} days.` })));
  $('#diaglist').replaceChildren(r.entries.length ? el('table', { className: 'diag' }, ...r.entries.map(x =>
    el('tr', { className: x.event === 'late' || x.event === 'exit' ? 'bad-row' : x.event === 'state' || x.event === 'sync' ? 'muted' : '' },
      el('td', { textContent: clock(x.ts) }), el('td', { textContent: EVENT_LABEL[x.event] || x.event }), el('td', { textContent: x.detail }))))
    : el('p', { className: 'muted', textContent: r.since ? 'Nothing logged on this day.' : '' }));
  if (!$('#diag').open) $('#diag').showModal();
}
$('#diagday').onchange = act(() => diagWho && diagnose(diagWho, $('#diagday').value));
$('#diagclose').onclick = () => $('#diag').close();
