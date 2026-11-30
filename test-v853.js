// v8.53 Læremodus: teach labels (fasit + shadow), angle -> camera position, manifest conversion, and static guards
// (clips only in teach mode, the old «Hjelp til å forbedre» switch gone, IDB reopen patch in, versions match).
const F = require('./feedback.js'), C = require('./camera.js'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const sh = { reps: 7, exGuess: 'knebøy', kgGuess: 60, sets: [{ ex: 'knebøy', reps: 7 }], mode: 'shadow' };
const sel = { ex: 'benkpress', angle: 'side', kg: 80 };
const pend = F.teachLabel({ exercise: 'benkpress', reps: null, kg: 80 }, sel, { shadow: sh, app: '8.53' });
ok(pend.kind === 'teachPending' && pend.reps === null && !pend.confirmed && pend.teach, 'pending: no prefill, not fasit');
ok(pend.appReps === 7 && pend.appExercise === 'knebøy' && pend.appKg === 60 && pend.shadow === sh, 'shadow rides along');
const conf = F.teachLabel({}, sel, { confirmed: true, reps: 8, shadow: sh, app: '8.53' });
ok(conf.kind === 'teach' && conf.reps === 8 && conf.exercise === 'benkpress' && conf.angle === 'side' && conf.kg === 80 && conf.app === '8.53', 'confirmed fasit');
ok(F.teachLabel({}, sel, { confirmed: true, reps: 7, planned: 8 }).plannedReps === 8 && F.teachLabel({}, sel, { confirmed: true, reps: 7, planned: 8 }).reps === 7, 'planned reps kept beside the confirmed reps');
ok(F.teachLabel({}, sel, { confirmed: true, notASet: true }).kind === 'notASet' && F.teachLabel({}, sel, { confirmed: true, notASet: true }).reps === 0, 'ikke et sett');
ok(F.teachLabel({}, sel, { confirmed: true, reps: 0 }).notASet, '0 reps = not a set');
ok(F.teachLabel({}, sel, { confirmed: true, reps: 500 }).reps === F.TEACH_CFG.maxReps, 'reps clamped');
ok(F.teachLabel({}, { ...sel, angle: 'up' }, { confirmed: true, reps: 3 }).angle === null, 'unknown angle dropped');
// angle chosen for the exercise -> session position whose derived angle is that angle (bench flips front/rear)
for (const ex of ['knebøy', 'benkpress', 'skråbenk', 'halvmark']) for (const a of F.TEACH_CFG.angles) {
  const pos = F.teachCamPos(a, ex, C.CAM_CFG.flip); ok(C.derive(pos, ex) === a, `teachCamPos ${ex} ${a} -> ${JSON.stringify(pos)} derives ${C.derive(pos, ex)}`);
}
ok(F.teachCamPos('nope', 'knebøy') === null);
// manifest conversion: confirmed teach label -> fasit with angle; pending -> needsCount
{ const d = fs.mkdtempSync(path.join(os.tmpdir(), 'v853-')), i = path.join(d, 'inst'); fs.mkdirSync(i);
  const w = (id, lab) => { fs.writeFileSync(path.join(i, id + '.webm'), 'x'); fs.writeFileSync(path.join(i, id + '.label.json'), JSON.stringify(lab)); fs.writeFileSync(path.join(i, id + '.meta.json'), JSON.stringify({ app: '8.53', created: '2026-12-01T10:0' + id + ':00Z', pred: {} })); };
  w('1', conf); w('2', F.teachLabel({}, sel, { confirmed: true, notASet: true, shadow: sh })); w('3', pend);
  cp.execFileSync('node', [path.join(__dirname, 'eval/feedback/to-manifest.js'), d, path.join(d, 'manifest.json')], { stdio: 'ignore' });
  const m = JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'))), t = JSON.parse(fs.readFileSync(path.join(d, 'teach-fasit.json')));
  ok(m[0].fasit && m[0].gt === 8 && m[0].angle === 'side' && m[0].view === 'side' && m[0].kg === 80 && m[0].appReps === 7, 'manifest fasit');
  ok(m[1].gt === 0 && m[1].negative && m[1].fasit, 'manifest negative'); ok(m[2].gt === null && m[2].needsCount && !m[2].fasit, 'manifest pending');
  ok(t.length === 2 && t[0].reps === 8 && t[0].angle === 'side', 'teach-fasit.json'); }
// static guards
const app = fs.readFileSync('app.js', 'utf8'), html = fs.readFileSync('index.html', 'utf8'), fbs = fs.readFileSync('feedback.js', 'utf8'), i18n = fs.readFileSync('i18n.js', 'utf8');
const V = /APP_VERSION = '([\d.]+)'/.exec(app)[1];
ok(+V >= 8.53 && [...html.matchAll(/\?v=([\d.]+)/g)].every(x => x[1] === V), 'version + cache bust ' + V);
ok(/const fbOn = \(\) => teachOn\(\) &&/.test(app), 'recording only in teach mode');
ok(!/id="fbOn"/.test(app) && !app.includes('Feedback.KEYS.on'), 'old recording switch removed');
ok(/if \(teachOn\(\)\) return teachShadowSet\(/.test(app), 'teach mode: saveSet -> shadow only');
ok(html.includes('id="teachDone"') && html.includes('id="teachNext"') && html.includes('id="teachBar"'), 'teach buttons');
ok(/idbTimeoutMs: 8e3, recStopTimeoutMs: 4e3/.test(fbs) && fbs.includes('function open()') && fbs.includes("onEvent('recStopTimeout')"), 'JIF-9 IDB reopen + recorder stop timeout');
for (const k of ['teach.plan', 'teach.okN', 'teach.title', 'teach.sub', 'teach.next', 'teach.done', 'teach.q', 'teach.ok', 'teach.notSet', 'teach.saved'])
  ok((i18n.match(new RegExp("'" + k.replace('.', '\\.') + "'", 'g')) || []).length === 7, k + ' in 7 languages');
// whole-session chunks: sizes stay under the queue / Worker limits (Rune 30.11: 1 Mbit/s, 2-3 min pieces, MAX_JSON 2 MB)
{ const F = require('./feedback.js'), C = F.TEACH_CFG, wk = fs.readFileSync('worker/feedback.js', 'utf8');
  const maxJson = 2 * 1024 * 1024; ok(new RegExp('MAX_JSON = 2 \\* 1024 \\* 1024').test(wk), 'worker MAX_JSON 2 MB');
  ok(C.bps === 1e6 && C.chunkMs >= 120e3 && C.chunkMs <= 180e3 && C.maxChunkMs > C.chunkMs, 'teach cfg: 1 Mbit/s, 2-3 min pieces');
  ok(C.maxChunkMs / 1000 * C.bps / 8 * 1.15 < F.MAX_BYTES, 'longest piece video < MAX_BYTES (' + (C.maxChunkMs / 1000 * C.bps / 8 / 1e6).toFixed(0) + ' MB)');
  ok(F.LM_CFG.maxJson < maxJson * 0.9, 'landmarks cap below worker MAX_JSON');
  ok(C.marginS === 3 && C.minChunkMs >= 500 && C.minChunkMs <= 2000, 'margin 3 s, no sub-second pieces');
  ok(/negativeOk: false/.test(fs.readFileSync('eval/feedback/to-manifest.js', 'utf8')), 'set clip edges never negatives'); }
console.log('test-v853 OK ' + n);
