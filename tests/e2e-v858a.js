// v8.58 E2E ramme (Rune 8.12 20:44: smal stående stripe ~55 % × 40 % med svart rundt, pull-ups bakfra, etter benk fra front i liggende).
// Kamera = canvas-strøm som bytter oppløsning (iOS: 720×1280 ↔ 1280×720 når telefonen roteres).
// A: liggende → stående med strømbytte: nytt <video>-lag etter at strømmen har nye bilder (WebKit beholder ellers gammel geometri).
// B: feil høyde ved start/retur (visualViewport 424 av 793 px, sett i fitDiag 8.12 21:05:55): filmflaten skal ikke låses mindre enn vinduet.
// Brytere: repcam.fitRotate=off, repcam.fitPinMin=off (= v8.57). FIT858=off kjører testen mot gammel oppførsel (forventer feil).
const { chromium, devices } = require('playwright-core');
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..'), SH = process.env.SHOTS || '/workspace/repcam-shots/v858/e2e/'; fs.mkdirSync(SH, { recursive: true });
const OLD = process.env.FIT858 === 'off', TAG = OLD ? 'foer-' : 'etter-';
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
    const ctx = await b.newContext({ ...devices['iPhone 13'], viewport: { width: 393, height: 793 }, permissions: ['camera'] });
    await ctx.route('**/strava-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: `window.REPCAM_STRAVA={clientId:'',workerUrl:${JSON.stringify(FB)}}` }));
    await ctx.route(FB + '/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
    await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort());
    await ctx.addInitScript(old => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Rune"}', 'repcam.lang': 'nb', 'repcam.theme': 'dark', 'repcam.fb.wifiOnly': '0', 'repcam.teach.on': '1', ...(old ? { 'repcam.fitRotate': 'off', 'repcam.fitPinMin': 'off' } : {}) }).forEach(([k, v]) => localStorage.setItem(k, v)); }
      window.DeviceMotionEvent = window.DeviceMotionEvent || function () {}; window.DeviceMotionEvent.requestPermission = () => Promise.resolve('granted');
      let hidden = false; Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' }); Object.defineProperty(document, 'hidden', { get: () => hidden });
      window.__vis = h => { hidden = h; document.dispatchEvent(new Event('visibilitychange')); };
      // falsk visualViewport-høyde (iOS ved retur): __vvH(424) / __vvH(null)
      let vvH = null; const vv = window.visualViewport; if (vv) { const d = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height'); Object.defineProperty(vv, 'height', { configurable: true, get: () => vvH ?? d.get.call(vv) }); }
      window.__vvH = h => { vvH = h; window.visualViewport?.dispatchEvent(new Event('resize')); };
      // canvas-kamera som kan bytte oppløsning: __cam(w,h)
      const cv = document.createElement('canvas'); cv.width = 720; cv.height = 1280; const g = cv.getContext('2d'); let n = 0;
      const draw = () => { n++; g.fillStyle = '#246'; g.fillRect(0, 0, cv.width, cv.height); g.strokeStyle = '#f33'; g.lineWidth = 24; g.strokeRect(12, 12, cv.width - 24, cv.height - 24);
        g.fillStyle = '#fd0'; g.fillRect((n * 7) % (cv.width - 80), cv.height / 2 - 40, 80, 80); g.fillStyle = '#fff'; g.font = '64px sans-serif'; g.fillText(cv.width + '×' + cv.height, 60, 120); };
      setInterval(draw, 33); draw();
      window.__cam = (w, h) => { cv.width = w; cv.height = h; draw(); };
      const st = cv.captureStream(30);
      navigator.mediaDevices.getUserMedia = async () => { const s = new MediaStream([st.getVideoTracks()[0].clone()]); return s; };
    }, OLD);
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL0 + '#/'); await p.click('#startOkt'); await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 });
    await p.waitForSelector('#sheet.on #teachGo', { timeout: 10000 }); await p.$eval('#sheet .exgrid button[data-ex="pullups"]', x => x.click());
    await p.click('#tAng button[data-a="rear"]').catch(() => p.click('#tAng button >> nth=0')); await p.click('#teachGo'); await p.waitForTimeout(1500);
    const tag = () => p.evaluate(() => { const v = __repcam.video(); v.__id = v.__id || Math.random(); return v.__id; });
    // tilgjengelig flate = stage (hele vinduet stående; venstre felt liggende). Filmen skal fylle flaten (contain: én akse full).
    const fill = () => p.evaluate(() => { const v = __repcam.video(), st = document.getElementById('stage').getBoundingClientRect(), b = v.getBoundingClientRect();
      const land = innerWidth > innerHeight && document.documentElement.classList.contains('ui857'), inset = land ? Math.min(300, innerWidth * 0.38) + 12 : 0, aw = innerWidth - inset, ah = innerHeight;
      const vw = v.videoWidth, vh = v.videoHeight, s = Math.min(b.width / vw, b.height / vh), pw = vw * s, ph = vh * s; // synlig bilde (object-fit contain)
      const full = Math.abs(pw - aw) <= 3 || Math.abs(ph - ah) <= 3;
      return { ok: full && Math.abs(st.height - innerHeight) <= 2 && Math.abs(st.width - innerWidth) <= 2, pic: [Math.round(pw), Math.round(ph)], pct: [Math.round(100 * pw / innerWidth), Math.round(100 * ph / innerHeight)], stage: [Math.round(st.width), Math.round(st.height)], box: [Math.round(b.width), Math.round(b.height)], vid: [vw, vh], inner: [innerWidth, innerHeight] }; });
    let f = await fill(); ok(f.ok && f.vid[0] === 720, 'start stående: video fyller flaten ' + JSON.stringify(f));
    await p.screenshot({ path: SH + TAG + '0-start.png' });
    // A: rotér til liggende (benk fra front), strømmen blir 1280×720
    await p.setViewportSize({ width: 852, height: 393 }); await p.evaluate(() => { __cam(1280, 720); dispatchEvent(new Event('orientationchange')); }); await p.waitForTimeout(2500);
    f = await fill(); ok(f.ok && f.vid[0] === 1280, 'A: liggende fyller venstre felt ' + JSON.stringify(f));
    const idL = await tag();
    // tilbake til stående (pull-ups bakfra), strømmen blir 720×1280
    await p.setViewportSize({ width: 393, height: 793 }); await p.evaluate(() => { __cam(720, 1280); dispatchEvent(new Event('orientationchange')); }); await p.waitForTimeout(2500);
    const idP = await tag(); ok(idP !== idL, 'A: nytt <video>-lag etter rotasjon + strømbytte (WebKit-geometri fornyes)');
    const fl = await p.evaluate(() => __repcam.fitLog.slice(-4)); ok(fl.some(x => x.did && x.why === 'rotate'), 'A: fitLog viser rebind «rotate» ' + JSON.stringify(fl));
    f = await fill(); ok(f.ok && f.vid[0] === 720, 'A: tilbake stående fyller flaten ' + JSON.stringify(f));
    await p.screenshot({ path: SH + TAG + 'A-tilbake-staaende.png' });
    // B: ut og inn, visualViewport rapporterer 424 px i hele settle-vinduet
    await p.evaluate(() => __vis(true)); await p.waitForTimeout(300); await p.evaluate(() => { __vvH(424); __vis(false); }); await p.waitForTimeout(3600);
    f = await fill(); ok(f.ok, 'B: med visualViewport 424 px låses ikke filmflaten mindre enn vinduet ' + JSON.stringify(f));
    await p.screenshot({ path: SH + TAG + 'B-vv424.png' });
    await p.evaluate(() => __vvH(null)); await p.waitForTimeout(800);
    f = await fill(); ok(f.ok, 'B: etter at visualViewport er normal igjen fyller video flaten ' + JSON.stringify(f));
    // C: posen kommer opp ned for en stående øvelse (pull-ups) → skygge: camLog flipPose; på: nytt video-lag
    if (!OLD) {
      const lmUp = () => Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: [11, 12].includes(i) ? 0.6 : [23, 24].includes(i) ? 0.35 : [27, 28].includes(i) ? 0.15 : 0.5, visibility: 1 }));
      const runFlip = mode => p.evaluate(([mode, L]) => { __repcam.FLIP_CFG.mode = mode; const t0 = performance.now() + 1e6; for (let k = 0; k <= 120; k++) __repcam.flipWatch(L, t0 + k * 33); return __repcam.camHeal.log().filter(e => e.k === 'flipPose').map(e => e.mode); }, [mode, lmUp()]);
      const sh = await runFlip('shadow'); ok(sh.includes('shadow'), 'C: skygge logger flipPose ' + JSON.stringify(sh));
      const id0 = await tag();
      const on = await p.evaluate(([L]) => { __repcam.FLIP_CFG.mode = 'on'; __repcam.FLIP_CFG.coolMs = 0; const t0 = performance.now() + 5e6; for (let k = 0; k <= 120; k++) __repcam.flipWatch(L, t0 + k * 33); return __repcam.camHeal.log().filter(e => e.k === 'flipPose').map(e => e.mode); }, [lmUp()]);
      await p.waitForTimeout(1500); const id1 = await tag(); ok(on.includes('on') && id1 !== id0, 'C: på = nytt <video>-lag ' + JSON.stringify(on));
    }
    ok(!errs.length, 'ingen sidefeil ' + JSON.stringify(errs));
  } finally { await b.close(); srv.close(); }
  if (fails.length) { console.error(fails.length + ' feil'); process.exit(1); }
  console.log('alle OK');
})().catch(e => { console.error(e); process.exit(1); });
