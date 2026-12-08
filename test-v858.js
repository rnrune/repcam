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
ok(app.includes("'TYP_AMP_CFG', 'RHYTHM_LOCK_CFG']"), 'shadow-logg i klipp-meta (v856Log)');
// skygge endrer ikke tellingen
const run = mode => { H.mode = mode; const C = R.createCounter('roing'); for (let i = 0; i < 300; i++) C.update(null, i * 100, 1, false); C.flush(); return C.reps; };
ok(run('off') === run('shadow') && run('on') >= 0, 'off/shadow/on kjører');
H.mode = 'shadow';
console.log(`test-v858: ${n} sjekker ok`);
