// v8.54 E2E (Rune 1.12: «det holder å godkjenne kamera og motion sensor én gang per økt»): in a teach session over several sets,
// pause chunks, set chunks, an app switch (hide/show) and a muted camera track, getUserMedia and DeviceMotionEvent.requestPermission
// are called exactly once; a muted track is not re-acquired within the grace; after a page reload mid set the set in progress,
// chunk numbering and an unconfirmed set survive; «Start sett» works while the camera is dead (marker first, camera after).
const { chromium, devices } = require('playwright-core');
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..'), SH = process.env.SHOTS || '/workspace/repcam-shots/v854/'; fs.mkdirSync(SH, { recursive: true });
const fails = []; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails.push(m); };
const FB = 'https://fb-mock.invalid';
function serve() { const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4' };
  const s = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  return new Promise(res => s.listen(0, '127.0.0.1', () => res(s))); }
(async () => {
  const srv = await serve(), URL0 = `http://127.0.0.1:${srv.address().port}/`;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'] });
  try {
    const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['camera'] });
    await ctx.route('**/strava-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: `window.REPCAM_STRAVA={clientId:'',workerUrl:${JSON.stringify(FB)}}` }));
    await ctx.route(FB + '/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: /\/fb\/net\//.test(r.request().url()) ? '{"trusted":true,"nets":[]}' : '{"ok":true}' }));
    await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort());
    if (process.env.CAMKEEP_OFF) await ctx.addInitScript(() => { window.__off = 1; });
    await ctx.addInitScript(() => {
      if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Rune"}', 'repcam.lang': 'nb', 'repcam.fb.wifiOnly': '0', 'repcam.teach.on': '1', ...(window.__off ? { 'repcam.camKeep': 'off' } : {}) }).forEach(([k, v]) => localStorage.setItem(k, v)); }
      // count permission calls per page (iOS-like motion permission API)
      window.__gum = 0; window.__dm = 0; const md = navigator.mediaDevices, g = md.getUserMedia.bind(md); md.getUserMedia = c => { window.__gum++; return g(c); };
      window.DeviceMotionEvent = window.DeviceMotionEvent || function () {}; window.DeviceMotionEvent.requestPermission = () => { window.__dm++; return Promise.resolve('granted'); };
      let hidden = false; Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' }); Object.defineProperty(document, 'hidden', { get: () => hidden });
      window.__vis = h => { hidden = h; document.dispatchEvent(new Event('visibilitychange')); };
    });
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|strava/i.test(m.text())) errs.push(m.text()); });
    const cnt = () => p.evaluate(() => ({ gum: window.__gum, dm: window.__dm, app: __repcam.camKeep.n() }));
    const set = async (reps, ms) => { await p.click('#teachStart'); await p.waitForTimeout(ms); await p.click('#teachDone'); await p.waitForSelector('#sheet.on #tcQ'); await p.click(`#tcQ button[data-n="${reps}"]`); await p.click('#tcOk'); await p.waitForTimeout(300); };
    await p.goto(URL0 + '#/'); await p.click('#startOkt'); await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 });
    await p.evaluate(() => { Feedback.TEACH_CFG.chunkMs = 2500; Feedback.TEACH_CFG.maxChunkMs = 4000; __repcam.camKeep.CAM_KEEP.muteGraceMs = 6000; });
    await p.waitForSelector('#sheet.on #teachGo', { timeout: 10000 });
    await p.$eval('#sheet .exgrid button[data-ex="benkpress"]', b => b.click()); await p.click('#tAng button[data-a="front45"]'); await p.click('#tKgQ button[data-k="80"]'); await p.click('#tRepQ button[data-r="8"]'); await p.click('#teachGo'); await p.waitForTimeout(300);
    ok((await cnt()).gum === 1 && (await cnt()).dm === 1, 'øktstart: kamera og bevegelsessensor spurt én gang ' + JSON.stringify(await cnt()));
    await set(8, 5000); await p.waitForTimeout(3000); // set chunk cut by the cap + pause chunk cut by time
    await set(7, 1500);
    // app switch: hide → show with the track still live
    await p.evaluate(() => __vis(true)); await p.waitForTimeout(500); await p.evaluate(() => __vis(false)); await p.waitForTimeout(1500);
    // iOS-style muted track (notification / Control Center): no new getUserMedia within the grace, recovers on unmute
    await p.evaluate(() => { const t = __repcam.video().srcObject.getVideoTracks()[0]; window.__mt = t; Object.defineProperty(t, 'muted', { configurable: true, get: () => true }); t.dispatchEvent(new Event('mute')); });
    await p.waitForTimeout(4000);
    const mute = await cnt(); ok(mute.gum === 1, 'dempet kamera (mute) i 4 s: ingen ny kameraforespørsel ' + JSON.stringify(mute));
    await p.evaluate(() => { Object.defineProperty(window.__mt, 'muted', { configurable: true, get: () => false }); window.__mt.dispatchEvent(new Event('unmute')); }); await p.waitForTimeout(1500);
    await set(6, 1500);
    const c1 = await cnt(), st1 = await p.evaluate(() => ({ idx: __repcam.fb.teachTS.idx, sets: JSON.parse(localStorage.getItem('repcam.sets') || '[]').length, log: (__repcam.fb.camLog || []).map(e => e.k) }));
    ok(c1.gum === 1 && c1.dm === 1 && c1.app.gum === 1 && c1.app.motion === 1, `3 sett, ${st1.idx} segmenter, appbytte og dempet kamera: getUserMedia ${c1.gum}×, requestPermission ${c1.dm}× (skal være 1×)`);
    ok(st1.sets === 3 && st1.idx >= 5, 'alle 3 sett lagret, segmentene klippet underveis: ' + JSON.stringify({ sets: st1.sets, idx: st1.idx }));
    ok(!st1.log.includes('reacquire') && st1.log.includes('stall') , 'kameralogg: stall registrert, ingen re-acquire: ' + st1.log.slice(-10).join(','));
    // reload in the middle of a set (iOS reloaded the page twice on 1.12)
    await p.click('#teachStart'); await p.waitForTimeout(1200);
    const before = await p.evaluate(() => ({ n: __repcam.fb.teachTS.n, idx: __repcam.fb.teachTS.idx }));
    await p.reload(); await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 }); await p.waitForTimeout(1200);
    const r1 = await p.evaluate(() => ({ st: __repcam.fb.teachTS.state, n: __repcam.fb.teachTS.n, idx: __repcam.fb.teachTS.idx, restored: __repcam.fb.teachTS.restored, sheet: document.getElementById('sheet').classList.contains('on'), ev: __repcam.fb.teachTS.events.map(e => e.k).slice(-3), set: __repcam.fb.teachTS.sets.at(-1) }));
    ok(r1.restored && r1.st === 'set' && r1.n === before.n && !r1.sheet && await p.isVisible('#teachDone'), 'etter omlasting midt i settet: settet pågår fortsatt, «Ferdig med settet» vises, ingen valgskjerm ' + JSON.stringify({ st: r1.st, n: r1.n, sheet: r1.sheet }));
    ok(r1.idx >= before.idx && r1.ev.includes('reload') && r1.set.start < 0, 'løpenummer fortsetter (' + before.idx + '→' + r1.idx + '), reload logget, starttid flyttet til ny klokke (' + r1.set.start + ' ms)');
    await p.screenshot({ path: SH + '1-etter-omlasting-midt-i-sett.png' });
    await p.click('#teachDone'); await p.waitForSelector('#sheet.on #tcOk');
    // reload before confirming → the confirm sheet comes back (not the picker)
    await p.reload(); await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 });
    const back = await p.waitForSelector('#sheet.on #tcOk', { timeout: 5000 }).then(() => true).catch(() => false);
    ok(back && !(await p.$('#sheet.on #teachGo')), 'omlasting før bekreftelse: reps-spørsmålet kommer tilbake');
    await p.screenshot({ path: SH + '2-bekreft-etter-omlasting.png' });
    await p.click('#tcOk'); await p.waitForTimeout(400);
    ok((await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.sets')).map(s => s.reps).join())) === '8,7,6,8', 'sett 4 lagret etter to omlastinger: ' + await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.sets')).map(s => s.reps).join()));
    const c2 = await cnt(); ok(c2.gum === 1, 'ny side etter omlasting: kameraet hentes én gang (' + c2.gum + '×)');
    // dead camera: «Start sett» still starts the set at once, camera re-acquired in the same tap
    await p.evaluate(() => __repcam.video().srcObject.getTracks().forEach(t => t.stop())); await p.waitForTimeout(200);
    const n0 = await p.evaluate(() => __repcam.fb.teachTS.n);
    await p.click('#teachStart');
    const tap = await p.evaluate(() => ({ n: __repcam.fb.teachTS.n, st: __repcam.fb.teachTS.state }));
    ok(tap.n === n0 + 1 && tap.st === 'set', '«Start sett» med dødt kamera: settet starter straks (markøren lagres før kameraet)');
    await p.waitForTimeout(2500); const c3 = await cnt();
    ok(!(await p.$('#sheet.on #teachGo')), 'kamera hentet på nytt midt i økta: valgskjermen åpnes ikke igjen');
    ok(c3.gum === 2 && await p.evaluate(() => __repcam.video().srcObject.getVideoTracks()[0].readyState === 'live'), 'kameraet hentet stille i samme trykk (' + c3.gum + '×), strømmen lever igjen');
    await p.click('#teachDone'); await p.waitForSelector('#sheet.on #tcOk'); await p.click('#tcOk'); await p.waitForTimeout(300);
    const keys = await p.evaluate(() => __repcam.fb.teachTS.chunks.map(c => c.key));
    ok(keys.length > 5 && new Set(keys).size === keys.length && new Set(keys.map(k => k.split('-').pop())).size >= 3, 'segmentnøkler unike over 2 omlastinger (sidedel: ' + [...new Set(keys.map(k => k.split('-').pop()))].join(',') + ')');
    await p.click('#finish'); await p.click('#finish'); /* v8.57: to trykk */ await p.waitForTimeout(800);
    // IndexedDB: uploaded records keep no heavy meta; an old fat record (before v8.54) is slimmed by compact() with a cursor
    const idb = await p.evaluate(async () => { const q = __repcam.fbQueue(); for (let i = 0; i < 40; i++) { await __repcam.fbUpload(true); if ((await q.stats()).pending === 0) break; await new Promise(r => setTimeout(r, 1000)); }
      const kv = Feedback.idbKV(); await kv.put({ id: 'oldfat', setTs: 'x', clipDone: true, metaDone: true, labelDirty: false, blob: null, meta: { pred: {}, landmarks: { frames: Array.from({ length: 3000 }, () => Array(100).fill(0.5)) } }, created: 0 });
      const n = await q.compact(), all = await kv.all();
      return { n, total: all.length, fat: all.filter(r => r.meta && r.meta.landmarks).map(r => r.id + ':' + (r.clipDone && r.metaDone && !r.labelDirty ? 'done' : 'pending')), maxB: Math.max(...all.map(r => JSON.stringify({ ...r, blob: null }).length)) }; });
    ok(idb.n >= 1 && idb.fat.length === 0 && idb.maxB < 3000, 'IndexedDB slank etter opplasting: ' + JSON.stringify(idb));
    ok(await p.evaluate(() => !localStorage.getItem('repcam.teach.ts')), 'avslutt økt: lagret læremodus-tilstand fjernet');
    ok(!errs.length, 'ingen feil i konsollen ' + errs.join(' | '));
    await ctx.close();
  } finally { await b.close(); srv.close(); }
  console.log(fails.length ? 'FAILED ' + fails.length : 'ALL PASS'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
