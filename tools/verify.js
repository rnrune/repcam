#!/usr/bin/env node
// Newrun Lift verification CLI. See tools/README.md.
//   node tools/verify.js doctor
//   node tools/verify.js replay <caseId...> | --tier core|worst|pass|excluded
//   node tools/verify.js app <caseId|clip.y4m> [--url URL] [--secs N] [--dry-run]
//   node tools/verify.js ui [--url URL]   (screenshots of Hjem + Historikk with seeded sessions)
//   node tools/verify.js camera [--url URL]   (v8.33 camera position picker + per-set angle override)
//   node tools/verify.js gate [--base REF] [--hz 30] [--plate off|shadow|on]   (v8.43 push gate: --all for REF's reps.js vs working tree, same manifest; any clip worse → exit 1)
const fs = require('fs'), path = require('path'), cp = require('child_process'), http = require('http');
const ROOT = path.join(__dirname, '..'), TEST = '/workspace/repcam-test', OUT = '/workspace/repcam-shots/verify/';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const argv = process.argv.slice(2), cmd = argv[0], flag = (n, d) => { const i = argv.indexOf(n); return i < 0 ? d : (argv[i + 1] ?? true); };
const has = n => argv.includes(n), pos = argv.slice(1).filter((a, i, A) => !a.startsWith('--') && !(A[i - 1] || '').startsWith('--'));
// v8.53: all landmark data, eval/real and the y4m fake-camera clips were deleted on purpose (Rune 30.11: «Slett det vi har»), so the
// app learns from fresh teach-mode clips. Data-dependent commands report SKIP (exit 0) until new data exists instead of crashing.
const HAS_EVAL = fs.existsSync(path.join(ROOT, 'eval/real/run.js')) && fs.existsSync(path.join(ROOT, 'eval/real/manifest.json'));
const skipNoData = what => { console.log(`SKIP ${what}: ingen strekdata ennå (eval/real slettet 30.11). Kjør enhetstester + tests/e2e-teach.js.`); process.exit(0); };
const fakeFile = f => fs.existsSync(f) ? ['--use-file-for-fake-video-capture=' + f] : []; // v8.53: y4m deleted -> Chrome's built-in fake camera
const pw = () => { try { return require('playwright-core'); } catch { return require(path.join(TEST, 'node_modules/playwright-core')); } };

function doctor() {
  const chk = [], c = (ok, m) => { chk.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + m); };
  c(+process.versions.node.split('.')[0] >= 18, 'node ' + process.version);
  let p = null; try { p = pw(); } catch {} c(!!p, 'playwright-core');
  c(fs.existsSync(CHROME), 'chrome ' + CHROME);
  for (const y of ['rune-bench.y4m', 'rune-pullups.y4m']) if (fs.existsSync(path.join(TEST, y))) c(true, 'fake camera ' + y); else console.log('skip fake camera ' + y + ' (deleted 30.11; y4m commands unavailable)');
  if (HAS_EVAL) { const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval/real/manifest.json')));
    const miss = man.filter(e => !fs.existsSync(path.join(ROOT, 'eval/real', (e.lm || e.id) + '.lm.json')));
    c(!miss.length, `eval/real: ${man.length} cases, landmarks ${miss.length ? 'missing ' + miss.map(e => e.id) : 'all present'}`); }
  else console.log('skip eval/real: no landmark data yet (deleted 30.11) — replay/gate report SKIP');
  const v = (fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8').match(/APP_VERSION = '([\d.]+)'/) || [])[1];
  const iv = [...new Set(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/\?v=[\d.]+/g))];
  c(iv.length === 1 && iv[0] === '?v=' + v, `APP_VERSION ${v}, index.html cache-bust ${iv}`);
  try { fs.mkdirSync(OUT, { recursive: true }); fs.accessSync(OUT, fs.constants.W_OK); c(true, 'output ' + OUT); } catch { c(false, 'output ' + OUT); }
  const st = cp.spawnSync('git', ['-C', ROOT, 'status', '--porcelain'], { encoding: 'utf8' }).stdout.trim();
  console.log('info git: ' + (st ? st.split('\n').length + ' uncommitted change(s)' : 'clean'));
  process.exit(chk.every(Boolean) ? 0 : 1);
}

function replay() {
  if (!HAS_EVAL) skipNoData('replay');
  const R = require(path.join(ROOT, 'eval/real/run.js')), tier = flag('--tier', null);
  const man = R.man().filter(e => tier ? e.tier === tier : pos.includes(e.id) || pos.some(p => e.id.startsWith(p)));
  if (!man.length) { console.error('no cases match ' + (tier || pos.join(' '))); process.exit(2); }
  let ok = 0;
  for (const e of man) {
    const d = R.load(e.lm || e.id), data = e.win ? { ...d, frames: d.frames.filter(a => a[0] >= e.win[0] && a[0] <= e.win[1]) } : d;
    const r = R.replay(data, 10), good = e.exercise ? r.ex === e.exercise && r.reps === e.gt && r.kg === e.kg : r.reps < 2; if (good) ok++; // same rule as eval/real/run.js
    console.log(`${good ? 'PASS' : 'FAIL'} ${e.id} [${e.tier}] truth ${e.exercise || 'none'} ${e.gt} | pred ${r.ex || 'none'} ${r.reps} @${r.kg} kg | reps at ${r.times.join(', ')}`);
  }
  console.log(`${ok}/${man.length} exact`); process.exit(ok === man.length ? 0 : 1);
}

function serve() { // tiny static server for the repo (no deps)
  const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.task': 'application/octet-stream' };
  const s = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  return new Promise(res => s.listen(0, '127.0.0.1', () => res(s)));
}

async function app() {
  const target = pos[0]; if (!target) { console.error('usage: app <caseId|clip.y4m>'); process.exit(2); }
  const isY4m = /\.y4m$/.test(target), y4m = isY4m ? (fs.existsSync(target) ? target : path.join(TEST, target)) : path.join(TEST, 'rune-bench.y4m');
  if (!isY4m && !HAS_EVAL) skipNoData('app <caseId>'); if (!fs.existsSync(y4m)) { console.log('SKIP app: fake camera ' + y4m + ' missing (deleted 30.11)'); process.exit(0); }
  let e = null; if (!isY4m) { const R = require(path.join(ROOT, 'eval/real/run.js')); e = R.man().find(x => x.id === target || x.id.startsWith(target)); if (!e) { console.error('unknown case ' + target); process.exit(2); } }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19), tag = (e ? e.id : path.basename(y4m, '.y4m')) + '-' + stamp;
  if (has('--dry-run')) { console.log(`dry-run: would serve ${flag('--url', 'local repo')} with fake camera ${y4m}${e ? ', feed landmarks of ' + e.id : ''}, write ${OUT}${tag}.png/.json. Uses a throwaway browser profile; nothing is uploaded (feedback upload disabled).`); return; }
  fs.mkdirSync(OUT, { recursive: true });
  const srv = flag('--url', null) ? null : await serve(), URL0 = flag('--url', null) || `http://127.0.0.1:${srv.address().port}/`;
  const { chromium, devices } = pw(), errs = [];
  const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...fakeFile(y4m), '--enable-unsafe-swiftshader'] });
  try {
    const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['camera'] });
    // throwaway profile: onboarded, Norwegian, short autosave for camera clips, feedback off; virtual clock so landmark replay can run faster than real time
    await ctx.addInitScript(([as]) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Verify"}', 'repcam.lang': 'nb', 'repcam.feedback': '0', 'repcam.autosaveMs': as }).forEach(([k, v]) => localStorage.setItem(k, v)); }
      const rn = Date.now; window.__vt = 0; Date.now = () => rn() + window.__vt; }, [isY4m ? '4000' : '9000']);
    await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort()); // never upload feedback / touch Strava
    const shadow = []; const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); else if (/^\[(bar|rest)Shadow\]/.test(m.text())) shadow.push(m.text()); });
    await p.goto(URL0); await p.waitForSelector('#view-home.on', { timeout: 20000 }).catch(async x => { await p.screenshot({ path: OUT + 'fail.png' }); throw new Error('home not shown: ' + errs.join(' | ') + ' hash=' + await p.evaluate(() => location.hash)); }); await p.click('#startOkt');
    await p.waitForSelector('#start', { state: 'hidden', timeout: 120000 });
    if (e) { // feed the case's landmarks straight into the app pipeline (same frames the eval replays), virtual time
      await p.evaluate(() => window.__repcam.stopLoop());
      const d = require(path.join(ROOT, 'eval/real/run.js')).load(e.lm || e.id), fr = e.win ? d.frames.filter(a => a[0] >= e.win[0] && a[0] <= e.win[1]) : d.frames;
      await p.evaluate(({ fr, asp }) => { const t0 = fr[0][0], w0 = performance.now(), d0 = Date.now(); const S = window.__repcam;
        for (const a of fr) { const t = a[0] - t0; window.__vt += Math.max(0, d0 + t * 1000 - Date.now());
          const lm = a.length > 3 ? Array.from({ length: 33 }, (_, i) => ({ x: a[1 + 3 * i], y: a[2 + 3 * i], z: 0, visibility: a[3 + 3 * i] })) : undefined;
          S.processFrame(lm, w0 + t * 1000, asp, null); }
        for (let k = 0; k < 120; k++) { window.__vt += 100; S.processFrame(undefined, w0 + (fr.at(-1)[0] - t0) * 1000 + 100 * (k + 1), asp, null); } // 12 s of nothing → autosave
      }, { fr, asp: d.w / d.h });
    } else await p.waitForSelector('#toast.on', { timeout: +flag('--secs', 60) * 1000 }).catch(() => {});
    await p.waitForTimeout(500);
    const st = await p.evaluate(() => ({ version: window.__repcam.APP_VERSION, chip: document.getElementById('exName')?.textContent, repsShown: document.getElementById('reps')?.textContent, toast: document.getElementById('toast').classList.contains('on') ? document.getElementById('toastTx').textContent : null, sets: JSON.parse(localStorage.getItem('repcam.sets') || '[]') }));
    const proof = { tool: 'tools/verify.js app', at: new Date().toISOString(), url: URL0, input: e ? { case: e.id, tier: e.tier, truth: { exercise: e.exercise, reps: e.gt } } : { y4m }, ...st, shadowLogs: shadow, pageErrors: errs };
    await p.screenshot({ path: OUT + tag + '.png' }); fs.writeFileSync(OUT + tag + '.json', JSON.stringify(proof, null, 1));
    console.log(`app ${st.version} · sets logged: ${st.sets.map(s => `${s.exercise} ${s.reps}×${s.kg}`).join(', ') || 'none'} · toast: ${st.toast || '-'}${e ? ` · truth ${e.exercise || 'none'} ${e.gt}` : ''} · errors ${errs.length}`);
    for (const l of shadow) console.log('log ' + l.slice(0, 300));
    console.log('proof ' + OUT + tag + '.png / .json');
  } finally { await b.close(); srv?.close(); }
}

async function ui() { // screenshots of Hjem + Historikk with a seeded history (collapsed and one card opened)
  if (has('--dry-run')) { console.log('dry-run: would screenshot Hjem/Historikk to ' + OUT); return; }
  fs.mkdirSync(OUT, { recursive: true });
  const srv = flag('--url', null) ? null : await serve(), URL0 = flag('--url', null) || `http://127.0.0.1:${srv.address().port}/`;
  const { chromium, devices } = pw(), b = await chromium.launch({ executablePath: CHROME, headless: true }), errs = [];
  try {
    const now = Date.now(), iso = x => new Date(x).toISOString(), sets = [], sess = [];
    const add = (id, h, list) => { const t0 = now - h * 3600e3; list.forEach((r, i) => sets.push({ exercise: r[2], reps: r[0], kg: r[1], timestamp: iso(t0 + i * 240e3), sessionId: id })); sess.push({ id, start: iso(t0 - 300e3), end: iso(t0 + list.length * 240e3) }); };
    add('s-today', 1.5, [[8, 100, 'knebøy'], [8, 100, 'knebøy'], [8, 100, 'knebøy'], [9, 100, 'halvmark'], [9, 100, 'halvmark'], [20, 15, 'vsitup']]);
    add('s-2', 50, [[12, 100, 'benkpress'], [10, 100, 'benkpress'], [6, 0, 'pullups'], [10, 30, 'roing']]);
    add('s-3', 98, [[16, 70, 'bulgarsk'], [16, 70, 'bulgarsk'], [12, 0, 'dips']]);
    const seed = { 'repcam.sets': JSON.stringify(sets), 'repcam.sessions': JSON.stringify(sess), 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Rune"}', 'repcam.lang': 'nb' };
    const ctx = await b.newContext({ ...devices['iPhone 13'] });
    await ctx.addInitScript(d => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); for (const k in d) localStorage.setItem(k, d[k]); } }, seed);
    const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
    const shot = async n => { const f = OUT + 'ui-' + n + '.png'; await p.screenshot({ path: f, fullPage: true }); console.log('shot ' + f); };
    await p.goto(URL0); await p.waitForSelector('#view-home.on'); await p.waitForTimeout(400); await shot('hjem');
    await p.click('#todayList details.sess > summary'); await p.waitForTimeout(300); await shot('hjem-open');
    await p.goto(URL0 + '#/historikk'); await p.waitForSelector('#view-historikk.on'); await p.waitForTimeout(400); await shot('historikk');
    await p.click('#histList details.sess[data-sid="s-2"] > summary'); await p.waitForTimeout(300); await shot('historikk-open');
    console.log('page errors: ' + (errs.join(' | ') || 'none'));
  } finally { await b.close(); srv?.close(); }
}

// v8.17: app switch / resume proof. Starts a workout on a fake camera, then simulates what iOS does on an app switch:
// visibility hidden + pagehide, the camera track killed, the viewport rotated/resized while hidden, then visible + pageshow.
// Checks that #stage, <video> and <canvas> fill the viewport again (and the video content covers it) and screenshots before/after.
async function resume() {
  if (has('--dry-run')) { console.log('dry-run: would screenshot before/after a simulated app switch to ' + OUT); return; }
  fs.mkdirSync(OUT, { recursive: true });
  const y4m = path.join(TEST, pos[0] || 'rune-bench.y4m'), stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const srv = flag('--url', null) ? null : await serve(), URL0 = flag('--url', null) || `http://127.0.0.1:${srv.address().port}/`;
  const { chromium, devices } = pw(), errs = [];
  const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...fakeFile(y4m), '--enable-unsafe-swiftshader'] });
  try {
    const dev = devices['iPhone 13'], ctx = await b.newContext({ ...dev, permissions: ['camera'] });
    await ctx.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Verify"}', 'repcam.lang': 'nb', 'repcam.feedback': '0' }).forEach(([k, v]) => localStorage.setItem(k, v)); }
      let vis = 'visible'; Object.defineProperty(document, 'visibilityState', { get: () => vis, configurable: true }); Object.defineProperty(document, 'hidden', { get: () => vis !== 'visible', configurable: true });
      window.__setVis = x => { vis = x; document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event(x === 'visible' ? 'pageshow' : 'pagehide')); }; });
    await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort());
    const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
    await p.goto(URL0); await p.waitForSelector('#view-home.on', { timeout: 20000 }); await p.click('#startOkt');
    await p.waitForSelector('#start', { state: 'hidden', timeout: 120000 }); await p.waitForTimeout(1500);
    const measure = () => p.evaluate(() => { const r = id => { const b = document.getElementById(id).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
      const v = document.getElementById('v'), W = innerWidth, H = innerHeight, vb = v.getBoundingClientRect(), fit = getComputedStyle(v).objectFit;
      const k = (fit === 'cover' ? Math.max : Math.min)(vb.width / (v.videoWidth || 1), vb.height / (v.videoHeight || 1)); // rendered video content size
      const cw = v.videoWidth * k, ch = v.videoHeight * k;
      return { viewport: [W, H], stage: r('stage'), video: r('v'), canvas: r('c'), objectFit: fit, stream: [v.videoWidth, v.videoHeight], canvasPx: [document.getElementById('c').width, document.getElementById('c').height],
        contentCovers: fit === 'cover' ? cw >= vb.width - 1 && ch >= vb.height - 1 : Math.abs(cw - vb.width) < 2 || Math.abs(ch - vb.height) < 2, /* v8.49 fullFrame: contain = the whole frame fills one axis */ fills: ['stage', 'v', 'c'].every(id => { const b = document.getElementById(id).getBoundingClientRect(); return Math.abs(b.width - W) < 2 && Math.abs(b.height - H) < 2 && Math.abs(b.left) < 2 && Math.abs(b.top) < 2; }) }; });
    const before = await measure(); await p.screenshot({ path: OUT + `resume-before-${stamp}.png` }); await p.evaluate(() => { window.__vPrev = window.__repcam.video(); });
    // v8.36: several app switches in a row (Rune: the frame came back on the 2nd switch). Odd cycles: iOS kills the camera and the
    // viewport rotates while away; even cycles: camera kept alive. Each cycle must end with the CURRENT stream re-bound (fitLog did).
    const cycles = +flag('--cycles', 3) || 3, per = []; let after = null;
    for (let k = 1; k <= cycles; k++) {
      const kill = k % 2 === 1, t0 = await p.evaluate(() => Date.now());
      await p.evaluate(kill => { window.__setVis('hidden'); if (kill) document.getElementById('v').srcObject?.getVideoTracks().forEach(t => t.stop()); }, kill);
      if (kill) { await p.setViewportSize({ width: dev.viewport.height, height: dev.viewport.width }); await p.waitForTimeout(300); await p.setViewportSize(dev.viewport); }
      await p.waitForTimeout(200); await p.evaluate(() => window.__setVis('visible')); await p.waitForTimeout(3600);
      after = await measure(); await p.screenshot({ path: OUT + `resume-after${k}-${stamp}.png` });
      if (k === 1) await p.evaluate(() => { window.__v0 = window.__repcam.video(); });
      const fl = await p.evaluate(t0 => ({ did: window.__repcam.fitLog.filter(x => x.t >= t0 && x.did).length, pending: window.__repcam.fitPending(), newVideo: window.__repcam.video() !== window.__vPrev, videos: document.querySelectorAll('#stage video').length, diag: window.__repcam.fitDiag.slice(-1)[0] || null }), t0);
      await p.evaluate(() => { window.__vPrev = window.__repcam.video(); });
      per.push({ cycle: k, cameraKilled: kill, fills: after.fills, contentCovers: after.contentCovers, stream: after.stream, rebinds: fl.did, pending: fl.pending, newVideo: fl.newVideo, videos: fl.videos, diag: fl.diag, ok: after.fills && after.contentCovers && after.stream[0] > 0 && fl.did > 0 && !fl.pending && fl.newVideo && fl.videos === 1 && !!fl.diag });
    }
    await p.screenshot({ path: OUT + `resume-after-${stamp}.png` });
    const ok = before.fills && per.every(x => x.ok) && !errs.length; console.log(JSON.stringify(per));
    const proof = { tool: 'tools/verify.js resume', at: new Date().toISOString(), version: await p.evaluate(() => window.__repcam.APP_VERSION), before, after, cycles: per, ok, pageErrors: errs };
    fs.writeFileSync(OUT + `resume-${stamp}.json`, JSON.stringify(proof, null, 1));
    console.log(JSON.stringify({ before, after }, null, 0)); console.log(`${ok ? 'PASS' : 'FAIL'} resume · proof ${OUT}resume-{before,after}-${stamp}.png / resume-${stamp}.json`);
    process.exitCode = ok ? 0 : 1;
  } finally { await b.close(); srv?.close(); }
}

// v8.18: upload safety net proof. A clip is queued while the upload HANGS (no response; v8.18 times it out), the «⇡ n» badge shows it is
// kept locally; then the Worker recovers, the queue drains on the 'online' event, the badge disappears and the local blob is dropped.
async function queue() {
  if (has('--dry-run')) { console.log('dry-run: would simulate a failed then recovered feedback upload, screenshots to ' + OUT); return; }
  fs.mkdirSync(OUT, { recursive: true }); const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const srv = await serve(), URL0 = `http://127.0.0.1:${srv.address().port}/`, { chromium, devices } = pw(), errs = [], got = [];
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    const ctx = await b.newContext({ ...devices['iPhone 13'] }); let up = false; const netIp = { v: '84.20.1.5' }, netTrusted = new Map(); /* v8.29 mock: public IP → trusted */
    await ctx.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Verify"}', 'repcam.lang': 'nb', 'repcam.fb.on': '1', 'repcam.teach.on': '1', 'repcam.fb.netTest': 'wifi' }).forEach(([k, v]) => localStorage.setItem(k, v)); } });
    await ctx.route(u => /workers\.dev|dropbox|strava\.com/i.test(u.hostname), r => { const u = r.request().url(); if (!/\/fb\//.test(u)) return r.abort(); if (/\/fb\/net\//.test(u)) { const b = JSON.parse(r.request().postData() || '{}'), h = 'h' + netIp.v, w = u.replace(/.*\/fb\/net\//, ''); if (w === 'trust') netTrusted.set(h, b.label || 'Wifi'); if (w === 'forget') for (const k of [...netTrusted.keys()]) if (k.slice(0, 12) === b.id) netTrusted.delete(k); const nets = [...netTrusted].map(([k, l]) => ({ id: k.slice(0, 12), label: l, added: '2026-10-31', current: k === h })); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(w === 'check' ? { trusted: netTrusted.has(h), label: netTrusted.get(h) || null } : { ok: true, nets }) }); } if (!up) return; /* v8.18: never answer = a hung upload (as on iOS); the app must time out and keep the clip */ got.push(u.replace(/.*\/fb\//, '')); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
    const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
    await p.goto(URL0); await p.waitForSelector('#view-home.on', { timeout: 20000 });
    await p.evaluate(async () => { const S = window.__repcam; Feedback.QUEUE_CFG.timeoutMs = 1500; Feedback.QUEUE_CFG.minBps = 1e12; await S.fbQueue().add({ id: 'verifyclip01', setTs: new Date().toISOString(), blob: new Blob([new Uint8Array(200000)], { type: 'video/mp4' }), mime: 'video/mp4', meta: { id: 'verifyclip01' }, label: { kind: 'implicit' }, created: Date.now() }); await S.fbUpload(true); });
    await p.waitForTimeout(300);
    const st1 = await p.evaluate(async () => ({ stats: await window.__repcam.fbQueue().stats(), badge: document.getElementById('fbPendHome').textContent }));
    await p.screenshot({ path: OUT + `queue-failed-${stamp}.png` });
    // reload (app killed by iOS): the clip must still be there
    await p.reload(); await p.waitForSelector('#view-home.on'); await p.waitForTimeout(2500);
    const st2 = await p.evaluate(async () => ({ stats: await window.__repcam.fbQueue().stats(), badge: document.getElementById('fbPendHome').textContent }));
    up = true; await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForTimeout(1500);
    const st3 = await p.evaluate(async () => ({ stats: await window.__repcam.fbQueue().stats(), badge: document.getElementById('fbPendHome').textContent }));
    await p.screenshot({ path: OUT + `queue-recovered-${stamp}.png` });
    // v8.29 wifi rule: learned trusted networks (iOS: connection.type unknown) + connection.type where present; «Send nå» always sends
    const add = id => p.evaluate(async id => { await window.__repcam.fbQueue().add({ id, setTs: new Date().toISOString(), blob: new Blob([new Uint8Array(1000)], { type: 'video/mp4' }), mime: 'video/mp4', meta: { id }, label: { kind: 'implicit' }, created: Date.now() }); }, id);
    const trig = () => p.evaluate(async () => { await window.__repcam.fbUpload(true); });
    const pend = () => p.evaluate(async () => (await window.__repcam.fbQueue().stats()).pending);
    const setNet = v => p.evaluate(v => localStorage.setItem('repcam.fb.netTest', v), v);
    const prof = async () => { await p.goto(URL0 + '#/profil'); await p.waitForSelector('#fbAny', { timeout: 10000 }); await p.waitForTimeout(400); };
    const txt = sel => p.evaluate(s => (document.querySelector(s) || {}).textContent || '', sel);
    const W = {}, up0 = () => got.filter(u => /^clip\//.test(u)).length; let c0;
    await setNet('unknown'); netIp.v = '84.20.1.5'; c0 = up0(); await add('wificlip01'); await trig(); await p.waitForTimeout(300);
    W.untrusted = { pending: await pend(), clips: up0() - c0, badgeTitle: await p.evaluate(() => document.getElementById('fbPendHome').title) };
    await p.reload(); await p.waitForSelector('#view-home.on'); await p.waitForTimeout(2500); W.untrustedAfterReload = { pending: await pend(), clips: up0() - c0 };
    await prof(); W.profile = { anyNetChecked: await p.isChecked('#fbAny'), now: await txt('#fbNetNow'), wait: await txt('#fbWifiWait'), nets: await txt('#fbNets') };
    await p.screenshot({ path: OUT + `queue-wifiwait-${stamp}.png`, fullPage: true });
    await p.click('#fbSend'); await p.waitForTimeout(1200); W.manual = { pending: await pend(), clips: up0() - c0, offer: !!(await p.$('#fbRemember')) };
    await p.click('#fbRemember'); await p.waitForTimeout(800); W.remembered = { trustedHashes: netTrusted.size, nets: await txt('#fbNets'), now: await txt('#fbNetNow') };
    await p.screenshot({ path: OUT + `queue-trusted-${stamp}.png`, fullPage: true });
    c0 = up0(); await add('wificlip02'); await trig(); await p.waitForTimeout(800); W.trustedAuto = { pending: await pend(), clips: up0() - c0 };
    netIp.v = '84.20.9.9'; c0 = up0(); await add('wificlip03'); await trig(); await p.waitForTimeout(500); W.ipChanged = { pending: await pend(), clips: up0() - c0 };
    netIp.v = '84.20.1.5'; await trig(); await p.waitForTimeout(800); W.backHome = { pending: await pend(), clips: up0() - c0 };
    await setNet('cellular'); c0 = up0(); await add('wificlip04'); await trig(); await p.waitForTimeout(500); W.cellularType = { pending: await pend(), clips: up0() - c0 };
    await setNet('wifi'); await trig(); await p.waitForTimeout(800); W.wifiType = { pending: await pend(), clips: up0() - c0 };
    await setNet('cellular'); await prof(); await p.click('#fbAny'); c0 = up0(); await add('wificlip05'); await trig(); await p.waitForTimeout(800);
    W.anyNet = { wifiOnly: await p.evaluate(() => localStorage.getItem('repcam.fb.wifiOnly')), pending: await pend(), clips: up0() - c0 };
    await p.evaluate(() => localStorage.setItem('repcam.fb.wifiOnly', '1')); await setNet('unknown'); await prof(); await p.click('.fbForget'); await p.waitForTimeout(600);
    c0 = up0(); await add('wificlip06'); await trig(); await p.waitForTimeout(500); W.forgotten = { trustedHashes: netTrusted.size, pending: await pend(), clips: up0() - c0 };
    const wOk = W.untrusted.pending === 1 && W.untrusted.clips === 0 && /venter på kjent wifi/.test(W.untrusted.badgeTitle) && W.untrustedAfterReload.pending === 1 && W.untrustedAfterReload.clips === 0
      && !W.profile.anyNetChecked && /ukjent nett/.test(W.profile.now) && /Send nå for å sende likevel/.test(W.profile.wait)
      && W.manual.pending === 0 && W.manual.clips === 1 && W.manual.offer && W.remembered.trustedHashes === 1 && /kjent wifi/.test(W.remembered.now)
      && W.trustedAuto.pending === 0 && W.trustedAuto.clips === 1 && W.ipChanged.pending === 1 && W.ipChanged.clips === 0 && W.backHome.pending === 0 && W.backHome.clips === 1
      && W.cellularType.pending === 1 && W.cellularType.clips === 0 && W.wifiType.pending === 0 && W.wifiType.clips === 1
      && W.anyNet.wifiOnly === '0' && W.anyNet.pending === 0 && W.anyNet.clips === 1 && W.forgotten.trustedHashes === 0 && W.forgotten.pending === 1 && W.forgotten.clips === 0;
    const ok = wOk && st1.stats.pending === 1 && st1.badge.includes('1') && st2.stats.pending === 1 && st3.stats.pending === 0 && st3.stats.bytes === 0 && !st3.badge && got.length === 3 + 3 * 5 && !errs.length;
    const proof = { tool: 'tools/verify.js queue', at: new Date().toISOString(), failed: st1, afterReload: st2, recovered: st3, wifi: W, uploads: got, ok, pageErrors: errs };
    fs.writeFileSync(OUT + `queue-${stamp}.json`, JSON.stringify(proof, null, 1));
    console.log(JSON.stringify(proof)); console.log(`${ok ? 'PASS' : 'FAIL'} queue · proof ${OUT}queue-{failed,recovered}-${stamp}.png / queue-${stamp}.json`); process.exitCode = ok ? 0 : 1;
  } finally { await b.close(); srv.close(); }
}

// v8.18: «Oppdater i Strava» proof with Strava fully MOCKED (no request leaves the box; real activities are never touched).
// Case A: stored activityId → confirm → one PUT /activities/{id} with the merged description (watch text kept), no POST.
// Case B: no stored id, nothing overlapping → «create?» dialog shown (cancelled here) → nothing written.
async function stravaup() {
  if (has('--dry-run')) { console.log('dry-run: would test Oppdater i Strava against a mocked Strava API'); return; }
  fs.mkdirSync(OUT, { recursive: true }); const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const srv = await serve(), URL0 = `http://127.0.0.1:${srv.address().port}/`, { chromium, devices } = pw(), errs = [], calls = [];
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    const now = Date.now(), iso = x => new Date(x).toISOString(), t0 = now - 3 * 3600e3;
    const sets = [[12, 70, 'skråbenk'], [10, 70, 'skråbenk'], [12, 0, 'dips'], [12, 30, 'curl']].map((r, i) => ({ exercise: r[2], reps: r[0], kg: r[1], timestamp: iso(t0 + (i + 1) * 300e3), sessionId: 'sA' }));
    const sets2 = [{ exercise: 'pullups', reps: 8, kg: 0, timestamp: iso(t0 - 86400e3), sessionId: 'sB' }];
    const seed = { 'repcam.sets': JSON.stringify([...sets, ...sets2]), 'repcam.sessions': JSON.stringify([{ id: 'sA', start: iso(t0), end: iso(t0 + 1500e3) }, { id: 'sB', start: iso(t0 - 86400e3 - 300e3), end: iso(t0 - 86400e3 + 300e3) }]),
      'repcam.onboarded': '1', 'repcam.profile': '{"name":"Rune"}', 'repcam.lang': 'nb',
      'repcam.strava.tok': JSON.stringify({ access_token: 'MOCK', refresh_token: 'MOCK', expires_at: Math.floor(now / 1000) + 6 * 3600, athlete: 'Rune' }),
      'repcam.strava.queue': JSON.stringify([{ id: 'sA', start: iso(t0), end: iso(t0 + 1500e3), sets: [], status: 'created', activityId: '111', at: now }]) };
    const ctx = await b.newContext({ ...devices['iPhone 13'] });
    await ctx.addInitScript(d => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); for (const k in d) localStorage.setItem(k, d[k]); } }, seed);
    await ctx.route(u => /strava\.com|workers\.dev|dropbox/i.test(u.hostname), r => { const q = r.request(), u = new URL(q.url()); calls.push(q.method() + ' ' + u.pathname + u.search + (q.method() === 'PUT' ? ' ' + q.postData() : ''));
      if (!/strava\.com$/.test(u.hostname)) return r.abort();
      if (q.method() === 'GET' && u.pathname.endsWith('/activities/111')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 111, name: 'Styrke (Newrun Lift)', description: 'Godt pass!\n\n— Newrun Lift —\ngammel blokk' }) });
      if (q.method() === 'PUT') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":111}' });
      if (u.pathname.endsWith('/athlete/activities')) return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return r.fulfill({ status: 404, body: '{}' }); });
    const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
    await p.goto(URL0 + '#/historikk'); await p.waitForSelector('#view-historikk.on'); await p.waitForTimeout(500);
    await p.click('#histList details.sess[data-sid="sA"] > summary'); await p.waitForTimeout(200);
    await p.click('[data-supd="sA"]'); await p.waitForSelector('#dYes', { timeout: 5000 }); await p.waitForTimeout(300);
    const dlgA = await p.evaluate(() => document.querySelector('.sheet.on')?.innerText); await p.screenshot({ path: OUT + `stravaup-confirm-${stamp}.png` });
    await p.click('#dYes'); await p.waitForTimeout(800); await p.screenshot({ path: OUT + `stravaup-done-${stamp}.png` });
    const putsA = calls.filter(c => c.startsWith('PUT')), postsA = calls.filter(c => c.startsWith('POST'));
    await p.click('#histList details.sess[data-sid="sB"] > summary'); await p.waitForTimeout(200);
    await p.click('[data-supd="sB"]'); await p.waitForSelector('#dYes', { timeout: 5000 }); await p.waitForTimeout(300);
    const dlgB = await p.evaluate(() => document.querySelector('.sheet.on')?.innerText); await p.screenshot({ path: OUT + `stravaup-none-${stamp}.png` }); await p.click('#dNo'); await p.waitForTimeout(300);
    const desc = putsA[0] ? JSON.parse(putsA[0].slice(putsA[0].indexOf(' {') + 1)).description : '';
    const ok = putsA.length === 1 && /\/activities\/111 /.test(putsA[0]) && desc.startsWith('Godt pass!') && /Skråbenk: 12 × 70 kg/i.test(desc) && !/gammel blokk/.test(desc) && !postsA.length && /Opprette/.test(dlgB || '') && calls.filter(c => c.startsWith('PUT')).length === 1 && !errs.length;
    const proof = { tool: 'tools/verify.js stravaup', at: new Date().toISOString(), confirmText: dlgA, noneText: dlgB, calls, description: desc, ok, pageErrors: errs };
    fs.writeFileSync(OUT + `stravaup-${stamp}.json`, JSON.stringify(proof, null, 1)); console.log(JSON.stringify(proof, null, 1));
    console.log(`${ok ? 'PASS' : 'FAIL'} stravaup · proof ${OUT}stravaup-{confirm,done,none}-${stamp}.png / stravaup-${stamp}.json`); process.exitCode = ok ? 0 : 1;
  } finally { await b.close(); srv.close(); }
}

// v8.20 «Bekreft usikkert sett»: the set toast shows ✓/✗ for an uncertain set. ✗ removes the set, ✓ keeps it, with repcam.confirmOff=1 no buttons.
async function confirm() {
  fs.mkdirSync(OUT, { recursive: true }); const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const srv = await serve(), URL0 = `http://127.0.0.1:${srv.address().port}/`, { chromium, devices } = pw(), errs = [];
  const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...fakeFile(path.join(TEST, 'rune-bench.y4m')), '--enable-unsafe-swiftshader'] });
  try {
    const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['camera'] });
    await ctx.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Verify"}', 'repcam.lang': 'nb' }).forEach(([k, v]) => localStorage.setItem(k, v)); } });
    await ctx.route(u => /workers\.dev|dropbox|strava\.com/i.test(u.hostname), r => r.abort());
    const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
    await p.goto(URL0); await p.waitForSelector('#view-home.on', { timeout: 20000 }); await p.click('#startOkt'); await p.waitForSelector('#start', { state: 'hidden', timeout: 120000 }); await p.evaluate(() => window.__repcam.stopLoop());
    const add = n => p.evaluate(n => { const S = window.__repcam, r = S.store.addSet({ exercise: 'roing', reps: n, kg: 30 }); S.showToast('Lagret: Roing · ' + n + ' × 30 kg · Var dette et sett?', r.timestamp, true); return r.timestamp; }, n);
    const vis = () => p.evaluate(() => ['tYes', 'tNo'].map(i => getComputedStyle(document.getElementById(i)).display !== 'none'));
    const n = () => p.evaluate(() => window.__repcam.store.sets().length);
    const t1 = await add(2); await p.waitForTimeout(200); const v1 = await vis(); await p.screenshot({ path: OUT + `confirm-ask-${stamp}.png` });
    await p.click('#tNo'); await p.waitForTimeout(200); const n1 = await n(), gone = await p.evaluate(t => !window.__repcam.store.sets().some(s => s.timestamp === t), t1);
    await p.screenshot({ path: OUT + `confirm-removed-${stamp}.png` });
    await add(3); await p.waitForTimeout(200); await p.click('#tYes'); await p.waitForTimeout(200); const n2 = await n(), kept = await p.evaluate(() => document.getElementById('toastTx').textContent);
    await p.screenshot({ path: OUT + `confirm-kept-${stamp}.png` });
    // v8.24 tempo rule ON: a slow set that gets no answer is removed when the toast goes away; ✓ keeps it
    const t3 = await p.evaluate(() => { const S = window.__repcam, r = S.store.addSet({ exercise: 'roing', reps: 4, kg: 30 }); S.showToast('Lagret: Roing · 4 × 30 kg · Ser ikke ut som et sett – ✓ for å beholde', r.timestamp, true); S.tempoPendSet({ ts: r.timestamp, ex: 'roing', reps: 4 }); return r.timestamp; });
    await p.waitForTimeout(200); await p.screenshot({ path: OUT + `confirm-tempo-${stamp}.png` });
    await p.evaluate(() => window.__repcam.hideToast()); await p.waitForTimeout(200); await p.screenshot({ path: OUT + `confirm-unsure-${stamp}.png` });
    const tempoGone = await p.evaluate(t => { const x = window.__repcam.store.sets().find(s => s.timestamp === t); return !!(x && x.unsure === true); }, t3), /* v8.25: no answer keeps the set, marked usikker */ logTxt = await p.evaluate(() => document.getElementById('log').textContent), tlog = await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.tempo.log') || '[]'));
    const t4 = await p.evaluate(() => { const S = window.__repcam, r = S.store.addSet({ exercise: 'roing', reps: 5, kg: 30 }); S.showToast('x', r.timestamp, true); S.tempoPendSet({ ts: r.timestamp, ex: 'roing', reps: 5 }); return r.timestamp; });
    await p.click('#tYes'); await p.waitForTimeout(200); await p.evaluate(() => window.__repcam.hideToast());
    const tempoKept = await p.evaluate(t => { const x = window.__repcam.store.sets().find(s => s.timestamp === t); return !!(x && !x.unsure); }, t4);
    const ok = v1.every(Boolean) && gone && n1 === 0 && n2 === 1 && /Beholdt/.test(kept) && tempoGone && tempoKept && tlog.some(x => x.outcome === 'kept-noanswer') && /usikker/.test(logTxt) && !errs.length;
    const proof = { tool: 'tools/verify.js confirm', at: new Date().toISOString(), buttonsShown: v1, removedOnNo: gone, setsAfterNo: n1, setsAfterYes: n2, toastAfterYes: kept, tempoKeptUnsureNoAnswer: tempoGone, logRow: logTxt, tempoKeptOnYes: tempoKept, ok, pageErrors: errs };
    fs.writeFileSync(OUT + `confirm-${stamp}.json`, JSON.stringify(proof, null, 1)); console.log(JSON.stringify(proof));
    console.log(`${ok ? 'PASS' : 'FAIL'} confirm · proof ${OUT}confirm-{ask,removed,kept}-${stamp}.png`); process.exitCode = ok ? 0 : 1;
  } finally { await b.close(); srv.close(); }
}

// v8.22 review page: Rune's own clip as stick figure + rep timeline (review.html, review-own.json). Seeks into the first orange band.
async function review() {
  fs.mkdirSync(OUT, { recursive: true }); const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const srv = await serve(), URL0 = `http://127.0.0.1:${srv.address().port}/`, { chromium, devices } = pw(), errs = [], sent = [];
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    const ctx = await b.newContext({ ...devices['iPhone 13'] });
    // the Worker is MOCKED: answers are captured here, nothing reaches Dropbox
    await ctx.route(u => /workers\.dev|dropbox|strava\.com/i.test(u.hostname), r => { const q = r.request(); if (/\/fb\/(meta|label)\//.test(q.url())) { sent.push({ u: q.url().replace(/.*\/fb\//, ''), body: q.postData() }); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); } return r.abort(); });
    await ctx.route('**/strava-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: "window.REPCAM_STRAVA={clientId:'1',workerUrl:'https://mock.workers.dev'}" }));
    const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
    await p.goto(URL0 + 'review.html'); await p.waitForFunction(() => /igjen/.test(document.getElementById('left').textContent) && (/reps/.test(document.getElementById('det').textContent) || /Alle klipp/.test(document.getElementById('info').textContent)), null, { timeout: 20000 });
    const left = await p.textContent('#left'), info = await p.textContent('#info');
    if (/^\(0 igjen\)/.test(left)) { const ok = /Alle klipp er gjennomgått/.test(info) && !errs.length; await p.screenshot({ path: OUT + `review-${stamp}.png` }); console.log(JSON.stringify({ left, info, ok, pageErrors: errs })); console.log(`${ok ? 'PASS' : 'FAIL'} review (queue empty) · proof ${OUT}review-${stamp}.png`); process.exitCode = ok ? 0 : 1; return; }
    await p.evaluate(() => { const s = document.getElementById('seek'); s.value = 100.9; s.dispatchEvent(new Event('input')); document.getElementById('play').click(); });
    await p.waitForTimeout(400); await p.click('#tStart'); await p.evaluate(() => { const s = document.getElementById('seek'); s.value = 112; s.dispatchEvent(new Event('input')); }); await p.click('#tEnd');
    await p.fill('#comment', 'verify-test'); await p.waitForTimeout(300);
    await p.screenshot({ path: OUT + `review-${stamp}.png`, fullPage: true });
    await p.click('#ok'); await p.waitForTimeout(800); const left2 = await p.textContent('#left'), info2 = await p.textContent('#info');
    await p.screenshot({ path: OUT + `review-next-${stamp}.png`, fullPage: true });
    await p.click('#skip'); await p.waitForTimeout(300); const left3 = await p.textContent('#left'); await p.reload(); await p.waitForTimeout(1500); const left4 = await p.textContent('#left');
    const lab = sent.find(x => x.u.startsWith('label/')), L = lab ? JSON.parse(lab.body) : {};
    const n0 = +(left.match(/(\d+) igjen/) || [])[1]; /* generic over the current queue (was hard-wired to the v8.23 3-clip queue) */ const ok = n0 >= 1 && /Problem:/.test(info) && !!L.clipId && Number.isFinite(L.reps) && L.comment === 'verify-test' && left2.includes(`${n0 - 1} igjen`) && !errs.length;
    console.log(JSON.stringify({ left, info: info.slice(0, 200), label: { clipId: L.clipId, reps: L.reps, useFrom: L.useFrom, useTo: L.useTo, removeFromTest: L.removeFromTest, comment: L.comment }, left2, afterSkip: left3, afterSkipReload: left4, next: info2.slice(0, 80), ok, pageErrors: errs }));
    console.log(`${ok ? 'PASS' : 'FAIL'} review · proof ${OUT}review-${stamp}.png / review-next-${stamp}.png`); process.exitCode = ok ? 0 : 1;
  } finally { await b.close(); srv.close(); }
}


// v8.33: camera position picker (once per session) + derived angle on a logged set + per-set override in the edit sheet
async function camera() {
  if (!HAS_EVAL) skipNoData('camera (needs case mvnok2vt)');
  const srv = flag('--url', null) ? null : await serve(), URL0 = flag('--url', null) || `http://127.0.0.1:${srv.address().port}/`;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19), y4m = path.join(TEST, 'rune-bench.y4m');
  const { chromium, devices } = pw(), errs = [];
  const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...fakeFile(y4m), '--enable-unsafe-swiftshader'] });
  try {
    const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['camera'] });
    await ctx.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Verify"}', 'repcam.lang': 'nb', 'repcam.feedback': '0' }).forEach(([k, v]) => localStorage.setItem(k, v)); }
      const rn = Date.now; window.__vt = 0; Date.now = () => rn() + window.__vt; });
    await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort());
    const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(URL0); await p.waitForSelector('#view-home.on', { timeout: 20000 }); await p.click('#startOkt'); await p.waitForSelector('#start', { state: 'hidden', timeout: 120000 });
    await p.evaluate(() => window.__repcam.stopLoop()); const btn0 = await p.textContent('#camBtn');
    await p.click('#camBtn'); await p.waitForSelector('#camOk');
    await p.click('.camgrid[data-k="dir"] button[data-v="rear"]'); await p.click('.camgrid[data-k="deg"] button[data-v="45"]');
    await p.screenshot({ path: OUT + `camera-picker-${stamp}.png` }); await p.click('#camOk'); await p.waitForTimeout(300); const btn1 = await p.textContent('#camBtn');
    const R = require(path.join(ROOT, 'eval/real/run.js')), e = R.man().find(x => x.id === 'mvnok2vt347693bc'), d = R.load(e.id);
    await p.evaluate(({ fr, asp }) => { const t0 = fr[0][0], w0 = performance.now(), d0 = Date.now(); const S = window.__repcam;
      for (const a of fr) { const t = a[0] - t0; window.__vt += Math.max(0, d0 + t * 1000 - Date.now()); S.processFrame(Array.from({ length: 33 }, (_, i) => ({ x: a[1 + 3 * i], y: a[2 + 3 * i], z: 0, visibility: a[3 + 3 * i] })), w0 + t * 1000, asp, null); }
      for (let k = 0; k < 120; k++) { window.__vt += 100; S.processFrame(undefined, w0 + (fr.at(-1)[0] - t0) * 1000 + 100 * (k + 1), asp, null); } }, { fr: d.frames, asp: d.w / d.h });
    await p.waitForTimeout(500); const set1 = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('repcam.sets') || '[]'); return s[s.length - 1]; });
    await p.click('#log .logrow'); await p.waitForSelector('#eCam'); await p.click('#eCam button[data-a="side"]');
    await p.screenshot({ path: OUT + `camera-edit-${stamp}.png`, fullPage: true }); await p.click('#eSave'); await p.waitForTimeout(300);
    const set2 = await p.evaluate(ts => JSON.parse(localStorage.getItem('repcam.sets') || '[]').find(x => x.timestamp === ts), set1 && set1.timestamp);
    const ok = /velg kameraposisjon/.test(btn0) && /Bakfra 45°/.test(btn1) && set1 && set1.exercise === 'dips' && set1.camera && set1.camera.angle === 'rear45' && set1.camera.overridden === false && set2 && set2.camera.angle === 'side' && set2.camera.overridden === true && set2.camera.derivedAngle === 'rear45' && !errs.length;
    console.log(JSON.stringify({ btn0, btn1, set1: set1 && { ex: set1.exercise, reps: set1.reps, camera: set1.camera }, set2: set2 && set2.camera, pageErrors: errs }));
    console.log(`${ok ? 'PASS' : 'FAIL'} camera · proof ${OUT}camera-picker-${stamp}.png / camera-edit-${stamp}.png`); process.exitCode = ok ? 0 : 1;
  } finally { await b.close(); if (srv) srv.close(); }
}

// v8.37: the one-tap camera question at session start (fresh user: 3 common positions; with a last position: it pre-selected)
async function camask() {
  const srv = await serve(), URL0 = `http://127.0.0.1:${srv.address().port}/`, stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const { chromium, devices } = pw(), errs = [], res = {}; fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...fakeFile(path.join(TEST, 'rune-bench.y4m')), '--enable-unsafe-swiftshader'] });
  try { for (const mode of ['fresh', 'last']) {
    const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['camera'] });
    await ctx.addInitScript(mode => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Verify"}', 'repcam.lang': 'nb', 'repcam.feedback': '0', ...(mode === 'last' ? { 'repcam.cam.last': '{"dir":"front","deg":45,"side":null}' } : {}) }).forEach(([k, v]) => localStorage.setItem(k, v)); } }, mode);
    await ctx.route(u => /dropbox|strava\.com|workers\.dev/i.test(u.hostname), r => r.abort());
    const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
    await p.goto(URL0); await p.waitForSelector('#view-home.on', { timeout: 20000 }); await p.click('#startOkt'); await p.waitForSelector('#start', { state: 'hidden', timeout: 120000 });
    await p.waitForSelector('#camAsk', { state: 'visible', timeout: 5000 }); const btns = await p.$$eval('#camAsk button', x => x.map(b => b.textContent));
    await p.screenshot({ path: OUT + `camask-${mode}-${stamp}.png` });
    await p.click('#camAsk button[data-i="0"]'); await p.waitForTimeout(200);
    const after = await p.evaluate(() => ({ pos: JSON.parse(localStorage.getItem('repcam.cam.last')), btn: document.getElementById('camBtn').textContent, hidden: getComputedStyle(document.getElementById('camAsk')).display === 'none' }));
    await p.evaluate(() => window.__repcam.maybeAskCam()); const again = await p.$eval('#camAsk', e => getComputedStyle(e).display !== 'none');
    res[mode] = { btns, after, askedAgain: again }; await ctx.close(); }
    const ok = res.fresh.btns.length === 5 && res.fresh.after.pos.dir === 'rear' && res.last.btns[0].includes('Forfra 45') && res.last.after.pos.dir === 'front' && res.fresh.after.hidden && !res.fresh.askedAgain && !res.last.askedAgain && !errs.length;
    console.log(JSON.stringify(res)); console.log(`${ok ? 'PASS' : 'FAIL'} camask · proof ${OUT}camask-{fresh,last}-${stamp}.png`); process.exitCode = ok ? 0 : 1;
  } finally { await b.close(); srv.close(); }
}
// v8.43 strict rule: before any push, the previous shipped engine (default origin/main) and the candidate run the FULL --all set on
// the identical manifest/labels/runner; every clip is diffed. Any clip that gets worse blocks the push (exit 1). Results are
// saved to eval/baseline.json (candidate) so the next change can diff against it quickly (run.js --diff eval/baseline.json).
function gate() {
  if (!HAS_EVAL) skipNoData('gate (no clip can get worse: there are no clips)');
  const ref = flag('--base', 'origin/main'), hz = flag('--hz', null), dir = fs.mkdtempSync('/tmp/repcam-gate-');
  const base = path.join(dir, 'reps-base.js'); fs.writeFileSync(base, cp.execFileSync('git', ['-C', ROOT, 'show', ref + ':reps.js']));
  const run = (extra) => cp.spawnSync('node', [path.join(ROOT, 'eval/real/run.js'), '--all', ...(hz ? ['--hz', hz] : []), ...extra], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const bj = path.join(dir, 'base.json'), cj = path.join(ROOT, hz ? 'eval/baseline-' + hz + 'hz.json' : 'eval/baseline.json');
  // v8.45: the base engine runs without the plate counter when REF has no plate.js (before v8.45), else --base-plate (default on); the candidate runs plate.js in --plate MODE
  // (default: the shipped PLATE_MODE.mode). Plate tracks are stored numbers (eval/real/*.plate.json), the same for both runs.
  const pm = flag('--plate', null), hasPlate = cp.spawnSync('git', ['-C', ROOT, 'cat-file', '-e', ref + ':plate.js']).status === 0, bpm = flag('--base-plate', hasPlate ? 'on' : 'off') /* v8.46: a base that shipped plate.js runs it as shipped (on) */, a = run(['--reps', base, '--plate', bpm, '--json', bj]), b = run([...(pm ? ['--plate', pm] : []), '--json', cj, '--diff', bj]);
  const sum = o => o.stdout.split('\n').filter(l => /^exact /.test(l)).join('');
  console.log(`base ${ref} (plate ${bpm}): ${sum(a)}\ncand working tree (plate ${pm || 'default'}): ${sum(b)}`); console.log(b.stdout.slice(b.stdout.indexOf('\ndiff vs')).trim());
  const worse = /\b(\d+) WORSE/.exec(b.stdout), mf = o => +((/must-fail (\d+)/.exec(sum(o)) || [])[1] ?? 99);
  const ok = !!worse && +worse[1] === 0 && mf(b) <= mf(a); // must-fail may not rise (30 Hz core already has 2 known)
  console.log(ok ? 'GATE PASS — no clip got worse' : 'GATE FAIL — do not push'); process.exitCode = ok ? 0 : 1;
}
({ gate, doctor, replay, app, ui, resume, queue, stravaup, confirm, review, camera, camask }[cmd] || (() => { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 5).join('\n').replace(/^\/\/ ?/gm, '')); process.exit(cmd ? 2 : 0); }))();
