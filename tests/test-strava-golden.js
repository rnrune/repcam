// Strava-formatet skal være identisk med 8.58: samme kø-post, samme Strava-tekst og samme strength-fil for samme økt.
// SRC=<mappe> kjører mot en annen kodebase (brukes til å lage fasiten fra 8.58 / main). GOLDEN_WRITE=1 skriver fasiten.
process.env.TZ = 'Europe/Oslo';
const { ROOT, mem, fixture, ok, eq, done } = require('./common.js');
const fs = require('fs'), path = require('path');
const SRC = process.env.SRC || ROOT;
const Store = require(SRC + '/store.js'), Strava = require(SRC + '/strava.js'), I18n = require(SRC + '/i18n.js');
Math.random = () => 0.123456789; // deterministisk økt-id
const ls = mem({ 'repcam.strava.tok': JSON.stringify({ access_token: 'FAKE', refresh_token: 'FAKE', expires_at: 4102444800, athlete: 'Rune T.' }) });
const store = Store.createStore(ls), T = Date.parse('2026-12-14T10:00:00Z');
// samme vei som appen: addSet (kg/reps/øvelse), endSession, enqueue({...sum, sets})
const plan = [['benkpress', 8, 80], ['benkpress', 8, 82.5], ['knebøy', 5, 100], ['pullups', 6, 0], ['dips', 10, 0]];
plan.forEach(([exercise, reps, kg], i) => store.addSet({ exercise, reps, kg }, new Date(T + i * 240e3)));
const sum = store.endSession(new Date(T + 30 * 60e3));
const client = Strava.createClient({ ls, fetch: () => { throw new Error('ingen nettverk i test'); }, config: { clientId: '1', workerUrl: 'https://w.example/' }, now: () => T + 31 * 60e3 });
client.enqueue({ ...sum, sets: store.sets().filter(s => s.sessionId === sum.id) });
const queue = JSON.parse(ls.getItem('repcam.strava.queue'));
const L = I18n.create('nb');
const got = { queue, desc: Strava.describe(queue[0].sets, L.exName, L.kgf), file: Strava.strengthFile(queue[0]), summary: { sets: sum.sets, reps: sum.reps, volume: sum.volume, durationMin: sum.durationMin } };
const gp = path.join(ROOT, 'tests', 'fixtures', 'strava-golden.json');
if (process.env.GOLDEN_WRITE) { fs.writeFileSync(gp, JSON.stringify(got, null, 1) + '\n'); console.log('fasit skrevet (' + SRC + ')'); process.exit(0); }
const gold = JSON.parse(fs.readFileSync(gp, 'utf8'));
eq(got.queue, gold.queue, 'kø-post lik 8.58'); eq(got.desc, gold.desc, 'Strava-beskrivelse lik 8.58'); eq(got.file, gold.file, 'strength-fil lik 8.58'); eq(got.summary, gold.summary, 'oppsummering lik 8.58');
ok(queue.length === 1 && queue[0].status === 'waiting' && queue[0].sets.length === 5, 'økta står som «waiting» med 5 sett');
if (!process.env.SRC) {
  // 9.0-veien: Logg.saveSet lager sett med samme felter som 8.58 manuelt, og gir samme Strava-innhold
  const Logg = require(ROOT + '/logg.js'), ls2 = mem(), s2 = Store.createStore(ls2);
  plan.forEach(([exercise, reps, kg], i) => Logg.saveSet(s2, ls2, exercise, kg, reps, new Date(T + i * 240e3)));
  const sum2 = s2.endSession(new Date(T + 30 * 60e3)), c2 = Strava.createClient({ ls: ls2, fetch: () => { throw new Error('x'); }, config: { clientId: '1', workerUrl: 'https://w.example/' }, now: () => T + 31 * 60e3 });
  ls2.setItem('repcam.strava.tok', ls.getItem('repcam.strava.tok'));
  c2.enqueue({ ...sum2, sets: s2.sets().filter(s => s.sessionId === sum2.id) });
  eq(JSON.parse(ls2.getItem('repcam.strava.queue')), gold.queue, '9.0 (Logg.saveSet → Avslutt) gir kø-post identisk med 8.58-fasiten');
  eq(Strava.strengthFile(JSON.parse(ls2.getItem('repcam.strava.queue'))[0]), gold.file, '9.0 strength-fil identisk');
  // kodeidentitet: strava.js/store.js er ikke endret fra main (hvis git og main finnes)
  try { const { execFileSync } = require('child_process'); const d = execFileSync('git', ['diff', '--stat', 'main', '--', 'strava.js', 'store.js', 'strava-config.js'], { cwd: ROOT, encoding: 'utf8' }); eq(d.trim(), '', 'strava.js, store.js og strava-config.js er byte-identiske med main'); } catch (e) { console.log('(git-sjekk hoppet over: ' + String(e.message).split('\n')[0] + ')'); }
}
done('test-strava-golden');
