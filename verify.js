#!/usr/bin/env node
// Verifiseringsverktøy for Newrun Lift 9: node verify.js [--e2e]
// Kjører: syntakssjekk, statiske sjekker (ingen kamera-rester, i18n-nøkler, filer/versjon i index.html) og alle enhetstester. --e2e tar med Playwright-testen + skjermbilder.
const { spawnSync } = require('child_process'); const fs = require('fs'), path = require('path');
const ROOT = __dirname; let bad = 0; const line = (ok, m) => { console.log((ok ? 'OK    ' : 'FEIL  ') + m); if (!ok) bad++; };
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
// 1) syntaks
const jsFiles = ['app.js', 'logg.js', 'migrate.js', 'store.js', 'strava.js', 'strava-config.js', 'wake.js', 'i18n.js', 'worker/strava-worker.js'];
for (const f of jsFiles) { const r = spawnSync(process.execPath, ['--check', path.join(ROOT, f)], { encoding: 'utf8' }); line(r.status === 0, 'syntaks ' + f + (r.status ? '\n' + r.stderr : '')); }
// 2) statisk
const runtime = ['app.js', 'logg.js', 'store.js', 'strava.js', 'wake.js', 'index.html'].map(read).join('\n');
const banned = ['getUserMedia', 'mediapipe', 'MediaRecorder', 'camera.js', 'feedback', '/fb/', 'dropbox', 'teach', 'poseLandmarker', 'captureStream'];
line(banned.every(w => !runtime.toLowerCase().includes(w.toLowerCase())), 'ingen kamera-/klipp-/feedback-rester i kjørekoden' + banned.filter(w => runtime.toLowerCase().includes(w.toLowerCase())).map(w => ' [' + w + ']').join(''));
line(!fs.readdirSync(ROOT).some(f => /^(camera|reps|rest|bar|plate|feedback|angle|review)\./.test(f)) && !fs.existsSync(path.join(ROOT, 'eval')), 'kamera-/telle-/eval-filer er borte fra repoet');
const html = read('index.html'), ver = (read('app.js').match(/APP_VERSION = '([^']+)'/) || [])[1];
const refs = [...html.matchAll(/(?:src|href)="([^"#]+?)(?:\?v=([^"]*))?"/g)].filter(m => !/^https?:/.test(m[1]));
line(refs.every(m => fs.existsSync(path.join(ROOT, m[1]))), 'alle filer index.html peker på finnes (' + refs.length + ')');
const scripts = refs.filter(m => m[1].endsWith('.js') && m[1] !== 'strava-config.js');
line(scripts.length > 0 && scripts.every(m => m[2] === ver), 'alle script-/css-lenker har ?v=' + ver + ' (cache-bust på iPhone, ingen service worker): ' + scripts.filter(m => m[2] !== ver).map(m => m[1]).join(', '));
const I18n = require('./i18n.js'), nb = I18n.DICT.nb, used = new Set();
for (const m of (read('app.js') + read('logg.js')).matchAll(/L\.t\('([^']+)'/g)) used.add(m[1]);
for (const m of html.matchAll(/data-i="([^"]+)"/g)) used.add(m[1]);
const dyn = [...used].filter(k => k.endsWith('.')); // dynamiske prefiks (cat.*, sess.st.*): minst én nøkkel må finnes
for (const d of dyn) used.delete(d);
const missing = [...used].filter(k => !(k in nb) && !(k + '.1' in nb)).concat(dyn.filter(d => !Object.keys(nb).some(k => k.startsWith(d))));
line(!missing.length, 'alle i18n-nøkler i bruk finnes (' + used.size + ')' + (missing.length ? ': mangler ' + missing.join(', ') : ''));
line(Object.keys(I18n.LANGS).every(l => Object.keys(I18n.DICT[l]).length === Object.keys(nb).length), 'alle ' + Object.keys(I18n.LANGS).length + ' språk har samme nøkler');
// 3) tester
const tests = ['test-store.js', 'test-strava.js', 'test-delete.js', 'tests/test-logg.js', 'tests/test-migrate.js', 'tests/test-strava-golden.js'];
if (process.argv.includes('--e2e')) tests.push('tests/e2e-v9.js');
const pw = process.env.NODE_PATH || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules';
for (const t of tests) { const r = spawnSync(process.execPath, [path.join(ROOT, t)], { encoding: 'utf8', cwd: ROOT, env: { ...process.env, NODE_PATH: pw }, timeout: 300000 }); const out = (r.stdout + r.stderr).trim().split('\n'); line(r.status === 0, t + ' → ' + out[out.length - 1]); if (r.status) console.log(out.slice(-15).join('\n')); }
console.log(bad ? '\n' + bad + ' FEIL' : '\nAlt OK');
process.exit(bad ? 1 : 0);
