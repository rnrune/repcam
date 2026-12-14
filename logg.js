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
  function saveSet(store, ls, ex, kg, reps, now = new Date()) {
    const r = cleanReps(reps), k = cleanKg(kg);
    if (!ex || !(r > 0)) return null;
    const rec = store.addSet({ exercise: ex, reps: r, kg: k }, now);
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
  // +/- med fast steg (kg 2,5), aldri under 0.
  const bump = (v, dir, step) => Math.max(0, round2((+v || 0) + dir * step));
  const lib = { DEFAULT_KG, DEFAULT_REPS, STEP_KG, PAD, topExercises, latestSet, prefill, saveSet, sessionSets, lastSet, undoLast, currentEx, bump, cleanKg, cleanReps };
  if (typeof module !== 'undefined') module.exports = lib; else root.Logg = lib;
})(this);
