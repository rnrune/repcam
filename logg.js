// Newrun Lift 9 – loggelogikk uten DOM (UMD: nettleser + node), slik at den kan testes. Brukes av app.js.
// Ingen kamera, ingen telling: Rune taster inn kg og reps, appen husker siste verdier per øvelse og «mest brukt».
(function (root) {
  const DEFAULT_KG = { knebøy: 20, bulgarsk: 0, pullups: 0, dips: 0, benkpress: 20, skråbenk: 20, halvmark: 40, roing: 30, armhevinger: 0, situps: 0, vsitup: 15, curl: 20 };
  const DEFAULT_REPS = 8, STEP_KG = 2.5, MAX_REPS = 999, MAX_KG = 999;
  // Første gang (ingen historikk) fylles «mest brukt» opp med disse, så velgeren aldri er tom.
  const PAD = ['knebøy', 'benkpress', 'pullups', 'dips', 'halvmark', 'skråbenk', 'roing', 'curl', 'bulgarsk', 'armhevinger'];
  const exOf = s => (s && s.exercise) || 'knebøy';
  const tsOf = s => Date.parse(s && s.timestamp) || 0;

  // De n mest brukte øvelsene (flest sett, så sist brukt), fylt opp med standardlista når historikken er kort.
  function topExercises(Store, sets, n = 6) {
    const out = Store.popular(sets || [], n).slice();
    for (const id of PAD) { if (out.length >= n) break; if (!out.includes(id)) out.push(id); }
    return out.slice(0, n);
  }
  // Siste registrerte sett for en øvelse (nyeste tidsstempel), eller null.
  function latestSet(sets, ex) {
    let best = null, bt = -1;
    for (const s of sets || []) { if (!s || exOf(s) !== ex) continue; const t = tsOf(s); if (t >= bt) { bt = t; best = s; } }
    return best;
  }
  // Forhåndsutfylling: siste sett i øvelsen (kg + reps), ellers sist brukte kg (repcam.kg.<øvelse>), ellers standard.
  function prefill(sets, ls, ex) {
    const s = latestSet(sets, ex); let kg = null, reps = null;
    if (s) { kg = Math.max(0, +s.kg || 0); reps = Math.round(+s.reps) > 0 ? Math.round(+s.reps) : null; }
    if (kg == null) { const v = ls && ls.getItem('repcam.kg.' + ex); if (v != null && v !== '' && isFinite(+v)) kg = Math.max(0, +v); }
    if (kg == null) kg = DEFAULT_KG[ex] != null ? DEFAULT_KG[ex] : 0;
    return { kg, reps: reps || DEFAULT_REPS, known: !!s };
  }
  const round2 = x => Math.round(x * 100) / 100;
  const cleanKg = x => Math.min(MAX_KG, Math.max(0, round2(+x || 0)));
  const cleanReps = x => Math.min(MAX_REPS, Math.max(0, Math.round(+x || 0)));
  // Ett trykk = ett sett. Returnerer posten, eller null når reps mangler (ingenting lagres).
  function saveSet(store, ls, ex, kg, reps, now = new Date(), extra) {
    const r = cleanReps(reps), k = cleanKg(kg);
    if (!ex || !(r > 0)) return null;
    const rec = store.addSet({ exercise: ex, reps: r, kg: k, ...(extra || {}) }, now);
    try { ls.setItem('repcam.kg.' + ex, String(k)); } catch (e) { /* full/blocked storage: the set itself is saved above */ }
    store.touchActive({ ex, seen: now.getTime() });
    return rec;
  }
  // Settene i den aktive økta (eventuelt bare én øvelse), eldste først.
  function sessionSets(store, ex) {
    const a = store.active(); if (!a) return [];
    return store.sets().filter(s => s && s.sessionId === a.id && (!ex || exOf(s) === ex)).sort((x, y) => tsOf(x) - tsOf(y));
  }
  // Det siste settet i den aktive økta (uansett øvelse).
  function lastSet(store) { const m = sessionSets(store); return m.length ? m[m.length - 1] : null; }
  // Angre: fjerner det siste settet i økta. Returnerer settet som ble fjernet, eller null.
  function undoLast(store) { const s = lastSet(store); if (!s) return null; return store.deleteSet(s.timestamp) ? s : null; }
  // Øvelsen som skal være valgt når appen åpnes: lagret i økta (ex, eller manualEx fra 8.x), ellers siste sett i økta.
  function currentEx(store, validIds) {
    const a = store.active(); if (!a) return null;
    const ok = id => id && (!validIds || validIds.includes(id));
    if (ok(a.ex)) return a.ex; if (ok(a.manualEx)) return a.manualEx;
    const l = lastSet(store); return l && ok(exOf(l)) ? exOf(l) : null;
  }
  // ---- 9.2: endre rekkefølge på øvelsene i en økt (Historikk) ----
  // En «blokk» = sammenhengende sett i samme øvelse. Flytter man en blokk, følger alle settene med.
  // Rekkefølgen lagres ved at økta beholder de samme tidsstemplene, men fordelt på settene i ny rekkefølge
  // (tidsstempelet er settets id, og alt annet – Historikk, Strava, forhåndsutfylling – leser rekkefølgen fra det).
  const blockKey = s => s && s.ss ? 'ss:' + s.ss : 'ex:' + exId(s);
  function blocks(sets) {
    const out = [];
    for (const s of (sets || []).slice().sort((x, y) => tsOf(x) - tsOf(y))) {
      const k = blockKey(s), b = out[out.length - 1];
      if (b && b.key === k) { b.sets.push(s); if (!b.exs.includes(exId(s))) b.exs.push(exId(s)); } else out.push({ key: k, ex: exId(s), exs: [exId(s)], ss: !!s.ss, sets: [s] });
    }
    return out;
  }
  // Flytter blokken som inneholder settet 'ts' ett steg opp (dir -1) eller ned (dir +1). Returnerer true hvis noe ble flyttet.
  function moveBlock(store, sid, ts, dir) {
    const sess = store.sessions().find(x => x.id === sid); if (!sess) return false;
    const bl = blocks(sess.sets), i = bl.findIndex(b => b.sets.some(s => s.timestamp === ts)), j = i + (dir < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= bl.length) return false;
    [bl[i], bl[j]] = [bl[j], bl[i]];
    const slots = sess.sets.map(s => s.timestamp), order = bl.flatMap(b => b.sets), map = new Map();
    order.forEach((s, k) => map.set(s.timestamp, slots[k]));
    const all = store.sets(), idx = [];
    all.forEach((r, n) => { if (r && map.has(r.timestamp) && (!r.sessionId || r.sessionId === sid)) idx.push(n); });
    const recs = idx.map(n => ({ ...all[n], timestamp: map.get(all[n].timestamp) })).sort((x, y) => tsOf(x) - tsOf(y));
    idx.forEach((n, k) => { all[n] = recs[k]; });
    store.save('repcam.sets', all); return true;
  }
  // ---- 9.2: supersett ----
  // Lagres i den aktive økta som ss = { id, list: [øvelse, ...] }. Etter hvert lagret sett går appen til neste øvelse i lista
  // (A→B→A→B…, eller A→B→C→A…) til «Neste øvelse» trykkes, en annen øvelse velges, eller økta avsluttes.
  // Settene får feltet ss = gruppe-id, så de ligger som én blokk i Historikk («Endre rekkefølge»).
  function ssOf(store) { const a = store.active(), s = a && a.ss; return s && s.id && Array.isArray(s.list) && s.list.length >= 2 ? s : null; }
  function startSuperset(store, list, now = new Date()) {
    const ids = [...new Set((list || []).filter(Boolean))]; if (ids.length < 2) return null;
    store.startSession(now);
    const ss = { id: 'ss-' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 5), list: ids };
    store.touchActive({ ss, ex: ids[0], pick: null, seen: now.getTime() }); return ss;
  }
  // Øvelsen etter 'ex' i supersettet (null hvis det ikke er et supersett eller 'ex' ikke er med).
  function ssNext(store, ex) { const s = ssOf(store); if (!s) return null; const i = s.list.indexOf(ex); return i < 0 ? null : s.list[(i + 1) % s.list.length]; }
  // Avslutter supersettet: alle øvelsene som har sett i økta merkes ferdige. Returnerer de som ble merket.
  function finishSuperset(store) {
    const s = ssOf(store); if (!s) return [];
    const done = s.list.filter(ex => markDone(store, ex)); store.touchActive({ ss: null }); return done;
  }
  // ---- 9.1: «Neste øvelse» ----
  const exId = s => (s && s.exercise) || 'knebøy';
  // Rekkefølgen øvelsene ble gjort i, per økt: [{ id, seq: [øvelse, ...] }], eldste økt først. Sammenhengende like slås sammen.
  function sessionSeqs(sets) {
    const by = new Map();
    for (const s of sets || []) { if (!s) continue; const id = s.sessionId || 'x'; if (!by.has(id)) by.set(id, []); by.get(id).push(s); }
    const out = [];
    for (const [id, list] of by) {
      list.sort((a, b) => tsOf(a) - tsOf(b));
      const seq = []; for (const s of list) { const e = exId(s); if (seq[seq.length - 1] !== e) seq.push(e); }
      out.push({ id, start: tsOf(list[0]), seq });
    }
    return out.sort((a, b) => a.start - b.start);
  }
  // Forslag til neste øvelse etter 'from' (9.2). Prioritet:
  //  1) 'recent': det som kom rett etter 'from' i den SISTE tidligere økta der 'from' hadde en etterfølger,
  //  2) 'often':  det som oftest kom rett etter 'from' (ved likhet: sist brukt),
  //  3) 'popular': mest brukte øvelse.
  // Øvelser som allerede er ferdige i denne økta (doneIds) hoppes over på hvert nivå, og forslaget er aldri 'from' selv.
  // opts.excludeSession: den pågående økta (er ikke «tidligere»). Returnerer { ex, source, count }.
  function suggestNext(Store, sets, from, doneIds = [], opts = {}) {
    const done = new Set(doneIds || []), skip = opts.excludeSession || null;
    const ok = id => id && id !== from && !done.has(id);
    const seqs = sessionSeqs((sets || []).filter(s => !skip || !s || s.sessionId !== skip)); // eldste først
    const cnt = new Map(), last = new Map(); let recent = null;
    for (const { start, seq } of seqs) {
      let lastFollow = null;
      for (let i = 0; i + 1 < seq.length; i++) {
        if (seq[i] !== from || seq[i + 1] === from) continue;
        const n = seq[i + 1]; lastFollow = n;
        cnt.set(n, (cnt.get(n) || 0) + 1); last.set(n, Math.max(last.get(n) || 0, start));
      }
      if (lastFollow) recent = lastFollow; // seqs er eldste først ⇒ siste treff er den nyeste økta
    }
    if (ok(recent)) return { ex: recent, source: 'recent', count: cnt.get(recent) || 1 };
    const often = [...cnt.keys()].sort((x, y) => cnt.get(y) - cnt.get(x) || last.get(y) - last.get(x)).find(ok);
    if (often) return { ex: often, source: 'often', count: cnt.get(often) };
    const pop = topExercises(Store, sets, 12).find(ok) || PAD.find(ok) || null;
    return { ex: pop, source: pop ? 'popular' : null, count: 0 };
  }
  // Ferdige øvelser i den aktive økta (lagret i økta som 'done').
  function doneList(store) { const a = store.active(); return a && Array.isArray(a.done) ? a.done.filter(x => typeof x === 'string') : []; }
  // Merk øvelsen som ferdig i økta. Bare hvis den har minst ett sett i økta (ellers «bare bytt»). Lagrer ingen sett. Returnerer true hvis merket.
  function markDone(store, ex) {
    const a = store.active(); if (!a || !ex) return false;
    if (!sessionSets(store, ex).length) return false;
    const d = doneList(store); if (!d.includes(ex)) d.push(ex);
    store.touchActive({ done: d }); return true;
  }
  // Fjern ferdig-merket (brukes når et nytt sett lagres på øvelsen, eller ved angre av merkingen).
  function unmarkDone(store, ex) { const d = doneList(store); if (!d.includes(ex)) return false; store.touchActive({ done: d.filter(x => x !== ex) }); return true; }
  // +/- med fast steg (kg 2,5), aldri under 0.
  const bump = (v, dir, step) => Math.max(0, round2((+v || 0) + dir * step));
  const lib = { DEFAULT_KG, DEFAULT_REPS, STEP_KG, PAD, topExercises, latestSet, prefill, saveSet, sessionSets, lastSet, undoLast, currentEx, bump, cleanKg, cleanReps, sessionSeqs, suggestNext, blocks, moveBlock, ssOf, startSuperset, ssNext, finishSuperset, doneList, markDone, unmarkDone };
  if (typeof module !== 'undefined') module.exports = lib; else root.Logg = lib;
})(this);
