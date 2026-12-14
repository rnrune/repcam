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

// ---- 9.2 funksjon 1: endre rekkefølge i Historikk ----
{
  const Strava = require(ROOT + '/strava.js'), I18n = require(ROOT + '/i18n.js'), L = I18n.create('nb');
  const l = mem(fixture()), st = Store.createStore(l), SID = 's-mj4g4h'; // benkpress, knebøy, dips, roing (flere sett per øvelse)
  const mine = () => st.sessions().find(x => x.id === SID).sets;
  const exs = () => Logg.blocks(mine()).map(b => b.ex);
  const cnt = () => Logg.blocks(mine()).map(b => b.sets.length);
  const tsList = () => mine().map(x => x.timestamp);
  const first = k => Logg.blocks(mine())[k].sets[0].timestamp;
  const before = tsList(), nBefore = st.sets().length, c0 = cnt(), otherBefore = JSON.stringify(st.sessions().filter(x => x.id !== SID).map(x => x.sets));
  eq(exs(), ['benkpress', 'knebøy', 'dips', 'roing'], 'startrekkefølge (blokker)');
  eq(Logg.moveBlock(st, SID, first(2), -1), true, 'dips opp ett steg');
  eq(exs(), ['benkpress', 'dips', 'knebøy', 'roing'], 'dips kommer før knebøy');
  eq(cnt(), [c0[0], c0[2], c0[1], c0[3]], 'alle settene fulgte med blokka (antall per blokk)');
  eq(tsList(), before, 'økta har nøyaktig de samme tidsstemplene (bare fordelt på nytt)');
  ok(st.sets().length === nBefore, 'ingen sett mistet eller duplisert');
  eq(JSON.stringify(st.sessions().filter(x => x.id !== SID).map(x => x.sets)), otherBefore, 'andre økter er urørt');
  eq(st.sets().filter(x => x.sessionId === SID).map(x => x.exercise), mine().map(x => x.exercise), 'rekkefølgen i lagringa (array) = rekkefølgen etter tid');
  eq(Logg.moveBlock(st, SID, first(0), -1), false, 'øverste kan ikke flyttes opp');
  eq(Logg.moveBlock(st, SID, first(3), 1), false, 'nederste kan ikke flyttes ned');
  eq(Logg.moveBlock(st, 'finnes-ikke', first(0), 1), false, 'ukjent økt gjør ingenting');
  eq(exs(), ['benkpress', 'dips', 'knebøy', 'roing'], '(uendret etter ugyldige flyttinger)');
  eq(Logg.moveBlock(st, SID, first(3), -1), true, 'roing opp');
  eq(exs(), ['benkpress', 'dips', 'roing', 'knebøy'], 'roing før knebøy');
  eq(Logg.moveBlock(st, SID, first(3), -1), true, 'og knebøy opp igjen');
  eq(exs(), ['benkpress', 'dips', 'knebøy', 'roing'], 'tilbake til dips, knebøy, roing');
  // Strava: økta ligger i køa (venter) – etter flytting følger kø, beskrivelse og treningsfil den viste rekkefølgen
  const T0 = Date.parse('2026-12-14T10:00:00Z');
  l.setItem('repcam.strava.tok', JSON.stringify({ access_token: 'FAKE', refresh_token: 'FAKE', expires_at: 4102444800, athlete: 'x' }));
  const cl = Strava.createClient({ ls: l, fetch: () => { throw new Error('ingen nettverk'); }, config: { clientId: '1', workerUrl: 'https://w.example/' }, now: () => T0 });
  const sess = st.sessions().find(x => x.id === SID);
  cl.enqueue({ id: SID, start: sess.start, end: sess.end, sets: mine(), reps: sess.reps, volume: sess.volume, count: mine().length });
  Logg.moveBlock(st, SID, first(2), -1); // knebøy opp: benkpress, dips→ knebøy før dips
  cl.update(SID, mine());
  const q = JSON.parse(l.getItem('repcam.strava.queue')).find(x => x.id === SID);
  eq(q.sets.map(x => x.exercise), mine().map(x => x.exercise), 'Strava-køa har settene i vist rekkefølge');
  ok(q.sets.every((x, i) => i === 0 || Date.parse(q.sets[i - 1].t) < Date.parse(x.t)), 'Strava: tidene stiger i vist rekkefølge');
  const names = Strava.describe(q.sets, L.exName, L.kgf).split('\n').slice(1, -1).map(x => x.split(':')[0]);
  eq(names.filter((x, i) => x !== names[i - 1]), exs().map(e => L.exName(e)), 'Strava-beskrivelsen lister øvelsene i vist rekkefølge');
  eq(Strava.strengthFile(q).sets.length, mine().length, 'treningsfila har alle settene');
  // blokk med flere sett flyttes samlet; manuelt lagt til sett havner sist og kan flyttes opp
  const ls2 = mem(fixture()), s2 = Store.createStore(ls2);
  s2.startSession(new Date('2026-12-14T10:00:00Z'));
  [['benkpress', 80], ['benkpress', 80], ['dips', 0], ['dips', 0], ['dips', 0]].forEach(([e, k], i) => Logg.saveSet(s2, ls2, e, k, 8, new Date(Date.UTC(2026, 11, 14, 10, i))));
  const aid = s2.active().id; s2.endSession(new Date('2026-12-14T10:30:00Z'));
  const ss2 = () => s2.sessions().find(x => x.id === aid).sets, m2 = () => ss2().map(x => x.exercise);
  eq(Logg.blocks(ss2()).map(b => b.sets.length), [2, 3], 'blokker 2 + 3 sett');
  Logg.moveBlock(s2, aid, ss2()[2].timestamp, -1);
  eq(m2(), ['dips', 'dips', 'dips', 'benkpress', 'benkpress'], 'dips-blokka (3 sett) flyttes samlet foran benkpress');
  s2.addSetTo(aid, { exercise: 'benkpress', reps: 6, kg: 80 });
  eq(m2(), ['dips', 'dips', 'dips', 'benkpress', 'benkpress', 'benkpress'], 'nytt (manuelt) benkpress-sett havner sist, i benkpress-blokka');
  Logg.moveBlock(s2, aid, ss2()[0].timestamp, 1);
  eq(m2(), ['benkpress', 'benkpress', 'benkpress', 'dips', 'dips', 'dips'], 'flytt ned: blokkene bytter plass');
  ok(ss2().every(x => x.sessionId === aid), 'alle sett beholder økt-id');
  // manuelt sett i en annen øvelse havner sist; ett trykk opp flytter det forbi forrige blokk
  s2.addSetTo(aid, { exercise: 'curl', reps: 10, kg: 15 });
  Logg.moveBlock(s2, aid, ss2()[6].timestamp, -1);
  eq(m2(), ['benkpress', 'benkpress', 'benkpress', 'curl', 'dips', 'dips', 'dips'], 'manuelt curl-sett flyttet opp mellom blokkene');
  // eldre (legacy) sett uten sessionId kan også flyttes uten at sessionId skrives inn
  const legacy = mem({ 'repcam.sets': JSON.stringify([
    { exercise: 'knebøy', reps: 5, kg: 100, timestamp: '2026-01-05T10:00:00.000Z' },
    { exercise: 'dips', reps: 8, kg: 0, timestamp: '2026-01-05T10:10:00.000Z' }]) });
  const sl2 = Store.createStore(legacy), lid = sl2.sessions()[0].id;
  eq(Logg.moveBlock(sl2, lid, '2026-01-05T10:10:00.000Z', -1), true, 'legacy-økt (uten sessionId) kan flyttes');
  eq(sl2.sessions()[0].sets.map(x => x.exercise), ['dips', 'knebøy'], 'legacy: dips først');
  ok(!('sessionId' in sl2.sets()[0]) && !('sessionId' in sl2.sets()[1]), 'legacy-sett får ikke sessionId skrevet inn');
}
// ---- 9.2 funksjon 2: supersett ----
{
  const Strava = require(ROOT + '/strava.js'), I18n = require(ROOT + '/i18n.js'), L = I18n.create('nb');
  const ls = mem(fixture()), st = Store.createStore(ls), T = Date.parse('2026-12-14T10:00:00Z');
  ok(Logg.ssOf(st) === null && Logg.ssNext(st, 'benkpress') === null, 'uten økt: ikke supersett');
  eq(Logg.startSuperset(st, ['benkpress']), null, 'supersett trenger minst 2 øvelser');
  eq(Logg.startSuperset(st, ['benkpress', 'benkpress']), null, 'samme øvelse to ganger teller som én');
  ok(!st.active(), '(ugyldig supersett starter ikke økta)');
  const ss = Logg.startSuperset(st, ['benkpress', 'pullups', 'dips'], new Date(T));
  ok(ss && ss.id && st.active().ex === 'benkpress' && !!st.active().id, 'supersett starter økta med første øvelse valgt');
  eq(Logg.ssOf(st).list, ['benkpress', 'pullups', 'dips'], 'lista huskes i økta');
  eq(Logg.ssOf(Store.createStore(ls)).list, ['benkpress', 'pullups', 'dips'], 'supersettet overlever omlasting (ny Store-instans)');
  // A→B→C→A… og kg/reps fra siste verdi i hver øvelse
  let cur = 'benkpress'; const got = [];
  for (let k = 0; k < 6; k++) { const r = Logg.saveSet(st, ls, cur, 80 + k, 8, new Date(T + k * 60e3), { ss: ss.id }); got.push(cur); cur = Logg.ssNext(st, cur); }
  eq(got, ['benkpress', 'pullups', 'dips', 'benkpress', 'pullups', 'dips'], 'rotasjon A→B→C→A→B→C');
  eq(Logg.ssNext(st, 'curl'), null, 'øvelse utenfor supersettet gir ingen neste');
  eq(Logg.prefill(st.sets(), ls, 'benkpress'), { kg: 83, reps: 8, known: true }, 'neste runde forhåndsutfylles fra øvelsens siste sett');
  const mine = Logg.sessionSets(st);
  ok(mine.length === 6 && mine.every(x => x.ss === ss.id), 'alle 6 sett har supersett-id');
  eq(Object.keys(mine[0]).sort(), ['exercise', 'kg', 'reps', 'sessionId', 'ss', 'timestamp'], 'bare ett ekstra felt (ss) på supersett-sett');
  // vanlig sett har fortsatt ikke ss
  const plain = Logg.saveSet(st, ls, 'curl', 20, 10, new Date(T + 10 * 60e3));
  ok(!('ss' in plain), 'vanlig sett får ikke ss-felt');
  // ferdig: alle med sett merkes ferdige, supersettet avsluttes
  eq(Logg.finishSuperset(st).sort(), ['benkpress', 'dips', 'pullups'], 'Neste øvelse: alle tre merkes ferdige');
  eq(Logg.doneList(st).sort(), ['benkpress', 'dips', 'pullups'], 'doneList');
  ok(Logg.ssOf(st) === null && Logg.ssNext(st, 'benkpress') === null, 'supersettet er avsluttet');
  eq(Logg.finishSuperset(st), [], 'å avslutte uten supersett gjør ingenting');
  // øvelse uten sett merkes ikke ferdig
  const ls3 = mem(fixture()), s3 = Store.createStore(ls3); Logg.startSuperset(s3, ['knebøy', 'dips'], new Date(T));
  Logg.saveSet(s3, ls3, 'knebøy', 100, 5, new Date(T + 1000), { ss: Logg.ssOf(s3).id });
  eq(Logg.finishSuperset(s3), ['knebøy'], 'bare øvelser med sett merkes ferdige');
  // avslutter økta midt i supersettet: ingenting henger igjen
  const ls4 = mem(fixture()), s4 = Store.createStore(ls4); Logg.startSuperset(s4, ['knebøy', 'dips'], new Date(T));
  s4.endSession(new Date(T + 1000)); ok(Logg.ssOf(s4) === null, 'Avslutt økt midt i supersett: ingen rest');
  // økt fra 9.1 (uten ss-felt) fungerer
  const l9 = mem({ ...fixture(), 'repcam.schema': '9', 'repcam.active': JSON.stringify({ id: 's-x', start: '2026-12-14T10:00:00.000Z', ex: 'dips', done: ['knebøy'] }) });
  ok(Logg.ssOf(Store.createStore(l9)) === null, 'aktiv 9.1-økt uten ss: vanlig økt');
  // Historikk: supersett = én blokk som flyttes samlet
  const sid = st.active() ? st.active().id : null;
  const sessId = mine[0].sessionId, sess = () => st.sessions().find(x => x.id === sessId);
  const bl = Logg.blocks(sess().sets);
  eq(bl.map(b => [b.ss, b.sets.length, b.exs.join('+')]), [[true, 6, 'benkpress+pullups+dips'], [false, 1, 'curl']], 'supersettet er én blokk (6 sett), curl en annen');
  st.endSession(new Date(T + 20 * 60e3));
  eq(Logg.moveBlock(st, sessId, plain.timestamp, -1), true, 'curl flyttes opp foran supersettet');
  eq(sess().sets.map(x => x.exercise), ['curl', 'benkpress', 'pullups', 'dips', 'benkpress', 'pullups', 'dips'], 'supersett-settene beholder alternerende rekkefølge etter flytting');
  eq(Logg.moveBlock(st, sessId, sess().sets[1].timestamp, -1), true, 'hele supersettet flyttes opp (ikke bare ett sett)');
  eq(sess().sets.map(x => x.exercise), ['benkpress', 'pullups', 'dips', 'benkpress', 'pullups', 'dips', 'curl'], 'og er tilbake først, fortsatt alternerende');
  // Strava: beskrivelsen lister settene i alternerende rekkefølge, uten ss-felt
  const q = JSON.stringify(sess().sets.map(x => ({ exercise: x.exercise, reps: x.reps, kg: x.kg, t: x.timestamp })));
  const desc = Strava.describe(JSON.parse(q), L.exName, L.kgf).split('\n');
  eq(desc.slice(1, 4).map(x => x.split(':')[0]), ['Benkpress', 'Pull-ups', 'Dips'], 'Strava-beskrivelse: alternerende linjer A, B, C…');
  ok(!/ss-/.test(desc.join('\n')), 'Strava-teksten inneholder ingen intern supersett-id');
  // supersett-sett kan redigeres uten å miste ss (store.updateSet beholder feltene)
  const one = sess().sets[1]; st.updateSet(one.timestamp, { reps: 9 });
  eq([sess().sets[1].ss, sess().sets[1].reps], [one.ss, 9], 'redigering av supersett-sett beholder ss');
}
done('test-logg');
