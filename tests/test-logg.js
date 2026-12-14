// Logging: forhåndsutfylling, mest brukt, ett trykk = ett sett, angre, bytte av øvelse, +/- (uten DOM).
const { ROOT, mem, fixture, ok, eq, done } = require('./common.js');
const Store = require(ROOT + '/store.js'), Logg = require(ROOT + '/logg.js');
const sets0 = JSON.parse(fixture()['repcam.sets']);
// mest brukt: flest sett, så sist brukt; tom historikk fylles opp med standardlista
eq(Logg.topExercises(Store, sets0, 6), ['benkpress', 'knebøy', 'pullups', 'dips', 'halvmark', 'curl'], 'topp 6 fra 8.58-data');
eq(Logg.topExercises(Store, sets0, 3), ['benkpress', 'knebøy', 'pullups'], 'topp 3');
eq(Logg.topExercises(Store, [], 6), ['knebøy', 'benkpress', 'pullups', 'dips', 'halvmark', 'skråbenk'], 'tom historikk: standardliste');
eq(Logg.topExercises(Store, sets0.slice(0, 2), 4).slice(0, 1), ['benkpress'], 'kort historikk: brukt øvelse først');
// forhåndsutfylling: siste sett i øvelsen vinner over lagret kg
const ls0 = mem(fixture());
eq(Logg.prefill(sets0, ls0, 'benkpress'), { kg: 80, reps: 8, known: true }, 'prefill benkpress');
eq(Logg.prefill(sets0, ls0, 'knebøy'), { kg: 102.5, reps: 5, known: true }, 'prefill knebøy = siste sett (102.5 × 5)');
eq(Logg.prefill(sets0, ls0, 'pullups'), { kg: 0, reps: 5, known: true }, 'prefill pullups (kroppsvekt)');
eq(Logg.prefill([], mem({ 'repcam.kg.curl': '17.5' }), 'curl'), { kg: 17.5, reps: 8, known: false }, 'ingen sett: bruker repcam.kg.<øvelse>');
eq(Logg.prefill([], mem(), 'knebøy'), { kg: 20, reps: 8, known: false }, 'ingenting: standard');
eq(Logg.prefill([{ exercise: 'curl', reps: 0, kg: -5, timestamp: '2026-01-01T00:00:00Z' }], mem(), 'curl'), { kg: 0, reps: 8, known: true }, 'ugyldige verdier rettes');
// ett trykk = ett sett
const ls = mem(fixture()), store = Store.createStore(ls), t0 = new Date('2026-12-14T10:00:00Z');
ok(!store.active(), 'ingen aktiv økt før første sett');
const n0 = store.sets().length;
const a = Logg.saveSet(store, ls, 'benkpress', 82.5, 8, t0);
ok(a && store.sets().length === n0 + 1, 'ett kall = ett sett');
eq([a.exercise, a.reps, a.kg], ['benkpress', 8, 82.5], 'sett lagret med øvelse/reps/kg');
ok(!!store.active() && a.sessionId === store.active().id, 'første sett starter økta');
eq(ls.getItem('repcam.kg.benkpress'), '82.5', 'kg huskes for neste gang');
eq(store.active().ex, 'benkpress', 'valgt øvelse huskes i økta');
eq(Object.keys(a).sort(), ['exercise', 'kg', 'reps', 'sessionId', 'timestamp'], 'settet har bare de vanlige feltene (samme som 8.58 manuelt)');
eq(Logg.saveSet(store, ls, 'benkpress', 82.5, 0, t0), null, 'reps = 0 lagrer ingenting');
eq(Logg.saveSet(store, ls, null, 50, 5, t0), null, 'uten øvelse lagres ingenting');
ok(store.sets().length === n0 + 1, 'avviste lagringer endret ingenting');
const b = Logg.saveSet(store, ls, 'benkpress', 82.5, 7, t0); // samme millisekund → egen tidsstempel
ok(b.timestamp !== a.timestamp, 'to sett samme ms får ulike tidsstempel');
const c = Logg.saveSet(store, ls, 'knebøy', 105, 5, new Date('2026-12-14T10:05:00Z'));
eq(Logg.sessionSets(store).map(s => s.exercise), ['benkpress', 'benkpress', 'knebøy'], 'sett i økta, eldste først');
eq(Logg.sessionSets(store, 'benkpress').length, 2, 'sett per øvelse i økta');
eq(Logg.currentEx(store, null), 'knebøy', 'valgt øvelse etter siste sett');
// angre fjerner bare det siste settet, uansett øvelse
eq(Logg.undoLast(store).timestamp, c.timestamp, 'angre: siste sett');
eq(Logg.sessionSets(store).length, 2, 'angre: ett sett mindre');
eq(Logg.lastSet(store).timestamp, b.timestamp, 'etter angre er forrige sett siste');
Logg.undoLast(store); Logg.undoLast(store);
eq(Logg.undoLast(store), null, 'angre uten sett i økta gjør ingenting');
eq(store.sets().length, n0, 'alt angret: historikken er som før (ingen eldre sett berørt)');
eq(store.sets().map(s => s.timestamp), sets0.map(s => s.timestamp), 'historikken er uendret etter angre');
// 8.x-økt midt i: manualEx blir valgt øvelse
const ls2 = mem(); const s2 = Store.createStore(ls2); s2.startSession(t0); s2.touchActive({ manualEx: 'dips' });
eq(Logg.currentEx(s2, null), 'dips', 'manualEx fra 8.x gir valgt øvelse');
eq(Logg.currentEx(s2, ['knebøy']), null, 'ukjent øvelse ignoreres');
// +/-
eq(Logg.bump(80, 1, 2.5), 82.5, '+2.5'); eq(Logg.bump(1, -1, 2.5), 0, 'kg under 0 klippes til 0'); eq(Logg.bump(0, -1, 1), 0, 'reps/kg under 0'); eq(Logg.bump(7, 1, 1), 8, '+1 rep'); eq(Logg.bump(0.1, 1, 0.2), 0.3, 'ingen flyttallsstøy');
eq([Logg.cleanKg('82,5'), Logg.cleanKg(-3), Logg.cleanKg(5000), Logg.cleanReps('7.6'), Logg.cleanReps(-2)], [0, 0, 999, 8, 0], 'rens av input');

// ---- 9.1 «Neste øvelse»: forslag, ferdig-merking, ingen automatisk lagring ----
{
  const fx = fixture(), hist = JSON.parse(fx['repcam.sets']);
  // forslag (9.2): 1) sist tidligere økt, 2) oftest, 3) mest brukt; hopper over ferdige; aldri «fra» selv
  eq(Logg.suggestNext(Store, hist, 'benkpress', []), { ex: 'knebøy', source: 'recent', count: 2 }, 'forslag etter benkpress = knebøy (siste økt der benkpress hadde etterfølger)');
  eq(Logg.suggestNext(Store, hist, 'knebøy', []).ex, 'skråbenk', 'etter knebøy: siste økt (12.12) hadde skråbenk');
  eq(Logg.suggestNext(Store, hist, 'knebøy', []).source, 'recent', 'kilde recent');
  eq(Logg.suggestNext(Store, hist, 'pullups', []).ex, 'curl', 'etter pullups: siste økt hadde curl (01.12)');
  const noHist = Logg.suggestNext(Store, hist, 'armhevinger', []);
  ok(noHist.source === 'popular' && noHist.ex === 'benkpress', 'ingen historikk for øvelsen: mest brukte (benkpress)');
  eq(Logg.suggestNext(Store, [], 'knebøy', []).ex, 'benkpress', 'helt tom historikk: standardlista, ikke samme øvelse');
  {
    // «sist» og «oftest» er forskjellige: A→B 3 ganger (eldre økter), A→C i den nyeste
    const mk = (id, day, seq) => seq.map((e, i) => ({ exercise: e, reps: 8, kg: 50, sessionId: id, timestamp: '2026-12-' + day + 'T10:' + String(10 + i) + ':00.000Z' }));
    const h2 = [].concat(mk('a', '01', ['benkpress', 'dips']), mk('b', '02', ['benkpress', 'dips']), mk('c', '03', ['benkpress', 'dips']), mk('d', '04', ['benkpress', 'curl']));
    eq(Logg.suggestNext(Store, h2, 'benkpress', []), { ex: 'curl', source: 'recent', count: 1 }, 'sist-prioriteten slår oftest: curl (siste økt) foran dips (3 ganger)');
    eq(Logg.suggestNext(Store, h2, 'benkpress', ['curl']), { ex: 'dips', source: 'often', count: 3 }, 'curl er ferdig: faller tilbake til oftest (dips)');
    eq(Logg.suggestNext(Store, h2, 'benkpress', ['curl', 'dips']).source, 'popular', 'begge ferdige: faller tilbake til mest brukt');
    ok(!['benkpress', 'curl', 'dips'].includes(Logg.suggestNext(Store, h2, 'benkpress', ['curl', 'dips']).ex), 'mest-brukt-reserve hopper over «fra» og ferdige');
    // pågående økt regnes ikke som «tidligere»
    const cur = mk('e', '05', ['benkpress', 'roing']);
    eq(Logg.suggestNext(Store, h2.concat(cur), 'benkpress', [], { excludeSession: 'e' }).ex, 'curl', 'den pågående økta teller ikke som tidligere økt');
    eq(Logg.suggestNext(Store, h2.concat(cur), 'benkpress', []).ex, 'roing', '(uten ekskludering ville pågående økt vinne – derfor sendes excludeSession fra appen)');
    // siste økt der øvelsen var SISTE øvelse (ingen etterfølger) hoppes over til en eldre
    const h3 = [].concat(mk('f', '01', ['benkpress', 'dips']), mk('g', '02', ['knebøy', 'benkpress']));
    eq(Logg.suggestNext(Store, h3, 'benkpress', []).ex, 'dips', 'økt uten etterfølger hoppes over: bruker eldre økt med etterfølger');
  }
  ok(['benkpress', 'knebøy', 'pullups', 'dips'].every(x => Logg.suggestNext(Store, hist, x, []).ex !== x), 'forslaget er aldri øvelsen man står på');
  eq(Logg.sessionSeqs(hist).map(s => s.seq), [['benkpress', 'pullups', 'dips'], ['knebøy', 'benkpress'], ['halvmark', 'pullups', 'curl'], ['benkpress', 'knebøy', 'dips', 'roing'], ['benkpress', 'knebøy', 'skråbenk']], 'rekkefølge per økt');

  // ferdig-merking
  const ls = mem(fx), st = Store.createStore(ls), T = new Date('2026-12-14T10:00:00Z');
  st.startSession(T);
  eq(Logg.doneList(st), [], 'ingen ferdige ved start');
  eq(Logg.markDone(st, 'benkpress'), false, '0 sett på øvelsen: merkes ikke ferdig (bare bytt)');
  eq(Logg.doneList(st), [], 'fortsatt ingen ferdige');
  const n0 = st.sets().length;
  Logg.saveSet(st, ls, 'benkpress', 80, 8, T);
  const n1 = st.sets().length;
  eq(Logg.markDone(st, 'benkpress'), true, 'med sett: merkes ferdig');
  eq(Logg.doneList(st), ['benkpress'], 'benkpress er ferdig');
  eq(st.sets().length, n1, 'merking lagrer ingen sett');
  Logg.markDone(st, 'benkpress'); eq(Logg.doneList(st), ['benkpress'], 'merking to ganger gir ikke dubletter');
  eq(st.active().ex, 'benkpress', 'andre felt i økta er urørt');
  Logg.saveSet(st, ls, 'knebøy', 100, 5, new Date('2026-12-14T10:05:00Z'));
  Logg.markDone(st, 'knebøy'); eq(Logg.doneList(st), ['benkpress', 'knebøy'], 'to ferdige');
  eq(Logg.unmarkDone(st, 'benkpress'), true, 'nytt sett på ferdig øvelse fjerner haken');
  eq(Logg.doneList(st), ['knebøy'], 'bare knebøy ferdig');
  eq(Logg.unmarkDone(st, 'dips'), false, 'fjerne merke som ikke finnes gjør ingenting');
  // lagret i økta: tåler ny Store-instans (omlasting)
  eq(Logg.doneList(Store.createStore(ls)), ['knebøy'], 'ferdig-merking overlever omlasting');
  const before = st.sets().length; st.endSession(new Date('2026-12-14T10:30:00Z'));
  eq(Logg.doneList(st), [], 'etter avsluttet økt er ingen ferdig');
  ok(st.sets().length === before && before === n0 + 2, 'historikken har bare de lagrede settene');
  // 9.0-økt uten done-felt
  const ls9 = mem({ ...fx, 'repcam.schema': '9', 'repcam.active': JSON.stringify({ id: 's-x', start: '2026-12-14T10:00:00.000Z', ex: 'dips' }) });
  eq(Logg.doneList(Store.createStore(ls9)), [], 'økt fra 9.0 uten done-felt: tom liste, ingen feil');
}
done('test-logg');
