// v8.55 Øvelsesliste: unike ID-er, gamle ID-er uendret, kategorier, alfabetisk sortering, navneregel, søk (æøå/store-små/deler av navn),
// «sist brukt», nb-navn i i18n = navn i Store, Strava-tekst, fasit-ID-er finnes.
const assert = require('assert'), fs = require('fs');
const S = require('./store.js'), I = require('./i18n.js'), R = require('./reps.js'), ST = require('./strava.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const nb = I.create('nb'), en = I.create('en');
// 1) ids: unique, and every id that existed in v8.54 still exists with the same id (history, kg per exercise, fasit)
const OLD = ['knebøy', 'bulgarsk', 'pullups', 'dips', 'benkpress', 'skråbenk', 'halvmark', 'roing', 'armhevinger', 'situps', 'vsitup', 'curl', 'markløft', 'skulderpress', 'utfall'];
const ids = S.EX.map(e => e.id);
ok(new Set(ids).size === ids.length, 'unike ID-er');
for (const id of OLD) ok(ids.includes(id), 'gammel ID beholdt: ' + id);
ok(S.exInfo('pushups').name === 'Push-ups', 'legacy-ID pushups viser fortsatt navn');
ok(ids.length >= 30 && ids.length <= 45, 'antall øvelser: ' + ids.length);
// 2) counted == camera models, nothing else claims counting
ok(JSON.stringify(R.IDS.slice().sort()) === JSON.stringify(S.EX.filter(e => e.counted).map(e => e.id).sort()), 'counted = Reps.IDS');
// 3) categories
ok(JSON.stringify(S.CATS) === '["overkropp","bein","core"]', 'kategorier');
ok(S.EX.every(e => S.CATS.includes(e.cat)), 'alle øvelser har gyldig kategori');
const g = S.grouped(nb.exName, 'nb');
ok(g.length === 3 && g.map(x => x.cat).join() === 'overkropp,bein,core', 'tre grupper i fast rekkefølge');
ok(g.reduce((a, x) => a + x.items.length, 0) === ids.length, 'ingen øvelse mangler i gruppene');
for (const grp of g) { const names = grp.items.map(e => nb.exName(e.id)); ok(JSON.stringify(names) === JSON.stringify(names.slice().sort((a, b) => a.localeCompare(b, 'nb'))), 'alfabetisk i ' + grp.cat + ': ' + names.join(', ')); }
ok(nb.exName('tåhev') === 'Tåhev' && g[1].items.map(e => e.id).indexOf('tåhev') > g[1].items.map(e => e.id).indexOf('stepups'), 'Å sorteres etter Z/S (nb)');
// 4) name rule: first letter upper-case, nothing else upper-case except EZ / V / initial letters of Ab wheel style names; no trailing spaces; i18n nb == Store name
for (const e of S.EX) {
  const name = nb.exName(e.id);
  ok(name === e.name, 'i18n nb = Store.name for ' + e.id + ': ' + name + ' / ' + e.name);
  ok(/^[A-ZÆØÅ]/.test(name) && name === name.trim() && !/\s{2,}/.test(name), 'format: ' + name);
  ok(!/[A-ZÆØÅ]/.test(name.replace(/^[A-ZÆØÅ]/, '').replace(/^(EZ-|V-)/, '')) || /^(EZ-|V-)/.test(name), 'bare første bokstav stor: ' + name);
  ok(en.exName(e.id) && !/^n\./.test(en.exName(e.id)), 'engelsk navn finnes: ' + e.id);
}
const nbNames = S.EX.map(e => nb.exName(e.id).toLowerCase()); ok(new Set(nbNames).size === nbNames.length, 'ingen to øvelser med samme visningsnavn');
ok(nb.exName('vsitup') === 'V-situps' && nb.exName('armhevinger') === 'Push-ups' && nb.exName('curl') === 'EZ-curl', 'endrede visningsnavn');
// 5) search
const m = (id, q) => S.matches([nb.exName(id), S.exInfo(id).name, en.exName(id)], q);
ok(m('tåhev', 'tahev') && m('tåhev', 'TÅH') && m('tåhev', 'taahev'), 'æøå-varianter: tåhev');
ok(m('skråbenk', 'skrabenk') && m('skråbenk', 'SKRÅ') && m('lårcurl', 'larcurl') && m('militærpress', 'militaerpress') && m('militærpress', 'milit'), 'æøå: skråbenk/lårcurl/militærpress');
ok(m('pullups', 'pull up') && m('pullups', 'pullups') && m('pullups', 'PULL-UPS') && m('pullups', 'ups'), 'bindestrek/mellomrom/deler av navn');
ok(m('bulgarsk', 'bulg utf') && !m('bulgarsk', 'bulg bench'), 'flere ord må alle treffe');
ok(m('benkpress', 'bench') && m('nedtrekk', 'pulldown'), 'engelsk navn treffer også');
ok(m('knebøy', '') && m('knebøy', '   '), 'tomt søk = alt');
const hits = q => S.EX.filter(e => m(e.id, q)).map(e => e.id);
ok(hits('curl').sort().join() === 'bicepscurl,curl,hammercurl,lårcurl', 'curl → ' + hits('curl').join());
ok(hits('taah').join() === 'tåhev' && hits('tahev').join() === 'tåhev', 'taah/tahev → Tåhev');
ok(hits('zzz').length === 0, 'ingen treff');
// 6) «Mest brukt»: most sets first, ties -> most recently used, last chosen always first, max 6, only offered ids, empty history ok
const mk = l => l.map(([e, i]) => ({ exercise: e, reps: 5, kg: 0, timestamp: new Date(Date.UTC(2026, 11, 5, 10, i)).toISOString() }));
const sets = mk([['knebøy', 1], ['knebøy', 2], ['knebøy', 3], ['benkpress', 4], ['benkpress', 5], ['benkpress', 6], ['benkpress', 7], ['pullups', 8], ['pullups', 9], ['pullups', 10], ['skråbenk', 11], ['skråbenk', 12], ['roing', 13], ['roing', 14], ['ukjent', 15], ['ukjent', 16], ['ukjent', 17], ['ukjent', 18], ['curl', 19], ['dips', 20], ['tåhev', 21]]);
ok(S.popular(sets).join() === 'benkpress,pullups,knebøy,roing,skråbenk,tåhev', 'rangering etter antall sett (ukjent id ignorert), uavgjort → sist brukt: ' + S.popular(sets).join());
ok(S.popular(sets, 6, 'dips').join() === 'dips,benkpress,pullups,knebøy,roing,skråbenk', 'sist valgte først, så rangering: ' + S.popular(sets, 6, 'dips').join());
ok(S.popular(sets, 6, 'benkpress').join() === 'benkpress,pullups,knebøy,roing,skråbenk,tåhev', 'sist valgte som også er mest brukt: ingen duplikat');
ok(S.popular(sets, 6, 'hengendebeinhev').join() === 'hengendebeinhev,benkpress,pullups,knebøy,roing,skråbenk', 'sist valgte uten historikk kommer først');
ok(S.popular(sets, 6, 'finnesikke')[0] === 'benkpress', 'ukjent «sist valgt» ignoreres');
ok(S.popular(sets, 6).length === 6 && S.popular(sets, 3).length === 3 && new Set(S.popular(sets, 6)).size === 6, '6 unike, maks n');
ok(S.popular(mk([['curl', 1], ['dips', 2]])).join() === 'dips,curl', 'uavgjort 1–1: nyeste først');
ok(S.popular([]).length === 0 && S.popular(undefined).length === 0 && S.popular([], 6, 'knebøy').join() === 'knebøy', 'tom historikk: ingen rad, eller bare sist valgte');
{ const big = []; for (let i = 0; i < 20000; i++) big.push({ exercise: S.EX[i % 44].id, reps: 5, kg: 0, timestamp: new Date(1e12 + i * 6e4).toISOString() }); const t0 = Date.now(); S.popular(big, 6, 'knebøy'); ok(Date.now() - t0 < 200, 'billig: 20 000 sett på ' + (Date.now() - t0) + ' ms'); }
// 7) Strava text with new exercises, old names unchanged in format
const blk = ST.describe([{ exercise: 'hipthrust', reps: 10, kg: 100 }, { exercise: 'vsitup', reps: 12, kg: 15 }, { exercise: 'knebøy', reps: 8, kg: 80 }], nb.exName);
ok(blk.includes('Hip thrust: 10 × 100 kg') && blk.includes('V-situps: 12 × 15 kg') && blk.includes('Knebøy: 8 × 80 kg'), 'Strava-tekst: ' + blk.split('\n').slice(0, 4).join(' | '));
ok(!/teach|lære/i.test(blk), 'ingen læremodus-ord i Strava-tekst');
// 8) history groups keep ids; new exercise stored/grouped like any other
{ const mem = () => { const o = {}; return { getItem: k => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); }, removeItem: k => { delete o[k]; } }; };
  const st = S.createStore(mem()); st.addSet({ exercise: 'tåhev', reps: 15, kg: 60 }, new Date('2026-12-05T10:00:00Z')); st.addSet({ exercise: 'knebøy', reps: 5, kg: 100 }, new Date('2026-12-05T10:05:00Z'));
  const gr = S.groupByExercise(st.sets()); ok(gr.some(x => x.id === 'tåhev' && x.name === 'Tåhev' && x.count === 1) && gr.some(x => x.id === 'knebøy'), 'historikk grupperer ny øvelse'); ok(st.lastKg('tåhev') === 60, 'kg huskes per ny øvelse'); }
// 9) fasit ids (Rune's teach data 1.12) all exist
const F = '/workspace/jan-teach-1201/teach-fasit-2026-12-01.json';
if (fs.existsSync(F)) { const fa = JSON.parse(fs.readFileSync(F, 'utf8')); const used = [...new Set(fa.map(x => x.exercise).filter(Boolean))]; ok(used.length > 0 && used.every(id => ids.includes(id)), 'fasit-ID-er finnes: ' + used.join()); }
console.log('test-v855 OK ' + n);
