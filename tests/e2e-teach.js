// v8.53 E2E Læremodus (headless Chrome, iPhone 13, Chrome's built-in fake camera, no network upload):
//  A) teach mode OFF: a counted set is saved as before, but NO recorder starts, nothing is queued and nothing goes to /fb/.
//  B) teach mode ON: picker opens at start (exercise / angle / kg), the app counts only in shadow (nothing shown or saved),
//     «Registrer sett» ends the clip, Rune types the reps (empty field) -> normal set in history + clip/meta/label uploaded
//     with fasit + shadow; «Ikke et sett» -> notASet label, no set; «Neste øvelse» reopens the picker with angle/kg remembered;
//     Strava description has no teach wording. Screenshots: $SHOTS (default /workspace/repcam-shots/teach/).
const { chromium, devices } = require('playwright-core');
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..'), SH = process.env.SHOTS || '/workspace/repcam-shots/teach/'; fs.mkdirSync(SH, { recursive: true });
const { repFrames } = require('./synth-pose.js');
const fails = []; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails.push(m); };
const __APPV = (require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8').match(/APP_VERSION = '([\d.]+)'/) || [])[1];
const FB = 'https://fb-mock.invalid';
function serve() { const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4' };
  const s = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  return new Promise(res => s.listen(0, '127.0.0.1', () => res(s))); }
async function feed(p, ex, k) { // synthetic set through the real pipeline (camera loop stopped), virtual clock so autosave can fire
  const fr = repFrames(ex, k);
  await p.evaluate(({ fr }) => { const S = window.__repcam; S.stopLoop(); const w0 = performance.now() + 50, d0 = Date.now();
    for (const a of fr) { window.__vt += Math.max(0, d0 + a[0] * 1000 - Date.now()); const lm = Array.from({ length: 33 }, (_, i) => ({ x: a[1 + 3 * i], y: a[2 + 3 * i], z: 0, visibility: a[3 + 3 * i] })); S.processFrame(lm, w0 + a[0] * 1000, 1, null); }
    const tEnd = fr.at(-1)[0]; for (let i = 0; i < 120; i++) { window.__vt += 100; S.processFrame(undefined, w0 + tEnd * 1000 + 100 * (i + 1), 1, null); } }, { fr });
}
async function run(b, URL0, teach) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['camera'] });
  const puts = [];
  await ctx.route('**/strava-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: `window.REPCAM_STRAVA={clientId:'',workerUrl:${JSON.stringify(FB)}}` }));
  await ctx.route(FB + '/**', async r => { const u = r.request().url(); if (r.request().method() === 'PUT') puts.push({ u, body: r.request().postDataBuffer() }); r.fulfill({ status: 200, contentType: 'application/json', body: /\/fb\/net\//.test(u) ? '{"trusted":true,"nets":[]}' : '{"ok":true}' }); });
  await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort());
  await ctx.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Rune"}', 'repcam.lang': 'nb', 'repcam.autosaveMs': '3000', 'repcam.fb.wifiOnly': '0' }).forEach(([k, v]) => localStorage.setItem(k, v)); }
    const rn = Date.now; window.__vt = 0; Date.now = () => rn() + window.__vt;
    window.__recN = 0; const MR = window.MediaRecorder; if (MR) { window.MediaRecorder = class extends MR { constructor(...a) { super(...a); window.__recN++; } }; window.MediaRecorder.isTypeSupported = MR.isTypeSupported.bind(MR); } });
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|strava/i.test(m.text())) errs.push(m.text()); });
  await p.goto(URL0 + '#/profil'); await p.waitForSelector('#teachOn');
  if (!teach) {
    ok(!(await p.isChecked('#teachOn')), 'A: læremodus er av som standard');
    ok(!(await p.$('#fbOn')), 'A: den gamle opptaksbryteren («Hjelp til å forbedre») finnes ikke lenger');
    ok((await p.textContent('#fbCard')).includes('Læremodus'), 'A: profilkortet heter Læremodus');
    await p.screenshot({ path: SH + 'A-profil-av.png' });
  } else { await p.click('#teachOn'); ok(await p.evaluate(() => localStorage.getItem('repcam.teach.on') === '1'), 'B: læremodus slått på i profil'); await p.screenshot({ path: SH + 'B0-profil-paa.png', fullPage: true }); }
  await p.goto(URL0 + '#/'); await p.click('#startOkt'); await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 });
  if (!teach) {
    ok(await p.isHidden('#teachBar'), 'A: ingen læremodus-merke i økta');
    await feed(p, 'knebøy', 6); await p.waitForTimeout(800);
    const st = await p.evaluate(async () => ({ sets: JSON.parse(localStorage.getItem('repcam.sets') || '[]'), rec: !!__repcam.fb.rec, recN: window.__recN, idb: await new Promise(res => { const o = indexedDB.open('newrun-feedback', 1); o.onupgradeneeded = () => o.result.createObjectStore('clips', { keyPath: 'id' }); o.onsuccess = () => { const t = o.result.transaction('clips', 'readonly').objectStore('clips').count(); t.onsuccess = () => res(t.result); }; o.onerror = () => res(-1); }) }));
    ok(st.sets.length === 1 && st.sets[0].reps === 6, 'A: vanlig telling virker som før: ' + st.sets.map(s => s.exercise + '×' + s.reps).join(','));
    ok(!st.rec && st.recN === 0, 'A: ingen opptaker startet (MediaRecorder ' + st.recN + ')');
    ok(st.idb === 0, 'A: ingen klipp i lagringskøen (' + st.idb + ')');
    await p.waitForTimeout(1500); ok(puts.length === 0, 'A: ingenting lastet opp (' + puts.length + ' PUT)');
    await p.screenshot({ path: SH + 'A-okt-uten-laeremodus.png' });
  } else {
    // short chunks so a ~1 min test exercises the whole-session chunking (real: 150 s in pauses, 240 s cap in a set)
    await p.evaluate(() => { Feedback.TEACH_CFG.chunkMs = 4000; Feedback.TEACH_CFG.maxChunkMs = 9000; });
    await p.waitForSelector('#sheet.on #teachGo', { timeout: 10000 }); ok(true, 'B: valgskjermen åpner seg ved start');
    ok(await p.isDisabled('#teachGo'), 'B: Start er sperret til øvelse og vinkel er valgt');
    await p.$eval('#sheet .exgrid button[data-ex="knebøy"]', b => b.click()); await p.click('#tAng button[data-a="front"]'); await p.click('#tKgQ button[data-k="80"]'); await p.click('#tRepQ button[data-r="8"]');
    await p.waitForTimeout(200); await p.screenshot({ path: SH + 'B1-valgskjerm.png' }); await p.evaluate(() => { document.getElementById('sheet').scrollTop = 0; }); await p.waitForTimeout(100); await p.screenshot({ path: SH + 'B1-valgskjerm-topp.png' });
    await p.click('#teachGo'); await p.waitForTimeout(300);
    ok(await p.isVisible('#teachStart') && await p.isHidden('#teachDone') && /Start sett/.test(await p.textContent('#teachStart')), 'B: etter valg: stor «Start sett»-knapp (settet starter ikke av seg selv)');
    await p.screenshot({ path: SH + 'B2a-klar-start.png' }); await p.click('#teachStart'); await p.waitForTimeout(300);
    ok(await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('repcam.teach.sel')); return s.ex === 'knebøy' && s.angle === 'front' && s.kg === 80 && s.reps === 8; }) && (await p.textContent('#teachTx')).includes('8 reps'), 'B: valg lagret og vist: ' + await p.textContent('#teachTx'));
    ok(await p.isVisible('#teachDone') && await p.isHidden('#teachStart') && /Ferdig med settet/.test(await p.textContent('#teachDone')), 'B: under settet: stor «Ferdig med settet»-knapp');
    ok(await p.isHidden('#ringwrap') && await p.isHidden('#confirm'), 'B: appens telling og «Lagre sett» er skjult');
    ok(await p.evaluate(() => !!__repcam.fb.rec && window.__recN > 0), 'B: opptak går automatisk');
    await p.screenshot({ path: SH + 'B2-okt-laeremodus.png' });
    await feed(p, 'knebøy', 8); await p.waitForTimeout(500);
    const mid = await p.evaluate(() => ({ sets: JSON.parse(localStorage.getItem('repcam.sets') || '[]').length, shadow: __repcam.fb.teachShadow.map(x => x.ex + '×' + x.reps) }));
    ok(mid.sets === 0, 'B: appen lagrer ingenting selv i læremodus (sett: ' + mid.sets + ')');
    ok(mid.shadow.length >= 1, 'B: skyggetelling registrert i bakgrunnen: ' + mid.shadow.join(','));
    await p.click('#teachDone'); await p.waitForSelector('#sheet.on #tcReps');
    ok(await p.inputValue('#tcReps') === '8' && !(await p.isDisabled('#tcOk')) && /Lagre 8 reps/.test(await p.textContent('#tcOk')), 'B: forhåndsvalgte reps (Runes egne, ikke appens) – ett trykk: ' + await p.textContent('#tcOk'));
    await p.screenshot({ path: SH + 'B3-registrer-reps.png' });
    await p.click('#tcOk'); await p.waitForTimeout(500);
    const s1 = await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.sets') || '[]'));
    ok(s1.length === 1 && s1[0].exercise === 'knebøy' && s1[0].reps === 8 && s1[0].kg === 80, 'B: settet lagret som vanlig sett: ' + JSON.stringify(s1.map(s => [s.exercise, s.reps, s.kg])));
    ok(!JSON.stringify(s1).match(/teach|lære/i), 'B: ingen læremodus-felt i settet');
    ok(await p.isVisible('#teachStart') && await p.isVisible('#teachNext') && await p.isHidden('#teachDone'), 'B: i pausen: «Start sett» og «Neste øvelse»');
    await p.screenshot({ path: SH + 'B2b-pause.png' });
    // pause: walking around makes the hidden counter "count" -> logged as a shadow set in a pause (not reps)
    await feed(p, 'knebøy', 3); await p.waitForTimeout(300);
    // set 2: it became 7
    await p.click('#teachStart'); await p.waitForTimeout(1500); await p.click('#teachDone'); await p.waitForSelector('#sheet.on #tcQ'); await p.click('#tcQ button[data-n="7"]');
    ok(/Lagre 7 reps/.test(await p.textContent('#tcOk')), 'B: lett å rette: ' + await p.textContent('#tcOk')); await p.screenshot({ path: SH + 'B3b-rett-reps.png' }); await p.click('#tcOk'); await p.waitForTimeout(400);
    ok((await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.sets')).map(s => s.reps).join())) === '8,7', 'B: rettet sett lagret med 7');
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.teach.sel')).reps === 8), 'B: planen (8) huskes til neste runde');
    // set 3: not a set
    await p.click('#teachStart'); await p.waitForTimeout(1200); await p.click('#teachDone'); await p.waitForSelector('#sheet.on #tcNo'); await p.click('#tcNo'); await p.waitForTimeout(400);
    ok((await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.sets')).length)) === 2, 'B: «Ikke et sett» lagrer ikke noe sett');
    // next exercise: per-exercise memory
    await p.click('#teachNext'); await p.waitForSelector('#sheet.on #teachGo');
    ok(await p.evaluate(() => document.querySelector('#tAng button.on')?.dataset.a === 'front' && document.querySelector('.exgrid button.on')?.dataset.ex === 'knebøy') && /80/.test(await p.inputValue('#tKg')), 'B: «Neste øvelse» åpner valget med forrige vinkel og kg');
    await p.$eval('#sheet .exgrid button[data-ex="benkpress"]', b => b.click());
    ok(/80/.test(await p.inputValue('#tKg')) && await p.inputValue('#tReps') === '8', 'B: ny øvelse starter fra forrige kg/reps');
    await p.click('#tAng button[data-a="side"]'); await p.click('#tKgQ button[data-k="60"]'); await p.click('#tRepQ button[data-r="10"]'); await p.screenshot({ path: SH + 'B4-neste-ovelse.png' }); await p.click('#teachGo'); await p.waitForTimeout(300); await p.click('#teachStart'); await p.waitForTimeout(1500);
    ok((await p.textContent('#teachTx')) === 'Benkpress · Fra siden · 60 kg · 10 reps', 'B: ny øvelse vises: ' + await p.textContent('#teachTx'));
    await p.click('#teachDone'); await p.waitForSelector('#sheet.on #tcOk'); await p.click('#tcOk'); await p.waitForTimeout(300);
    await p.click('#teachNext'); await p.waitForSelector('#sheet.on #teachGo'); await p.$eval('#sheet .exgrid button[data-ex="knebøy"]', b => b.click());
    ok(await p.evaluate(() => document.querySelector('#tAng button.on')?.dataset.a === 'front') && /80/.test(await p.inputValue('#tKg')) && await p.inputValue('#tReps') === '8', 'B: tilbake til knebøy husker forfra · 80 kg · 8 reps fra forrige runde');
    await p.$eval('#sheet .exgrid button[data-ex="benkpress"]', b => b.click());
    ok(await p.evaluate(() => document.querySelector('#tAng button.on')?.dataset.a === 'side') && /60/.test(await p.inputValue('#tKg')) && await p.inputValue('#tReps') === '10', 'B: benkpress husker fra siden · 60 kg · 10 reps');
    await p.click('#teachGo'); await p.click('#teachStart'); await p.waitForTimeout(6000); // a running set long enough to pass a pause-length chunk, below the set cap
    ok(await p.evaluate(() => document.body.classList.contains('teachSet')), 'B: sett 5 pågår');
    // end the workout in the middle of set 5 -> last chunk saved, set closed as sessionEnd
    await p.click('#finish'); await p.click('#finish'); /* v8.57: to trykk */ await p.waitForTimeout(800);
    const done = await p.waitForFunction(async () => { await __repcam.fbUpload(true); const s = await __repcam.fbQueue().stats(); const f = __repcam.fb; return s.pending === 0 && !Object.keys(f.cutting).length && s.uploaded >= f.teachTS.idx ? { ...s, chunks: f.teachTS.idx } : false; }, null, { timeout: 90000, polling: 1500 }).then(h => h.jsonValue()).catch(() => null);
    const diag = done ? '' : JSON.stringify(await p.evaluate(async () => ({ st: await __repcam.fbQueue().stats(), cutting: Object.keys(__repcam.fb.cutting), idx: __repcam.fb.teachTS.idx, skips: localStorage.getItem('repcam.fb.skips'), cam: (__repcam.fb.camLog || []).filter(e => /Skip|rec/i.test(JSON.stringify(e))).slice(-8) })));
    ok(!!done, 'B: alle biter (klipp + strekdata + etikett) lastet opp via køen ' + JSON.stringify(done) + diag);
    const last = new Map(); for (const x of puts) last.set(x.u, x); // latest PUT per URL (labels are re-sent after a confirm)
    const get = kind => [...last.values()].filter(x => x.u.includes('/fb/' + kind + '/')).map(x => ({ id: x.u.split('/').pop(), body: x.body }));
    const metas = get('meta').map(x => ({ id: x.id, ...JSON.parse(x.body.toString()) })).sort((a, b) => a.teach.idx - b.teach.idx), labels = new Map(get('label').map(x => [x.id, JSON.parse(x.body.toString())])), clips = get('clip');
    ok(metas.length >= 6 && metas.every(m => m.teach && m.teach.session === metas[0].teach.session), 'B: ' + metas.length + ' biter med felles økt-id ' + (metas[0] && metas[0].teach.session));
    ok(metas.every((m, i) => m.teach.idx === i + 1), 'B: løpenummer uten hull: ' + metas.map(m => m.teach.idx).join(','));
    const gaps = metas.slice(1).map((m, i) => m.teach.t0Ms - metas[i].teach.t1Ms);
    ok(gaps.every(g => g <= 60), 'B: ingen hull mellom bitene (største mellomrom ' + Math.max(...gaps) + ' ms; negativt = overlapp)');
    ok(clips.length === metas.length && clips.every(c => c.body.length > 1000), 'B: video for hver bit (' + clips.map(c => Math.round(c.body.length / 1000)).join(', ') + ' kB)');
    ok(metas.every(m => m.app === __APPV && m.landmarks && JSON.stringify(m.landmarks).length < 1.8e6 && m.video.bps === 1e6), 'B: strekdata i hver bit, under 1,8 MB, 1 Mbit/s fra config');
    const L = [...labels.values()].filter(l => /^teach(Chunk|Set|Pause)$/.test(l.kind)), allSets = L.flatMap(l => l.sets);
    const set1 = allSets.find(x => x.set === 1 && x.confirmed), set2 = allSets.find(x => x.set === 2 && x.confirmed), set3 = allSets.find(x => x.set === 3 && x.confirmed);
    ok(set1 && set1.reps === 8 && set1.exercise === 'knebøy' && set1.angle === 'front' && set1.kg === 80 && set1.plannedReps === 8, 'B: sett 1 fasit 8 (planlagt 8), knebøy · forfra · 80 kg');
    ok(set1 && typeof set1.appReps === 'number' && set1.shadow && set1.shadow.sets.length >= 1, 'B: skygge ved siden av fasit: app ' + (set1 && set1.appReps) + ' reps, gjettet ' + (set1 && set1.appExercise));
    ok(set2 && set2.reps === 7 && set2.plannedReps === 8, 'B: sett 2 fasit 7 (planlagt 8)');
    ok(set3 && set3.notASet && set3.reps === 0, 'B: sett 3 «ikke et sett»');
    const m1 = metas.find(m => m.teach.events.some(e => e.k === 'setEnd' && e.set === 1));
    ok(m1 && m1.teach.events.some(e => e.k === 'setStart' && e.set === 1) && m1.teach.intervals.some(iv => iv.type === 'set' && iv.set === 1 && iv.endsHere), 'B: markører setStart/setEnd i biten med sett 1');
    const sIv = metas.flatMap(m => m.teach.intervals).filter(iv => iv.type === 'set');
    ok(sIv.length && sIv.every(iv => iv.containsSet && iv.marginS === 3), 'B: settklipp merket «inneholder settet» med 3 s margin, knappetider rått lagret');
    ok(metas.some(m => labels.get(m.id).kind === 'teachSet') && metas.some(m => labels.get(m.id).kind === 'teachPause' && labels.get(m.id).gt === 0), 'B: egne settklipp og pauseklipp (gt 0): ' + metas.map(m => labels.get(m.id).kind.replace('teach', '')).join(','));
    const pauseShadow = metas.flatMap(m => m.teach.shadowSets).filter(x => x.inSet == null);
    ok(pauseShadow.length >= 1, 'B: skyggetelling i pausen logget som ikke-reps: ' + pauseShadow.map(x => x.ex + '×' + x.reps).join(','));
    ok(metas.some(m => m.teach.intervals.some(iv => iv.type === 'pause')) && metas.slice(-1)[0].teach.events.some(e => e.k === 'sessionEnd'), 'B: pauser merket, siste bit har sessionEnd ' + JSON.stringify(metas.slice(-1).map(m => [m.teach.idx, m.teach.events.map(e => e.k + '@' + e.t), m.teach.durationS])));
    // manifest conversion of what the worker would store
    { const d = fs.mkdtempSync('/tmp/teach-man-'), i = path.join(d, 'inst'); fs.mkdirSync(i);
      for (const m of metas) { fs.writeFileSync(path.join(i, m.id + '.webm'), clips.find(c => c.id === m.id).body); fs.writeFileSync(path.join(i, m.id + '.meta.json'), JSON.stringify(m)); fs.writeFileSync(path.join(i, m.id + '.label.json'), JSON.stringify(labels.get(m.id))); }
      require('child_process').execFileSync('node', [path.join(ROOT, 'eval/feedback/to-manifest.js'), d, path.join(d, 'manifest.json')], { stdio: 'ignore' });
      const rows = JSON.parse(fs.readFileSync(path.join(d, 'teach-fasit.json')));
      ok(rows.some(r => r.type === 'set' && r.reps === 8 && r.angle === 'front' && r.negativeOk === false && r.marginS === 3) && rows.some(r => r.type === 'pause' && r.reps === 0 && r.negativeOk), 'B: pull/manifest: ' + rows.filter(r => r.type === 'set').length + ' sett-vinduer + ' + rows.filter(r => r.type === 'pause').length + ' pausevinduer som fasit');
      fs.rmSync(d, { recursive: true, force: true }); }
    const hist = await p.evaluate(() => ({ sess: JSON.parse(localStorage.getItem('repcam.sessions') || '[]'), desc: Strava.describe(JSON.parse(localStorage.getItem('repcam.sets')), id => id) }));
    ok(hist.sess.length === 1, 'B: økta ligger i historikken som vanlig økt');
    ok(!/teach|lære|fasit/i.test(hist.desc), 'B: Strava-teksten nevner ikke læremodus: ' + JSON.stringify(hist.desc));
  }
  ok(!errs.length, (teach ? 'B' : 'A') + ': ingen feil i konsollen ' + errs.join(' | '));
  await ctx.close();
}
(async () => {
  const srv = await serve(), URL0 = `http://127.0.0.1:${srv.address().port}/`;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'] });
  try { await run(b, URL0, false); await run(b, URL0, true); } finally { await b.close(); srv.close(); }
  console.log(fails.length ? 'FAILED ' + fails.length : 'ALL PASS'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
