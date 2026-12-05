// v8.54: uploaded queue records are slimmed (no heavy meta kept in IndexedDB), compact() slims old ones, a later relabel still works,
// teach chunk keys carry a page id, permission-once wiring and the version.
const F = require('./feedback.js'), assert = require('assert'), fs = require('fs');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
function memKV() { const m = new Map(), cl = x => x && { ...JSON.parse(JSON.stringify({ ...x, blob: null })), blob: x.blob };
  return { m, all: async () => [...m.values()].map(cl), get: async id => cl(m.get(id)), put: async r => { m.set(r.id, cl(r)); }, del: async id => { m.delete(id); } }; }
(async () => {
  const kv = memKV(), sent = [];
  const q = F.createQueue({ kv, now: () => 1e6, send: async (k, id, body) => { sent.push([k, id, String(body).slice(0, 200)]); } });
  const big = { pred: { exercise: 'benkpress', reps: null }, landmarks: { frames: Array.from({ length: 2000 }, () => Array(100).fill(0.5)) }, teach: { idx: 3 } };
  await q.add({ id: 'c1', setTs: 'tc-s1-0003-ab12', blob: { size: 9e6 }, mime: 'video/mp4', meta: big, label: { kind: 'teachPending' }, created: 1 });
  ok(JSON.stringify(kv.m.get('c1').meta).length > 5e5, 'pending record keeps its meta until uploaded');
  await q.process();
  const r = kv.m.get('c1'); ok(sent.map(s => s[0]).join() === 'clip,meta,label' && sent[1][2].includes('landmarks'), 'full meta was uploaded first');
  ok(r.slim && r.blob === null && !r.meta.landmarks && r.meta.pred.exercise === 'benkpress' && JSON.stringify(r).length < 600, 'uploaded record slimmed to a stub: ' + JSON.stringify(r).length + ' bytes');
  ok(await q.label('tc-s1-0003-ab12', { kind: 'teachSet', reps: 8 }), 'relabel finds the slim record');
  await q.process(); ok(sent.at(-1)[0] === 'label' && sent.at(-1)[2].includes('"reps":8') && sent.filter(s => s[0] !== 'label').length === 2, 'only the label is re-sent');
  // old fat records from before v8.54
  kv.m.set('old1', { id: 'old1', setTs: 'x', clipDone: true, metaDone: true, labelDirty: false, blob: null, meta: big, created: 0 });
  kv.m.set('pend', { id: 'pend', setTs: 'y', clipDone: false, metaDone: false, labelDirty: true, blob: { size: 1 }, meta: big, created: 0 });
  ok(await q.compact() === 1 && kv.m.get('old1').slim && !kv.m.get('old1').meta.landmarks && kv.m.get('pend').meta.landmarks, 'compact slims only uploaded records');
  ok(await q.compact() === 0, 'compact is idempotent');
  // static guards
  const app = fs.readFileSync(__dirname + '/app.js', 'utf8'), html = fs.readFileSync(__dirname + '/index.html', 'utf8'), V = (app.match(/APP_VERSION = '([\d.]+)'/) || [])[1];
  ok(/^8\.\d+$/.test(V) && [...html.matchAll(/\?v=([\d.]+)/g)].every(x => x[1] === V), 'version + cache bust ' + V);
  ok(/padStart\(4, '0'\) \+ '-' \+ PAGE_ID/.test(app), 'teach chunk key has a page id');
  ok((app.match(/motion\.enable\(\)/g) || []).length === 2 && /\$\('go'\)\.onclick = \(\) => \{ const camP = getCam/.test(app) && /\$\('startOkt'\)\.onclick/.test(app), 'motion permission only asked in the Start økt / Fortsett taps');
  ok(!/teachStart'\)\.onclick = \(\) => \{[^}]*motion\.enable/.test(app) && /teachSetStart\('again'\); tapCam\(\)/.test(app), '«Start sett»: marker first, never a motion prompt');
  console.log('test-v854 OK ' + n);
})().catch(e => { console.error(e); process.exit(1); });
