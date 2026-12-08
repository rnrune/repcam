// v8.58 rytmelås (Rune 8.12 teach-data): RHYTHM_LOCK_CFG – etter all opprydding i flush droppes et «sett» med ujevn rytme
// (CV på rep-intervallene > maxCv). Skygge som standard, bryter repcam.rhythmLock = off | shadow | on, logg i klipp-meta (v856Log).
const assert = require('assert'), fs = require('fs');
const R = require('./reps.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const H = R.RHYTHM_LOCK_CFG;
ok(H && H.mode === 'shadow', 'RHYTHM_LOCK_CFG eksportert, standard = shadow');
ok(H.maxCv === 0.5 && H.minReps === 3 && Array.isArray(H.shadowLog), 'terskler som målt (maxCv 0.5, minReps 3) + shadow-logg');
ok(R.rhythmCv([0, 2, 4, 6, 8, 10]) === 0, 'metronom-takt: CV 0');
ok(R.rhythmCv([15.1, 17.07, 19.09, 20.11, 21.06, 22.06, 23.13, 24.16, 25.24, 26.35, 29.57]) < 0.5, 'ekte benksett 8.12 #1 (CV 0.48) beholdes');
ok(R.rhythmCv([21, 21.8, 27.9]) > 0.5, 'rigging roing×3 8.12 idx15 (CV 0.69) droppes');
ok(R.rhythmCv([1, 2]) === 0, 'for få reps: ingen vurdering');
const app = fs.readFileSync('./app.js', 'utf8');
ok(app.includes("['rhythmLock', 'RHYTHM_LOCK_CFG']"), 'bryter repcam.rhythmLock');
ok(app.includes("'TYP_AMP_CFG', 'RHYTHM_LOCK_CFG', 'PAIR_GAP_CFG']"), 'shadow-logg i klipp-meta (v856Log)');
// skygge endrer ikke tellingen
const run = mode => { H.mode = mode; const C = R.createCounter('roing'); for (let i = 0; i < 300; i++) C.update(null, i * 100, 1, false); C.flush(); return C.reps; };
ok(run('off') === run('shadow') && run('on') >= 0, 'off/shadow/on kjører');
H.mode = 'shadow';
// v8.58 ELBOW_SIG_CFG: albuevinkel som rep-signal for curl (vinkeluavhengig). Standard off, bryter repcam.elbowSig.
const E = R.ELBOW_SIG_CFG;
ok(E && E.mode === 'off' && E.ex.includes('curl'), 'ELBOW_SIG_CFG eksportert, standard = off, curl');
const P = (x, y, v = 1) => ({ x, y, v });
const g = { sh: [P(0.5, 0.3), P(0.6, 0.3, 0)], el: [P(0.5, 0.5), P(0.6, 0.5, 0)], wr: [P(0.5, 0.7), P(0.6, 0.7, 0)], elbow: [180, 40] };
const gv = l => ({ sh: g.sh.map(p => ({ ...p, visibility: p.v })), el: g.el.map(p => ({ ...p, visibility: p.v })), wr: g.wr.map(p => ({ ...p, visibility: p.v })), elbow: l });
ok(Math.abs(R.elbowSig(gv([180, 40])) - 1) < 1e-9, 'beste synlige arm (strak = 1), usynlig arm ignoreres');
ok(Math.abs(R.elbowSig(gv([45, 40])) - 0.25) < 1e-9, 'bøyd arm 45° = 0.25');
ok(R.elbowSig(null) === null, 'ingen geometri: null');
ok(app.includes("['elbowSig', 'ELBOW_SIG_CFG']"), 'bryter repcam.elbowSig');
ok(app.includes("repcam.exHint") && /EX_HINT_CFG = \{ mode: .*'shadow'/.test(app), 'EX_HINT: bryter repcam.exHint, standard shadow');
ok(app.includes("repcam.flipHeal") && /FLIP_CFG = \{ mode: .*'shadow'/.test(app), 'FLIP_CFG: bryter repcam.flipHeal, standard shadow');
const runE = mode => { E.mode = mode; const C = R.createCounter('curl'); for (let i = 0; i < 300; i++) C.update(null, i * 100, 1, false); C.flush(); return C.reps; };
ok(runE('off') === 0 && runE('on') === 0, 'elbowSig off/on kjører');
E.mode = 'off';
// v8.58 PAIR_GAP_CFG: «2-rep-sett» med > 3.3 s mellom repene = to løse bevegelser i pause. Standard skygge, bryter repcam.pairGap.
const Q = R.PAIR_GAP_CFG;
ok(Q && Q.mode === 'shadow' && Q.maxGap === 3.3 && Array.isArray(Q.shadowLog), 'PAIR_GAP_CFG eksportert, standard = shadow, 3.3 s');
ok(app.includes("['pairGap', 'PAIR_GAP_CFG']"), 'bryter repcam.pairGap');
console.log(`test-v858: ${n} sjekker ok`);
