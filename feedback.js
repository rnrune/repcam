// Newrun Lift "Help improve" feedback: per-set clip recording, ground-truth labels from the user's corrections,
// background upload with a retry queue. UMD: the pure parts (queue, labels, mime pick) are unit-tested in node.
(function (root) {
  const KEYS = { on: 'repcam.fb.on', inst: 'repcam.fb.install', tok: 'repcam.fb.token', stats: 'repcam.fb.stats' };
  const MIMES = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const MAX_BYTES = 48 * 1024 * 1024;
  // v8.18 upload safety net (reviewable config). Every clip + meta + label lives in IndexedDB until the Worker confirmed it
  // (HTTP 2xx); only then the local video blob is dropped. Retries: on load, 'online', foreground/pageshow and every periodMs
  // while visible, with backoff capped at maxBackoffMs. Kill switch for automatic retries: localStorage repcam.fb.retryOff=1
  // (manual «Send nå» still works). New clips are not recorded once unsent local video exceeds maxLocalBytes.
  const QUEUE_CFG = { retry: true, maxBackoffMs: 5 * 60e3, periodMs: 30e3, maxLocalBytes: 400 * 1024 * 1024,
    timeoutMs: 45e3, minBps: 50e3, stuckMs: 10 * 60e3,
    // v8.53: iOS can close or freeze IndexedDB mid-session (InvalidStateError 17.11 and 26.11). Avslutt+Start
    // reuses the same JS context and the same dead connection, so a restart does not help (29.11 after 11:10).
    idbTimeoutMs: 8e3, recStopTimeoutMs: 4e3, slim: (typeof localStorage === 'undefined' || localStorage.getItem('repcam.fb.slim') !== 'off') /* v8.54 */ }; // per request: 45 s + size at 50 kB/s; a run older than stuckMs is abandoned
  function pickMime(isSupported) { for (const m of MIMES) { try { if (isSupported(m)) return m; } catch {} } return ''; }
  function rid(n, rnd) { const b = new Uint8Array(n); rnd(b); return [...b].map(x => x.toString(16).padStart(2, '0')).join(''); }
  // Ground truth from what the user did with the set. Undo/delete = not a set; edit = corrected values; untouched = confirmed implicitly.
  function labelFrom(pred, action, val) {
    if (action === 'missed') return { kind: 'missed', exercise: null, reps: null, kg: null, notASet: false, missed: true };
    if (action === 'tempo') return { kind: 'tempoRemoved', exercise: pred.exercise, reps: pred.reps, kg: pred.kg, notASet: null, missed: false }; // v8.24: removed by the tempo rule, no user answer — not ground truth
    if (action === 'delete') return { kind: 'notASet', exercise: pred.exercise, reps: 0, kg: pred.kg, notASet: true, missed: false };
    const v = { ...pred, ...(val || {}) };
    const changed = ['exercise', 'reps', 'kg'].filter(k => String(v[k]) !== String(pred[k]));
    return { kind: action === 'edit' ? (changed.length ? 'corrected' : 'confirmed') : 'implicit', exercise: v.exercise, reps: +v.reps, kg: +v.kg, notASet: false, missed: false, changed, ...(v.camera ? { camera: v.camera } : {}) }; /* v8.33: camera angle travels with the label */
  }
  /* v8.53 Læremodus (Rune 30.11: «Jeg trykker velger øvelse, vinkel og vekt, så lagrer du kun disse filmene fremover»).
     Clips are recorded ONLY while teach mode is on. The label is Rune's own fasit: exercise / camera angle / kg chosen before the
     set, reps confirmed (prefilled with the app's count) after it, or «ikke et sett». confirmed:false = no answer yet (not fasit). */
  const TEACH_CFG = { angles: ['side', 'front', 'front45', 'rear45', 'rear'], kgQuick: [0, 20, 40, 60, 80, 100, 120], repsQuick: [3, 5, 6, 8, 10, 12, 15], repQuick: 20, maxReps: 99,
    // whole-session film: bitrate (1 Mbit/s ≈ 7.5 MB/min), chunk length in pauses / hard cap during a set (landmarks at 25 Hz
    // ≈ 0.5 MB/min packed, worker MAX_JSON 2 MB), local queue cap (≤ half the free space), session auto-end after this idle time
    bps: 1e6, marginS: 3, /* Rune 30.11: «et par sekunder fra jeg trykker start til jeg er i gang … og fra jeg er ferdig til jeg trykker avslutt»: the buttons bracket the set, they are not rep boundaries; the first/last marginS of a set clip are never used as not-rep data */ chunkMs: 150e3, maxChunkMs: 240e3, minChunkMs: 1000, /* a button tap less than 1 s after the previous cut does not cut (a sub-second MediaRecorder piece can come out empty): the next clip is mixed and its intervals still mark set/pause */ maxLocalBytes: 1500 * 1024 * 1024, idleEndMs: 30 * 60e3 };
  // ans: { reps, notASet, confirmed, missed, app, shadow } — shadow = what the app's hidden counter saw (never shown, never fasit)
  function teachLabel(pred, sel, ans = {}) {
    pred = pred || {}; sel = sel || {}; const sh = ans.shadow || null;
    const notASet = !!ans.notASet || (!!ans.confirmed && +ans.reps === 0);
    const reps = notASet ? 0 : (ans.reps != null && ans.reps !== '' ? Math.max(0, Math.min(TEACH_CFG.maxReps, Math.round(+ans.reps) || 0)) : null); // no prefill: null until Rune answers
    return { kind: notASet ? 'notASet' : ans.confirmed ? 'teach' : 'teachPending', teach: true, confirmed: !!ans.confirmed,
      exercise: sel.ex || pred.exercise || null, angle: TEACH_CFG.angles.includes(sel.angle) ? sel.angle : null,
      kg: sel.kg != null ? +sel.kg : (pred.kg ?? null), reps, notASet, missed: !!ans.missed && !notASet, plannedReps: ans.planned != null ? +ans.planned : null,
      appReps: sh ? sh.reps : null, appExercise: sh ? sh.exGuess : null, appKg: sh ? sh.kgGuess : null, shadow: sh,
      ...(ans.app ? { app: ans.app } : {}) };
  }
  // Camera angle as seen for THIS exercise -> session camera position (camera.js), so Camera.derive(pos, ex) === angle
  // (lying presses face the other way: front/rear flip). Keeps the plate tracker and the per-set camera meta consistent.
  function teachCamPos(angle, ex, flip) {
    if (!TEACH_CFG.angles.includes(angle)) return null;
    if (angle === 'side') return { dir: 'side', deg: 90, side: null };
    let a = angle; if (flip && flip[ex]) a = a.startsWith('front') ? a.replace('front', 'rear') : a.replace('rear', 'front');
    return { dir: a.startsWith('front') ? 'front' : 'rear', deg: a.endsWith('45') ? 45 : 0, side: null };
  }
  // Queue over an async kv store {all(), get(id), put(rec), del(id)} (IndexedDB in the browser, Map in tests).
  // rec: { id, setTs, blob, mime, meta, label, clipDone, metaDone, labelDirty, tries, next }
  // v8.18: requests in flight, so a forced «Send nå» can abort a stalled one and retry at once instead of waiting on it
  const INFLIGHT = new Set();
  function abortInflight() { for (const a of INFLIGHT) { try { a.abort(); } catch {} } INFLIGHT.clear(); }
  /* v8.54 memory (1.12: iOS reloaded the page 5× in one teach session, 4 right after «Ferdig med settet»). Uploaded records were never
     removed from IndexedDB: the blob was dropped but the meta with its landmarks (0.3–0.7 MB JSON each) stayed for ever (~150 MB at
     session start), and every stats()/label()/upload pass read ALL of them into memory with getAll() – several times per cut. Now an
     uploaded record keeps only a small stub (id, setTs, label, pred) so a later relabel still works, and old records are slimmed one at
     a time with a cursor. Kill switch: localStorage repcam.fb.slim = off. */
  function slimRec(c) { if (c.slim) return false; c.blob = null; c.meta = c.meta ? { pred: c.meta.pred || null, app: c.meta.app || null, slim: true } : null; c.slim = true; return true; }
  function createQueue({ kv, send, now = () => Date.now(), maxBackoffMs = 30 * 60e3 }) {
    let running = null, runAt = 0, again = false, forceNext = false, lastErr = null, ctx = null;
    const backoff = t => Math.min(maxBackoffMs, 15e3 * 2 ** Math.min(t, 7));
    // Every read-modify-write runs under one lock: IndexedDB ops are separate transactions, so an upload's bookkeeping
    // must never interleave with a label change (that would resurrect the old label).
    let chain = Promise.resolve();
    const mut = fn => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
    const patch = (id, f) => mut(async () => { const c = await kv.get(id); if (c) { f(c); await kv.put(c); } return c; });
    async function step(r) {
      if (!r.clipDone && r.blob) { await send('clip', r.id, r.blob, r.mime); r.clipDone = true; await patch(r.id, c => { c.clipDone = true; c.blob = null; }); }
      if (!r.metaDone) { await send('meta', r.id, JSON.stringify(ctx ? { ...r.meta, upload: ctx } : r.meta), 'application/json'); /* v8.30: how/where it went up */ r.metaDone = true; await patch(r.id, c => { c.metaDone = true; }); }
      const cur = await kv.get(r.id);
      if (cur && cur.labelDirty) {
        const l = JSON.stringify(cur.label || null);
        await send('label', r.id, JSON.stringify({ ...(cur.label || {}), setTs: cur.setTs, at: new Date(now()).toISOString() }), 'application/json');
        await patch(r.id, c => { if (JSON.stringify(c.label || null) === l) c.labelDirty = false; c.tries = 0; });
      }
      if (QUEUE_CFG.slim) await patch(r.id, c => { if (c.clipDone && c.metaDone && !c.labelDirty) slimRec(c); });
    }
    return {
      add(rec) { return mut(() => kv.put({ tries: 0, next: 0, clipDone: false, metaDone: false, labelDirty: true, ...rec })); },
      label(setTs, label) { return mut(async () => { for (const r of await kv.all()) if (r.setTs === setTs) { r.label = typeof label === 'function' ? label((r.meta && r.meta.pred) || {}) : label; r.labelDirty = true; await kv.put(r); return true; } return false; }); },
      labelLatest(label) { return mut(async () => { const a = (await kv.all()).sort((x, y) => (y.created || 0) - (x.created || 0)); if (!a[0]) return false; a[0].label = { ...a[0].label, ...label }; a[0].labelDirty = true; await kv.put(a[0]); return true; }); },
      async stats() { const a = await kv.all(); return { pending: a.filter(r => !r.clipDone || !r.metaDone || r.labelDirty).length, uploaded: a.filter(r => r.clipDone && r.metaDone && !r.labelDirty).length, bytes: a.reduce((s, r) => s + (r.blob ? r.blob.size || 0 : 0), 0) }; },
      // slim every uploaded record (cursor: one record in memory at a time when the kv supports it)
      compact() { return mut(async () => { if (!QUEUE_CFG.slim) return 0; if (kv.each) return kv.each(c => (c.clipDone && c.metaDone && !c.labelDirty) ? slimRec(c) : false);
        let n = 0; for (const r of await kv.all()) if (r.clipDone && r.metaDone && !r.labelDirty && slimRec(r)) { await kv.put(r); n++; } return n; }); },
      clearPending() { return mut(async () => { let n = 0; for (const r of await kv.all()) if (!r.clipDone) { await kv.del(r.id); n++; } return n; }); },
      // One upload loop at a time. A call that arrives while the loop runs (a clip enqueued mid-upload, a label edit,
      // the app coming back to the foreground) is never dropped: it marks the loop dirty, the loop re-reads the store
      // and makes another pass, and the caller gets the result of that complete run.
      process({ force, upload } = {}) {
        if (upload) ctx = upload; again = true; if (force) forceNext = true;
        if (running && force) abortInflight(); // the aborted item fails, the loop makes another (forced) pass and retries it right away
        if (running && !(force && now() - runAt > QUEUE_CFG.stuckMs)) return running; // a run that is stuck anyway is abandoned
        runAt = now(); const mine = (async () => {
          let ok = 0, fail = 0, auth = false;
          try {
            while (again && !auth) {
              again = false; let f = forceNext; forceNext = false; const seen = new Set();
              for (const r of await kv.all()) {
                if (r.clipDone && r.metaDone && !r.labelDirty) continue;
                if (!f && (r.next || 0) > now()) continue;
                seen.add(r.id);
                try { await step(r); ok++; if (!f) { f = true; again = true; } } /* v8.19.1: one success = network ok, items in backoff go now too */ catch (e) { fail++; lastErr = (e && e.message) || 'error'; await patch(r.id, c => { c.tries = (c.tries || 0) + 1; c.next = now() + backoff(c.tries); }); if (e && e.status === 401) { auth = true; break; } }
              }
            }
          } finally { if (running === mine) running = null; }
          return { ok, fail, error: lastErr };
        })();
        running = mine; return mine;
      },
      // Earliest time a pending record becomes due again (for scheduling a retry timer), or null if nothing is pending.
      async nextDue() { let t = null; for (const r of await kv.all()) if (!(r.clipDone && r.metaDone && !r.labelDirty)) t = t == null ? (r.next || 0) : Math.min(t, r.next || 0); return t; }
    };
  }
  // IndexedDB kv (browser only)
  function idbKV(name = 'newrun-feedback', opts = {}) {
    // v8.53: reopen when Safari closes or freezes the connection. A cached IDBDatabase that is already
    // closed throws InvalidStateError from d.transaction() (Rune 17.11 and 26.11: addFailed, ~41 GB free).
    // Avslutt økt + Start kamera does not reload the page, so the same dead connection was reused (29.11).
    // A transaction that never completes used to hang the queue mutex and block every later save.
    let dbp = null;
    const timeoutMs = opts.timeoutMs != null ? opts.timeoutMs : QUEUE_CFG.idbTimeoutMs;
    const IDB = opts.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    const dead = e => !!e && (e.name === 'InvalidStateError' || e.name === 'UnknownError' || e.name === 'TimeoutError' || /connection is closing|database connection|timeout/i.test((e && e.message) || ''));
    function open() {
      dbp = new Promise((res, rej) => {
        const o = IDB.open(name, 1);
        o.onupgradeneeded = () => o.result.createObjectStore('clips', { keyPath: 'id' });
        o.onsuccess = () => {
          const d = o.result;
          d.onclose = () => { dbp = null; };
          d.onversionchange = () => { try { d.close(); } catch {} dbp = null; };
          res(d);
        };
        o.onerror = () => rej(o.error);
      });
      return dbp;
    }
    function run(d, mode, f) {
      return new Promise((res, rej) => {
        let settled = false;
        const done = (fn, v) => { if (settled) return; settled = true; clearTimeout(tm); fn(v); };
        const tm = timeoutMs ? setTimeout(() => {
          try { d.close(); } catch {}
          dbp = null;
          done(rej, Object.assign(new Error('idb timeout'), { name: 'TimeoutError' }));
        }, timeoutMs) : null;
        try {
          const t = d.transaction('clips', mode), s = t.objectStore('clips'), q = f(s);
          t.oncomplete = () => done(res, q && q.result);
          t.onerror = () => done(rej, t.error);
        } catch (e) { done(rej, e); }
      });
    }
    async function tx(mode, f) {
      if (!dbp) open();
      try { return await run(await dbp, mode, f); }
      catch (e) {
        if (!dead(e)) throw e;
        try { const d = await dbp; if (d && d.close) d.close(); } catch {}
        dbp = null;
        return run(await open(), mode, f);
      }
    }
    // v8.54: update records one by one with a cursor (f(rec) returns true = write back); resolves with the number written
    function each(f) { return tx('readwrite', s => { const q = s.openCursor(); let n = 0; q.onsuccess = () => { const c = q.result; if (!c) return; try { if (f(c.value)) { c.update(c.value); n++; } } catch (e) {} c.continue(); }; return { get result() { return n; } }; }); }
    return { each, all: () => tx('readonly', s => s.getAll()), get: id => tx('readonly', s => s.get(id)), put: r => tx('readwrite', s => s.put(r)), del: id => tx('readwrite', s => s.delete(id)) };
  }
  function httpSender({ base, inst, tok, fetch }) {
    return async (kind, id, body, type) => {
      // v8.18: a request that never settles (iOS suspended the app mid-upload, Wi-Fi stalls) used to hang the whole queue forever.
      // Every request now aborts after timeoutMs + size / minBps; the item gets a normal backoff and the loop moves on.
      const size = (body && (body.size || body.length)) || 0, ms_ = QUEUE_CFG.timeoutMs + size / QUEUE_CFG.minBps * 1000;
      const ac = typeof AbortController !== 'undefined' ? new AbortController() : null, tm = ac && setTimeout(() => ac.abort(), ms_); if (ac) INFLIGHT.add(ac);
      let r; try { r = await fetch(base + '/fb/' + kind + '/' + id, { method: 'PUT', body, headers: { 'Content-Type': type, 'X-Install': inst, 'X-Token': tok }, ...(ac ? { signal: ac.signal } : {}) }); }
      catch (e) { throw Object.assign(new Error(ac && ac.signal.aborted ? 'timeout' : 'network'), { status: 0 }); } finally { if (tm) clearTimeout(tm); if (ac) INFLIGHT.delete(ac); }
      if (!r.ok) throw Object.assign(new Error('upload ' + r.status), { status: r.status });
    };
  }
  // Segment recorder: one MediaRecorder runs continuously; cut() ends the current segment (returns its blob + start time)
  // and immediately starts the next, so each set's clip includes the lead-in since the previous cut (pre-roll) and the
  // autosave pause after the last rep (post-roll). trimIdle() restarts an idle segment so the pre-roll stays short.
  function createRecorder(stream, { mime, bps = 1e6, now = () => performance.now(), onEvent } = {}) {
    let rec = null, chunks = [], t0 = 0, stopped = false, lastData = 0, errors = 0;
    function start() {
      if (stopped || !stream || !stream.getVideoTracks().some(t => t.readyState === 'live')) { rec = null; return; }
      chunks = []; t0 = now();
      rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: bps } : { videoBitsPerSecond: bps });
      const my = chunks, me = rec; rec.ondataavailable = e => { if (e.data && e.data.size) { my.push(e.data); lastData = now(); } };
      rec.onerror = e => { errors++; if (rec === me) rec = null; if (onEvent) onEvent('recError', { msg: (e && e.error && e.error.name) || 'error' }); }; // v8.46: a dead recorder is noticed (app restarts it)
      rec.start(1000); lastData = now();
    }
    function end() {
      const r = rec, my = chunks, start0 = t0; rec = null;
      if (!r || r.state === 'inactive') return Promise.resolve(null);
      // v8.53: iOS can swallow MediaRecorder.onstop after mute/resume; a hung cut() dropped later clips.
      return new Promise(res => {
        let done = false;
        const finish = v => { if (done) return; done = true; clearTimeout(tm); res(v); };
        const tm = setTimeout(() => { try { r.stop(); } catch {} if (onEvent) onEvent('recStopTimeout'); finish(null); }, QUEUE_CFG.recStopTimeoutMs);
        r.onstop = () => finish({ blob: new Blob(my, { type: (r.mimeType || mime || 'video/webm') }), t0: start0, t1: now() });
        try { r.stop(); } catch { finish(null); }
      });
    }
    start();
    return {
      t0: () => t0, active: () => !!rec && rec.state === 'recording', /* v8.46 */ lastData: () => lastData, errors: () => errors,
      async cut() { const p = end(); start(); return p; },
      async trimIdle(maxMs) { if (rec && now() - t0 > maxMs) { const p = end(); start(); await p; } },
      async stop() { stopped = true; return end(); }
    };
  }
  /* v8.27: full-rate pose log. LM_CFG.full = every processed frame (kill switch: localStorage repcam.lmFull=0 -> 100 ms throttle).
     Compact encoding i16b64: t = ms deltas, d = base64 of per frame 33 x (int16 x*5e3, int16 y*5e3, uint8 vis*100) = 165 B/frame. */
  const LM_CFG = { full: true, throttleMs: 100, maxFrames: 30000, maxJson: 1.8e6 };
  const b64e = u => { if (typeof btoa === 'function') { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); } return Buffer.from(u).toString('base64'); };
  const b64d = s => { if (typeof atob === 'function') { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; } return new Uint8Array(Buffer.from(s, 'base64')); };
  function packLm(frames, extra = {}) { /* frames: [tSec, x, y, vis]*33 */
    const n = frames.length, buf = new ArrayBuffer(n * 165), dv = new DataView(buf), t = []; let prev = 0, o = 0;
    const c16 = v => Math.max(-32768, Math.min(32767, Math.round(v * 5e3)));
    for (const a of frames) { const ms = Math.round(a[0] * 1000); t.push(ms - prev); prev = ms;
      for (let i = 0; i < 33; i++) { dv.setInt16(o, c16(a[1 + 3 * i]), true); dv.setInt16(o + 2, c16(a[2 + 3 * i]), true); dv.setUint8(o + 4, Math.max(0, Math.min(255, Math.round((a[3 + 3 * i] || 0) * 100)))); o += 5; } }
    return { enc: 'i16b64', layout: 't,(x,y,vis)*33', n, t, d: b64e(new Uint8Array(buf)), ...extra };
  }
  /* v8.30: pose rate of the logged clip frames = mean step (frames-1)/span; medMs/p90Ms of the steps for context */
  function clipRate(lm) { if (!lm || lm.length < 2) return null; const d = []; for (let i = 1; i < lm.length; i++) d.push(lm[i][0] - lm[i - 1][0]); const span = lm[lm.length - 1][0] - lm[0][0]; if (!(span > 0)) return null;
    d.sort((x, y) => x - y); const q = p => +(d[Math.floor(p * (d.length - 1))] * 1000).toFixed(1); return { n: lm.length, spanS: +span.toFixed(2), meanMs: +(span / (lm.length - 1) * 1000).toFixed(1), medMs: q(0.5), p90Ms: q(0.9), hz: +((lm.length - 1) / span).toFixed(1) }; }
  function unpackLm(L) { /* accepts {frames} (old, throttled) or packed {enc:'i16b64'}; returns [tSec, x, y, vis...] frames */
    if (!L) return []; if (Array.isArray(L)) return L; if (!L.enc) return L.frames || [];
    const u = b64d(L.d), dv = new DataView(u.buffer, u.byteOffset, u.byteLength), out = []; let ms = 0, o = 0;
    for (let k = 0; k < L.n; k++) { ms += L.t[k]; const a = [ms / 1000]; for (let i = 0; i < 33; i++) { a.push(dv.getInt16(o, true) / 5e3, dv.getInt16(o + 2, true) / 5e3, dv.getUint8(o + 4) / 100); o += 5; } out.push(a); }
    return out;
  }
  const api = { TEACH_CFG, teachLabel, teachCamPos, LM_CFG, packLm, unpackLm, clipRate, KEYS, MIMES, MAX_BYTES, QUEUE_CFG, abortInflight, pickMime, rid, labelFrom, createQueue, idbKV, httpSender, createRecorder };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Feedback = api;
})(typeof self !== 'undefined' ? self : this);
