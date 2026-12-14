// Lager tests/fixtures/ls-858.json: syntetisk øyeblikksbilde av localStorage slik 8.58 lagret det (ingen ekte data).
// Bruk: node tests/fixtures/make-ls-858.js   (deterministisk – samme fil hver gang)
const fs = require('fs'), path = require('path');
const plan = [
  ['s-mi0a1b', '2026-11-24T17:00:00.000Z', [['benkpress', 8, 70], ['benkpress', 8, 72.5], ['benkpress', 6, 75], ['pullups', 6, 0], ['pullups', 5, 0], ['dips', 8, 0]]],
  ['s-mi5c2d', '2026-11-27T17:00:00.000Z', [['knebøy', 8, 90], ['knebøy', 8, 90], ['knebøy', 8, 90], ['benkpress', 8, 72.5], ['benkpress', 8, 75]]],
  ['s-mj0e3f', '2026-12-01T17:00:00.000Z', [['halvmark', 5, 110], ['halvmark', 5, 110], ['halvmark', 5, 110], ['pullups', 6, 0], ['pullups', 6, 0], ['pullups', 5, 0], ['curl', 10, 20], ['curl', 10, 20]]],
  ['s-mj4g4h', '2026-12-05T09:00:00.000Z', [['benkpress', 8, 75], ['benkpress', 8, 77.5], ['benkpress', 6, 80], ['knebøy', 5, 100], ['knebøy', 5, 100], ['dips', 10, 0], ['dips', 10, 0], ['roing', 10, 50]]],
  ['s-mj8i5j', '2026-12-12T17:00:00.000Z', [['benkpress', 8, 80], ['benkpress', 8, 80], ['knebøy', 5, 100], ['knebøy', 5, 102.5], ['knebøy', 5, 102.5], ['skråbenk', 10, 60]]]
];
const sets = [], sessions = [];
for (const [id, start, list] of plan) {
  const t0 = Date.parse(start); let t = t0;
  list.forEach(([exercise, reps, kg], i) => {
    t += 4 * 60e3;
    const s = { exercise, reps, kg, timestamp: new Date(t).toISOString(), sessionId: id };
    if (i % 3 === 0) s.camera = { sessionPos: { dir: 'rear', deg: 45, side: null }, derivedAngle: 'rear45', angle: 'rear45', overridden: false };
    if (i === 2) s.unsure = true;
    if (i === 4) s.added = true;
    sets.push(s);
  });
  sessions.push({ id, start, end: new Date(t + 60e3).toISOString() });
}
const ls = {
  'repcam.sets': JSON.stringify(sets),
  'repcam.sessions': JSON.stringify(sessions),
  'repcam.kg.benkpress': '80', 'repcam.kg.knebøy': '102.5', 'repcam.kg.halvmark': '110', 'repcam.kg.pullups': '0', 'repcam.kg.dips': '0', 'repcam.kg.curl': '20', 'repcam.kg.roing': '50', 'repcam.kg.skråbenk': '60', 'repcam.kg.skulderpress': '30',
  'repcam.profile': JSON.stringify({ name: 'Rune', bw: 91.3 }),
  'repcam.lang': 'nb', 'repcam.theme': 'dark', 'repcam.onboarded': '1',
  'repcam.strava.tok': JSON.stringify({ access_token: 'FAKE-ACCESS', refresh_token: 'FAKE-REFRESH', expires_at: 4102444800, athlete: 'Rune T.' }),
  'repcam.strava.queue': JSON.stringify([{ id: 's-mj4g4h', start: sessions[3].start, end: sessions[3].end, status: 'synced', activityId: '1234567890123', activityName: 'Styrketrening', added: 1796000000000, sets: sets.filter(s => s.sessionId === 's-mj4g4h').map(s => ({ exercise: s.exercise, reps: s.reps, kg: s.kg, timestamp: s.timestamp })) }]),
  // 8.x-rester uten funksjon i 9 (kamera, telling, læremodus, klippkø, regelbrytere)
  'repcam.fb.id': 'abc123', 'repcam.fb.queue': '[]', 'repcam.teach.on': '1', 'repcam.teach.angle': 'rear45', 'repcam.camAngle': 'rear45', 'repcam.cam.facing': 'user',
  'repcam.fitMode': 'fill', 'repcam.tempo': 'off', 'repcam.autoReset': '1', 'repcam.sig': '3', 'repcam.ruleLog': '[]', 'repcam.skel': '1', 'repcam.recWarn': '1', 'repcam.idleEndMs': '1800000',
  // ukjente nøkler skal ikke røres
  'repcam.mystery': 'keep-me', 'unrelated.key': 'keep-me-too'
};
const out = path.join(__dirname, 'ls-858.json');
fs.writeFileSync(out, JSON.stringify({ localStorage: ls }, null, 1) + '\n');
console.log('skrev ' + out + ' (' + sets.length + ' sett, ' + sessions.length + ' økter)');
