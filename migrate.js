// Newrun Lift 9 – trygg migrering av lagrede data fra 8.x (UMD: nettleser + node). Kjører én gang (repcam.schema = '9').
// Rører ALDRI historikk (repcam.sets / repcam.sessions), kg per øvelse (repcam.kg.*), profil, språk, tema eller Strava (repcam.strava.*).
// Før noe annet tas en sikkerhetskopi av økt-dataene (repcam.bak858). Bare kjente kamera-/telle-/læremodusnøkler ryddes bort.
(function (root) {
  const SCHEMA_KEY = 'repcam.schema', SCHEMA = '9', BAK_KEY = 'repcam.bak858';
  const KEEP = ['repcam.sets', 'repcam.sessions', 'repcam.active', 'repcam.profile', 'repcam.lang', 'repcam.theme', 'repcam.onboarded', 'repcam.endConfirm', SCHEMA_KEY, BAK_KEY];
  const KEEP_PREFIX = ['repcam.kg.', 'repcam.strava.'];
  // Kjente 8.x-nøkler uten funksjon i 9: kamera, pose, telling, læremodus, klippkø, regelbrytere og skjermvalg.
  const DEAD = /^repcam\.(fb\.|teach\.|cam\.|cam[A-Z]|fit[A-Z]|tempo|autoReset|autosaveMs|awayEndMs|bar|bulg|calmUI|confirmOff|declutter|dips|domDiff|dupSkip|exFix|exHint|flipHeal|fullFrame|halvmarkDips|hipFollow|idleEndMs|idleThrottle|kgSuggest|landUI|legTravel|lmFull|lowDraw|minSet|motion|net|pauseEnd|plate|rdlTail|recWarn|relockTie|row|ruleLog|saveKeep|scrollHint|shortJunk|sig$|skel|splitSets|sqAmpDur|storeWarn|vidRecreate|vsitIdle|uprightEdge|slowDown|typAmp|rhythmLock|rhythmPause|elbowSig|pairGap|ui857|angleHint|curlFix|rdlFix|probe$)/;
  const isKept = k => KEEP.includes(k) || KEEP_PREFIX.some(p => k.startsWith(p));
  const keysOf = ls => { const out = []; if (typeof ls.length === 'number' && typeof ls.key === 'function') { for (let i = 0; i < ls.length; i++) out.push(ls.key(i)); } else if (ls.m) out.push(...Object.keys(ls.m)); return out.filter(Boolean); };
  const parse = s => { try { return JSON.parse(s); } catch { return undefined; } };

  function run(ls, now = new Date(), validExIds = null) {
    const rep = { skipped: false, backedUp: false, removed: [], warnings: [], from: ls.getItem(SCHEMA_KEY) || '8', to: SCHEMA };
    if (ls.getItem(SCHEMA_KEY) === SCHEMA) { rep.skipped = true; return rep; }
    const rawSets = ls.getItem('repcam.sets'), rawSess = ls.getItem('repcam.sessions'), rawAct = ls.getItem('repcam.active');
    // 1) Sikkerhetskopi (hoppes over ved full lagring – da endres ingenting ved dataene uansett).
    if (rawSets != null || rawSess != null || rawAct != null) {
      try { ls.setItem(BAK_KEY, JSON.stringify({ at: now.toISOString(), from: rep.from, sets: rawSets, sessions: rawSess, active: rawAct })); rep.backedUp = true; }
      catch (e) { rep.warnings.push('backup: ' + (e && e.name || e)); }
    }
    // 2) Skadet historikk røres ikke (ingen sletting/omskriving), bare varsel.
    if (rawSets != null && !Array.isArray(parse(rawSets))) rep.warnings.push('sets not an array – left untouched');
    // 3) Pågående økt fra 8.x: gjør valgt øvelse (manualEx) om til ex. Alt annet i økta beholdes uendret.
    const act = rawAct != null ? parse(rawAct) : undefined;
    if (act && typeof act === 'object' && !act.ex && act.manualEx && (!validExIds || validExIds.includes(act.manualEx))) {
      try { ls.setItem('repcam.active', JSON.stringify({ ...act, ex: act.manualEx })); rep.activeFixed = true; } catch (e) { rep.warnings.push('active: ' + (e && e.name || e)); }
    }
    // 4) Rydd bare kjente døde nøkler.
    for (const k of keysOf(ls)) { if (isKept(k) || !DEAD.test(k)) continue; try { ls.removeItem(k); rep.removed.push(k); } catch (e) {} }
    try { ls.setItem(SCHEMA_KEY, SCHEMA); } catch (e) { rep.warnings.push('schema: ' + (e && e.name || e)); }
    return rep;
  }
  // Nettleser: slett den gamle klippkøen (IndexedDB «newrun-feedback»). Skadeløst: ingenting annet bruker den databasen.
  function dropClipQueue(idb = typeof indexedDB !== 'undefined' ? indexedDB : null) {
    if (!idb || !idb.deleteDatabase) return Promise.resolve(false);
    return new Promise(res => { try { const r = idb.deleteDatabase('newrun-feedback'); r.onsuccess = () => res(true); r.onerror = () => res(false); r.onblocked = () => res(false); } catch { res(false); } });
  }
  const lib = { SCHEMA, SCHEMA_KEY, BAK_KEY, KEEP, KEEP_PREFIX, DEAD, isKept, run, dropClipQueue };
  if (typeof module !== 'undefined') module.exports = lib; else root.Migrate = lib;
})(this);
