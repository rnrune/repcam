// v8.56 E2E: versjon og cache-busters, de tre nye telle-reglene starter i skygge, bryteren slår over, v856Log er koblet inn.
const { chromium, devices } = require('playwright-core');
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..');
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
    const boot = async (extra) => {
      const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['camera'] });
      await ctx.route('**/strava-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: `window.REPCAM_STRAVA={clientId:'',workerUrl:${JSON.stringify(FB)}}` }));
      await ctx.route(FB + '/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: /\/fb\/net\//.test(r.request().url()) ? '{"trusted":true,"nets":[]}' : '{"ok":true}' }));
      await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort());
      await ctx.addInitScript(e => { localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Rune"}', 'repcam.lang': 'nb', 'repcam.fb.wifiOnly': '0', ...e }).forEach(([k, v]) => localStorage.setItem(k, v)); }, extra || {});
      const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
      await p.goto(URL0 + '#/', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.waitForFunction(() => window.__repcam && window.__repcam.APP_VERSION, { timeout: 30000 });
      return { ctx, p, errs };
    };
    const a = await boot();
    const v = await a.p.evaluate(() => ({ app: __repcam.APP_VERSION, src: [...document.querySelectorAll('script[src],link[rel=stylesheet]')].map(el => el.src || el.href).filter(u => /(?:app|reps|store|style|i18n|rest|bar|plate|camera|strava|wake|feedback)/.test(u)).map(u => u.split('?')[1] || '') }));
    ok(parseFloat(v.app) >= 8.56, 'APP_VERSION ≥ 8.56: ' + v.app);
    ok(v.src.length >= 12 && v.src.every(q => q === 'v=' + v.app), 'cache-busters ?v=' + v.app + ' på ' + v.src.length + ' filer: ' + JSON.stringify(v.src));
    const modes = await a.p.evaluate(() => ({ u: window.Reps.UPRIGHT_EDGE_CFG.mode, s: window.Reps.SLOW_DOWN_CFG.mode, t: window.Reps.TYP_AMP_CFG.mode, log: /v856Log/.test(String(window.__repcam && document.documentElement && true) && (window.__repcam ? '1' : '')) }));
    // v856Log lives in clip-meta builder; check it is in the loaded app.js source via a fetch
    const srcHas = await a.p.evaluate(async () => { const t = await (await fetch('app.js')).text(); return t.includes('v856Log:') && t.includes("['uprightEdge'") && t.includes("['slowDown'") && t.includes("['typAmp'"); });
    ok(modes.u === 'shadow' && modes.s === 'shadow' && modes.t === 'shadow', 'standard er skygge: ' + JSON.stringify(modes));
    ok(srcHas, 'app.js inneholder v856Log og de tre bryterne');
    await a.ctx.close();
    const on = await boot({ 'repcam.uprightEdge': 'on', 'repcam.slowDown': 'off', 'repcam.typAmp': 'shadow' });
    const sw = await on.p.evaluate(() => ({ u: window.Reps.UPRIGHT_EDGE_CFG.mode, s: window.Reps.SLOW_DOWN_CFG.mode, t: window.Reps.TYP_AMP_CFG.mode }));
    ok(sw.u === 'on' && sw.s === 'off' && sw.t === 'shadow', 'brytere off/shadow/on treffer: ' + JSON.stringify(sw));
    await on.ctx.close();
  } finally { await b.close(); srv.close(); }
  if (fails.length) { console.error(fails.length + ' feil'); process.exit(1); }
  console.log('alle OK');
})().catch(e => { console.error(e); process.exit(1); });
