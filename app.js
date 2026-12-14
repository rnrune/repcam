// Newrun Lift 9.2 – manuell logging. 9.2: endre rekkefølge i Historikk, supersett, forslag fra historikk. 9.1: «Neste øvelse» kvitterer øvelsen som ferdig og åpner velgeren med forslag. Ingen kamera, ingen telling: velg øvelse, juster kg/reps (husker forrige gang), ett trykk lagrer.
// «Avslutt økt» sender til Strava som før (strava.js uendret). Data i localStorage er de samme som i 8.x (se migrate.js).
const $ = id => document.getElementById(id);
const LS = localStorage;
const APP_VERSION = '9.2';
const AWAY_END_MS = 30 * 60e3;   // appen har vært borte så lenge uten trykk: økta avsluttes ved neste åpning (sluttid = siste trykk)
const IDLE_END_MS = 30 * 60e3;   // åpen skjerm uten trykk så lenge: økta avsluttes av seg selv
const IDLE_WAKE_MS = 10 * 60e3;  // skjermen får slukke etter så lang tid uten trykk
const SAVE_GUARD_MS = 400;       // to trykk på «Lagre sett» tettere enn dette telles som ett
const EX_IDS = Store.EX.map(e => e.id);
// Migrering av 8.x-data (én gang, se migrate.js): sikkerhetskopi først, bare kjente kamera-nøkler ryddes. Gammel klippkø (IndexedDB) fjernes.
const migration = Migrate.run(LS, new Date(), EX_IDS);
if (!migration.skipped) Migrate.dropClipQueue();
// Appen har ingen service worker (versjon i ?v= på hver fil tvinger ny henting). Skulle en gammel en finnes, fjernes den og cachen.
try { navigator.serviceWorker && navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {}); window.caches && caches.keys().then(ks => ks.forEach(k => caches.delete(k))).catch(() => {}); } catch (e) {}
const store = Store.createStore(LS);
const storageOK = (() => { try { LS.setItem('repcam.probe', '1'); LS.removeItem('repcam.probe'); return true; } catch { return false; } })();
navigator.storage?.persist?.().catch(() => {});
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const wake = Wake.createWake();
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const liveSets = id => store.sets().filter(s => s.sessionId === id);
const strava = Strava.createClient({ ls: LS, fetch: (...x) => fetch(...x), config: window.REPCAM_STRAVA || {}, liveSets });
// Et sett ble endret/slettet: ventende Strava-synk følger de levende settene; null sett igjen = avbrutt.
const stravaResync = sid => { if (sid) { strava.update(sid, liveSets(sid)); setTimeout(() => stravaSync(), 0); } };
const stravaFmt = () => ({ name: exName, kgf: L.kgf, title: L.t('st.actName') }); // uendret fra 8.x: samme Strava-tekst og -format

/* ---------- språk ---------- */
let L;
const langPref = () => LS.getItem('repcam.lang') || 'auto';
function setLang() {
  const p = langPref();
  L = I18n.create(p === 'auto' ? I18n.detect(navigator.languages?.length ? navigator.languages : [navigator.language]) : p);
  document.documentElement.lang = L.lang;
  document.querySelectorAll('[data-i]').forEach(el => { el.textContent = L.t(el.dataset.i); });
  $('langSel').innerHTML = `<option value="auto">${L.t('prof.langAuto')}</option>` + Object.entries(I18n.LANGS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
  $('langSel').value = p;
}
$('langSel').onchange = () => { LS.setItem('repcam.lang', $('langSel').value); setLang(); route(); };
const exName = id => L.exName(id);
const icon = id => Store.exInfo(id).icon;

/* ---------- profil ---------- */
function profile() { try { const p = JSON.parse(LS.getItem('repcam.profile')); if (p) return p; } catch {} return { name: store.sets().length ? 'Rune' : '', bw: null }; }
function saveProfile(p) { try { LS.setItem('repcam.profile', JSON.stringify(p)); } catch (e) { console.warn('profile save', e); } }
$('pName').onchange = () => { saveProfile({ ...profile(), name: $('pName').value.trim() }); renderProf(); };
$('pBw').onchange = () => { const x = parseFloat($('pBw').value); saveProfile({ ...profile(), bw: x > 0 ? x : null }); };

/* ---------- tema ---------- */
const mq = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = LS.getItem('repcam.theme') || 'auto';
  const dark = t === 'dark' || (t === 'auto' && mq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('tc').content = dark ? '#0d0e12' : '#f5f6fa';
  document.querySelectorAll('#themeSeg button').forEach(b => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-checked', b.dataset.t === t); });
}
mq.addEventListener?.('change', applyTheme);
document.querySelectorAll('#themeSeg button').forEach(b => b.onclick = () => { LS.setItem('repcam.theme', b.dataset.t); applyTheme(); });

/* ---------- ark, +/-, øvelsesvelger ---------- */
let sheetClose = null;
function openSheet(html, onClose) { $('sheet').innerHTML = '<div class="grab"></div>' + html; $('sheet').scrollTop = 0; $('sheet').classList.add('on'); $('sheetBg').classList.add('on'); sheetClose = onClose || null; }
function closeSheet() { $('sheet').classList.remove('on'); $('sheetBg').classList.remove('on'); const f = sheetClose; sheetClose = null; f?.(); }
$('sheetBg').onclick = closeSheet;
function confirmDialog(title, text, okLabel) {
  return new Promise(res => {
    openSheet(`<h3>${title}</h3><div class="muted">${text}</div><div class="btns" style="margin-top:18px"><button class="ghost" id="dNo">${L.t('edit.cancel')}</button><button class="grad danger" id="dYes" style="margin-top:8px">${okLabel}</button></div>`);
    let done = false; const fin = v => { if (done) return; done = true; closeSheet(); res(v); };
    $('dNo').onclick = () => fin(false); $('dYes').onclick = () => fin(true); sheetClose = () => { if (!done) { done = true; res(false); } };
  });
}
// +/- med fast steg: trykk = ett steg, hold = gjentar, trykk på tallet for å skrive. data-min = laveste verdi.
function stepper(id, val, step, fmt, opts = {}) {
  return `<div class="stepper ${opts.big ? 'big' : ''}" data-step="${step}" data-min="${opts.min || 0}"><button type="button" data-d="-1" aria-label="${L.t('a.less')}">−</button><input class="val" id="${id}" inputmode="decimal" type="text" value="${fmt(val)}" aria-label="${L.t('edit.type')}"><button type="button" data-d="1" aria-label="${L.t('a.more')}">+</button></div>`;
}
const parseNum = s => { const x = parseFloat(String(s).replace(',', '.').replace(/[^\d.]/g, '')); return isFinite(x) ? x : 0; };
function wireSteppers(root, onChange) {
  root.querySelectorAll('.stepper').forEach(st => {
    const inp = st.querySelector('input'), step = +st.dataset.step, min = +(st.dataset.min || 0);
    const bump = d => { const x = Math.max(min, Math.round((parseNum(inp.value) + d * step) * 100) / 100); inp.value = step < 1 || x % 1 ? L.nf(x, 2) : String(x); onChange?.(); };
    st.querySelectorAll('button').forEach(b => {
      let t1, t2; const d = +b.dataset.d;
      const stop = () => { clearTimeout(t1); clearInterval(t2); };
      b.onpointerdown = e => { e.preventDefault(); bump(d); t1 = setTimeout(() => t2 = setInterval(() => bump(d), 90), 420); };
      b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
      b.onclick = e => { if (e.detail === 0) bump(d); };
    });
    inp.onfocus = () => inp.select();
    inp.onchange = onChange; inp.oninput = onChange;
  });
}
// Øvelsesvelger i arket: søk, «Mest brukt» øverst, så Overkropp/Bein/Core.
const exNames = id => [exName(id), Store.exInfo(id).name, (typeof I18n !== 'undefined' && I18n.DICT.en['n.' + id]) || ''];
function exGrid(sel, recentIds) {
  const btn = e => `<button data-ex="${e.id}" class="${sel === e.id ? 'on' : ''}">${e.icon} ${esc(exName(e.id))}</button>`;
  const rec = (recentIds || []).map(id => Store.EX.find(e => e.id === id)).filter(Boolean);
  const cur = sel && Store.EX.find(e => e.id === sel);
  return `<div class="expick"><input class="inp exq" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="🔍 ${esc(L.t('ex.search'))}" aria-label="${esc(L.t('ex.search'))}">
    ${rec.length ? `<div class="exrecent"><div class="exh">${L.t('ex.popular')}</div><div class="exgrid">${rec.map(btn).join('')}</div></div>` : ''}
    <div class="exsel muted small">${cur ? '✓ ' + cur.icon + ' ' + esc(exName(cur.id)) : ''}</div>
    <div class="exlist">${Store.grouped(exName, L.locale).map(g => `<details class="exgroup"><summary>${L.t('cat.' + g.cat)} <span class="muted">${g.items.length}</span></summary><div class="exgrid">${g.items.map(btn).join('')}</div></details>`).join('')}</div>
    <div class="exnone muted small" hidden>${L.t('ex.none')}</div></div>`;
}
function wireEx(sh, onPick) {
  const root = sh.querySelector('.expick'), q = root.querySelector('.exq'), all = [...root.querySelectorAll('.exgrid button')], list = [...root.querySelectorAll('.exlist .exgrid button')];
  const filter = () => { const v = q.value.trim(); let n = 0;
    list.forEach(b => { const m = Store.matches(exNames(b.dataset.ex), v); b.hidden = !m; if (m) n++; });
    root.querySelectorAll('.exgroup').forEach(g => { const any = [...g.querySelectorAll('button')].some(b => !b.hidden); g.hidden = !any; g.open = !!v && any; });
    const r = root.querySelector('.exrecent'); if (r) r.hidden = !!v; root.querySelector('.exnone').hidden = !(v && !n); };
  q.oninput = filter;
  q.onkeydown = e => { if (e.key !== 'Enter') return; e.preventDefault(); const vis = list.filter(b => !b.hidden); if (q.value.trim() && vis.length === 1) vis[0].click(); else q.blur(); };
  all.forEach(b => b.onclick = () => { const id = b.dataset.ex; q.value = ''; filter(); q.blur();
    all.forEach(x => x.classList.toggle('on', x.dataset.ex === id));
    const se = root.querySelector('.exsel'); if (se) se.textContent = id ? '✓ ' + icon(id) + ' ' + exName(id) : '';
    onPick(id); });
}
let toastT = 0;
function toast(t, undo) {
  const el = $('toast'); el.textContent = t; el.classList.toggle('act', !!undo);
  if (undo) { const b = document.createElement('button'); b.type = 'button'; b.id = 'toastUndo'; b.textContent = '↶ ' + L.t('lg.undoBtn'); b.onclick = () => { hideToast(); undo(); }; el.appendChild(b); }
  el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(hideToast, undo ? 4500 : 2200);
}
function hideToast() { clearTimeout(toastT); $('toast').classList.remove('on', 'act'); }

/* ---------- endre / legge til sett (Logg og Historikk) ---------- */
function openEdit(ts, after) {
  const s = store.sets().find(x => x.timestamp === ts); if (!s) return;
  let ex = s.exercise || 'knebøy';
  openSheet(`<h3>${L.t('edit.title')}</h3><div class="muted">${L.date(s.timestamp, { weekday: 'long', day: 'numeric', month: 'long' })} · ${L.hm(s.timestamp)}</div>
    <div class="muted small">${L.t('w.repsL')}</div>${stepper('eReps', +s.reps || 0, 1, x => String(x))}
    <div class="muted small">${L.t('w.weight')} (kg · 0 = ${L.t('bw')})</div>${stepper('eKg', +s.kg || 0, 2.5, x => L.nf(x, 2))}
    <div class="muted small">${L.t('edit.ex')}</div>${exGrid(ex, [])}
    <div class="sheetfoot"><button class="grad" id="eSave">${L.t('edit.save')}</button><div class="btns"><button class="ghost" id="eDel">${L.t('edit.delete')}</button><button class="ghost" id="eNo">${L.t('edit.cancel')}</button></div></div>`);
  const sh = $('sheet'); wireSteppers(sh);
  wireEx(sh, id => { ex = id || ex; });
  const sid = s.sessionId || store.sessionOf(ts);
  $('eSave').onclick = () => { const reps = parseNum($('eReps').value); store.updateSet(ts, { reps, kg: parseNum($('eKg').value), exercise: ex }); stravaResync(sid); closeSheet(); after?.(); };
  $('eNo').onclick = closeSheet;
  $('eDel').onclick = async () => { if (await confirmDialog(L.t('del.title'), L.t('del.text'), L.t('del.ok'))) { store.deleteSet(ts); stravaResync(sid); after?.(); } };
}
function openAdd(sid, after) {
  const mine = liveSets(sid), last = mine[mine.length - 1] || {}; let ex = last.exercise || 'knebøy';
  openSheet(`<h3>${L.t('hist.addSet')}</h3>
    <div class="muted small">${L.t('w.repsL')}</div>${stepper('eReps', +last.reps || 8, 1, x => String(x))}
    <div class="muted small">${L.t('w.weight')} (kg · 0 = ${L.t('bw')})</div>${stepper('eKg', +last.kg || 0, 2.5, x => L.nf(x, 2))}
    <div class="muted small">${L.t('edit.ex')}</div>${exGrid(ex, [])}
    <div class="sheetfoot"><button class="grad" id="eSave">${L.t('edit.save')}</button><div class="btns"><button class="ghost" id="eNo">${L.t('edit.cancel')}</button></div></div>`);
  const sh = $('sheet'); wireSteppers(sh);
  wireEx(sh, id => { ex = id || ex; });
  $('eSave').onclick = () => { const reps = parseNum($('eReps').value); if (reps > 0) { store.addSetTo(sid, { exercise: ex, reps, kg: parseNum($('eKg').value) }); stravaResync(sid); } closeSheet(); after?.(); };
  $('eNo').onclick = closeSheet;
}

/* ---------- Logg: velg øvelse → kg og reps (husket) → ett trykk lagrer ---------- */
let pickFrom = null; // 9.1: øvelsen vi trykket «Neste øvelse» fra (null = vanlig velger)
let sel = null, ctlFor = null, topCache = null, drafts = {}, lastSave = 0, armT = 0, lastAct = Date.now(), lastTouch = 0;
const topEx = () => topCache || (topCache = Logg.topExercises(Store, store.sets(), 6));
const nextVals = ex => drafts[ex] || Logg.prefill(store.sets(), LS, ex);
function choose(id) {
  if (!id) return;
  if (sel && ctlFor === sel) saveDraft();
  sel = id; ctlFor = null; pickFrom = null;
  if (!store.active()) store.startSession();
  store.touchActive({ ex: id, pick: null, ss: null, seen: Date.now() }); lastAct = Date.now(); // å velge en øvelse vanlig avslutter et eventuelt supersett
  wake.on();
  renderLogg(); window.scrollTo(0, 0);
}
function saveDraft() { if (sel && $('lKg') && $('lReps')) drafts[sel] = { kg: parseNum($('lKg').value), reps: parseNum($('lReps').value) }; }
function renderPick() {
  const sets = store.sets(), done = Logg.doneList(store);
  const sug = pickFrom && store.active() ? Logg.suggestNext(Store, sets, pickFrom, done, { excludeSession: store.active().id }) : null;
  const lastTxt = (id, p) => p.known ? L.t('lg.last', { r: L.t('reps', { n: p.reps }), kg: L.kgf(p.kg) }) : L.t('lg.first');
  let html = '';
  if (pickFrom && store.active()) {
    html += '<div class="nexthd muted">' + (done.includes(pickFrom) ? '✓ ' : '') + esc(L.t('lg.nextFrom', { ex: exName(pickFrom) })) + '</div>';
    if (sug && sug.ex) { const p = Logg.prefill(sets, LS, sug.ex);
      html += '<div class="exh sugh">' + esc(L.t('lg.suggested')) + '</div><button class="pbtn sug" data-ex="' + sug.ex + '"><span class="ic">' + icon(sug.ex) + '</span><span class="sugtxt"><b>' + esc(exName(sug.ex)) + '</b><small>' + esc(lastTxt(sug.ex, p)) + ' · ' + esc(L.t('lg.reason.' + sug.source, { ex: exName(pickFrom) })) + '</small></span><span class="go">›</span></button>'; }
  }
  const ids = topEx().slice();
  for (const id of done) if (!ids.includes(id)) ids.push(id); // ferdige øvelser vises alltid (med hake), selv om de ikke er blant de mest brukte
  html += '<div class="pgrid">' + ids.map(id => { const p = Logg.prefill(sets, LS, id), d = done.includes(id);
    return '<button class="pbtn' + (d ? ' done' : '') + (sug && sug.ex === id ? ' issug' : '') + '" data-ex="' + id + '">' + (d ? '<span class="chk" aria-label="' + esc(L.t('lg.doneEx')) + '">✓</span>' : '') + '<span class="ic">' + icon(id) + '</span><b>' + esc(exName(id)) + '</b><small>' + esc(d ? L.t('lg.doneEx') + ' · ' : '') + esc(lastTxt(id, p)) + '</small></button>'; }).join('') + '</div>';
  $('pickGrid').innerHTML = html;
}
function renderLogg() {
  const a = store.active(), now = Date.now();
  if (sel && !a) sel = null;
  const mineAll = Logg.sessionSets(store);
  $('sessInfo').textContent = a ? L.t('lg.running', { m: Math.max(0, Math.floor((now - new Date(a.start)) / 60e3)), s: L.t('sets', { n: mineAll.length }) }) : L.t('lg.idle');
  $('lTitle').textContent = sel ? icon(sel) + ' ' + exName(sel) : (pickFrom && a ? L.t('lg.nextTitle') : L.t('lg.pickTitle'));
  $('pickState').hidden = !!sel; $('logState').hidden = !sel;
  $('saveBar').hidden = !sel || cur !== 'logg';
  $('view-logg').classList.toggle('logging', !!sel);
  renderStravaNote();
  if (!sel) { renderPick(); return; }
  // bytteknapper: mest brukte (fast rekkefølge mens økta varer) + valgt øvelse + «alle»
  const ids = topEx().includes(sel) ? topEx() : [sel, ...topEx()].slice(0, 7);
  const doneNow = Logg.doneList(store), ss = Logg.ssOf(store);
  $('ssTag').hidden = !ss;
  if (ss) { const i = ss.list.indexOf(sel); $('ssTag').textContent = '🔁 ' + L.t('lg.ssTag', { i: i + 1, n: ss.list.length, next: exName(ss.list[(i + 1) % ss.list.length]) }); }
  $('chips').innerHTML = ss ? ss.list.map((id, k) => '<button class="chip ssm' + (id === sel ? ' on' : '') + '" data-ex="' + id + '">' + (k + 1) + ' ' + icon(id) + ' ' + esc(exName(id)) + '</button>').join('') :  ids.map(id => `<button class="chip ${id === sel ? 'on' : ''}${doneNow.includes(id) ? ' done' : ''}" data-ex="${id}">${doneNow.includes(id) ? '<span class="chk">✓</span> ' : ''}${icon(id)} ${esc(exName(id))}</button>`).join('') + `<button class="chip more" data-all="1" aria-label="${esc(L.t('lg.all'))}">＋</button>`;
  if (ctlFor !== sel) {
    const p = nextVals(sel);
    $('kgBox').innerHTML = stepper('lKg', p.kg, Logg.STEP_KG, x => L.nf(x, 2), { big: true });
    $('repsBox').innerHTML = stepper('lReps', p.reps, 1, x => String(x), { big: true, min: 1 });
    wireSteppers($('logState'), () => { saveDraft(); lastAct = Date.now(); });
    ctlFor = sel;
  }
  const mine = Logg.sessionSets(store, sel);
  $('saveSet').textContent = L.t('lg.saveN', { n: mine.length + 1 });
  $('nextEx').textContent = L.t('lg.next') + ' ›';
  $('listTitle').textContent = L.t('lg.setsHere', { ex: exName(sel) });
  $('listVol').textContent = mine.length ? L.nf(Store.volume(mine)) + ' kg' : '';
  $('setList').innerHTML = mine.length ? mine.map((x, i) => `<div class="setrow" data-ts="${esc(x.timestamp)}" role="button" tabindex="0"><span><b>${i + 1}</b> · ${L.t('reps', { n: x.reps })} × ${L.kgf(x.kg)}</span><span class="muted">✎</span></div>`).join('') : `<div class="muted">${L.t('lg.nothing')}</div>`;
  const last = Logg.lastSet(store);
  $('undo').hidden = !last;
  if (last) $('undo').textContent = '↶ ' + L.t('lg.undoWhat', { ex: exName(last.exercise || 'knebøy'), r: last.reps, kg: L.kgf(last.kg) });
  disarmEnd();
}
$('pickGrid').onclick = e => { const b = e.target.closest('[data-ex]'); if (b) choose(b.dataset.ex); };
$('chips').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.all) return openAll(); const ss = Logg.ssOf(store); if (ss && ss.list.includes(b.dataset.ex)) return ssGo(b.dataset.ex); if (b.dataset.ex !== sel) choose(b.dataset.ex); };
$('allEx').onclick = openAll;
function openAll() {
  openSheet(`<h3>${L.t('w.pick')}</h3>${exGrid(sel, topEx())}`);
  wireEx($('sheet'), id => { closeSheet(); choose(id); });
}
$('setList').onclick = e => { const r = e.target.closest('.setrow'); if (r) openEdit(r.dataset.ts, renderLogg); };
// 9.2 supersett: bytt til en øvelse i supersettet uten å avslutte det
function ssGo(id) { if (sel && ctlFor === sel) saveDraft(); sel = id; ctlFor = null; pickFrom = null; store.touchActive({ ex: id, seen: Date.now() }); renderLogg(); window.scrollTo(0, 0); }
function openSuperset() {
  let pickList = [];
  openSheet('<h3>🔁 ' + L.t('lg.ssTitle') + '</h3><div class="muted small">' + L.t('lg.ssHint') + '</div><div class="sssel" id="ssSel"></div>' + exGrid(null, topEx()) +
    '<div class="sheetfoot"><button class="grad" id="ssStart" disabled>' + L.t('lg.ssStart') + '</button><div class="btns"><button class="ghost" id="ssNo">' + L.t('edit.cancel') + '</button></div></div>');
  const sh = $('sheet'), paint = () => {
    sh.querySelectorAll('.exgrid button').forEach(b => b.classList.toggle('on', pickList.includes(b.dataset.ex)));
    const se = sh.querySelector('.exsel'); if (se) se.textContent = '';
    $('ssSel').innerHTML = pickList.map((id, k) => '<span class="ssp">' + (k + 1) + ' ' + icon(id) + ' ' + esc(exName(id)) + '</span>').join('<span class="ssar">→</span>') + (pickList.length ? '<span class="ssar">→ 1</span>' : '');
    $('ssStart').disabled = pickList.length < 2;
  };
  wireEx(sh, id => { if (!id) return; pickList = pickList.includes(id) ? pickList.filter(x => x !== id) : [...pickList, id]; paint(); });
  $('ssNo').onclick = closeSheet;
  $('ssStart').onclick = () => {
    if (pickList.length < 2) return; closeSheet();
    if (!Logg.startSuperset(store, pickList)) return;
    sel = pickList[0]; ctlFor = null; pickFrom = null; lastAct = Date.now(); wake.on(); renderLogg(); window.scrollTo(0, 0);
  };
}
$('ssBtn').onclick = openSuperset;
$('saveSet').onclick = () => {
  const now = Date.now(); if (!sel || now - lastSave < SAVE_GUARD_MS) return;
  saveDraft(); const v = drafts[sel];
  const ss = Logg.ssOf(store), rec = Logg.saveSet(store, LS, sel, v.kg, v.reps, new Date(now), ss && ss.list.includes(sel) ? { ss: ss.id } : undefined);
  if (!rec) { toast(L.t('lg.needReps')); return; }
  Logg.unmarkDone(store, sel);
  lastSave = now; lastAct = now; wake.on(); navigator.vibrate?.(12);
  const n = Logg.sessionSets(store, sel).length;
  toast(L.t('lg.savedToast', { n, r: rec.reps, kg: L.kgf(rec.kg) }), doUndo);
  const nx = ss && Logg.ssNext(store, sel); // supersett: videre til neste øvelse, ferdig utfylt med dens siste verdier
  if (nx) { sel = nx; ctlFor = null; store.touchActive({ ex: nx, seen: now }); }
  renderLogg();
};
// 9.1 «Neste øvelse»: kvitterer øvelsen som ferdig (bare hvis den har sett) og åpner velgeren med forslag. Lagrer ALDRI et sett.
$('nextEx').onclick = () => {
  if (!sel) return;
  saveDraft(); const ls0 = Logg.lastSet(store), from = Logg.ssOf(store) && ls0 ? (ls0.exercise || sel) : sel;
  if (Logg.ssOf(store)) Logg.finishSuperset(store); // supersett: alle øvelsene med sett merkes ferdige
  Logg.markDone(store, from);
  pickFrom = from; sel = null; ctlFor = null; lastAct = Date.now();
  store.touchActive({ pick: from, seen: lastAct });
  hideToast(); disarmEnd();
  renderLogg(); window.scrollTo(0, 0);
};
$('undo').onclick = doUndo;
function doUndo() {
  const s = Logg.undoLast(store); if (!s) return;
  stravaResync(s.sessionId); lastAct = Date.now();
  const ss = Logg.ssOf(store); if (ss && ss.list.includes(s.exercise)) { delete drafts[s.exercise]; sel = s.exercise; ctlFor = null; store.touchActive({ ex: sel }); } // supersett: ett steg tilbake
  toast(L.t('lg.undone', { ex: exName(s.exercise || 'knebøy'), r: s.reps, kg: L.kgf(s.kg) }));
  renderLogg();
}
// «Avslutt økt»: første trykk gjør knappen rød, andre trykk avslutter og sender til Strava (som før). repcam.endConfirm=off = ett trykk.
function disarmEnd() { clearTimeout(armT); armT = 0; $('endBtn').classList.remove('armed'); $('endBtn').textContent = L.t('w.finish'); }
$('endBtn').onclick = () => {
  if (LS.getItem('repcam.endConfirm') === 'off' || $('endBtn').classList.contains('armed')) return endWorkout();
  $('endBtn').classList.add('armed'); $('endBtn').textContent = L.t('w.finishSure'); armT = setTimeout(disarmEnd, 3000);
};
function endWorkout(at, silent) {
  disarmEnd(); hideToast(); const sum = store.endSession(at || new Date());
  wake.off(); drafts = {}; sel = null; ctlFor = null; topCache = null; pickFrom = null;
  if (sum && sum.sets) { queueStrava(sum); stravaSync(); if (!silent) setTimeout(() => showSummary(sum), 150); }
  renderLogg();
}
function showSummary(s) {
  openSheet(`<h3>${L.t('sum.title')}</h3><div class="muted">${L.t('sum.text')}</div>
  <div class="stats"><div class="stat"><span class="muted">${L.t('sum.sets')}</span><b>${s.sets}</b></div><div class="stat"><span class="muted">${L.t('sum.reps')}</span><b>${s.reps}</b></div>
  <div class="stat"><span class="muted">${L.t('sum.vol')}</span><b>${L.nf(s.volume)} kg</b></div><div class="stat"><span class="muted">${L.t('sum.dur')}</span><b>${L.t('sum.min', { n: s.durationMin < 1 ? '< 1' : s.durationMin })}</b></div></div>
  <button class="grad" id="sumOk">${L.t('sum.done')}</button>`);
  $('sumOk').onclick = closeSheet;
}
// Aktivitet: siste trykk huskes i økta (seen) – brukes til å lukke en glemt økt med riktig sluttid.
function touchAct() { const n = Date.now(); lastAct = n; if (n - lastTouch > 10e3 && store.active()) { lastTouch = n; store.touchActive({ seen: n }); } }
document.addEventListener('pointerdown', touchAct, true);
function idleCheck() {
  const a = store.active(); if (!a) return;
  const idle = Date.now() - lastAct;
  if (idle > IDLE_END_MS) endWorkout(new Date(lastAct), true); else if (idle > IDLE_WAKE_MS) wake.off();
  if (cur === 'logg') $('sessInfo').textContent = L.t('lg.running', { m: Math.max(0, Math.floor((Date.now() - new Date(a.start)) / 60e3)), s: L.t('sets', { n: Logg.sessionSets(store).length }) });
}
setInterval(idleCheck, 30e3);
function awayCheck() {
  const a = store.active(); if (!a) return;
  const seen = new Date(a.seen || a.start).getTime();
  if (Date.now() - seen > AWAY_END_MS) endWorkout(new Date(seen), true);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { if (store.active()) store.touchActive({ seen: lastAct }); return; }
  awayCheck(); stravaSync(); if (store.active()) wake.on(); renderCur();
});

/* ---------- Historikk ---------- */
function stravaBadge(id) {
  if (!strava.connected()) return '';
  const st = (strava.queue().find(x => x.id === id) || {}).status;
  const k = st === 'synced' || st === 'created' ? 'on' : st === 'creating' ? 'up' : st === 'waiting' ? 'wait' : st === 'nomatch' ? 'none' : null;
  return k ? `<span class="sbadge st-${k}">${L.t('sess.st.' + k)}</span>` : '';
}
const openSess = new Set(JSON.parse(sessionStorage.getItem('repcam.openSess') || '[]'));
document.addEventListener('toggle', e => { const d = e.target; if (!d.matches?.('details.sess')) return; d.open ? openSess.add(d.dataset.sid) : openSess.delete(d.dataset.sid); sessionStorage.setItem('repcam.openSess', JSON.stringify([...openSess])); }, true);
const reorderSess = new Set(); // økter i «Endre rekkefølge»-modus (bare i minnet)
function reorderRows(s) {
  const bl = Logg.blocks(s.sets);
  return '<div class="muted small rohint">' + L.t('hist.reorderHint') + '</div>' + bl.map((b, k) => {
    const first = b.sets[0].timestamp, reps = b.sets.reduce((t, x) => t + (+x.reps || 0), 0);
    return '<div class="blkrow" data-blk="' + esc(first) + '"><span class="blkname">' + (b.ss ? '🔁 ' + L.t('hist.ss') + ' · ' + b.exs.map(e => icon(e) + ' ' + esc(exName(e))).join(' + ') : icon(b.ex) + ' ' + esc(exName(b.ex))) + ' <b>' + L.t('sets', { n: b.sets.length }) + '</b> <span class="muted">· ' + L.t('reps', { n: reps }) + '</span></span>' +
      '<button class="mvb" data-mv="-1" data-ts="' + esc(first) + '" data-sid="' + esc(s.id) + '" aria-label="' + L.t('hist.up') + '"' + (k === 0 ? ' disabled' : '') + '>▲</button>' +
      '<button class="mvb" data-mv="1" data-ts="' + esc(first) + '" data-sid="' + esc(s.id) + '" aria-label="' + L.t('hist.down') + '"' + (k === bl.length - 1 ? ' disabled' : '') + '>▼</button></div>';
  }).join('');
}
function moveBlk(btn, rerender) { const sid = btn.dataset.sid; if (Logg.moveBlock(store, sid, btn.dataset.ts, +btn.dataset.mv)) { stravaResync(sid); } rerender?.(); }
function sessionCard(s) {
  const live = store.active()?.id === s.id, mins = Math.max(1, Math.round((new Date(live ? Date.now() : s.end) - new Date(s.start)) / 60e3));
  const groups = Store.groupByExercise(s.sets);
  const exLine = groups.map(g => `<span class="sx">${g.icon} ${esc(exName(g.id))} <b>${L.t('sets', { n: g.count })}</b> · ${L.t('reps', { n: g.sets.reduce((a, x) => a + (+x.reps || 0), 0) })}${g.topKg ? ' · ' + L.t('sess.top', { kg: L.kgf(g.topKg) }) : ''}</span>`).join('');
  const day = L.date(s.start, { weekday: 'short', day: 'numeric', month: 'short' });
  return `<details class="card sess"${openSess.has(s.id) ? ' open' : ''} data-sid="${esc(s.id)}"><summary><div class="row"><b>${esc(day)} · ${L.hm(s.start)}–${live ? '…' : L.hm(s.end)}</b><span class="muted">${L.t('sess.min', { n: mins })} · ${L.nf(s.volume)} kg</span><span class="chev">›</span></div>
    <div class="sxl">${exLine}</div><div class="row small">${stravaBadge(s.id)}<span class="muted" style="margin-left:auto">${L.t('sets', { n: s.sets.length })}</span></div></summary>
    <div class="sdet">
    ${reorderSess.has(s.id) && !live ? reorderRows(s) : s.sets.map(x => `<div class="setrow" data-ts="${esc(x.timestamp)}" role="button" tabindex="0"><span>${icon(x.exercise)} ${esc(exName(x.exercise || 'knebøy'))} · <b>${L.t('reps', { n: x.reps })}</b> × ${L.kgf(x.kg)}</span><span class="muted">✎</span></div>`).join('')}
    ${live ? '' : reorderSess.has(s.id) ? `<div class="row"><button class="grad rodone" data-sro="${esc(s.id)}">${L.t('hist.reorderDone')}</button></div>` : `<div class="row"><button class="ghost addset" data-sadd="${esc(s.id)}">＋ ${L.t('hist.addSet')}</button>${Logg.blocks(s.sets).length > 1 ? `<button class="ghost roset" data-sro="${esc(s.id)}">↕ ${L.t('hist.reorder')}</button>` : ''}${strava.connected() ? `<button class="ghost supd" data-supd="${esc(s.id)}">⟳ ${L.t('sup.btn')}</button>` : ''}<button class="ghost sessdel" data-sdel="${esc(s.id)}" aria-label="${L.t('sdel.btn')}" title="${L.t('sdel.btn')}">🗑</button></div>`}</div></details>`;
}
function sessClick(e, rerender) { const mv = e.target.closest('[data-mv]'); if (mv) return moveBlk(mv, rerender); const ro = e.target.closest('[data-sro]'); if (ro) { const id = ro.dataset.sro; reorderSess.has(id) ? reorderSess.delete(id) : reorderSess.add(id); return rerender?.(); } const u = e.target.closest('[data-supd]'); if (u) return stravaRefresh(u.dataset.supd, u, rerender); const d = e.target.closest('[data-sdel]'); if (d) return deleteSession(d.dataset.sdel); const a = e.target.closest('[data-sadd]'); if (a) return openAdd(a.dataset.sadd, rerender); const r = e.target.closest('.setrow'); if (r) openEdit(r.dataset.ts, rerender); }
function renderHist() {
  const ss = store.sessions();
  if (!ss.length) { $('histList').innerHTML = `<div class="card empty"><div class="e">📅</div><b>${L.t('hist.empty')}</b>${L.t('hist.emptySub')}</div>`; return; }
  let last = '', out = `<div class="muted" style="margin:-8px 4px 10px">${L.t('hist.editHint')}</div>`;
  for (const s of ss) {
    const d = L.date(s.start, { weekday: 'long', day: 'numeric', month: 'long' });
    if (d !== last) { out += `<div class="day">${esc(d)}</div>`; last = d; }
    out += sessionCard(s);
  }
  $('histList').innerHTML = out;
}
$('histList').onclick = e => sessClick(e, renderHist);
let sdelBusy = false;
async function deleteSession(id) { if (sdelBusy) return; sdelBusy = true; try { await deleteSession1(id); } finally { sdelBusy = false; } }
async function deleteSession1(id) {
  const ss = store.sessions().find(x => x.id === id); if (!ss) return;
  const q = strava.queue().find(x => x.id === id), onStrava = q && ['synced', 'created', 'creating'].includes(q.status);
  const text = L.t('sdel.text', { n: ss.sets.length }) + ' ' + L.t(onStrava ? 'sdel.onStrava' : 'sdel.strava');
  if (!(await confirmDialog(L.t('sdel.title'), text, L.t('sdel.ok')))) return;
  store.deleteSession(id); strava.cancel(id); renderHist();
}

/* ---------- Strava (uendret oppførsel fra 8.x) ---------- */
function renderStravaNote() {
  const nm = strava.connected() ? strava.queue().filter(x => x.status === 'nomatch') : [];
  $('stravaNote').innerHTML = nm.map(x => `<div class="card"><div class="muted">${L.t('st.nomatch', { d: esc(L.date(x.start, { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + L.hm(x.start)) })}</div><button class="btn" data-create="${esc(x.id)}">${L.t('st.create')}</button></div>`).join('');
}
async function stravaRefresh(id, btn, rerender) {
  const ss = store.sessions().find(x => x.id === id); if (!ss || !strava.connected()) return;
  const sess = { ...ss, sets: ss.sets }; if (btn) btn.disabled = true;
  try {
    const loc = await strava.locate(sess);
    if (!loc) { if (await confirmDialog(L.t('sup.btn'), L.t('sup.none'), L.t('sup.create'))) { await strava.createFor(sess, stravaFmt()); showToastGlobal(L.t('st.created')); } return; }
    if (!(await confirmDialog(L.t('sup.title'), L.t('sup.text', { a: esc(loc.name || loc.activityId), n: loc.ours ? L.t('sup.name') : '' }), L.t('sup.ok')))) return;
    const r = await strava.refresh(sess, loc, stravaFmt()); showToastGlobal(L.t('sup.done', { a: r.name || r.activityId }));
  } catch (e) { console.warn('strava refresh', e); showToastGlobal(e.message); }
  finally { if (btn) btn.disabled = false; rerender && rerender(); }
}
async function stravaCreate(id) { try { await strava.createManual(id, stravaFmt()); showToastGlobal(L.t('st.created')); } catch (e) { showToastGlobal(e.message); } renderStravaNote(); renderStrava(); }
document.addEventListener('click', e => { const b = e.target.closest('[data-create]'); if (b) { b.disabled = true; stravaCreate(b.dataset.create); } });
function showToastGlobal(t) { toast(t); }
function renderStrava() {
  const el = $('stravaCard'); if (!el) return;
  if (!strava.configured()) { el.innerHTML = `<div class="muted small">${L.t('st.sub')}</div><div class="muted">${L.t('st.notConf')}</div>`; return; }
  if (!strava.connected()) { el.innerHTML = `<div class="muted small">${L.t('st.sub')}</div><button class="btn" id="stConnect">${L.t('st.connect')}</button>`;
    $('stConnect').onclick = () => { const p = profile(); location.href = strava.authUrl(location.origin + location.pathname, { web: standalone, carry: { n: p.name || '', b: p.bw || null, l: langPref() } }); }; return; }
  const q = strava.queue().slice(-3).reverse().map(x => `<div class="muted small">${L.hm(x.start)} · ${x.status === 'synced' ? L.t('st.synced', { a: esc(x.activityName || x.activityId) }) : x.status === 'created' ? L.t('st.created') : x.status === 'nomatch' ? L.t('st.nomatch', { d: '' }) : L.t('st.waiting')}</div>`).join('');
  el.innerHTML = `<div class="row"><b>✓ ${L.t('st.connected')}${strava.athlete() ? ' · ' + esc(strava.athlete()) : ''}</b><button class="ghost" id="stOff" style="width:auto">${L.t('st.disconnect')}</button></div><div class="muted small">${L.t('st.sub')}</div>${q}`;
  $('stOff').onclick = () => { strava.disconnect(); renderStrava(); };
}
setInterval(() => { if (document.visibilityState === 'visible') stravaSync(); }, 5 * 60e3);
const queueStrava = sum => strava.enqueue({ ...sum, sets: store.sets().filter(s => s.sessionId === sum.id) });
let stravaBusy = false;
async function stravaSync() {
  if (stravaBusy || !strava.connected() || !strava.queue().some(x => x.status === 'waiting' || x.status === 'creating' || x.descDirty)) return;
  stravaBusy = true; try { await strava.process(stravaFmt()); } catch (e) { console.warn('strava', e); } stravaBusy = false;
  if (cur === 'profil') renderStrava(); if (cur === 'logg') renderStravaNote();
}

/* ---------- Profil ---------- */
function renderProf() {
  renderStrava();
  const ss = store.sessions(), all = store.sets(), p = profile();
  $('pName').placeholder = L.t('onb.namePh'); $('pName').value = p.name || ''; $('pBw').value = p.bw || ''; $('pBw').placeholder = L.t('onb.bwPh');
  $('avatar2').textContent = (p.name || '🙂')[0].toUpperCase();
  $('profStats').textContent = L.t('prof.stats', { s: ss.length, n: all.length, v: L.nf(Store.volume(all)) });
  $('ver').textContent = L.t('prof.version', { v: APP_VERSION }) + (storageOK ? '' : ' · ' + L.t('onb.private'));
  applyTheme();
}
$('export').onclick = () => {
  const blob = new Blob([store.exportJSON()], { type: 'application/json' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'newrun-lift-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/* ---------- ruting ---------- */
const VIEWS = { '': 'logg', historikk: 'historikk', profil: 'profil' };
let cur = null;
function renderCur() { ({ logg: renderLogg, historikk: renderHist, profil: renderProf })[cur]?.(); }
function route() {
  const name = VIEWS[location.hash.replace(/^#\/?/, '')] || 'logg'; // gamle lenker (#/okt, #/ovelser) lander på Logg
  cur = name;
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('on', s.id === 'view-' + name));
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === name));
  $('saveBar').hidden = !(name === 'logg' && sel);
  renderCur(); applyTheme(); window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

/* ---------- oppstart ---------- */
setLang();
// Økt fra forrige åpning: glemt lenge nok = lukkes nå med sluttid ved siste trykk (og sendes til Strava), ellers fortsetter den.
awayCheck();
{ const a = store.active(); if (a) { if (a.pick && EX_IDS.includes(a.pick)) pickFrom = a.pick; else sel = Logg.currentEx(store, EX_IDS); lastAct = Math.max(Date.now() - 1000, 0); if (sel) wake.on(); } }
if (/^#\/(okt|ovelser)/.test(location.hash)) history.replaceState(null, '', location.pathname);
route();
if (/[?&](code|error)=/.test(location.search)) {
  const foreign = !LS.getItem(Strava.KEYS.state), carry = Strava.parseState(location.search);
  if (carry && !LS.getItem('repcam.profile') && (carry.n || carry.b)) { saveProfile({ name: carry.n || '', bw: carry.b || null }); if (carry.l) LS.setItem('repcam.lang', carry.l); LS.setItem('repcam.onboarded', '1'); setLang(); }
  strava.handleRedirect(location.search).then(okk => { if (okk && foreign && !standalone) setTimeout(() => toast(L.t('st.otherCtx')), 0); }).catch(e => console.warn('strava auth', e)).finally(() => { history.replaceState(null, '', location.pathname + '#/profil'); route(); stravaSync(); });
} else stravaSync();
window.__repcam = { APP_VERSION, migration, state: () => ({ sel, drafts: JSON.parse(JSON.stringify(drafts)) }) };
