// v8.57 E2E grensesnitt: «Avslutt økt» krever to trykk (første gjør knappen rød, går tilbake etter 3 s), ✕ likt; rullehint «▾ mer»
// på et ark som kan rulles; liggende: panelet er en kolonne til høyre som ikke dekker bildet, og «Avslutt økt» er synlig uten rulling.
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
  const open = async (vp, teach, extra) => {
    const ctx = await b.newContext({ ...devices['iPhone 13'], viewport: vp, permissions: ['camera'] });
    await ctx.route('**/strava-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: `window.REPCAM_STRAVA={clientId:'',workerUrl:${JSON.stringify(FB)}}` }));
    await ctx.route(FB + '/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
    await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort());
    await ctx.addInitScript(e => { if (sessionStorage.seeded) return; sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Rune"}', 'repcam.lang': 'nb', 'repcam.fb.wifiOnly': '0', ...e }).forEach(([k, v]) => localStorage.setItem(k, v));
      window.DeviceMotionEvent = window.DeviceMotionEvent || function () {}; window.DeviceMotionEvent.requestPermission = () => Promise.resolve('granted'); }, { ...(teach ? { 'repcam.teach.on': '1' } : {}), ...(extra || {}) });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL0 + '#/'); await p.click('#startOkt'); await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 });
    return { ctx, p, errs };
  };
  const inView = (p, sel) => p.evaluate(s => { const b = document.querySelector(s).getBoundingClientRect(); return b.width > 0 && b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; }, sel);
  try {
    // A: stående vanlig modus – to trykk for å avslutte
    let { ctx, p, errs } = await open({ width: 390, height: 844 }, false);
    await p.waitForTimeout(1200);
    ok(await inView(p, '#finish'), 'A: «Avslutt økt» synlig uten rulling (stående)');
    await p.click('#finish'); await p.waitForTimeout(300);
    ok(await p.isVisible('#view-okt'), 'A: ett trykk avslutter ikke');
    ok(/Trykk igjen/.test(await p.textContent('#finish')) && await p.evaluate(() => document.body.classList.contains('endArmed')), 'A: knappen ber om ett trykk til (rød)');
    await p.waitForTimeout(3300);
    ok(!(await p.evaluate(() => document.body.classList.contains('endArmed'))) && (await p.textContent('#finish')) === 'Avslutt økt', 'A: går tilbake etter 3 s');
    await p.evaluate(() => { __repcam.END_CFG.ms = 60000; /* belastet CI: to klikk kan ligge >3 s fra hverandre; 3 s-tilbakefall er testet over */ window.__clk = []; document.addEventListener('click', e => __clk.push((e.target.id || e.target.tagName) + '@' + Math.round(performance.now()) + ':' + document.body.classList.contains('endArmed')), true); });
    await p.click('#close'); await p.waitForTimeout(200); ok(await p.isVisible('#view-okt'), 'A: ✕ ett trykk avslutter ikke');
    await p.click('#close'); await p.waitForFunction(() => location.hash === '#/' || location.hash === '', null, { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(300); { const vis = await p.isVisible('#view-okt'), u = p.url(); ok(!vis && /#\/?$/.test(u) , 'A: ✕ to trykk avslutter økta' + (vis || !/#\/?$/.test(u) ? ' (vis=' + vis + ' url=' + u + ' armed=' + await p.evaluate(() => document.body.classList.contains('endArmed')) + ' clk=' + JSON.stringify(await p.evaluate(() => __clk)) + ' now=' + await p.evaluate(() => Math.round(performance.now())) + ')' : '')); }
    ok(!errs.length, 'A: ingen sidefeil ' + JSON.stringify(errs)); await ctx.close();
    // B: kill switch
    ({ ctx, p } = await open({ width: 390, height: 844 }, false, { 'repcam.endConfirm': 'off' })); await p.waitForTimeout(800);
    await p.click('#finish'); await p.waitForTimeout(800); ok(!(await p.isVisible('#view-okt')), 'B: repcam.endConfirm=off: ett trykk avslutter (gammel oppførsel)'); await ctx.close();
    // C: liggende læremodus – kolonne til høyre, video ikke dekket, hovedknapp stor, Avslutt synlig
    ({ ctx, p, errs } = await open({ width: 844, height: 390 }, true));
    await p.waitForSelector('#sheet.on #teachGo', { timeout: 10000 });
    // rullehint på læremodus-arket (mange valg i liggende)
    await p.waitForTimeout(800); const sh = await p.evaluate(() => { const s = document.getElementById('sheet'); return { can: s.scrollHeight > s.clientHeight + 8, more: s.classList.contains('more'), label: getComputedStyle(s, '::after').content }; });
    ok(sh.can && sh.more && /mer/.test(sh.label), 'C: arket kan rulles og viser «▾ mer» ' + JSON.stringify(sh));
    await p.evaluate(() => { const s = document.getElementById('sheet'); s.scrollTop = s.scrollHeight; }); await p.waitForTimeout(700);
    ok(!(await p.evaluate(() => document.getElementById('sheet').classList.contains('more'))), 'C: hintet forsvinner nederst');
    await p.$eval('#sheet .exgrid button[data-ex="roing"]', x => x.click()); await p.$eval('#tAng button', x => x.click()); await p.click('#teachGo'); await p.waitForTimeout(1500);
    const g = await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const w = r('.wcard'), v = r('#v'), st = r('#teachStart'), f = r('#finish');
      return { colRight: Math.round(innerWidth - w.right), colW: Math.round(w.width), vRight: Math.round(v.right), wLeft: Math.round(w.left), startH: Math.round(st.height), finVis: f.bottom <= innerHeight && f.width > 0 }; });
    ok(g.vRight <= g.wLeft + 1, 'C: videoen ligger til venstre for panelet (dekkes ikke) ' + JSON.stringify(g));
    ok(g.startH >= 64 && g.colW <= 330, 'C: «Start sett» stor i kolonnen');
    ok(g.finVis && await inView(p, '#finish'), 'C: «Avslutt økt» synlig uten rulling (liggende)');
    ok(!errs.length, 'C: ingen sidefeil ' + JSON.stringify(errs)); await ctx.close();
  } finally { await b.close(); srv.close(); }
  if (fails.length) { console.error(fails.length + ' feil'); process.exit(1); }
  console.log('alle OK');
})().catch(e => { console.error(e); process.exit(1); });
