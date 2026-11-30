// Convert pulled feedback clips (clips/<install>/<id>.{mp4,webm,meta.json,label.json}) to eval manifest entries.
// gt = the user's label (corrected/confirmed/implicit); notASet → gt 0 (negative clip); missed → gt null + needsCount.
// v8.53 Læremodus: a teach label (label.teach) is fasit as soon as Rune answered (confirmed): exercise, camera angle, kg and reps are
// his own; the app's hidden shadow count (appReps/appExercise/appKg/shadow) rides along for comparison. Unanswered teach clips
// (teachPending) get gt null + needsCount. Set windows are «contains the set» (marginS uncertain at both ends, negativeOk:false);
// pause windows (between «Ferdig med settet» and the next «Start sett») are gt 0 not-set data (negativeOk:true). Also writes teach-fasit.json next to the manifest (only confirmed teach clips).
const fs = require('fs'), path = require('path');
const [dir = 'clips', out = 'manifest.json'] = process.argv.slice(2);
const rd = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const entries = [];
for (const inst of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
  const d = path.join(dir, inst); if (!fs.statSync(d).isDirectory()) continue;
  for (const f of fs.readdirSync(d)) {
    const m = f.match(/^(.+)\.(mp4|webm)$/); if (!m) continue;
    const id = m[1], meta = rd(path.join(d, id + '.meta.json')) || {}, lab = rd(path.join(d, id + '.label.json')) || {}, pred = meta.pred || {};
    if (['teachChunk', 'teachSet', 'teachPause'].includes(lab.kind)) { // v8.53 whole-session film: one chunk with set + pause intervals (pause = not reps)
      const T = meta.teach || {}, sets = lab.sets || [], segs = (lab.intervals || T.intervals || []).map(iv => {
        const st = iv.set ? sets.find(x => x.set === iv.set) : null;
        return iv.type === 'set' ? { type: 'set', set: iv.set, from: iv.from, to: iv.to, whole: !!(iv.startsHere && iv.endsHere), exercise: st && st.exercise, angle: st && st.angle, kg: st && st.kg, reps: st && st.confirmed ? st.reps : null, notASet: !!(st && st.notASet), plannedReps: st ? st.plannedReps : null, fasit: !!(st && st.confirmed), appReps: st ? st.appReps : null, containsSet: true, marginS: iv.marginS ?? 3, buttonStart: iv.buttonStart ?? null, buttonEnd: iv.buttonEnd ?? null, negativeOk: false /* never use any part of a set clip as not-rep data; the set starts some seconds after Start */ }
          : { type: 'pause', from: iv.from, to: iv.to, gt: 0 }; });
      entries.push({ id: 'fb-' + id, chunk: true, clipKind: lab.kind, session: lab.session || T.session || null, idx: lab.idx ?? T.idx ?? null, exercise: lab.exercise || null, angle: lab.angle || null, view: lab.angle || null,
        gt: null, segments: segs, fasit: segs.filter(x => x.type === 'set').every(x => x.fasit), teach: true, source: 'teach', license: 'private (Rune)', file: path.resolve(d, f),
        shadowSets: T.shadowSets || [], events: T.events || [], durationS: T.durationS ?? meta.durationS ?? null, notes: `teach chunk ${lab.idx}; ${segs.map(x => x.type === 'set' ? `set ${x.exercise}×${x.reps ?? '?'}` : 'pause').join(', ')}`,
        app: meta.app || null, created: meta.created || null, install: inst });
      continue;
    }
    if (lab.teach) { // v8.53
      const fasit = !!lab.confirmed;
      entries.push({ id: 'fb-' + id, exercise: lab.exercise || null, gt: fasit ? (lab.notASet ? 0 : lab.reps) : null, view: lab.angle || meta.viewHint || null, angle: lab.angle || null,
        notes: `teach ${lab.kind || '?'}; app ${meta.app || '?'} shadow ${lab.appExercise || '-'} × ${lab.appReps ?? '-'}${fasit ? '' : '; NOT ANSWERED: count reps manually'}`,
        source: 'teach', license: 'private (Rune)', file: path.resolve(d, f), kg: lab.kg ?? null, label: lab.kind || null, teach: true, fasit,
        negative: !!lab.notASet, needsCount: !fasit, pred, shadow: lab.shadow || (meta.teach && meta.teach.shadow) || null, appReps: lab.appReps ?? null, appExercise: lab.appExercise ?? null, appKg: lab.appKg ?? null,
        repTimes: meta.repTimes || [], facing: meta.facing || null, app: meta.app || null, created: meta.created || null, install: inst });
      continue;
    }
    entries.push({ id: 'fb-' + id, exercise: lab.missed ? (pred.exercise || null) : (lab.exercise || pred.exercise || null),
      gt: lab.missed ? null : lab.notASet ? 0 : (lab.reps ?? pred.reps ?? null), view: meta.viewHint || null,
      notes: `feedback ${lab.kind || 'unlabeled'}; app ${meta.app || '?'} predicted ${pred.exercise || '-'} × ${pred.reps ?? '-'}${lab.missed ? '; MISSED set: count reps manually' : ''}`,
      source: 'feedback', license: 'private (Rune)', file: path.resolve(d, f), kg: lab.kg ?? pred.kg ?? null,
      label: lab.kind || null, negative: !!lab.notASet, needsCount: !!lab.missed, pred, repTimes: meta.repTimes || [], facing: meta.facing || null,
      app: meta.app || null, created: meta.created || null, install: inst, teach: false, fasit: false });
  }
}
entries.sort((a, b) => String(a.created).localeCompare(String(b.created)));
fs.writeFileSync(out, JSON.stringify(entries, null, 1));
const teach = entries.filter(e => e.teach && !e.chunk && e.fasit), tOut = path.join(path.dirname(out), 'teach-fasit.json');
const rows = teach.map(e => ({ id: e.id, file: e.file, exercise: e.exercise, angle: e.angle, kg: e.kg, reps: e.gt, notASet: e.negative, appReps: e.appReps, appExercise: e.appExercise, appKg: e.appKg, app: e.app, created: e.created }));
// v8.53 chunks: every confirmed set window and every pause window (gt 0 = not reps), with the chunk file and times in it
for (const e of entries.filter(x => x.chunk)) for (const g of e.segments) if (g.type === 'pause' || g.fasit)
  rows.push({ id: e.id + (g.type === 'set' ? '-set' + g.set : '-pause' + g.from), file: e.file, session: e.session, idx: e.idx, type: g.type, from: g.from, to: g.to, whole: g.whole ?? true, ...(g.type === 'set' ? { containsSet: true, marginS: g.marginS, buttonStart: g.buttonStart, buttonEnd: g.buttonEnd, negativeOk: false } : { negativeOk: true }),
    exercise: g.exercise || null, angle: g.angle || null, kg: g.kg ?? null, reps: g.type === 'pause' ? 0 : g.reps, notASet: !!g.notASet, plannedReps: g.plannedReps ?? null, appReps: g.appReps ?? null, app: e.app, created: e.created });
fs.writeFileSync(tOut, JSON.stringify(rows, null, 1));
console.log(`${entries.length} manifest entries → ${out}; ${rows.length} teach fasit rows → ${tOut}; ${entries.filter(e => e.teach && !e.fasit).length} teach clips unanswered`);
