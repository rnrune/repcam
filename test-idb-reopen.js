// Unit tests for v8.53 idbKV reopen + MediaRecorder stop timeout. Fake IndexedDB / MediaRecorder, no browser.
const F = require('./feedback.js'), assert = require('assert');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

function memStore() { return new Map(); }
function fakeIDB(store, hooks = {}) {
  let gen = 0;
  const dbs = {};
  function Database() {
    const id = ++gen;
    this._id = id; this._closed = false;
    this.onclose = null; this.onversionchange = null;
    this.close = () => { this._closed = true; if (this.onclose) this.onclose(); };
    this.transaction = (name, mode) => {
      if (hooks.beforeTx) hooks.beforeTx(this, mode);
      if (this._closed) { const e = new Error('db closed'); e.name = 'InvalidStateError'; throw e; }
      const tx = { error: null, oncomplete: null, onerror: null };
      const obj = {
        getAll: () => ({ result: [...store.values()].map(x => JSON.parse(JSON.stringify(x))) }),
        get: key => ({ result: store.has(key) ? JSON.parse(JSON.stringify(store.get(key))) : undefined }),
        put: rec => { store.set(rec.id, JSON.parse(JSON.stringify(rec))); return { result: rec.id }; },
        delete: id => { store.delete(id); return { result: undefined }; }
      };
      const finish = () => { if (hooks.hang) return; queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); }); };
      // expose for put() etc to trigger finish after request created — our idbKV calls f(s) sync then waits oncomplete
      queueMicrotask(() => {
        if (hooks.hang) return;
        if (hooks.failOnce) { hooks.failOnce = false; tx.error = Object.assign(new Error('closed'), { name: 'InvalidStateError' }); if (tx.onerror) tx.onerror(); return; }
        finish();
      });
      return { objectStore: () => obj, oncomplete: null, onerror: null, set oncomplete(fn) { tx.oncomplete = fn; }, get oncomplete() { return tx.oncomplete; }, set onerror(fn) { tx.onerror = fn; }, get onerror() { return tx.onerror; }, get error() { return tx.error; } };
    };
  }
  return {
    open(name, ver) {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, result: null };
      queueMicrotask(() => {
        if (hooks.openFail) { req.error = new Error('open fail'); if (req.onerror) req.onerror(); return; }
        const db = new Database();
        req.result = db;
        if (hooks.onOpen) hooks.onOpen(db);
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    }
  };
}

(async () => {
  // 1) InvalidStateError on first transaction, then reopen succeeds and the put is kept
  {
    const store = memStore();
    let opens = 0, tx = 0;
    const hooks = { onOpen: () => { opens++; }, beforeTx: () => { tx++; if (tx === 1) { const e = Object.assign(new Error('closed'), { name: 'InvalidStateError' }); throw e; } } };
    const kv = F.idbKV('t1', { indexedDB: fakeIDB(store, hooks), timeoutMs: 200 });
    await kv.put({ id: 'a1', blob: null, n: 1 });
    const got = await kv.get('a1');
    ok(got && got.id === 'a1' && got.n === 1, 'put retried after InvalidStateError');
    ok(opens >= 2, 'reopened the database, opens=' + opens);
  }

  // 2) A hung transaction times out, then retry on a new connection succeeds
  {
    const store = memStore();
    let hung = true, opens = 0;
    const hooks = {
      onOpen: () => opens++,
      hang: true,
      beforeTx: function () { if (hung) { hung = false; hooks.hang = true; } else { hooks.hang = false; } }
    };
    // first open+tx hangs; timeout closes and retries
    const idb = fakeIDB(store, hooks);
    // wrap beforeTx so first tx hangs, later don't
    let ntx = 0;
    const hooks2 = {
      onOpen: () => opens++,
      beforeTx: () => { ntx++; },
      get hang() { return ntx === 1; },
      set hang(v) {}
    };
    const kv = F.idbKV('t2', { indexedDB: fakeIDB(store, hooks2), timeoutMs: 40 });
    const t0 = Date.now();
    await kv.put({ id: 'b1', n: 2 });
    const dt = Date.now() - t0;
    ok((await kv.get('b1')) && (await kv.get('b1')).n === 2, 'put succeeded after hung tx timeout');
    ok(dt >= 30 && dt < 2000, 'timed out in ~idbTimeoutMs, dt=' + dt);
    ok(opens >= 2, 'reopened after timeout, opens=' + opens);
  }

  // 3) MediaRecorder.stop never fires onstop → cut() returns null within recStopTimeoutMs, next cut can proceed
  {
    const oldTO = F.QUEUE_CFG.recStopTimeoutMs;
    F.QUEUE_CFG.recStopTimeoutMs = 40;
    let starts = 0, stops = 0;
    global.MediaRecorder = function (stream, opts) {
      this.state = 'recording'; this.mimeType = 'video/mp4';
      this.ondataavailable = null; this.onstop = null; this.onerror = null;
      this.start = () => { starts++; this.state = 'recording'; };
      this.stop = () => { stops++; /* never goes inactive, never fires onstop */ };
    };
    const stream = { getVideoTracks: () => [{ readyState: 'live' }] };
    const rec = F.createRecorder(stream, { mime: 'video/mp4', now: (() => { let t = 0; return () => ++t; })() });
    ok(rec.active(), 'recorder started');
    const t0 = Date.now();
    const seg = await rec.cut();
    const dt = Date.now() - t0;
    ok(seg === null, 'hung onstop yields null (empty/recorderStopped path)');
    ok(dt >= 30 && dt < 2000, 'cut timed out, dt=' + dt);
    ok(rec.active(), 'a new segment started after the timed-out cut');
    F.QUEUE_CFG.recStopTimeoutMs = oldTO;
    delete global.MediaRecorder;
  }

  // 4) Existing queue tests still run via test-feedback.js (separate). Config keys present.
  ok(F.QUEUE_CFG.idbTimeoutMs === 8e3 && F.QUEUE_CFG.recStopTimeoutMs === 4e3, 'timeouts live in QUEUE_CFG');

  console.log('idb-reopen tests OK', n);
})().catch(e => { console.error(e); process.exit(1); });
