// Migrering fra 8.58-data: ingenting av Runes data skal gå tapt, bare kjente kamera-/læremodusnøkler ryddes.
const { ROOT, mem, fixture, ok, eq, done } = require('./common.js');
const Store = require(ROOT + '/store.js'), Logg = require(ROOT + '/logg.js'), Migrate = require(ROOT + '/migrate.js');
const KEEPERS = ['repcam.sets', 'repcam.sessions', 'repcam.profile', 'repcam.lang', 'repcam.theme', 'repcam.onboarded', 'repcam.strava.tok', 'repcam.strava.queue', 'repcam.mystery', 'unrelated.key'];
const fx = fixture(), kgKeys = Object.keys(fx).filter(k => k.startsWith('repcam.kg.'));
const deadKeys = Object.keys(fx).filter(k => /^repcam\.(fb\.|teach\.|cam|fit|tempo|autoReset|sig|ruleLog|skel|recWarn|idleEndMs)/.test(k));
ok(deadKeys.length >= 12, 'fixture har døde 8.x-nøkler (' + deadKeys.length + ')');
const ls = mem(fx), rep = Migrate.run(ls, new Date('2026-12-14T19:00:00Z'));
ok(!rep.skipped && rep.backedUp && rep.from === '8' && rep.to === '9', 'migrering kjørte med sikkerhetskopi');
for (const k of [...KEEPERS, ...kgKeys]) eq(ls.getItem(k), fx[k], 'uendret: ' + k);
for (const k of deadKeys) ok(ls.getItem(k) === null, 'fjernet: ' + k);
eq(rep.removed.sort(), deadKeys.sort(), 'bare kjente døde nøkler ble fjernet');
eq(ls.getItem('repcam.schema'), '9', 'skjemaversjon satt');
const bak = JSON.parse(ls.getItem('repcam.bak858'));
eq([bak.sets, bak.sessions], [fx['repcam.sets'], fx['repcam.sessions']], 'sikkerhetskopi = originalt sett/økter, byte for byte');
// historikken leses likt før og etter
const S0 = Store.createStore(mem(fx)), S1 = Store.createStore(ls);
eq(S1.sets(), S0.sets(), 'sets() likt før/etter'); eq(S1.sessions(), S0.sessions(), 'sessions() likt før/etter');
eq(Store.popular(S1.sets(), 6), ['benkpress', 'knebøy', 'pullups', 'dips', 'halvmark', 'curl'], 'mest brukt likt etter migrering');
eq(Logg.prefill(S1.sets(), ls, 'benkpress'), { kg: 80, reps: 8, known: true }, 'forhåndsutfylling virker på migrerte data');
ok(S1.sets().filter(s => s.camera).length > 0, 'gamle kamerafelt på sett ligger urørt i historikken (skader ikke)');
// idempotent
const snap = JSON.stringify(ls.m);
const rep2 = Migrate.run(ls, new Date('2026-12-14T19:05:00Z'));
ok(rep2.skipped && JSON.stringify(ls.m) === snap, 'andre kjøring gjør ingenting');
// pågående økt fra 8.x: manualEx -> ex, alt annet beholdt
const act = { id: 's-act', start: '2026-12-14T17:00:00.000Z', seen: 1797000000000, manualEx: 'curl', camera: 1, foo: 'x' };
const ls3 = mem({ ...fx, 'repcam.active': JSON.stringify(act) }); const r3 = Migrate.run(ls3, new Date('2026-12-14T19:00:00Z'), Store.EX.map(e => e.id));
eq(JSON.parse(ls3.getItem('repcam.active')), { ...act, ex: 'curl' }, 'aktiv økt: ex fylt inn fra manualEx, resten urørt'); ok(r3.activeFixed, 'rapport: activeFixed');
eq(JSON.parse(JSON.parse(ls3.getItem('repcam.bak858')).active), act, 'originalen av aktiv økt er i sikkerhetskopien');
// full lagring: sikkerhetskopi feiler, dataene røres likevel ikke (utover døde nøkler)
const full = mem(fx), setOrig = full.setItem; full.setItem = (k, v) => { if (k === 'repcam.bak858') { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; } setOrig(k, v); };
const r4 = Migrate.run(full, new Date('2026-12-14T19:00:00Z'));
ok(!r4.backedUp && r4.warnings.length === 1, 'full lagring: advarsel i stedet for krasj');
for (const k of [...KEEPERS, ...kgKeys]) eq(full.getItem(k), fx[k], 'full lagring uendret: ' + k);
// skadet historikk: røres ikke
const bad = mem({ 'repcam.sets': '{ikke json', 'repcam.fb.id': 'x' }), r5 = Migrate.run(bad);
eq(bad.getItem('repcam.sets'), '{ikke json', 'skadet sets-verdi urørt'); ok(r5.warnings.some(w => /sets/.test(w)), 'skadet sets gir advarsel');
// tom lagring (ny bruker)
const empty = mem(), r6 = Migrate.run(empty); ok(!r6.backedUp && empty.getItem('repcam.schema') === '9' && Object.keys(empty.m).length === 1, 'tom lagring: bare skjemaversjon');
// dropClipQueue: skadeløs uten IndexedDB, og kaller deleteDatabase på riktig navn

// 9.0 → 9.1: data lagret av 9.0 (schema '9') skal ikke røres i det hele tatt
{
  const fx = fixture(), ls0 = mem(fx); Migrate.run(ls0, new Date('2026-12-14T19:00:00Z'));
  ls0.setItem('repcam.active', JSON.stringify({ id: 's-live', start: '2026-12-14T19:30:00.000Z', ex: 'benkpress', seen: 1797276600000 }));
  const snap = JSON.stringify(ls0.m);
  const r = Migrate.run(ls0, new Date('2026-12-14T20:00:00Z'));
  ok(r.skipped && JSON.stringify(ls0.m) === snap, '9.0-data (schema 9) er byte-identiske etter migreringen i 9.1');
  eq(Logg.doneList(Store.createStore(ls0)), [], 'pågående 9.0-økt: ingen ferdige øvelser, ingen feil');
}
// 9.1 → 9.2: pågående 9.1-økt (ex, done, pick – ingen ss) og lagrede sett røres ikke; ingen ny migrering (schema uendret)
{
  const fx = fixture(), ls0 = mem(fx); Migrate.run(ls0, new Date('2026-12-14T19:00:00Z'));
  ls0.setItem('repcam.active', JSON.stringify({ id: 's-live91', start: '2026-12-14T21:00:00.000Z', ex: 'dips', done: ['knebøy'], pick: 'benkpress', seen: 1797280000000 }));
  const snap = JSON.stringify(ls0.m), r = Migrate.run(ls0, new Date('2026-12-14T22:00:00Z'));
  ok(r.skipped && JSON.stringify(ls0.m) === snap, '9.1-data med pågående økt er byte-identiske etter migreringen i 9.2');
  const st = Store.createStore(ls0);
  eq([Logg.doneList(st), Logg.ssOf(st), st.active().pick], [['knebøy'], null, 'benkpress'], 'pågående 9.1-økt: ferdig-liste og valg intakt, ingen supersett');
  eq(ls0.getItem('repcam.schema'), '9', 'skjemaet er fortsatt 9 (ingen ny migrering i 9.2)');
}
Promise.all([Migrate.dropClipQueue(null), new Promise(res => { let nm = null; const idb = { deleteDatabase: n => { nm = n; const r = {}; setTimeout(() => r.onsuccess(), 0); return r; } }; Migrate.dropClipQueue(idb).then(v => res([nm, v])); })]).then(([a, b]) => {
  eq(a, false, 'ingen IndexedDB: false uten feil'); eq(b, ['newrun-feedback', true], 'klippkøen (IndexedDB newrun-feedback) slettes'); done('test-migrate'); });
