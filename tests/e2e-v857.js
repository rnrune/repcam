// v8.57 E2E svart ramme (Rune 6.12): ut og inn av appen med kamerasporet dempet (iOS: muted i 0,2–0,9 s etter «show»),
// rotasjon mens appen er skjult, og nytt kamera (reacquire). <video> skal få nytt lag først når sporet gir bilder igjen,
// og video/lerret skal fylle visningen etterpå, stående og liggende. Kill switch repcam.fitWait=off = v8.56.
const { chromium, devices } = require('playwright-core');
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..'), SH = process.env.SHOTS || '/workspace/repcam-shots/v857/e2e/'; fs.mkdirSync(SH, { recursive: true });
const fails = []; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails.push(m); };
const FB = 'https://fb-mock.invalid';
function serve() { const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  const s = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  return new Promise(res => s.listen(0, '127.0.0.1', () => res(s))); }
(async () => {
  const srv = await serve(), URL0 = `http://127.0.0.1:${srv.address().port}/`;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'] });
  try {
    const ctx = await b.newContext({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, permissions: ['camera'] });
    await ctx.route('**/strava-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: `window.REPCAM_STRAVA={clientId:'',workerUrl:${JSON.stringify(FB)}}` }));
    await ctx.route(FB + '/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
    await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort());
    await ctx.addInitScript(() => { if (sessionStorage.seeded) return; sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Rune"}', 'repcam.lang': 'nb', 'repcam.fb.wifiOnly': '0' }).forEach(([k, v]) => localStorage.setItem(k, v));
      window.DeviceMotionEvent = window.DeviceMotionEvent || function () {}; window.DeviceMotionEvent.requestPermission = () => Promise.resolve('granted');
      let hidden = false; Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' }); Object.defineProperty(document, 'hidden', { get: () => hidden });
      window.__vis = h => { hidden = h; document.dispatchEvent(new Event('visibilitychange')); }; });
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL0 + '#/'); await p.click('#startOkt'); await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 }); await p.waitForTimeout(1500);
    const tag = () => p.evaluate(() => { const v = __repcam.video(); v.__id = v.__id || Math.random(); return v.__id; });
    const fill = () => p.evaluate(() => { const v = __repcam.video(), s = document.getElementById('stage').getBoundingClientRect(), b = v.getBoundingClientRect();
      const cs = getComputedStyle(v), land = innerWidth > innerHeight && document.documentElement.classList.contains('ui857'), inset = land ? Math.min(300, innerWidth * 0.38) + 12 : 0; return { ok: Math.abs(b.width - (innerWidth - inset)) <= 2 && b.width >= innerWidth * 0.55 && Math.abs(b.height - innerHeight) <= 2 && Math.abs(s.width - innerWidth) <= 2 && Math.abs(s.height - innerHeight) <= 2, vw: v.videoWidth, box: [b.width, b.height], inner: [innerWidth, innerHeight], fit: cs.objectFit, inset, live: !!v.srcObject }; });
    const mute = on => p.evaluate(on => { const t = __repcam.video().srcObject.getVideoTracks()[0]; Object.defineProperty(t, 'muted', { configurable: true, get: () => on }); t.dispatchEvent(new Event(on ? 'mute' : 'unmute')); }, on);
    ok(p.url().includes('okt') || await p.isVisible('#view-okt'), 'økt startet');
    let f = await fill(); ok(f.ok && f.vw > 0, 'før: video fyller visningen ' + JSON.stringify(f));
    await p.screenshot({ path: SH + 'A1-foer.png' });
    // A: ut og inn, sporet dempet når appen kommer tilbake → ikke nytt lag før bildene kommer
    const id0 = await tag(); await mute(true); await p.evaluate(() => __vis(true)); await p.waitForTimeout(500); await p.evaluate(() => __vis(false)); await p.waitForTimeout(1400);
    const id1 = await tag(); ok(id1 === id0, 'A: <video> lages IKKE på nytt mens sporet er dempet');
    const fl = await p.evaluate(() => __repcam.fitLog.slice(-3)); ok(fl.some(x => x.rebind && !x.did), 'A: re-bind venter (fitLog rebind uten did) ' + JSON.stringify(fl));
    await mute(false); await p.waitForTimeout(600);
    const id2 = await tag(); ok(id2 !== id0, 'A: nytt <video>-lag når sporet gir bilder igjen (unmute)');
    f = await fill(); ok(f.ok && f.vw > 0 && f.live, 'A: etter ut-og-inn fyller video visningen ' + JSON.stringify(f));
    await p.screenshot({ path: SH + 'A2-etter-ut-inn.png' });
    // B: rotert mens skjult (liggende), tilbake dempet, så bilder
    await mute(true); await p.evaluate(() => __vis(true)); await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(300);
    await p.evaluate(() => __vis(false)); await p.waitForTimeout(400); await mute(false); await p.waitForTimeout(3500);
    f = await fill(); ok(f.ok && f.vw > 0, 'B: liggende etter ut-og-inn + rotasjon fyller visningen ' + JSON.stringify(f));
    await p.screenshot({ path: SH + 'B-liggende-etter-ut-inn.png' });
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(1500);
    f = await fill(); ok(f.ok, 'B: tilbake til stående fyller visningen ' + JSON.stringify(f));
    // C: nytt kamera (reacquire) på samme <video> → nytt lag
    const id3 = await tag();
    await p.click('#flip'); await p.waitForTimeout(1500); const id4 = await tag(); ok(id4 !== id3, 'C: nytt kamera-spor (snu kamera = samme vei som reacquire) gir nytt <video>-lag');
    f = await fill(); ok(f.ok && f.vw > 0, 'C: etter reacquire fyller video visningen ' + JSON.stringify(f));
    ok(!errs.length, 'ingen sidefeil ' + JSON.stringify(errs));
  } finally { await b.close(); srv.close(); }
  if (fails.length) { console.error(fails.length + ' feil'); process.exit(1); }
  console.log('alle OK');
})().catch(e => { console.error(e); process.exit(1); });
