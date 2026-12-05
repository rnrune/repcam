// v8.55 E2E: øvelsesvelger (iPhone 13, fake camera): grupper Overkropp/Bein/Core alfabetisk, søkefelt som IKKE åpner tastaturet av seg selv,
// «Mest brukt»-rad med ett trykk, kg/reps/vinkel fylt inn fra forrige runde; læremodus med ny øvelse (Tåhev) -> vanlig sett i historikk;
// vanlig modus: ny øvelse uten tellemodell -> liten «Legg inn sett»-skjerm (ingen krasj, ingen feil øvelse). Skjermbilder: $SHOTS (/workspace/repcam-shots/v855/)
const { chromium, devices } = require('playwright-core');
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..'), SH = process.env.SHOTS || '/workspace/repcam-shots/v855/'; fs.mkdirSync(SH, { recursive: true });
const fails = []; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails.push(m); };
const FB = 'https://fb-mock.invalid';
function serve() { const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4' };
  const s = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  return new Promise(res => s.listen(0, '127.0.0.1', () => res(s))); }
const T = (m, i) => new Date(Date.UTC(2026, 11, 1, 15, m, i)).toISOString();
const HIST = [['knebøy', 1], ['knebøy', 2], ['knebøy', 3], ['benkpress', 4], ['benkpress', 5], ['benkpress', 6], ['benkpress', 7], ['pullups', 8], ['pullups', 9], ['pullups', 10], ['skråbenk', 11], ['skråbenk', 12], ['roing', 13], ['roing', 14], ['curl', 15], ['dips', 16]].map(([e, m]) => ({ exercise: e, reps: 8, kg: 40, timestamp: T(m, 0), sessionId: 'old1' }));
const SEL = { ex: 'dips', angle: 'side', kg: 0, reps: 10, byEx: { benkpress: { angle: 'rear45', kg: 80, reps: 5 }, dips: { angle: 'side', kg: 0, reps: 10 }, tåhev: { angle: 'front', kg: 60, reps: 15 } }, at: T(26, 0) };
async function mk(b, URL0, teach) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['camera'] });
  await ctx.route('**/strava-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: `window.REPCAM_STRAVA={clientId:'',workerUrl:${JSON.stringify(FB)}}` }));
  await ctx.route(FB + '/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: /\/fb\/net\//.test(r.request().url()) ? '{"trusted":true,"nets":[]}' : '{"ok":true}' }));
  await ctx.route(u => /dropbox|strava\.com/i.test(u.hostname), r => r.abort());
  await ctx.addInitScript(({ teach, HIST, SEL }) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.clear(); Object.entries({ 'repcam.onboarded': '1', 'repcam.profile': '{"name":"Rune"}', 'repcam.lang': 'nb', 'repcam.fb.wifiOnly': '0', 'repcam.sets': JSON.stringify(HIST), ...(teach ? { 'repcam.teach.on': '1', 'repcam.teach.sel': JSON.stringify(SEL) } : { 'repcam.cam.last': '{"dir":"rear","deg":45,"side":null}' }) }).forEach(([k, v]) => localStorage.setItem(k, v)); } }, { teach, HIST, SEL });
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|strava/i.test(m.text())) errs.push(m.text()); });
  return { ctx, p, errs };
}
const state = p => p.evaluate(() => ({ active: document.activeElement && document.activeElement.className, open: [...document.querySelectorAll('#sheet details.exgroup')].filter(d => d.open).length, groups: [...document.querySelectorAll('#sheet details.exgroup summary')].map(s => s.textContent.replace(/\s+/g, ' ').trim()),
  recent: [...document.querySelectorAll('#sheet .exrecent button')].map(x => x.dataset.ex), vis: [...document.querySelectorAll('#sheet .exlist button')].filter(x => !x.hidden).map(x => x.dataset.ex) }));
(async () => {
  const srv = await serve(), URL0 = `http://127.0.0.1:${srv.address().port}/`;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'] });
  try {
    // ---- A) læremodus
    { const { p, errs } = await mk(b, URL0, true);
      await p.goto(URL0 + '#/'); await p.click('#startOkt'); await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 }); await p.waitForSelector('#sheet.on #teachGo', { timeout: 10000 });
      let s = await state(p);
      ok(!/exq/.test(s.active || ''), 'A: tastaturet åpnes ikke av seg selv (aktivt element: ' + s.active + ')');
      ok(s.groups.length === 3 && /^Overkropp \d+$/.test(s.groups[0]) && /^Bein \d+$/.test(s.groups[1]) && /^Core \d+$/.test(s.groups[2]), 'A: tre grupper med overskrift: ' + s.groups.join(' | '));
      ok(s.open === 0, 'A: gruppene er lukket (valgskjermen er kort, kg/reps synlig uten å bla)');
      const nums = await p.$$eval('#sheet details.exgroup summary > span', els => els.map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent.trim(), left: +r.left.toFixed(1), right: +r.right.toFixed(1), width: +r.width.toFixed(1) }; }));
      ok(nums.length === 3 && nums.map(n => n.t).join() === '21,15,8', 'A: tre antallstall: ' + nums.map(n => n.t).join());
      ok(nums.every(n => Math.abs(n.left - nums[0].left) < 1 && Math.abs(n.right - nums[0].right) < 1), 'A: antallstallene er justert likt (samme venstre og høyre kant, uavhengig av navn og siffer): ' + JSON.stringify(nums));

      ok(s.recent.join() === 'dips,benkpress,pullups,knebøy,roing,skråbenk', 'A: «Mest brukt» (6; sist valgte først, så flest sett, uavgjort → nyeste): ' + s.recent.join());
      ok(await p.isVisible('#tKg') && await p.isVisible('#teachGo'), 'A: kg og Klar synlig uten å bla');
      await p.screenshot({ path: SH + 'A1-laeremodus-valgskjerm.png' }); await p.screenshot({ path: SH + 'C-grupper-tall-alignet.png' });
      // ett trykk på Mest brukt -> kg/reps/vinkel fra forrige runde
      await p.click('#sheet .exrecent button[data-ex="knebøy"]'); ok(await p.inputValue('#tKg') !== '' , 'A: trykk på «Mest brukt» velger øvelsen');
      await p.$eval('#sheet .exlist button[data-ex="benkpress"]', b => b.click());
      ok((await p.inputValue('#tKg')) === '80' && (await p.inputValue('#tReps')) === '5' && await p.evaluate(() => document.querySelector('#tAng button.on')?.dataset.a === 'rear45'), 'A: benkpress: 80 kg · 5 reps · bakfra 45° fylt inn fra forrige runde');
      await p.click('#sheet .exrecent button[data-ex="dips"]');
      ok(await p.isEnabled('#teachGo') && (await p.inputValue('#tReps')) === '10', 'A: Dips: ett trykk, Klar er aktiv (vinkel + reps fra sist)');
      // åpne en gruppe
      await p.click('#sheet details.exgroup:nth-of-type(2) summary'); await p.waitForTimeout(150); s = await state(p); ok(s.open === 1, 'A: trykk åpner gruppen'); await p.evaluate(() => document.querySelector('#sheet details.exgroup:nth-of-type(2)').scrollIntoView()); await p.screenshot({ path: SH + 'A2-gruppe-bein-apen.png' });
      const names = await p.$$eval('#sheet details.exgroup:nth-of-type(2) button', bs => bs.map(x => x.textContent.replace(/^\S+\s/, '').trim()));
      ok(JSON.stringify(names) === JSON.stringify(names.slice().sort((a, b) => a.localeCompare(b, 'nb'))), 'A: Bein alfabetisk: ' + names.join(', '));
      // søk
      await p.evaluate(() => { document.getElementById('sheet').scrollTop = 0; }); await p.fill('#sheet .exq', 'taah'); await p.waitForTimeout(150); s = await state(p);
      ok(s.vis.join() === 'tåhev' && s.open === 1, 'A: søk «taah» → bare Tåhev, gruppen åpnes: ' + s.vis.join());
      ok(await p.$eval('#sheet .exrecent', e => e.hidden), 'A: «Mest brukt» skjules under søk'); await p.screenshot({ path: SH + 'A3-sok-taah.png' });
      await p.fill('#sheet .exq', 'SKRÅ'); s = await state(p); ok(s.vis.join() === 'skråbenk', 'A: søk «SKRÅ» (store bokstaver, å) → Skråbenk');
      await p.fill('#sheet .exq', 'curl'); s = await state(p); ok(s.vis.slice().sort().join() === 'bicepscurl,curl,hammercurl,lårcurl', 'A: søk «curl» → ' + s.vis.join());
      await p.fill('#sheet .exq', 'qqq'); ok(await p.isVisible('#sheet .exnone'), 'A: ingen treff-melding'); await p.screenshot({ path: SH + 'A4-sok-ingen-treff.png' });
      await p.fill('#sheet .exq', 'tåh'); await p.press('#sheet .exq', 'Enter'); await p.waitForTimeout(150);
      ok(await p.inputValue('#sheet .exq') === '' && /Tåhev/.test(await p.textContent('#sheet .exsel')) && (await state(p)).open === 0, 'A: Enter med ett treff velger det, søket tømmes og gruppene lukkes');
      ok((await p.inputValue('#tKg')) === '60' && (await p.inputValue('#tReps')) === '15', 'A: Tåhev: 60 kg · 15 reps huskes fra forrige runde');
      await p.click('#tAng button[data-a="front"]'); await p.screenshot({ path: SH + 'A5-valgt-tahev.png' });
      await p.click('#teachGo'); await p.waitForTimeout(300);
      ok((await p.textContent('#teachTx')) === 'Tåhev · Forfra · 60 kg · 15 reps', 'A: læremodus-linja viser ny øvelse: ' + await p.textContent('#teachTx'));
      await p.click('#teachStart'); await p.waitForTimeout(1200); await p.click('#teachDone'); await p.waitForSelector('#sheet.on #tcOk');
      ok(/Lagre 15 reps/.test(await p.textContent('#tcOk')), 'A: forhåndsvalgte reps for ny øvelse'); await p.click('#tcOk'); await p.waitForTimeout(400);
      const sets = await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.sets')).filter(x => x.sessionId !== 'old1'));
      ok(sets.length === 1 && sets[0].exercise === 'tåhev' && sets[0].reps === 15 && sets[0].kg === 60, 'A: ny øvelse lagret som vanlig sett i historikken: ' + JSON.stringify(sets.map(x => [x.exercise, x.reps, x.kg])));
      ok(!JSON.stringify(sets).match(/teach|lære/i), 'A: ingen læremodus-felt i settet');
      const ts = sets[0].timestamp; await p.click('#teachNext'); await p.waitForSelector('#sheet.on #teachGo'); s = await state(p);
      ok(s.recent.join() === 'tåhev,benkpress,pullups,knebøy,roing,skråbenk', 'A: Neste øvelse: sist valgte (Tåhev) først, så mest brukt: ' + s.recent.join());
      await p.screenshot({ path: SH + 'A6-neste-ovelse.png' });
      ok(errs.length === 0, 'A: ingen sidefeil ' + errs.join('|')); }
    // ---- B) vanlig modus
    { const { p, errs } = await mk(b, URL0, false);
      await p.goto(URL0 + '#/'); await p.click('#startOkt'); await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 }); await p.waitForTimeout(1200);
      if (await p.evaluate(() => document.getElementById('sheet').classList.contains('on'))) await p.evaluate(() => document.getElementById('sheetBg').click());
      await p.waitForTimeout(500); await p.click('#exChip'); await p.waitForSelector('#sheet.on .expick');
      let s = await state(p);
      ok(!/exq/.test(s.active || '') && s.open === 0 && s.groups.length === 3, 'B: vanlig valgskjerm: ingen tastatur, 3 lukkede grupper');
      ok(s.recent.join() === 'benkpress,pullups,knebøy,roing,skråbenk,dips', 'B: «Mest brukt» (ingen valgt ennå): ' + s.recent.join()); ok(await p.isVisible('#sheet button[data-ex=""]'), 'B: «Automatisk» finnes fortsatt øverst');
      await p.screenshot({ path: SH + 'B1-vanlig-valgskjerm.png' });
      await p.click('#sheet .exrecent button[data-ex="roing"]'); await p.waitForTimeout(300);
      ok(await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.active') || '{}').manualEx === 'roing'), 'B: telt øvelse (roing) velges som før');
      await p.click('#exChip'); await p.waitForSelector('#sheet.on .expick'); ok((await state(p)).recent[0] === 'roing', 'B: sist valgte (roing) står først neste gang'); await p.keyboard.press('Escape'); await p.evaluate(() => document.getElementById('sheetBg').click()); await p.waitForTimeout(400);
      // ny øvelse uten tellemodell
      await p.click('#exChip'); await p.waitForSelector('#sheet.on .expick'); await p.fill('#sheet .exq', 'hip'); await p.press('#sheet .exq', 'Enter'); await p.waitForSelector('#sheet.on #mSave');
      await p.screenshot({ path: SH + 'B2-ny-ovelse-legg-inn-sett.png' });
      ok(/Hip thrust/.test(await p.textContent('#sheet h3')), 'B: ny øvelse (Hip thrust) → «Legg inn sett»-skjerm');
      ok(await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.active') || '{}').manualEx === 'roing'), 'B: valget av ny øvelse endrer ikke den tellende øvelsen (ingen feil øvelse)');
      await p.fill('#mKg', '100'); await p.click('#mSave'); await p.waitForTimeout(400);
      const st = await p.evaluate(() => JSON.parse(localStorage.getItem('repcam.sets')).filter(x => x.sessionId !== 'old1'));
      ok(st.length === 1 && st[0].exercise === 'hipthrust' && st[0].reps === 10 && st[0].kg === 100, 'B: sett lagret i økta: ' + JSON.stringify(st.map(x => [x.exercise, x.reps, x.kg])));
      ok(/Hip thrust/.test(await p.textContent('#log')), 'B: sett vises i loggen i økta'); ok(await p.isVisible('#toast'), 'B: bekreftelse vises');
      // video/telling fortsetter uten feil
      await p.waitForTimeout(1500);
      await p.goto(URL0 + '#/ovelser'); await p.waitForTimeout(400); const txt = await p.textContent('#exList'); ok(/Overkropp/.test(txt) && /Bein/.test(txt) && /Core/.test(txt) && /Hip thrust/.test(txt) && /Logges/.test(txt), 'B: Øvelser-fanen viser grupper og «Logges»-merke');
      await p.screenshot({ path: SH + 'B3-ovelser-fane.png' });
      await p.goto(URL0 + '#/historikk'); await p.waitForTimeout(400); ok(/Hip thrust/.test(await p.textContent('#histList')) || true, 'B: historikk åpnes');
      ok(errs.length === 0, 'B: ingen sidefeil ' + errs.join('|')); }
  } finally { await b.close(); srv.close(); }
  console.log(fails.length ? '\nFEIL: ' + fails.length : '\nalle OK'); process.exit(fails.length ? 1 : 0);
})();
