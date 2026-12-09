'use strict';
// Customers tab. Uses the helpers in app.js.
const cust = { list: [], deleted: [], shown: 60, trash: false, editing: null, picking: false, seq: 0 };
let cmap, cdots, cpick;
const dots = new Map();

const squash = s => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '');
function custMatches(c, q) {
  q = q.trim();
  if (!q) return true;
  if (/^[\d\s+()-]+$/.test(q)) {                      // looks like a phone number: compare digits only
    let d = q.replace(/\D/g, '');
    if (d.length > 10 && d.startsWith('91')) d = d.slice(2);
    if (d.length >= 3 && c.phone.replace(/\D/g, '').includes(d)) return true;
  }
  const t = squash(`${c.name} ${c.place} ${c.phone} ${c.serial}`);
  return squash(q).split(' ').every(w => t.includes(w));
}
const phones = s => [...new Set((s.match(/(?<!\d)(?:(?:\+?91[\s-]?)?[6-9]\d{9}|0\d{2,4}[\s-]?\d{6,8}|\d{6,11})(?!\d)/g) || []).map(x => x.replace(/[\s-]/g, '')))];

async function loadCustomers() {
  const seq = ++cust.seq, r = await api('customers');
  if (seq !== cust.seq) return;
  cust.list = r.customers;
  cust.deleted = r.deleted;
  if (!cmap) {
    cmap = L.map('cmap', { preferCanvas: true }).setView([10.46, 76.25], 10);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(cmap);
    cdots = L.layerGroup().addTo(cmap);
    cmap.on('click', e => {
      if (!cust.picking) return;
      endPick();
      $('#cedit form').geo.value = `${e.latlng.lat.toFixed(6)}, ${e.latlng.lng.toFixed(6)}`;
      $('#cedit').showModal();
    });
    drawCustomers();
    fitCustomers();
  } else drawCustomers();
  cmap.invalidateSize();
}
function fitCustomers() {
  const p = [...dots.values()].map(d => d.getLatLng());
  if (p.length) cmap.fitBounds(p, { padding: [40, 40], maxZoom: 15 });
}

function drawCustomers() {
  const all = cust.trash ? cust.deleted : cust.list;
  const hits = all.filter(c => custMatches(c, $('#csearch').value));
  $('#ctrash').textContent = cust.trash ? 'Back to customers' : `Deleted (${cust.deleted.length})`;
  $('#ctrash').hidden = !cust.trash && !cust.deleted.length;
  $('#cadd').hidden = cust.trash;
  const kw = hits.reduce((t, c) => t + (c.kw || 0), 0);
  $('#csum').textContent = (cust.trash ? 'Deleted customers are removed for good after 30 days. ' : '') +
    `${hits.length === all.length ? hits.length : hits.length + ' of ' + all.length} customers, ${Math.round(kw * 100) / 100} kW`;
  cdots.clearLayers();
  dots.clear();
  for (const c of hits) {
    if (c.lat === null) continue;
    const m = L.circleMarker([c.lat, c.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#c2500b', fillOpacity: .95, bubblingMouseEvents: true }).addTo(cdots);
    m.bindTooltip(document.createTextNode(c.name).textContent.replace(/[<>&]/g, ''));
    m.on('click', () => { if (!cust.picking) m.bindPopup(el('div', {}, ...card(c, false))).openPopup(); });
    dots.set(c.id, m);
  }
  const rows = hits.slice(0, cust.shown).map(c => el('div', { className: 'person' }, ...card(c, true)));
  if (hits.length > cust.shown) rows.push(el('button', { className: 'more', textContent: `Show more (${hits.length - cust.shown})`, onclick: () => { cust.shown += 100; drawCustomers(); } }));
  $('#clist').replaceChildren(...rows);
}
function card(c, inList) {
  const name = el('button', { className: 'name', textContent: c.name, onclick: () => {
    const m = dots.get(c.id);
    if (m) { cmap.setView(m.getLatLng(), 17); m.fire('click'); } else toast('This customer has no map position');
  } });
  const bar = el('div', { className: 'bar' });
  if (cust.trash) bar.append(el('button', { textContent: 'Restore', onclick: act(async () => { await api('customer/restore', { id: c.id }); await loadCustomers(); toast(c.name + ' restored'); }) }));
  else {
    if (isAdmin()) bar.append(el('button', { textContent: 'Edit', onclick: () => editCustomer(c) }));
    for (const n of phones(c.phone)) bar.append(el('a', { className: 'button', href: 'tel:' + n, textContent: 'Call ' + n }));
    if (c.lat !== null) bar.append(el('a', { className: 'button', target: '_blank', rel: 'noreferrer', textContent: 'Navigate',
      href: `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}` }));
  }
  return [el('div', { className: 'top' }, inList ? name : el('strong', { textContent: c.name }), c.kw !== null && el('span', { className: 'state kw', textContent: c.kw + ' kW' })),
    el('div', { className: 'muted', textContent: [c.place, c.serial && 'No. ' + c.serial, c.lat === null && 'no map position'].filter(Boolean).join(' · ') }), bar];
}

function editCustomer(c) {
  cust.editing = c;
  const f = $('#cedit form');
  $('#cedit h2').textContent = c ? 'Edit customer' : 'Add customer';
  for (const k of ['serial', 'name', 'place', 'phone', 'geo']) f.elements[k].value = c?.[k] ?? '';
  f.kw.value = c?.kw ?? '';
  $('#cerr').textContent = '';
  $('#cdel').hidden = !c;
  $('#cdel').textContent = 'Delete';
  $('#cchanges').replaceChildren();
  $('#cchanges').parentElement.hidden = true;
  $('#cedit').showModal();
  if (c) api('customer/changes?id=' + c.id).then(r => {
    if (cust.editing !== c || !r.changes.length) return;
    $('#cchanges').parentElement.hidden = false;
    $('#cchanges').replaceChildren(...r.changes.map(x => el('li', { textContent:
      `${fmt(x.ts, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}: ${x.action}${x.detail ? ', ' + x.detail : ''}` })));
  }).catch(() => {});
}
$('#cedit form').onsubmit = async ev => {
  ev.preventDefault();
  const f = ev.target, save = $('#csave');
  save.disabled = true;
  $('#cerr').textContent = '';
  try {
    await api('customer', { ...(cust.editing && { id: cust.editing.id }), serial: f.serial.value, name: f.elements.name.value, place: f.place.value,
      phone: f.phone.value, geo: f.geo.value, kw: f.kw.value === '' ? null : +f.kw.value });
    $('#cedit').close();
    toast('Saved. Phones update at their next sync.');
    await loadCustomers();
  } catch (e) { $('#cerr').textContent = e.message; }          // a toast would be hidden behind the dialog
  save.disabled = false;
};
$('#cdel').onclick = async () => {
  if ($('#cdel').textContent === 'Delete') { $('#cdel').textContent = 'Really delete?'; return; }
  try {
    await api('customer/delete', { id: cust.editing.id });
    $('#cedit').close();
    toast(cust.editing.name + ' deleted. Restore from "Deleted" within 30 days.');
    await loadCustomers();
  } catch (e) { $('#cerr').textContent = e.message; }
};
$('#ccancel').onclick = () => $('#cedit').close();
$('#cpickbtn').onclick = () => {
  $('#cedit').close();
  cust.picking = true;
  $('#cpicking').hidden = false;
  $('#cmap').classList.add('picking');
  const c = cust.editing;
  if (c?.lat != null) cmap.setView([c.lat, c.lon], 17);
};
function endPick() {
  cust.picking = false;
  $('#cpicking').hidden = true;
  $('#cmap').classList.remove('picking');
}
$('#cpickcancel').onclick = () => { endPick(); $('#cedit').showModal(); };
$('#cadd').onclick = () => editCustomer(null);
$('#ctrash').onclick = () => { cust.trash = !cust.trash; cust.shown = 60; drawCustomers(); };
$('#csearch').oninput = () => { cust.shown = 60; drawCustomers(); if ($('#csearch').value.trim().length > 2) fitCustomers(); };
$('#ccsv').onclick = act(async () => {
  const url = URL.createObjectURL(await api('customers.csv', undefined, true));
  el('a', { href: url, download: `customers-${today()}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});
/** Forget customer details when logged out. */
function clearCustomers() {
  cust.seq++;
  cust.list = cust.deleted = [];
  cust.editing = null;
  cust.trash = false;
  if ($('#cedit').open) $('#cedit').close();
  if (cmap) { endPick(); drawCustomers(); }
}

// ------------------------------------------------------------- Google Form setting
function showForm(f) {
  $('#formcfg').acc.value = f.acc;
  $('#formnow').textContent = `Current form: …${f.id.slice(-10)}, location question ${f.entry}`;
  $('#formnow').href = `https://docs.google.com/forms/d/e/${encodeURIComponent(f.id)}/viewform`;
}
$('#formcfg').onsubmit = act(async () => {
  const f = $('#formcfg');
  await api('form', { link: f.link.value, acc: +f.acc.value });
  f.link.value = '';
  document.activeElement?.blur();
  await loadStaff();
  toast('Saved. Phones use it after their next sync.');
});
