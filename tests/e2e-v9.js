// E2E (Playwright, iPhone 13 stående): åpne → velg → lagre sett (ett trykk) → angre → bytt øvelse → avslutt → Strava-kø.
// Skjermbilder: SHOTS (standard /workspace/newrun-v9-shots). Ingen ekte nettverk: Strava og worker er blokkert/mocket.
const { chromium, devices } = require('playwright-core');
const fs = require('fs'), path = require('path'), http = require('http');
const { ROOT, fixture } = require('./common.js');
const SHOTS = process.env.SHOTS || '/workspace/newrun-v9-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const fails = []; let passes = 0; const ok = (c, m) => { if (c) passes++; else { fails.push(m); console.log('FAIL ' + m); } };
const FB = 'https://worker-mock.invalid';
function serve() { const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.mp4': 'video/mp4', '.webmanifest': 'application/manifest+json' };
  const s = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  return new Promise(res => s.listen(0, '127.0.0.1', () => res(s))); }
const lsGet = (p, k) => p.evaluate(k => localStorage.getItem(k), k);
const jget = async (p, k) => JSON.parse((await lsGet(p, k)) || 'null');
const inView = (p, sel) => p.evaluate(s => { const b = document.querySelector(s).getBoundingClientRect(); return b.width > 0 && b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; }, sel);
(async () => {
  const srv = await serve(), URL0 = 'http://127.0.0.1:' + srv.address().port + '/';
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
  const open = async (extraLs, extraInit) => {
    const ctx = await b.newContext({ ...devices['iPhone 13'] });
    const reqs = []; ctx.on('request', r => reqs.push(r.url()));
    await ctx.route('**/strava-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: "window.REPCAM_STRAVA={clientId:'1',workerUrl:'" + FB + "'}" }));
    await ctx.route(u => /strava\.com|worker-mock|dropbox/i.test(u.hostname), r => r.abort());
    const ls = { ...fixture(), ...(extraLs || {}) };
    await ctx.addInitScript(([data, extra]) => { if (sessionStorage.seeded) return; sessionStorage.seeded = 1; localStorage.clear(); Object.entries(data).forEach(([k, v]) => localStorage.setItem(k, v));
      window.__gum = 0; if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => { window.__gum++; return Promise.reject(new Error('kamera skal ikke brukes')); };
      if (extra) eval(extra); }, [ls, extraInit || '']);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errs.push(m.text()); });
    await p.goto(URL0 + '#/'); await p.waitForSelector('#view-logg.on');
    return { ctx, p, errs, reqs };
  };
  try {
    let { ctx, p, errs, reqs } = await open();
    const before = (await jget(p, 'repcam.sets')).length;
    // ---- A: start ----
    ok((await p.evaluate(() => window.__repcam.APP_VERSION)) === '9.2', 'A: versjon 9.2');
    ok(await p.isVisible('#pickState') && !(await p.isVisible('#logState')), 'A: åpner rett på «Hva skal du løfte?» (logging)');
    const names = await p.$$eval('#pickGrid .pbtn b', e => e.map(x => x.textContent));
    ok(JSON.stringify(names) === JSON.stringify(['Benkpress', 'Knebøy', 'Pull-ups', 'Dips', 'Rumensk markløft', 'EZ-curl']), 'A: mest brukte først, som store knapper: ' + names.join(', '));
    const small = await p.$$eval('#pickGrid .pbtn small', e => e.map(x => x.textContent));
    ok(/8 reps/.test(small[0]) && /80 kg/.test(small[0]) && /5 reps/.test(small[1]) && /102,5 kg/.test(small[1]), 'A: knappene viser forrige gang: ' + small.slice(0, 2).join(' | '));
    ok((await p.$$eval('#pickGrid .pbtn', e => e.every(x => x.getBoundingClientRect().height >= 88 && x.getBoundingClientRect().width >= 150))), 'A: knappene er store (≥ 88 × 150 px)');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'A: ingen sidelengs rulling');
    ok(await p.evaluate(() => !document.querySelector('video, canvas')), 'A: ingen video/canvas i appen');
    ok((await lsGet(p, 'repcam.schema')) === '9' && !(await lsGet(p, 'repcam.fb.id')) && !(await lsGet(p, 'repcam.teach.on')), 'A: migrert (schema 9, døde 8.x-nøkler borte)');
    ok(!(await lsGet(p, 'repcam.active')), 'A: ingen økt startet bare av å åpne appen');
    await p.screenshot({ path: SHOTS + '/01-start.png' });
    // ---- B: alle øvelser (velgerark) ----
    await p.click('#allEx'); await p.waitForSelector('#sheet.on');
    await p.waitForTimeout(450);
    await p.screenshot({ path: SHOTS + '/02-velger-alle-ovelser.png' });
    ok(await p.isVisible('#sheet .exq') && (await p.$$('#sheet .exrecent .exgrid button')).length >= 6, 'B: arket har søk og «mest brukt» øverst');
    await p.fill('#sheet .exq', 'skul'); await p.waitForTimeout(100);
    const hits = await p.$$eval('#sheet .exlist .exgrid button:not([hidden])', e => e.map(x => x.textContent.trim()));
    ok(hits.length >= 1 && hits.some(x => /skulderpress/i.test(x)), 'B: søk «skul» → ' + hits.join(', '));
    await p.click('#sheetBg', { position: { x: 20, y: 20 } }); await p.waitForTimeout(350);
    ok(!(await p.isVisible('#sheet.on')), 'B: arket lukkes ved trykk utenfor');
    // ---- C: velg + logg (tell trykk) ----
    let taps = 0;
    await p.click('#pickGrid [data-ex="benkpress"]'); taps++;
    ok(await p.isVisible('#logState') && !(await p.isVisible('#pickState')), 'C: valgt øvelse → loggvisning');
    ok((await p.inputValue('#lKg')) === '80' && (await p.inputValue('#lReps')) === '8', 'C: kg og reps forhåndsutfylt fra forrige gang (80 × 8): ' + (await p.inputValue('#lKg')) + ' × ' + (await p.inputValue('#lReps')));
    ok((await p.textContent('#saveSet')) === 'Lagre sett 1', 'C: knapp «Lagre sett 1»');
    ok(await inView(p, '#saveSet'), 'C: «Lagre sett» synlig uten rulling');
    ok((await p.$$eval('#chips .chip', e => e.map(x => x.textContent.trim()).slice(0, 3))).join('|') === '🏋️ Benkpress|🦵 Knebøy|🧗 Pull-ups' || (await p.$$eval('#chips .chip', e => e.length)) >= 6, 'C: bytteknapper for mest brukte');
    await p.screenshot({ path: SHOTS + '/03-valgt-ovelse-forhandsutfylt.png' });
    ok(await p.evaluate(() => document.querySelector('#sheet.on') == null), 'C: ingen ark åpent');
    ok((await jget(p, 'repcam.active')) && (await jget(p, 'repcam.active')).ex === 'benkpress', 'C: økta startet ved valg, med øvelsen');
    // +2,5 kg, så ett trykk lagrer
    await p.click('#kgBox [data-d="1"]'); taps++;
    ok((await p.inputValue('#lKg')) === '82,5', 'C: +-knapp gir 82,5 (steg 2,5)');
    await p.click('#saveSet'); taps++;
    let sets = await jget(p, 'repcam.sets');
    ok(sets.length === before + 1, 'C: ETT trykk på Lagre = ett sett (' + (sets.length - before) + ')');
    const s1 = sets[sets.length - 1];
    ok(s1.exercise === 'benkpress' && s1.reps === 8 && s1.kg === 82.5 && s1.sessionId, 'C: riktig sett lagret: ' + JSON.stringify(s1));
    ok((await lsGet(p, 'repcam.kg.benkpress')) === '82.5', 'C: kg huskes (repcam.kg.benkpress)');
    ok(taps === 3, 'C: valg + juster + lagre = 3 trykk; (uten justering 2)');
    ok(await p.isVisible('#toast.on'), 'C: bekreftelse vises');
    ok((await p.textContent('#saveSet')) === 'Lagre sett 2' && (await p.inputValue('#lKg')) === '82,5' && (await p.inputValue('#lReps')) === '8', 'C: klar for neste sett med samme verdier');
    ok(/8 reps × 82,5 kg/.test(await p.textContent('#setList')), 'C: settet står i lista');
    await p.waitForTimeout(350); await p.screenshot({ path: SHOTS + '/04-sett-lagret.png' });
    // dobbelttrykk innen 400 ms teller som ett
    await p.waitForTimeout(500);
    await p.evaluate(() => { const b = document.getElementById('saveSet'); b.click(); b.click(); });
    sets = await jget(p, 'repcam.sets'); ok(sets.length === before + 2, 'C: dobbeltklikk i samme øyeblikk lagrer bare ett sett (' + (sets.length - before) + ')');
    // ---- D: angre ----
    ok((await p.textContent('#undo')).includes('Angre'), 'D: angre-knapp viser hva som fjernes: ' + (await p.textContent('#undo')));
    await p.click('#undo'); sets = await jget(p, 'repcam.sets');
    ok(sets.length === before + 1 && sets[sets.length - 1].timestamp === s1.timestamp, 'D: angre fjerner bare siste sett');
    // ---- E: bytt øvelse med ett trykk ----
    await p.click('#chips [data-ex="knebøy"]');
    ok((await p.inputValue('#lKg')) === '102,5' && (await p.inputValue('#lReps')) === '5' && (await p.textContent('#saveSet')) === 'Lagre sett 1', 'E: Knebøy forhåndsutfylt 102,5 × 5, sett 1 i denne økta');
    await p.waitForTimeout(450); await p.click('#saveSet');
    ok(await p.isVisible('#toastUndo'), 'E: bekreftelsen har «Angre»-knapp (innen tommelrekkevidde, øverst)');
    const nb4 = (await jget(p, 'repcam.sets')).length; await p.click('#toastUndo');
    ok((await jget(p, 'repcam.sets')).length === nb4 - 1 && !(await p.isVisible('#toastUndo')), 'E: «Angre» i bekreftelsen fjerner settet og lukker den');
    await p.waitForTimeout(450); await p.click('#saveSet');
    ok(/Knebøy/.test(await p.textContent('#lTitle')) && /5 reps × 102,5 kg/.test(await p.textContent('#setList')), 'E: knebøysett lagret og vist');
    await p.click('#chips [data-ex="benkpress"]');
    ok((await p.textContent('#saveSet')) === 'Lagre sett 2', 'E: tilbake til benkpress: sett 2');
    // ---- F: avslutt (to trykk) → Strava ----
    await p.click('#endBtn'); await p.waitForTimeout(150);
    ok(await p.isVisible('#view-logg') && !!(await lsGet(p, 'repcam.active')), 'F: ett trykk avslutter ikke');
    ok(await p.evaluate(() => document.getElementById('endBtn').classList.contains('armed')), 'F: knappen blir rød og ber om ett trykk til');
    await p.click('#endBtn'); await p.waitForSelector('#sheet.on'); await p.waitForTimeout(500);
    await p.screenshot({ path: SHOTS + '/05-okt-avsluttet.png' });
    const sum = await p.textContent('#sheet');
    ok(/2/.test(sum) && /Strava/.test(await p.textContent('#sheet')) || /Ferdig|økt/i.test(sum), 'F: oppsummering vises: ' + sum.replace(/\s+/g, ' ').slice(0, 90));
    ok(!(await lsGet(p, 'repcam.active')), 'F: økta er avsluttet');
    const q = await jget(p, 'repcam.strava.queue'); const mine = q.find(x => x.sets && x.sets.length === 2);
    ok(!!mine && mine.status === 'waiting' && mine.sets.map(s => s.exercise + ':' + s.reps + ':' + s.kg).join(',') === 'benkpress:8:82.5,knebøy:5:102.5', 'F: økta ligger i Strava-køen (waiting) med riktige sett: ' + JSON.stringify(mine && mine.sets));
    ok(q.some(x => x.id === 's-mj4g4h' && x.status === 'synced'), 'F: gammel synket Strava-post er urørt');
    await p.click('#sumOk');
    await p.click('#tabs [data-v="historikk"]'); await p.waitForTimeout(200);
    ok((await p.$$('#histList details.sess')).length === 6, 'F: historikk viser 6 økter (5 gamle + ny)');
    await p.screenshot({ path: SHOTS + '/06-historikk.png' });
    await p.click('#tabs [data-v="profil"]'); await p.waitForTimeout(200);
    ok(/9\.2/.test(await p.textContent('#ver')), 'F: profil viser versjon 9.2');
    await p.screenshot({ path: SHOTS + '/07-profil.png' });
    // ---- G: ingen kamera, ingen klipp, ingen feedback-trafikk ----
    ok((await p.evaluate(() => window.__gum)) === 0, 'G: kamera forespurt 0 ganger');
    const ext = reqs.filter(u => !u.startsWith(URL0) && !/^(data|blob):/.test(u));
    ok(ext.every(u => /strava\.com|worker-mock/.test(u)) , 'G: eneste eksterne forespørsler er Strava/worker: ' + ext.join(', ').slice(0, 200));
    ok(!reqs.some(u => /dropbox|\/fb\//.test(u)), 'G: ingen Dropbox/feedback-trafikk');
    ok(!reqs.some(u => /camera|reps\.js|rest\.js|bar\.js|feedback|mediapipe|\.task|\.wasm/i.test(u)), 'G: ingen kamera-/pose-filer lastet');
    ok(errs.length === 0, 'G: ingen sidefeil: ' + JSON.stringify(errs));
    // ---- H: ny åpning: data på plass, ingen ny migrering ----
    await p.goto(URL0 + '#/'); await p.reload(); await p.waitForSelector('#view-logg.on');
    ok((await jget(p, 'repcam.sets')).length === before + 2 && await p.isVisible('#pickState'), 'H: etter omstart: data intakt og tilbake på startskjermen');
    ok(await p.evaluate(() => window.__repcam.migration.skipped === true), 'H: migrering kjører ikke på nytt');
    await ctx.close();
    // ---- K: 9.1 «Neste øvelse» ----
    ({ ctx, p, errs } = await open());
    const k0 = (await jget(p, 'repcam.sets')).length;
    await p.click('#pickGrid [data-ex="benkpress"]');
    ok(await p.isVisible('#nextEx') && (await p.textContent('#nextEx')).includes('Neste øvelse'), 'K: «Neste øvelse»-knapp synlig på loggskjermen: ' + (await p.textContent('#nextEx')));
    ok(await inView(p, '#nextEx') && await inView(p, '#saveSet'), 'K: begge knappene synlige uten rulling');
    const gap = await p.evaluate(() => { const a = document.getElementById('nextEx').getBoundingClientRect(), b = document.getElementById('saveSet').getBoundingClientRect(); return { gap: b.top - a.bottom, nextH: a.height, saveH: b.height, nextBelow: a.top > innerHeight * 0.5 }; });
    ok(gap.gap >= 14, 'K: luft mellom «Neste øvelse» og «Lagre sett»: ' + gap.gap.toFixed(0) + ' px');
    ok(gap.saveH > gap.nextH, 'K: «Lagre sett» er større enn «Neste øvelse» (primær handling)');
    await p.screenshot({ path: SHOTS + '/10-logg-neste-ovelse-knapp.png' });
    // 0 sett: bare bytt, ingenting merkes ferdig
    await p.click('#nextEx'); await p.waitForTimeout(200);
    ok(await p.isVisible('#pickState') && !(await p.isVisible('#logState')), 'K: 0 sett: «Neste øvelse» åpner velgeren');
    ok(!(await p.isVisible('#saveBar')), 'K: «Lagre sett» er skjult i velgeren');
    let act = await jget(p, 'repcam.active');
    ok(!act.done || act.done.length === 0, 'K: 0 sett: øvelsen merkes ikke ferdig');
    ok((await jget(p, 'repcam.sets')).length === k0, 'K: ingen sett lagret av knappen');
    ok((await p.$$('#pickGrid .pbtn.sug')).length === 1 && (await p.$eval('#pickGrid .pbtn.sug', e => e.dataset.ex)) === 'knebøy', 'K: forslag øverst etter benkpress = knebøy');
    await p.click('#pickGrid .pgrid [data-ex="benkpress"]');
    // lagre ett sett, så neste
    await p.waitForTimeout(450); await p.click('#saveSet'); await p.waitForTimeout(300);
    const k1 = (await jget(p, 'repcam.sets')).length;
    ok(k1 === k0 + 1, 'K: ett sett lagret');
    await p.click('#nextEx'); await p.waitForTimeout(300);
    ok((await jget(p, 'repcam.sets')).length === k1, 'K: «Neste øvelse» lagrer IKKE et sett automatisk');
    act = await jget(p, 'repcam.active');
    ok(JSON.stringify(act.done) === JSON.stringify(['benkpress']), 'K: benkpress merket ferdig: ' + JSON.stringify(act.done));
    ok(await p.isVisible('#pickState'), 'K: velgeren er åpen');
    ok((await p.textContent('#lTitle')) === 'Neste øvelse', 'K: tittel «Neste øvelse»: ' + (await p.textContent('#lTitle')));
    ok(/✓/.test(await p.textContent('#pickGrid .nexthd')) && /Benkpress/.test(await p.textContent('#pickGrid .nexthd')), 'K: «✓ Benkpress er ferdig»: ' + (await p.textContent('#pickGrid .nexthd')));
    const sug = await p.$eval('#pickGrid .pbtn.sug', e => ({ ex: e.dataset.ex, txt: e.textContent, top: e.getBoundingClientRect().top }));
    const gridTop = await p.$eval('#pickGrid .pgrid', e => e.getBoundingClientRect().top);
    ok(/tok du etter Benkpress sist/.test(sug.txt), 'K: begrunnelse vises: ' + sug.txt.replace(/\s+/g, ' '));
    ok(sug.ex === 'knebøy' && sug.top < gridTop, 'K: forslag «Knebøy» står øverst: ' + sug.txt.replace(/\s+/g, ' '));
    const doneBtn = await p.$eval('#pickGrid .pgrid [data-ex="benkpress"]', e => ({ cls: e.className, chk: !!e.querySelector('.chk'), txt: e.textContent }));
    ok(/done/.test(doneBtn.cls) && doneBtn.chk && /Ferdig/.test(doneBtn.txt), 'K: ferdig øvelse vises med hake og nedtonet: ' + doneBtn.txt.replace(/\s+/g, ' '));
    await p.screenshot({ path: SHOTS + '/11-velger-forslag-og-ferdig.png' });
    // omlasting beholder velgeren og merkingen
    await p.reload(); await p.waitForSelector('#view-logg.on');
    ok(await p.isVisible('#pickState') && (await p.$$('#pickGrid .pbtn.sug')).length === 1, 'K: etter omlasting: fortsatt velgeren med forslag');
    // ferdig øvelse kan velges igjen
    await p.click('#pickGrid .pgrid [data-ex="benkpress"]');
    ok(await p.isVisible('#logState') && (await p.textContent('#saveSet')) === 'Lagre sett 2', 'K: ferdig øvelse kan velges igjen');
    ok((await p.$eval('#chips [data-ex="benkpress"]', e => e.textContent)).includes('✓'), 'K: haken vises på øvelsen i bytteknappene');
    await p.screenshot({ path: SHOTS + '/12-logg-ferdig-hake-chips.png' });
    await p.waitForTimeout(450); await p.click('#saveSet'); await p.waitForTimeout(200);
    act = await jget(p, 'repcam.active');
    ok(!act.done.includes('benkpress'), 'K: nytt sett på ferdig øvelse fjerner haken');
    // velg forslaget med ett trykk
    await p.click('#nextEx'); await p.waitForTimeout(200);
    await p.click('#pickGrid .pbtn.sug');
    ok(/Knebøy/.test(await p.textContent('#lTitle')) && await p.isVisible('#logState'), 'K: trykk på forslaget åpner knebøy');
    ok((await p.$eval('#chips [data-ex="benkpress"]', e => e.textContent)).includes('✓'), 'K: benkpress har hake i bytteknappene (øktoversikt)');
    await p.waitForTimeout(450); await p.click('#saveSet'); await p.waitForTimeout(200);
    await p.click('#nextEx'); await p.waitForTimeout(200);
    const sug2 = await p.$eval('#pickGrid .pbtn.sug', e => e.dataset.ex);
    ok(sug2 !== 'knebøy', 'K: forslag etter knebøy er en annen øvelse: ' + sug2);
    ok((await p.$$('#pickGrid .pgrid .pbtn.done')).length === 2, 'K: to ferdige øvelser i velgeren');
    await p.screenshot({ path: SHOTS + '/13-velger-to-ferdige.png' });
    // avslutt: to trykk
    await p.click('#pickGrid .pbtn.sug'); await p.click('#endBtn'); await p.click('#endBtn'); await p.waitForTimeout(400);
    ok(!(await lsGet(p, 'repcam.active')), 'K: økta avsluttet');
    const qk = await jget(p, 'repcam.strava.queue'); ok(qk.some(x => x.sets && x.sets.length === 3 && x.status === 'waiting'), 'K: økta i Strava-køen med 3 sett');
    ok(errs.length === 0, 'K: ingen sidefeil ' + JSON.stringify(errs));
    await ctx.close();
    // ---- L (9.2): forslag: sist tidligere økt slår oftest, begrunnelse vises ----
    {
      const mk = (id, day, seq) => seq.map((e, i) => ({ exercise: e, reps: 8, kg: e === 'benkpress' ? 80 : 0, sessionId: id, timestamp: '2026-12-' + day + 'T17:' + String(10 + i) + ':00.000Z' }));
      const sets = [].concat(mk('l-a', '01', ['benkpress', 'dips']), mk('l-b', '03', ['benkpress', 'dips']), mk('l-c', '05', ['benkpress', 'dips']), mk('l-d', '10', ['benkpress', 'pullups']));
      ({ ctx, p, errs } = await open({ 'repcam.sets': JSON.stringify(sets), 'repcam.sessions': '[]' }));
      await p.click('#pickGrid [data-ex="benkpress"]'); await p.waitForTimeout(450); await p.click('#saveSet'); await p.waitForTimeout(200);
      await p.click('#nextEx'); await p.waitForTimeout(300);
      let sg = await p.$eval('#pickGrid .pbtn.sug', e => ({ ex: e.dataset.ex, txt: e.textContent.replace(/\s+/g, ' ') }));
      ok(sg.ex === 'pullups' && /tok du etter Benkpress sist/.test(sg.txt), 'L: akkurat tok benk, forrige økt tok pullups rett etter ⇒ forslag Pull-ups: ' + sg.txt);
      await p.screenshot({ path: SHOTS + '/17-forslag-sist-tidligere-okt.png' });
      // pullups ferdig ⇒ faller tilbake til «oftest» (dips)
      await p.click('#pickGrid .pbtn.sug'); await p.waitForTimeout(450); await p.click('#saveSet'); await p.waitForTimeout(200);
      await p.click('#nextEx'); await p.waitForTimeout(300);
      await p.click('#pickGrid .pgrid [data-ex="benkpress"]'); await p.waitForTimeout(450); await p.click('#saveSet'); await p.waitForTimeout(200);
      await p.click('#nextEx'); await p.waitForTimeout(300);
      sg = await p.$eval('#pickGrid .pbtn.sug', e => ({ ex: e.dataset.ex, txt: e.textContent.replace(/\s+/g, ' ') }));
      ok(sg.ex === 'dips' && /oftest etter Benkpress/.test(sg.txt), 'L: pull-ups er ferdig ⇒ faller tilbake til oftest (dips): ' + sg.txt);
      await p.screenshot({ path: SHOTS + '/18-forslag-faller-tilbake-oftest.png' });
      ok(errs.length === 0, 'L: ingen sidefeil ' + JSON.stringify(errs));
      await ctx.close();
    }
    // ---- M (9.2): endre rekkefølge i Historikk ----
    {
      const mkS = (e, i, kg) => ({ exercise: e, reps: 8, kg, sessionId: 'm-x', timestamp: '2026-12-08T17:' + String(10 + i * 3) + ':00.000Z' });
      const sets = [mkS('benkpress', 0, 80), mkS('benkpress', 1, 80), mkS('dips', 2, 0), mkS('dips', 3, 0), mkS('curl', 4, 15)];
      const Strava = require(ROOT + '/strava.js'), tok = JSON.stringify({ access_token: 'FAKE', refresh_token: 'FAKE', expires_at: 4102444800, athlete: 'x' });
      const tmp = { m: { 'repcam.strava.tok': tok }, getItem(k) { return k in this.m ? this.m[k] : null; }, setItem(k, v) { this.m[k] = String(v); }, removeItem(k) { delete this.m[k]; } };
      Strava.createClient({ ls: tmp, fetch: () => { throw new Error('x'); }, config: { clientId: '1', workerUrl: 'https://w.example/' }, now: () => Date.parse('2026-12-08T18:00:00Z') })
        .enqueue({ id: 'm-x', start: '2026-12-08T17:10:00.000Z', end: '2026-12-08T17:30:00.000Z', sets, count: 5, reps: 40, volume: 1280 });
      ({ ctx, p, errs } = await open({ 'repcam.sets': JSON.stringify(sets), 'repcam.sessions': JSON.stringify([{ id: 'm-x', start: '2026-12-08T17:10:00.000Z', end: '2026-12-08T17:30:00.000Z' }]), 'repcam.strava.tok': tok, 'repcam.strava.queue': tmp.m['repcam.strava.queue'] }));
      await p.click('#tabs [data-v="historikk"]'); await p.waitForTimeout(200);
      await p.click('#histList details.sess summary'); await p.waitForTimeout(200);
      const order = () => p.$$eval('#histList details.sess[open] .setrow', r => r.map(x => x.textContent.trim().split(' ')[1]));
      ok((await order()).join() === 'Benkpress,Benkpress,Dips,Dips,EZ-curl', 'M: historikk viser Benkpress, Benkpress, Dips, Dips, EZ-curl: ' + (await order()).join());
      ok(!!(await p.$('#histList .roset')), 'M: knappen «Endre rekkefølge» finnes');
      await p.click('#histList .roset'); await p.waitForTimeout(200);
      const blks = () => p.$$eval('#histList details.sess[open] .blkrow .blkname', r => r.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
      ok((await blks()).length === 3 && /Benkpress.*2 sett/.test((await blks())[0]), 'M: reorder-modus viser 3 blokker (benkpress 2 sett først): ' + (await blks()).join(' | '));
      ok(await p.locator('#histList .blkrow').nth(0).locator('.mvb[data-mv="-1"]').isDisabled(), 'M: øverste blokk har ▲ avslått');
      const mvb = await p.$eval('#histList .mvb', b => { const r = b.getBoundingClientRect(); return [r.width, r.height]; });
      ok(mvb[0] >= 44 && mvb[1] >= 44, 'M: pilknappene er store nok å treffe (' + mvb.join('×') + ')');
      await p.screenshot({ path: SHOTS + '/19-endre-rekkefolge-modus.png' });
      await p.locator('#histList .blkrow').nth(2).locator('.mvb[data-mv="-1"]').click(); await p.waitForTimeout(250); // curl opp
      ok(/curl/i.test((await blks())[1]) && /Dips/.test((await blks())[2]), 'M: ▲ på Curl flytter Curl over Dips: ' + (await blks()).join(' | '));
      await p.locator('#histList .blkrow').nth(0).locator('.mvb[data-mv="1"]').click(); await p.waitForTimeout(250); // benkpress ned
      ok(/curl/i.test((await blks())[0]) && /Benkpress/.test((await blks())[1]), 'M: ▼ på Benkpress flytter hele blokka (2 sett) ned: ' + (await blks()).join(' | '));
      await p.screenshot({ path: SHOTS + '/20-endre-rekkefolge-flyttet.png' });
      await p.click('#histList .rodone'); await p.waitForTimeout(250);
      ok((await order()).join() === 'EZ-curl,Benkpress,Benkpress,Dips,Dips', 'M: etter «Ferdig» vises settene i ny rekkefølge: ' + (await order()).join());
      const q = JSON.parse(await p.evaluate(() => localStorage.getItem('repcam.strava.queue'))).find(x => x.id === 'm-x');
      ok(q && q.sets.map(x => x.exercise).join() === 'curl,benkpress,benkpress,dips,dips', 'M: Strava-køa (ikke sendt ennå) har samme rekkefølge: ' + (q && q.sets.map(x => x.exercise).join()));
      await p.screenshot({ path: SHOTS + '/21-historikk-ny-rekkefolge.png' });
      await p.reload(); await p.waitForTimeout(500);
      await p.click('#tabs [data-v="historikk"]'); await p.waitForTimeout(200);
      if (!(await p.$('#histList details.sess[open]'))) { await p.click('#histList details.sess summary'); await p.waitForTimeout(200); }
      ok((await order()).join() === 'EZ-curl,Benkpress,Benkpress,Dips,Dips', 'M: rekkefølgen overlever omlasting');
      ok(errs.length === 0, 'M: ingen sidefeil ' + JSON.stringify(errs));
      await ctx.close();
    }
    // ---- N (9.2): supersett ----
    {
      ({ ctx, p, errs } = await open());
      const n0 = (await jget(p, 'repcam.sets')).length;
      ok(await p.isVisible('#ssBtn') && (await p.textContent('#ssBtn')).includes('Supersett'), 'N: «Supersett»-valg finnes i øvelsesvelgeren');
      await p.click('#ssBtn'); await p.waitForTimeout(300);
      ok(await p.isDisabled('#ssStart'), 'N: «Start supersett» er av før to øvelser er valgt');
      await p.click('#sheet .exrecent [data-ex="benkpress"]'); await p.waitForTimeout(100);
      ok(await p.isDisabled('#ssStart'), 'N: fortsatt av med én øvelse');
      await p.click('#sheet .exrecent [data-ex="pullups"]'); await p.waitForTimeout(100);
      ok(!(await p.isDisabled('#ssStart')), 'N: på med to øvelser');
      ok(/Benkpress/.test(await p.textContent('#ssSel')) && /Pull-ups/.test(await p.textContent('#ssSel')), 'N: valgene vises i rekkefølge: ' + (await p.textContent('#ssSel')));
      await p.screenshot({ path: SHOTS + '/22-supersett-velg.png' });
      await p.click('#ssStart'); await p.waitForTimeout(300);
      const tag = () => p.textContent('#ssTag').then(x => x.replace(/\s+/g, ' ').trim());
      ok(await p.isVisible('#logState') && /Benkpress/.test(await p.textContent('#lTitle')), 'N: supersettet starter på første øvelse (Benkpress)');
      ok(/Supersett 1\/2/.test(await tag()) && /neste: Pull-ups/.test(await tag()), 'N: etikett viser at det er supersett og hvilken som er aktiv: ' + (await tag()));
      ok((await p.$$eval('#chips .chip', e => e.map(x => x.textContent.replace(/\s+/g, ' ').trim()))).length === 2, 'N: bare de to øvelsene i supersettet vises som bytteknapper');
      ok((await p.inputValue('#lKg')) === '80' && (await p.inputValue('#lReps')) === '8', 'N: Benkpress forhåndsutfylt 80 × 8');
      await p.click('#saveSet'); await p.waitForTimeout(250);
      ok(/Pull-ups/.test(await p.textContent('#lTitle')) && /Supersett 2\/2/.test(await tag()) && /neste: Benkpress/.test(await tag()), 'N: etter ett sett byttes det automatisk til Pull-ups: ' + (await tag()));
      ok((await p.inputValue('#lKg')) === '0' && (await p.inputValue('#lReps')) === '5', 'N: Pull-ups forhåndsutfylt fra siste verdi (kroppsvekt × 5)');
      await p.screenshot({ path: SHOTS + '/23-supersett-aktiv-pullups.png' });
      await p.waitForTimeout(700); await p.click('#saveSet'); await p.waitForTimeout(250);
      ok(/Benkpress/.test(await p.textContent('#lTitle')) && /Supersett 1\/2/.test(await tag()), 'N: tilbake til Benkpress (A→B→A)');
      await p.waitForTimeout(700); await p.click('#saveSet'); await p.waitForTimeout(250);
      await p.waitForTimeout(700); await p.click('#saveSet'); await p.waitForTimeout(250);
      let all = await jget(p, 'repcam.sets'), mine = all.slice(n0);
      ok(mine.map(x => x.exercise).join() === 'benkpress,pullups,benkpress,pullups', 'N: lagret A,B,A,B: ' + mine.map(x => x.exercise).join());
      ok(mine.every(x => x.ss && x.ss === mine[0].ss), 'N: alle fire sett har samme supersett-id');
      ok(/Benkpress/.test(await p.textContent('#lTitle')), 'N: fire sett (4 trykk totalt) og vi står på Benkpress igjen');
      await p.reload(); await p.waitForTimeout(500);
      ok(await p.isVisible('#logState') && /Benkpress/.test(await p.textContent('#lTitle')) && /Supersett 1\/2/.test(await tag()), 'N: supersettet og aktiv øvelse overlever omlasting');
      await p.click('#undo'); await p.waitForTimeout(250);
      ok(/Pull-ups/.test(await p.textContent('#lTitle')) && (await jget(p, 'repcam.sets')).length === n0 + 3, 'N: angre tar bort siste sett og stiller tilbake til den øvelsen (Pull-ups)');
      await p.waitForTimeout(700); await p.click('#saveSet'); await p.waitForTimeout(250); // lagre pull-ups igjen
      await p.click('#nextEx'); await p.waitForTimeout(300);
      const act = await jget(p, 'repcam.active');
      ok(!act.ss && act.done.includes('benkpress') && act.done.includes('pullups'), 'N: «Neste øvelse» avslutter supersettet og merker begge ferdige: ' + JSON.stringify(act.done));
      ok(await p.isVisible('#pickState') && (await p.$$('#pickGrid .pbtn.done')).length >= 2, 'N: velgeren viser begge som ferdige');
      await p.screenshot({ path: SHOTS + '/24-supersett-ferdig-neste.png' });
      // vanlig øvelse etter supersettet er helt vanlig igjen
      await p.click('#pickGrid [data-ex="knebøy"]'); await p.waitForTimeout(250);
      ok(!(await p.isVisible('#ssTag')), 'N: etter supersettet: ingen supersett-etikett på vanlig øvelse');
      await p.click('#saveSet'); await p.waitForTimeout(250);
      ok(/Knebøy/.test(await p.textContent('#lTitle')), 'N: vanlig øvelse bytter ikke automatisk');
      // Historikk: supersettet er én blokk
      await p.click('#endBtn'); await p.click('#endBtn'); await p.waitForTimeout(400);
      if (await p.isVisible('#sumOk')) await p.click('#sumOk');
      ok(!(await jget(p, 'repcam.active')), 'N: Avslutt økt: ingen aktiv økt (og ingen supersett-rest)');
      await p.click('#tabs [data-v="historikk"]'); await p.waitForTimeout(250);
      if (!(await p.$('#histList details.sess[open]'))) { await p.click('#histList details.sess summary'); await p.waitForTimeout(200); }
      await p.click('#histList details.sess[open] .roset'); await p.waitForTimeout(250);
      const bn = await p.$$eval('#histList details.sess[open] .blkname', e => e.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
      ok(bn.length === 2 && /Supersett.*Benkpress.*Pull-ups.*4 sett/.test(bn[0]) && /Knebøy/.test(bn[1]), 'N: Historikk: supersettet er én blokk: ' + bn.join(' | '));
      await p.locator('#histList details.sess[open]').first().screenshot({ path: SHOTS + '/25-supersett-historikk-endre-rekkefolge.png' });
      await p.locator('#histList .blkrow').nth(1).locator('.mvb[data-mv="-1"]').click(); await p.waitForTimeout(250);
      await p.click('#histList .rodone'); await p.waitForTimeout(250);
      const ord = await p.$$eval('#histList details.sess[open] .setrow', r => r.map(x => x.textContent.trim().split(' ')[1]));
      ok(ord.join() === 'Knebøy,Benkpress,Pull-ups,Benkpress,Pull-ups', 'N: supersett-blokka flyttes samlet og beholder A,B,A,B: ' + ord.join());
      await p.locator('#histList details.sess[open]').first().screenshot({ path: SHOTS + '/26-supersett-historikk-flyttet.png' });
      ok(errs.length === 0, 'N: ingen sidefeil ' + JSON.stringify(errs));
      await ctx.close();
    }
    // ---- O (9.2): pågående økt fra 9.1 (uten ss-felt) fortsetter uten feil ----
    {
      const act = { id: 's-live91', start: new Date(Date.now() - 20 * 60e3).toISOString(), ex: 'dips', done: ['knebøy'], seen: Date.now() };
      ({ ctx, p, errs } = await open({ 'repcam.active': JSON.stringify(act) }));
      ok(await p.isVisible('#logState') && /Dips/.test(await p.textContent('#lTitle')) && !(await p.isVisible('#ssTag')), 'O: pågående 9.1-økt åpnes på Dips som vanlig øvelse (ingen supersett)');
      await p.click('#saveSet'); await p.waitForTimeout(250);
      ok(/Dips/.test(await p.textContent('#lTitle')) && (await jget(p, 'repcam.active')).done.join() === 'knebøy', 'O: lagring i pågående økt virker, ferdig-liste intakt');
      await p.click('#nextEx'); await p.waitForTimeout(250);
      ok(await p.isVisible('#pickState') && (await p.$$('#pickGrid .pbtn.sug')).length === 1, 'O: Neste øvelse viser forslag');
      ok(errs.length === 0, 'O: ingen sidefeil ' + JSON.stringify(errs));
      await ctx.close();
    }
    // ---- I: glemt økt fra 8.x (2 t gammel) lukkes og sendes til Strava ----
    const seen = Date.now() - 2 * 3600e3, start = new Date(seen - 20 * 60e3).toISOString();
    const old = { id: 's-gammel', start, seen, manualEx: 'curl', camera: { a: 1 } };
    const oldSets = JSON.parse(fixture()['repcam.sets']).concat([{ exercise: 'curl', reps: 10, kg: 20, timestamp: new Date(seen - 5 * 60e3).toISOString(), sessionId: 's-gammel' }]);
    ({ ctx, p, errs } = await open({ 'repcam.active': JSON.stringify(old), 'repcam.sets': JSON.stringify(oldSets) }));
    ok(!(await lsGet(p, 'repcam.active')) && await p.isVisible('#pickState'), 'I: gammel 8.x-økt ble avsluttet ved åpning');
    const q2 = await jget(p, 'repcam.strava.queue'); const g = q2.find(x => x.id === 's-gammel');
    ok(!!g && g.status === 'waiting' && Date.parse(g.end) === seen, 'I: sendt til Strava-køen med sluttid = siste aktivitet');
    ok(errs.length === 0, 'I: ingen sidefeil ' + JSON.stringify(errs));
    await ctx.close();
    // ---- J: tom lagring (ny bruker) ----
    ({ ctx, p, errs } = await open({}, "localStorage.clear(); localStorage.setItem('repcam.lang','nb')"));
    const nm = await p.$$eval('#pickGrid .pbtn b', e => e.map(x => x.textContent));
    ok(nm.length === 6 && nm[0] === 'Knebøy', 'J: ny bruker får en full standardliste: ' + nm.join(', '));
    await p.click('#pickGrid [data-ex="knebøy"]'); await p.click('#saveSet');
    ok((await jget(p, 'repcam.sets')).length === 1, 'J: første sett lagres');
    await ctx.close();
  } catch (e) { fails.push('Uventet feil: ' + (e.stack || e)); console.log(e.stack || e); }
  await b.close(); srv.close();
  console.log((fails.length ? 'FEILET ' : 'OK ') + 'e2e-v9: ' + passes + ' sjekker bestått, ' + fails.length + ' feil. Skjermbilder: ' + SHOTS);
  process.exit(fails.length ? 1 : 0);
})();
