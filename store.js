// Newrun Lift (formerly RepCam) data layer (UMD: browser + node). Backward compatible with legacy repcam.sets entries {exercise,reps,kg,timestamp}.
(function (root) {
  const SETS = 'repcam.sets', SESS = 'repcam.sessions', ACTIVE = 'repcam.active';
  const GAP = 2 * 3600e3; // legacy sets more than 2h apart => new session
  /* v8.55 Øvelseslista. Regler for visningsnavn (nb): norsk bokmål, bare første bokstav stor (unntatt EZ og V), engelske
     lånord med bindestrek og flertall (Pull-ups, Chin-ups, Push-ups, Sit-ups, V-situps, Step-ups), sammensatte norske ord skrives i ett
     (Benkpress, Frontknebøy, Tåhev), utstyr som ledd først når det skiller øvelser (EZ-curl, Hammercurl, Goblet-knebøy, Kettlebell swing).
     ID-ene er faste (historikk, kg per øvelse, fasit) – bare navn og kategori kan endres. cat: overkropp | bein | core.
     counted: true = kameraet har egen tellemodell (Reps.IDS); false = kan velges og logges (læremodus/historikk/manuelt sett), telles ikke automatisk. */
  const CATS = ['overkropp', 'bein', 'core'];
  const EX = [
    // counted (camera models) – ids unchanged since v8.x
    { id: 'knebøy', name: 'Knebøy', icon: '🏋️', cat: 'bein', counted: true, active: true },
    { id: 'bulgarsk', name: 'Bulgarsk utfall', icon: '🦵', cat: 'bein', counted: true, active: true },
    { id: 'pullups', name: 'Pull-ups', icon: '🧗', cat: 'overkropp', counted: true, active: true },
    { id: 'dips', name: 'Dips', icon: '🤸', cat: 'overkropp', counted: true, active: true },
    { id: 'benkpress', name: 'Benkpress', icon: '🏋️‍♂️', cat: 'overkropp', counted: true, active: true },
    { id: 'skråbenk', name: 'Skråbenk', icon: '💪', cat: 'overkropp', counted: true, active: true },
    { id: 'halvmark', name: 'Rumensk markløft', icon: '🔥', cat: 'bein', counted: true, active: true },
    { id: 'roing', name: 'Stående roing', icon: '🚣', cat: 'overkropp', counted: true, active: true },
    { id: 'armhevinger', name: 'Push-ups', icon: '💥', cat: 'overkropp', counted: true, active: true },
    { id: 'situps', name: 'Sit-ups', icon: '🙇', cat: 'core', counted: true, active: true },
    { id: 'vsitup', name: 'V-situps', icon: '🔺', cat: 'core', counted: true, active: true },
    { id: 'curl', name: 'EZ-curl', icon: '💪', cat: 'overkropp', counted: true, active: true },
    // previously hidden legacy ids, now selectable (same ids, so old history keeps rendering)
    { id: 'markløft', name: 'Markløft', icon: '🔥', cat: 'bein', counted: false },
    { id: 'skulderpress', name: 'Skulderpress', icon: '🙌', cat: 'overkropp', counted: false },
    { id: 'utfall', name: 'Utfall', icon: '🦵', cat: 'bein', counted: false },
    // new v8.55 – overkropp
    { id: 'bicepscurl', name: 'Bicepscurl', icon: '💪', cat: 'overkropp', counted: false },
    { id: 'chinups', name: 'Chin-ups', icon: '🧗', cat: 'overkropp', counted: false },
    { id: 'enarmsroing', name: 'Enarmsroing', icon: '🚣', cat: 'overkropp', counted: false },
    { id: 'facepulls', name: 'Face pulls', icon: '🎯', cat: 'overkropp', counted: false },
    { id: 'flyes', name: 'Flyes', icon: '🦅', cat: 'overkropp', counted: false },
    { id: 'franskpress', name: 'Franskpress', icon: '💪', cat: 'overkropp', counted: false },
    { id: 'hammercurl', name: 'Hammercurl', icon: '🔨', cat: 'overkropp', counted: false },
    { id: 'militærpress', name: 'Militærpress', icon: '🙌', cat: 'overkropp', counted: false },
    { id: 'nedtrekk', name: 'Nedtrekk', icon: '⬇️', cat: 'overkropp', counted: false },
    { id: 'sidehev', name: 'Sidehev', icon: '🤷', cat: 'overkropp', counted: false },
    { id: 'sittenderoing', name: 'Sittende roing', icon: '🚣', cat: 'overkropp', counted: false },
    { id: 'skuldertrekk', name: 'Skuldertrekk', icon: '🤷', cat: 'overkropp', counted: false },
    { id: 'triceps', name: 'Triceps pushdown', icon: '⬇️', cat: 'overkropp', counted: false },
    // new v8.55 – bein
    { id: 'beinpress', name: 'Beinpress', icon: '🦿', cat: 'bein', counted: false },
    { id: 'frontknebøy', name: 'Frontknebøy', icon: '🏋️', cat: 'bein', counted: false },
    { id: 'gobletknebøy', name: 'Goblet-knebøy', icon: '🏋️', cat: 'bein', counted: false },
    { id: 'hipthrust', name: 'Hip thrust', icon: '🍑', cat: 'bein', counted: false },
    { id: 'kettlebellswing', name: 'Kettlebell swing', icon: '🔔', cat: 'bein', counted: false },
    { id: 'knestrekk', name: 'Knestrekk', icon: '🦵', cat: 'bein', counted: false },
    { id: 'lårcurl', name: 'Lårcurl', icon: '🦵', cat: 'bein', counted: false },
    { id: 'stepups', name: 'Step-ups', icon: '🪜', cat: 'bein', counted: false },
    { id: 'sumomarkløft', name: 'Sumo-markløft', icon: '🔥', cat: 'bein', counted: false },
    { id: 'tåhev', name: 'Tåhev', icon: '🦶', cat: 'bein', counted: false },
    // new v8.55 – core
    { id: 'abwheel', name: 'Ab wheel', icon: '🛞', cat: 'core', counted: false },
    { id: 'backextensions', name: 'Back extensions', icon: '🔙', cat: 'core', counted: false },
    { id: 'crunches', name: 'Crunches', icon: '🙇', cat: 'core', counted: false },
    { id: 'hengendebeinhev', name: 'Hengende beinhev', icon: '🧗', cat: 'core', counted: false },
    { id: 'liggendebeinhev', name: 'Liggende beinhev', icon: '🔺', cat: 'core', counted: false },
    { id: 'russiantwist', name: 'Russian twist', icon: '🌀', cat: 'core', counted: false }
  ];
  const LEGACY = [{ id: 'pushups', name: 'Push-ups', icon: '⚡', cat: 'overkropp', counted: false }]; // old id, not offered (Push-ups = armhevinger)
  const exInfo = id => EX.find(e => e.id === id) || LEGACY.find(e => e.id === id) || { id, name: id ? id[0].toUpperCase() + id.slice(1) : 'Øvelse', icon: '🏋️' };
  // v8.55 search: lower-case, accents and æøå/äö folded, spaces/hyphens ignored. A name is compared in two spellings: å→a, ø→o and
  // å→aa, ø→oe, so «tahev», «taahev» and «tåhev» all find Tåhev. Query words must all occur (parts of the name are enough).
  const strip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const fold = s => strip(String(s == null ? '' : s).toLowerCase().replace(/æ|ä/g, 'ae').replace(/ø|ö/g, 'o').replace(/å/g, 'a'));
  const foldAlt = s => strip(String(s == null ? '' : s).toLowerCase().replace(/æ|ä/g, 'ae').replace(/ø|ö/g, 'oe').replace(/å/g, 'aa'));
  const foldQ = s => String(s == null ? '' : s).toLowerCase().trim().split(/\s+/).map(fold).filter(Boolean);
  function matches(names, q) { const ws = foldQ(q); if (!ws.length) return true; const ns = [].concat(names).flatMap(n => [fold(n), foldAlt(n)]); return ws.every(w => ns.some(n => n.includes(w))); }
  // [{cat, items:[ex…]}] in CATS order, alphabetical inside each group (localeCompare)
  function grouped(nameOf, locale, list = EX) {
    return CATS.map(cat => ({ cat, items: list.filter(e => e.cat === cat).sort((a, b) => nameOf(a.id).localeCompare(nameOf(b.id), locale || 'nb')) })).filter(g => g.items.length);
  }
  // v8.55 «Mest brukt» (Rune 5.12): most sets per exercise in the local history first, ties -> most recently used; `first` (the last
  // chosen exercise) is always in front. One pass over the sets, computed once when the picker opens. No history -> just `first` (or nothing).
  function popular(sets, n = 6, first = []) {
    const ok = new Set(EX.map(e => e.id)), cnt = new Map(), last = new Map();
    for (const s of sets || []) { if (!s || !ok.has(s.exercise)) continue; const ts = s.timestamp ? new Date(s.timestamp).getTime() || 0 : 0; cnt.set(s.exercise, (cnt.get(s.exercise) || 0) + 1); if (ts >= (last.get(s.exercise) || 0)) last.set(s.exercise, ts); }
    const out = []; [].concat(first).forEach(id => { if (id && ok.has(id) && !out.includes(id)) out.push(id); });
    const rest = [...cnt.keys()].filter(id => !out.includes(id)).sort((a, b) => cnt.get(b) - cnt.get(a) || last.get(b) - last.get(a));
    return out.concat(rest).slice(0, n);
  }
  const read = (ls, k, d) => { try { const v = JSON.parse(ls.getItem(k)); return v == null ? d : v; } catch { return d; } };
  const t = s => new Date(s.timestamp).getTime();
  const vol = arr => arr.reduce((a, s) => a + (+s.reps || 0) * (+s.kg || 0), 0);
  // Assign sessionIds to legacy sets (no mutation of storage needed)
  function normalize(sets) {
    const out = sets.filter(s => s && s.timestamp).map(s => ({ ...s })).sort((a, b) => t(a) - t(b));
    let cur = null, last = -Infinity;
    for (const s of out) {
      if (s.sessionId) { last = t(s); cur = null; continue; }
      if (!cur || t(s) - last > GAP) cur = 'legacy-' + t(s);
      s.sessionId = cur; last = t(s);
    }
    return out;
  }
  function sessions(sets, meta = []) {
    const m = new Map();
    for (const s of normalize(sets)) {
      if (!m.has(s.sessionId)) m.set(s.sessionId, { id: s.sessionId, sets: [] });
      m.get(s.sessionId).sets.push(s);
    }
    return [...m.values()].map(x => {
      const md = meta.find(y => y.id === x.id) || {};
      const start = md.start || x.sets[0].timestamp, end = md.end || x.sets[x.sets.length - 1].timestamp;
      return { ...x, start, end, volume: vol(x.sets), reps: x.sets.reduce((a, s) => a + (+s.reps || 0), 0) };
    }).sort((a, b) => new Date(b.start) - new Date(a.start));
  }
  const dayKey = d => { d = new Date(d); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  function groupByExercise(sets) {
    const m = new Map();
    for (const s of sets) { const k = s.exercise || 'knebøy'; if (!m.has(k)) m.set(k, []); m.get(k).push(s); }
    return [...m.entries()].map(([id, arr]) => {
      const reps = arr.map(s => +s.reps || 0), same = reps.every(r => r === reps[0]);
      return { id, ...exInfo(id), sets: arr, count: arr.length, topKg: Math.max(...arr.map(s => +s.kg || 0)), volume: vol(arr),
        label: arr.length + ' sett ' + (same ? '× ' + reps[0] + ' reps' : '· ' + Math.min(...reps) + '–' + Math.max(...reps) + ' reps') };
    });
  }
  // Top kg per day for an exercise, oldest→newest, last n days with data
  function kgHistory(sets, ex, n = 8) {
    const m = new Map();
    for (const s of normalize(sets)) if ((s.exercise || 'knebøy') === ex) { const k = dayKey(s.timestamp); m.set(k, Math.max(m.get(k) || 0, +s.kg || 0)); }
    return [...m.values()].slice(-n);
  }
  function weekStart(d) { d = new Date(d); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }
  function weekly(sets, now = new Date()) {
    const ws = weekStart(now), prev = new Date(ws); prev.setDate(prev.getDate() - 7);
    const days = Array(7).fill(0); let last = 0;
    for (const s of sets) {
      const ts = t(s), v = (+s.reps || 0) * (+s.kg || 0);
      if (ts >= ws.getTime() && ts < ws.getTime() + 7 * 864e5) days[Math.floor((ts - ws.getTime()) / 864e5)] += v;
      else if (ts >= prev.getTime() && ts < ws.getTime()) last += v;
    }
    const total = days.reduce((a, b) => a + b, 0);
    return { days, total, last, pct: last ? Math.round((total - last) / last * 100) : null, today: (now.getDay() + 6) % 7 };
  }
  function todaySets(sets, now = new Date()) { const k = dayKey(now); return normalize(sets).filter(s => dayKey(s.timestamp) === k); }
  function summary(sess) {
    return { sets: sess.sets.length, reps: sess.sets.reduce((a, s) => a + (+s.reps || 0), 0), volume: vol(sess.sets),
      durationMin: Math.max(0, Math.round((new Date(sess.end) - new Date(sess.start)) / 60000)) };
  }
  function createStore(ls) {
    const api = {
      sets: () => read(ls, SETS, []),
      meta: () => read(ls, SESS, []),
      active: () => read(ls, ACTIVE, null),
      save: (k, v) => ls.setItem(k, JSON.stringify(v)),
      startSession(now = new Date()) {
        let a = api.active(); if (a) return a;
        a = { id: 's-' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 6), start: now.toISOString() };
        api.save(ACTIVE, a); return a;
      },
      addSet(set, now = new Date()) {
        const a = api.startSession(now), s = api.sets();
        // The timestamp is the set's id (edit/delete/undo/Strava/clip labels): never reuse one, even for two saves in the same ms.
        let ms = now.getTime(); while (s.some(x => x && x.timestamp === new Date(ms).toISOString())) ms++;
        const rec = { exercise: 'knebøy', ...set, timestamp: new Date(ms).toISOString(), sessionId: a.id };
        s.push(rec); api.save(SETS, s); return rec;
      },
      // Merge fields into the active session (heartbeat 'seen', manual exercise…) so it survives backgrounding and reloads.
      touchActive(patch) { const a = api.active(); if (!a) return null; const n = { ...a, ...patch }; api.save(ACTIVE, n); return n; },
      endSession(now = new Date()) {
        const a = api.active(); if (!a) return null;
        ls.removeItem(ACTIVE);
        const sets = api.sets().filter(s => s.sessionId === a.id);
        const sess = { id: a.id, start: a.start, end: now.toISOString(), sets };
        if (sets.length) { const m = api.meta(); m.push({ id: a.id, start: a.start, end: sess.end }); api.save(SESS, m); }
        return { ...sess, ...summary(sess) };
      },
      // Removes EVERY record with this timestamp: duplicated records (same id) would otherwise "come back" one by one.
      deleteSet(timestamp) {
        const all = api.sets(), s = all.filter(x => !x || x.timestamp !== timestamp);
        if (s.length === all.length) return false; api.save(SETS, s);
        const ids = new Set(s.map(x => x.sessionId)); api.save(SESS, api.meta().filter(m => ids.has(m.id))); return true;
      },
      // Delete a whole session (every set + its meta). Legacy sessions (computed ids) work too. Returns number of sets removed.
      deleteSession(id) {
        const gone = new Set(normalize(api.sets()).filter(x => x.sessionId === id).map(x => x.timestamp));
        const s = api.sets().filter(x => !(x && gone.has(x.timestamp) && (!x.sessionId || x.sessionId === id)));
        const n = api.sets().length - s.length; api.save(SETS, s);
        api.save(SESS, api.meta().filter(m => m.id !== id)); return n;
      },
      // v8.13: add a set to a FINISHED session (edited afterwards from Historikk). It gets a fresh, unique timestamp right
      // after the session's last set (so it sorts last and the session's time window barely moves). Returns the record or null.
      addSetTo(sessionId, set) {
        const mine = normalize(api.sets()).filter(x => x.sessionId === sessionId); if (!mine.length) return null;
        const s = api.sets(); let ms = Math.max(...mine.map(t)) + 1000;
        while (s.some(x => x && x.timestamp === new Date(ms).toISOString())) ms++;
        const rec = { exercise: 'knebøy', reps: 0, kg: 0, ...set, timestamp: new Date(ms).toISOString(), sessionId, added: true };
        s.push(rec); api.save(SETS, s); return rec;
      },
      sessionOf(timestamp) { const x = normalize(api.sets()).find(y => y.timestamp === timestamp); return x ? x.sessionId : null; },
      // Patch a logged set (reps, kg, exercise). Returns the updated record or null.
      updateSet(timestamp, patch) {
        const s = api.sets(), i = s.findIndex(x => x.timestamp === timestamp);
        if (i < 0) return null;
        const p = {};
        if (patch.reps != null) p.reps = Math.max(0, Math.round(+patch.reps || 0));
        if (patch.kg != null) p.kg = Math.max(0, Math.round((+patch.kg || 0) * 100) / 100);
        if (patch.exercise) p.exercise = patch.exercise;
        if ('camera' in patch) p.camera = patch.camera || null; // v8.33 {sessionPos, derivedAngle, angle, overridden}
        // v8.25 'usikker' marker (tempo rule, no answer): set explicitly, cleared by any edit of the set
        if (patch.unsure != null) p.unsure = !!patch.unsure; else if (Object.keys(p).length) p.unsure = false;
        s[i] = { ...s[i], ...p }; api.save(SETS, s); return s[i];
      },
      // Last weight used for an exercise (default for the next set); null if never logged.
      // Optional `before` (ISO date or Date): last kg of this exercise strictly earlier than that time (previous session).
      lastKg(ex, before) { const s = api.sets(), cut = before != null ? +new Date(before) : Infinity;
        for (let i = s.length - 1; i >= 0; i--) if ((s[i].exercise || 'knebøy') === ex && +new Date(s[i].timestamp) < cut) return +s[i].kg || 0; return null; },
      sessions: () => sessions(api.sets(), api.meta()),
      exportJSON: () => JSON.stringify({ app: 'Newrun Lift', exported: new Date().toISOString(), sets: api.sets(), sessions: api.meta() }, null, 2)
    };
    return api;
  }
  const lib = { EX, LEGACY, CATS, fold, matches, grouped, popular, exInfo, normalize, sessions, groupByExercise, kgHistory, weekly, weekStart, todaySets, summary, createStore, volume: vol };
  if (typeof module !== 'undefined') module.exports = lib; else root.Store = lib;
})(this);
