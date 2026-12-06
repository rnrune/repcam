// v8.56 telle-regler (Rune 6.12 teach-data): UPRIGHT_EDGE_CFG, SLOW_DOWN_CFG, TYP_AMP_CFG – konfig i reps.js, skygge som standard,
// bryter repcam.<navn> = off | shadow | on i app.js, shadow-logg i klipp-meta (v856Log).
const assert = require('assert'), fs = require('fs');
const R = require('./reps.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const RULES = { uprightEdge: 'UPRIGHT_EDGE_CFG', slowDown: 'SLOW_DOWN_CFG', typAmp: 'TYP_AMP_CFG' };
for (const c of Object.values(RULES)) { ok(R[c] && typeof R[c] === 'object', c + ' eksportert'); ok(R[c].mode === 'shadow', c + ' standard = shadow'); }
const U = R.UPRIGHT_EDGE_CFG;
ok(U.minDeg === 10 && U.leadDeg === 20 && U.softDeg === 6 && U.gapRatio === 1.5 && U.hardGap === 1.3 && U.bigDeg === 25 && U.maxMad === 8 && U.flip === 120, 'UPRIGHT-terskler som gjennomgått');
ok(Array.isArray(U.skip) && U.skip.includes('pullups') && U.skip.includes('dips'), 'UPRIGHT gjelder ikke pullups/dips');
ok(Array.isArray(U.shadowLog) && Array.isArray(R.SLOW_DOWN_CFG.shadowLog), 'shadow-logger finnes');
ok(R.TYP_AMP_CFG.maxN === 5, 'TYP_AMP bare tidlig i settet (maxN 5)');
const app = fs.readFileSync('./app.js', 'utf8');
const VER = (app.match(/const APP_VERSION = '([\d.]+)'/) || [])[1]; ok(VER && parseFloat(VER) >= 8.56, 'APP_VERSION ≥ 8.56: ' + VER);
ok((fs.readFileSync('./index.html','utf8').match(new RegExp('\\?v=' + VER.replace('.', '\\.'), 'g'))||[]).length>=12, 'cache-busters ?v=' + VER + ' i index.html');
for (const [k, c] of Object.entries(RULES)) ok(app.includes(`['${k}', '${c}']`), 'bryter repcam.' + k);
ok(/m === 'off' \|\| m === 'shadow' \|\| m === 'on'/.test(app), 'bryteren godtar bare off/shadow/on');
ok(app.includes('v856Log:'), 'shadow-logg i klipp-meta');
// skygge endrer ikke tellingen: en teller i shadow gir samme resultat som off (syntetisk ujevnt signal ⇒ ingen krasj)
const run = mode => { for (const c of Object.values(RULES)) R[c].mode = mode; const C = R.createCounter('roing'); for (let i = 0; i < 300; i++) C.update(null, i * 100, 1, false); C.flush(); return C.reps; };
ok(run('off') === run('shadow') && run('on') >= 0, 'off/shadow/on kjører');
for (const c of Object.values(RULES)) R[c].mode = 'shadow';
console.log(`test-v856: ${n} sjekker ok`);
