// v8.57 skjermbilder: stående 390×844 og liggende 844×390, vanlig modus og læremodus, pluss etter simulert ut-og-inn.
// Bruk: SHOTS=/sti/ node tests/shots-v857.js
const { chromium, devices } = require('playwright-core');
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..'), SH = process.env.SHOTS || '/workspace/repcam-shots/v857/etter/'; fs.mkdirSync(SH, { recursive: true });
const FB = 'https://fb-mock.invalid';
function serve() { const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  const s = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  return new Promise(res => s.listen(0, '127.0.0.1', () => res(s))); }
(async () => {
  const srv = await serve(), URL0 = `http://127.0.0.1:${srv.address().port}/`;
  // syntetisk kamerabilde (testmønster med rød kant, ikke et klipp) i telefonens retning: FAKECAM=/mappe med staaende.y4m og liggende.y4m
  const FC = process.env.FAKECAM || '/workspace/repcam-shots/v857/fakecam';
  const launch = land => chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader', ...(fs.existsSync(FC) ? ['--use-file-for-fake-video-capture=' + path.join(FC, land ? 'liggende.y4m' : 'staaende.y4m')] : [])] });
  let b;
  const shot = async (name, land, teach) => {
    const d = devices['iPhone 13']; const vp = land ? { width: 844, height: 390 } : { width: 390, height: 844 };
    const ctx = await b.newContext({ ...d, viewport: vp, screen: vp, permissions: ['camera'] });
    await ctx.route('**/strava-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: `window.REPCAM_STRAVA={clientId:'',workerUrl:${JSON.stringify(FB)}}` }));
    await ctx.route(FB + '/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: /\/fb\/net\//.test(r.request().url()) ? '{"trusted":true,"nets":[]}' : '{"ok":true}' }));
    await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort());
    await ctx.addInitScript(t => { if (sessionStorage.seeded) return; sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Rune"}', 'repcam.lang': 'nb', 'repcam.theme': 'dark', 'repcam.fb.wifiOnly': '0', ...(t ? { 'repcam.teach.on': '1' } : {}) }).forEach(([k, v]) => localStorage.setItem(k, v));
      window.DeviceMotionEvent = window.DeviceMotionEvent || function () {}; window.DeviceMotionEvent.requestPermission = () => Promise.resolve('granted');
      let hidden = false; Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' }); Object.defineProperty(document, 'hidden', { get: () => hidden });
      window.__vis = h => { hidden = h; document.dispatchEvent(new Event('visibilitychange')); }; }, teach);
    const p = await ctx.newPage();
    await p.goto(URL0 + '#/'); await p.click('#startOkt');
    await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 });
    if (teach) { await p.waitForSelector('#sheet.on #teachGo', { timeout: 10000 }); await p.$eval('#sheet .exgrid button[data-ex="roing"]', x => x.click()); await p.click('#tAng button[data-a="rear45"]').catch(() => p.click('#tAng button >> nth=0')); await p.click('#teachGo'); await p.waitForTimeout(400); }
    await p.waitForTimeout(2500);
    await p.screenshot({ path: SH + name + '.png' });
    if (process.env.DUMP) console.log(name, JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('.wcard > *, .wcard .btns > *')].map(e => { const b = e.getBoundingClientRect(); return [e.id || e.className, Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height), getComputedStyle(e).display]; }))));
    if (process.env.ONLY) { await p.waitForTimeout(1500); await p.screenshot({ path: SH + name + '-2.png' }); await ctx.close(); return; }
    // simulert ut-og-inn: skjult, (liggende: viewport endres mens skjult), synlig igjen med dempet spor som så slippes
    if (process.env.OUTIN) {
      await p.evaluate(() => { const t = __repcam.video().srcObject.getVideoTracks()[0]; window.__mt = t; Object.defineProperty(t, 'muted', { configurable: true, get: () => true }); t.dispatchEvent(new Event('mute')); __vis(true); });
      await p.waitForTimeout(800); await p.evaluate(() => __vis(false)); await p.waitForTimeout(600);
      await p.evaluate(() => { Object.defineProperty(window.__mt, 'muted', { configurable: true, get: () => false }); window.__mt.dispatchEvent(new Event('unmute')); });
      await p.waitForTimeout(3500); await p.screenshot({ path: SH + name + '-ut-inn.png' });
    }
    if (teach && process.env.SETSHOT) { await p.click('#teachStart').catch(() => {}); await p.waitForTimeout(800); await p.screenshot({ path: SH + name + '-isett.png' }); }
    await ctx.close();
  };
  try {
    if (process.env.ONLY === 'liggende-laere') { b = await launch(true); await shot('liggende-laere', true, true); await b.close(); return; }
    if (process.env.ONLY === 'staende-vanlig') { b = await launch(false); await shot('staende-vanlig', false, false); await b.close(); return; }
    b = await launch(false); await shot('staende-vanlig', false, false); await shot('staende-laere', false, true); await b.close();
    b = await launch(true); await shot('liggende-vanlig', true, false); await shot('liggende-laere', true, true); await b.close();
  } finally { srv.close(); }
  console.log('bilder i ' + SH);
})().catch(e => { console.error(e); process.exit(1); });
