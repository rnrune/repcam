// RepCam rep engine (UMD: browser + node). Same code runs in the app and in the offline eval harness.
// Landmarks: MediaPipe Pose (33 points, normalized x/y, y grows downward, optional visibility).
(function (root) {
  'use strict';
  const NOSE = 0, LSH = 11, RSH = 12, LEL = 13, REL = 14, LWR = 15, RWR = 16, LHIP = 23, RHIP = 24, LKN = 25, RKN = 26, LAN = 27, RAN = 28;
  const vis = p => p ? (p.visibility ?? p[3] ?? 1) : 0;
  const P = (lm, i) => { const p = lm[i]; if (!p) return null; return Array.isArray(p) ? { x: p[0], y: p[1], visibility: p[3] } : p; };
  function angle(a, b, c) {
    if (!a || !b || !c) return null;
    const v1 = [a.x - b.x, a.y - b.y], v2 = [c.x - b.x, c.y - b.y];
    const d = Math.hypot(...v1) * Math.hypot(...v2);
    if (!d) return null;
    const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / d));
    return Math.acos(cos) * 180 / Math.PI;
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, visibility: Math.min(vis(a), vis(b)) });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // Per-frame geometry, normalized to the frame aspect ratio (x scaled by aspect so distances are isotropic).
  function geom(lmRaw, aspect = 1) {
    if (!lmRaw || lmRaw.length < 29) return null;
    const g = i => { const p = P(lmRaw, i); return p && { x: p.x * aspect, y: p.y, visibility: vis(p) }; };
    const sh = [g(LSH), g(RSH)], el = [g(LEL), g(REL)], wr = [g(LWR), g(RWR)], hip = [g(LHIP), g(RHIP)], kn = [g(LKN), g(RKN)], an = [g(LAN), g(RAN)];
    const shM = mid(sh[0], sh[1]), hipM = mid(hip[0], hip[1]);
    if (vis(shM) < 0.3 || vis(hipM) < 0.3) return null;
    const torso = dist(shM, hipM);
    if (!(torso > 0.02)) return null;
    // best visible side for limb chains
    const sideScore = s => Math.min(vis(sh[s]), vis(el[s]), vis(wr[s]));
    const legScore = s => Math.min(vis(hip[s]), vis(kn[s]), vis(an[s]));
    const arm = sideScore(0) >= sideScore(1) ? 0 : 1, leg = legScore(0) >= legScore(1) ? 0 : 1;
    const armsVis = Math.max(sideScore(0), sideScore(1)), legsVis = Math.max(legScore(0), legScore(1));
    const wrM = mid(wr[0], wr[1]);
    return { sh, el, wr, hip, kn, an, shM, hipM, wrM, torso, shW: dist(sh[0], sh[1]), arm, leg, armsVis, legsVis, nose: g(NOSE),
      torsoTilt: Math.atan2(Math.abs(shM.x - hipM.x), hipM.y - shM.y) * 180 / Math.PI, // 0 = upright, 90 = horizontal, >90 head below hips
      elbow: [angle(sh[0], el[0], wr[0]), angle(sh[1], el[1], wr[1])],
      knee: [angle(hip[0], kn[0], an[0]), angle(hip[1], kn[1], an[1])] };
  }
  // Exercise definitions: each defines a scalar signal where the REST (start) position is HIGH,
  // normalized by a body length so it is camera-distance independent.
  // ref = running reference torso length (max seen in set) so foreshortening during hinge shows up.
  // v8.42: Bulgarian undercount — rear45 working-leg dips often sit just under 0.18 torso (Rune 5 Nov mw3v3mef 5→8, mw3v0giw 10→?). Kill switch: repcam.bulgCount=off|shadow.
  // v8.43: squat walk-out/unrack. mw3u9xk (12×50 kg, app 8): a 7.6 s "rep" (amp 0.53, under the bar walking out) set the adaptive
  // amplitude, so the first real reps (≈0.27) fell under cntRatio × typAmp and were never counted. A candidate slower than
  // maxDur s no longer feeds the adaptive amplitude. Kill switch repcam.sqAmpDur = off | shadow (shadow: logged only).
  const AMP_DUR_CFG = { maxDur: 7, /* 5 tried: slow 5.8–5.9 s setup moves in negatives (mvr3x5c8) then let small junk reps through */ mode: 'on' /* on | shadow | off */, shadowLog: [] };
  // v8.44 RDL «bar set down»: Rune 14 Nov — the first lift off the floor is not a rep, and neither is putting the bar back down.
  // mw3uun14: after 8 reps (amp ≈0.30–0.43) a pause, then the bar goes to the floor (pose flips, amp 1.43) → counted as 9th.
  // A last rep ≥ ratio × the set's median amplitude AND arriving after ≥ gap × the median rep gap is dropped (needs minReps others).
  // Kill switch repcam.rdlTail = off | shadow (shadow: counted as before, logged in RDL_TAIL_CFG.shadowLog).
  // v8.46: after a saved set the picker starts over (no stale exercise guess carried into the next set). mode on | shadow | off
  const AUTO_RESET_CFG = { mode: 'on' };
  // v8.47 pull-ups (Rune 15 Nov mwi89q18: standing, one hand on the bar, bending down for the dip belt/plate → app pullups×4; only one real
  // pull-up): in a pull-up the whole body rises, so the hips travel about as much as the shoulders (measured ≥ 0.76×, median ≈1.1). A 'rep' where
  // the hips move less than ratio × the shoulders is the upper body bending with the feet on the floor. Needs the hips visible (≥ minVis of frames).
  // v8.47 rigging with the legs (mw3un16x 'bulgarsk 4', mw14lzxg 'halvmark 4': walking between stations). Squat/split squat/RDL sets keep the
  // hips in place: interquartile horizontal hip travel over the set ≤ 0.51 torso on every real set in the eval (median ≈0.25); the two
  // rigging clips are 1.33 and 0.97. A leg set whose hip-travel IQR exceeds iqrMax is not saved (Reps sig check, like 'posture').
  const SLOW_DOWN_CFG = { back: 5, tol: 0.03, minGain: 0.05, mode: 'shadow' /* v8.56: on | shadow | off; repcam.slowDown */, shadowLog: [] };
  const TYP_AMP_CFG = { maxN: 5 /* v8.56b: only while ≤ maxN amplitudes are known (start of set) */, mode: 'shadow' /* v8.56: on = lower median of recent amplitudes; repcam.typAmp */ };
  // v8.58: coefficient of variation of the rep-to-rep gaps (0 = metronome)
  function rhythmCv(t) { if (!t || t.length < 3) return 0; const g = []; for (let j = 1; j < t.length; j++) g.push(t[j] - t[j - 1]);
    const m = g.reduce((a, b) => a + b, 0) / g.length; return m > 0 ? Math.sqrt(g.reduce((a, b) => a + (b - m) ** 2, 0) / g.length) / m : 0; }
  const ELBOW_SIG_CFG = { ex: ['curl'], minVis: 0.4, mode: 'off' /* v8.58: on | off; repcam.elbowSig */ };
  function elbowSig(g) { if (!g || !g.elbow) return null; let best = -1, bv = ELBOW_SIG_CFG.minVis;
    for (const s of [0, 1]) { const v = Math.min(vis(g.sh[s]), vis(g.el[s]), vis(g.wr[s])); if (isFinite(g.elbow[s]) && v > bv) { bv = v; best = s; } }
    return best < 0 ? null : g.elbow[best] / 180; }
  const PAIR_GAP_CFG = { maxGap: 3.3, mode: 'shadow' /* v8.58: on | shadow | off; repcam.pairGap */, shadowLog: [] };
  const RHYTHM_LOCK_CFG = { maxCv: 0.5, minReps: 3, mode: 'shadow' /* v8.58: on | shadow | off; repcam.rhythmLock */, shadowLog: [] };
  const UPRIGHT_EDGE_CFG = { minDeg: 10, leadDeg: 20, softDeg: 6, gapRatio: 1.5, frac: 0, flip: 120, minReps: 3, bigDeg: 25, hardGap: 1.3 /* v8.56b: 10–25° more upright needs a gap ≥1.3× median as well */, maxMad: 8 /* skip when the other reps' tilt MAD > 8° */, skip: ['pullups', 'dips'] /* hanging/support: torso vertical throughout, tilt says nothing */, mode: 'shadow' /* v8.56: on | shadow | off; kill switch repcam.uprightEdge */, shadowLog: [] };
  const LEG_TRAVEL_CFG = { ex: ['knebøy', 'bulgarsk', 'halvmark'], iqrMax: 0.8, mode: 'on' /* on | shadow | off */, shadowLog: [] };
  const HIP_FOLLOW_CFG = { ratio: 0.6, minVis: 0.6, mode: 'on' /* on | shadow | off */, shadowLog: [] };
  const RDL_TAIL_CFG = { ratio: 2.5, gap: 1.4, minReps: 4, mode: 'on' /* on | shadow | off */, shadowLog: [] };
  const BULG_COUNT_CFG = { minAmp: 0.14, /* was 0.18 */ mode: 'on' }; // v8.43 tried 0.13: 16 on mw3v0giw only via a spurious 0.8 s half-rep on leg 2 (real miss ≈236.4 s on leg 1, ≈0.10 deep) — rejected
    const EX = {
    knebøy: { ampDur: AMP_DUR_CFG, minAmp: 0.22, flipMax: 0.2, refTau: 12, glitch: true, cleanAmps: true, minRep: 0.6, maxRep: 8, need: 'legs', posture: g => g.torsoTilt < 65,
      signal: (g, ref) => (Math.min(g.kn[0].y, g.kn[1].y, Math.max(g.kn[0].y, g.kn[1].y)) - g.hipM.y) / ref },
    bulgarsk: { minAmp: BULG_COUNT_CFG.minAmp, flipMax: 0.2, refTau: 12, glitch: true, cleanAmps: true, minRep: 0.6, maxRep: 8, need: 'legs', posture: g => g.torsoTilt < 65,
      // front leg = knee closest to hip height
      signal: (g, ref) => (Math.min(g.kn[0].y, g.kn[1].y) - g.hipM.y) / ref },
    pullups: { hipFollow: HIP_FOLLOW_CFG, bodyMove: 0.25, edgeGapTail: 4.5, /* v8.21: a slow last pull-up (4.3 s) was trimmed as a tail */ minAmp: 0.25, countAtTop: 0.8, barHold: 0.4, barDrop: 0.5, /* v8.19, countAtTop null = off */ minRep: 0.6, maxRep: 8, need: 'arms', posture: (g, ref) => g.wrM.y < g.shM.y + 0.3 * ref && g.torsoTilt < 50,
      signal: (g, ref) => (g.shM.y - g.wrM.y) / ref,
      valid: raw => raw > -0.5, // wrists well below shoulders = not hanging from the bar
      // knee height relative to hip; hanging leg raises bring the knees up to/above the hips
      aux: (g, ref) => g.legsVis > 0.4 ? (Math.max(g.kn[0].y, g.kn[1].y) - g.hipM.y) / ref : null,
      auxOk: (lo) => lo == null || lo > 0.0 },
    dips: { bodyMove: 0.25, ampIdle: 20, /* v8.31 (null = off): mvvfr047's 22.8 s standing arm swing raised the threshold for the set at 44 s */ tailDrop: { amp: 0.75, gap: 1.25 }, tailTop: { frac: 0.4, wrist: 0.6, wristWin: 0.6, wristMode: 'on', body: 0.4, bodyMode: 'on', /* v8.38 last-rep shoulder travel (null = off); kill switch localStorage repcam.dipsBody=off|shadow */ /* v8.35: hands off the bars (wrist null = off, wristMode 'shadow' = log only) */ before: 0.6, after: 0.4, mode: 'on' /* v8.31: 'shadow' = log only (opts.onTail), null = off */ }, /* v8.23, null = off */ cntRatio: 0.45, /* v8.21: was 0.5 (default); first deep dips after mounting were below 0.5 x a setup excursion */ poseMin: 0.3, minAmp: 0.15, minRep: 0.5, maxRep: 8, need: 'arms',
      posture: (g, ref) => g.wrM.y > g.shM.y - 0.4 * ref && g.wrM.y < g.hipM.y + 0.35 * ref && g.torsoTilt < 65, // upright, supported on the hands (at hip height, not hanging by the sides)
      signal: (g, ref) => (g.wrM.y - g.shM.y) / ref },
    // flat bench: wrist-to-shoulder distance; body size = max(torso, 1.25 x shoulder width) because the torso is
    // strongly foreshortened when filmed from the feet or head end of the bench
    benkpress: { lying: true, poseMin: 0.4, minAmp: 0.2, refTau: 12, refTauBelow: 0.5, // v8.17: a face close-up at the phone must not shrink the set's reps for a minute
      // lying on the bench: torso horizontal (side views) or foreshortened (feet/head-end views), or the bar held above the
      // shoulders (elevated feet-end views make the torso look upright) — not standing with the hands down (loading plates);
      // an upside-down torso (head-end view) must show the shoulder width, a narrow one is a misdetected close-up
      posture: (g, ref) => g.torsoTilt >= 135 ? g.shW > 0.5 * g.torso : (g.torsoTilt > 50 || Math.abs(g.shM.y - g.hipM.y) < 1.0 * g.shW || g.wrM.y < g.shM.y - 0.1 * ref), minRep: 0.5, maxRep: 8, need: 'arms', bodyRef: true, riseCap: 0.4, trimLead: 0.7, // riseCap: a start-up spike must not inflate the required return
      // shoulders must stay put on the bench during a rep (rejects lying down onto the bench / sitting up after re-racking)
      aux: g => g.shM.y, aux2: g => g.torsoTilt,
      auxOk: (lo, hi, ref, lo2, hi2) => lo == null || hi - lo < 0.4 * ref || !(hi2 - lo2 > 30),
     
      signal: (g, ref) => dist(g.wr[g.arm], g.sh[g.arm]) / ref },
    skråbenk: { lying: true, minAmp: 0.2, refTau: 12, refTauBelow: 0.5,
      // reclined on the bench: torso tilted back, or (frontal view) seated with bent knees / legs hidden by the bench
      posture: g => g.torsoTilt > 18 || g.legsVis < 0.4 || Math.min(g.knee[0] ?? 180, g.knee[1] ?? 180) < 150, minRep: 0.5, maxRep: 8, need: 'arms', trimLead: 0.7,
      signal: (g, ref) => dist(g.wr[g.arm], g.sh[g.arm]) / ref },
    // v8.8: standing hinge — legs visible (head-on push-ups hide them) and the hands not planted far below the hips
    halvmark: { tailBig: RDL_TAIL_CFG, minAmp: 0.22, minRep: 0.7, maxRep: 10, need: 'torso', posture: (g, ref) => g.legsVis > 0.4 && g.wrM.y - g.hipM.y < 0.8 * ref,
      signal: (g, ref) => (g.hipM.y - g.shM.y) / ref },
     roing: { tailTilt: { min: 12, set: 18, mode: 'on' }, /* v8.39: standing-upright trailing reps dropped; kill switch repcam.rowTilt=off|shadow */ forgetAmps: true, minAmp: 0.2, /* v8.38 (was 0.15): with the stale amplitudes gone, a tiny lead-in twitch (mvnoa62b 118.2 s, 0.16) must not start the set */ /* v8.38: a stale background count (forget) also drops its amplitudes (mw14pclp: setup junk at 16-58 s kept the bar too high for the set at 100 s); false = off */ bigEdge: 1.25, leadGap: { ratio: 1.8, min: 1.8, mode: 'on' }, /* v8.32: bar lifted into position before the first row */
      minRep: 0.4, maxRep: 8, need: 'arms', refWin: 2, // torso angle ~constant while rowing -> use recent torso length (robust to camera zoom/drift)
      signal: (g, ref) => dist(g.wr[g.arm], g.sh[g.arm]) / ref },
    // push-up: wrists planted below the shoulders (rest = arms extended, body high). Same scalar family as dips, but the
    // recognizer tells them apart by torso orientation (push-up body horizontal, dips upright). bodyRef handles strong
    // torso foreshortening when filmed from the head or feet end.
    armhevinger: { bodyMove: 0.25, minAmp: 0.13, minRep: 0.45, maxRep: 8, need: 'arms', bodyRef: true,
      // prone: hands planted well below the shoulders and the torso either horizontal (side/oblique) or foreshortened (head-on)
      posture: (g, ref) => g.wrM.y - g.shM.y > -0.1 * ref && (g.torsoTilt > 40 || Math.abs(g.shM.y - g.hipM.y) < 1.3 * g.shW),
      topHold: 0.5, // v8.8: the plank (top) must be held ≥0.5 s before the first rep (kneeling/lowering to the floor is setup)
      signal: (g, ref) => (g.wrM.y - g.shM.y) / ref },
    // sit-up: rest = lying flat (shoulders level with hips, signal ~0); sitting up lifts the shoulders above the hips so
    // the signal dips negative. Rest-high convention holds, each sit-up is one valley.
    // v8.9: EZ-bar / biceps curl, standing upright: the wrists swing up toward the shoulders while the shoulders, hips and
    // knees stay put (squat = hips drop, RDL = torso hinges, dips/pull-ups = the shoulders travel with the hands planted)
    curl: { minAmp: 0.4, minRep: 0.8, maxRep: 8, need: 'arms', stillBody: 0.75, endBend: { tilt: 40, dur: 0.4 }, /* v8.21, null = off */
      posture: g => g.torsoTilt < 30 && (g.legsVis < 0.4 || Math.min(g.knee[0] ?? 180, g.knee[1] ?? 180) > 120),
      signal: (g, ref) => (g.wr[g.arm].y - g.sh[g.arm].y) / ref },
    // v8.13 V-situp (weighted V-up / jackknife): lying on the back, the torso AND the straight legs lift toward each other so
    // the hip angle (shoulder–hip–ankle) closes from ~170° to ~60–90°. Rest (lying open) = high signal.
    vsitup: { ampIdle: 20, /* v8.47 (mw3vd962: a 0.90 sit-up amplitude from 70 s earlier hid the set's first reps after a camera pause; kill switch repcam.vsitIdle=off) */ lying: true, minAmp: 0.22, minRep: 0.5, maxRep: 8, need: 'torso',
      signal: g => { const a = g.leg != null && g.an[g.leg] && vis(g.an[g.leg]) > 0.3 ? g.an[g.leg] : g.kn[g.leg];
        return a && vis(a) > 0.3 ? angle(g.shM, g.hipM, a) / 180 : null; } },
    situps: { lying: true, minAmp: 0.18, minRep: 0.55, maxRep: 12, need: 'torso',
      signal: (g, ref) => (g.shM.y - g.hipM.y) / ref }
  };
  // v8.58 ELBOW_SIG_CFG (Rune 8.12: «vinkeluavhengige signaler»): for the listed exercises the rep signal is the elbow angle
  // (shoulder–elbow–wrist, best visible arm, /180; rest = straight arm = high) instead of wrist height in the image, which depends on
  // where the camera stands. Curl 5/5 teach sets from front, front45, side and rear45 (wrist height: 2/5). Kill switch repcam.elbowSig.
  for (const id of Object.keys(EX)) { const d = EX[id], orig = d.signal; d.signal = (g, ref) => ELBOW_SIG_CFG.mode === 'on' && ELBOW_SIG_CFG.ex.includes(id) ? elbowSig(g) : orig(g, ref); }
  const IDS = Object.keys(EX);

  // Generic adaptive hysteresis counter on a rest-high signal.
  // Pipeline per frame: geometry -> exercise signal -> validity gate -> median-of-3 spike filter -> EMA (tau)
  // -> top/down state machine with adaptive thresholds (median amplitude of the set's reps)
  // -> pending rep, confirmed once the top settles (rejects "reps" whose start was not a real top,
  //    e.g. clip/set starting in the bottom position or unracking).
  function createCounter(exId = 'knebøy', opts = {}) {
    const def = { ...EX[exId] || EX.knebøy, ...opts };
    const tau = def.tau ?? 0.12, topWin = def.topWin ?? 2, cntRatio = def.cntRatio ?? 0.5, overshoot = def.overshoot ?? 0.6;
    let s0T = null, bendT = null, ended = false, repAmps = [], s, lastT, ref, refBuf, state, top, hist, lo, tDown, reps, amps, lastRepT, lastGood, repTimes, raw3, pend, auxLo, auxHi, aux2Lo, aux2Hi, onRep = opts.onRep;
    let shBuf = [], ampT = 0, bodyBuf = [], rejected = 0, qa = null, tents = [], camT = 0, topPose = [];
    const repSy = new Map(), repTilt = new Map(); // v8.39: mean torso tilt per counted rep // v8.38: shoulder travel per counted rep (rep time → range, body-scale units)
    function reset() { repSy.clear(); repTilt.clear(); bendT = null; ended = false; tents = []; rejected = 0; qa = null; s = null; lastT = null; ref = 0; refBuf = []; state = 'top'; top = []; hist = []; lo = null; tDown = 0; reps = 0; amps = []; shBuf = []; lastRepT = null; lastGood = null; repTimes = []; repAmps = []; raw3 = []; pend = null; s0T = null; topPose = []; }
    reset();
    const typAmp = () => { if (!amps.length) return null; const a = [...amps].sort((x, y) => x - y); return a[TYP_AMP_CFG.mode === 'on' && reps > 0 && a.length <= (TYP_AMP_CFG.maxN ?? Infinity) ? (a.length - 1) >> 1 : Math.floor(a.length / 2)]; }; // v8.56 TYP_AMP_CFG: lower median (one big setup excursion among few amplitudes must not set the bar)
    const hiNow = () => top.length ? Math.max(...top.map(p => p[1])) : s;
    // STRICT mode (default): a candidate rep must (a) come from a clean window — key landmarks visible and inside the frame,
    // the body not travelling across the frame, the exercise posture held — and (b) the FIRST rep of a set is only
    // tentative until a second rep with similar amplitude and tempo follows within a few seconds. Random one-off movements
    // (reaching for the phone, stretching, walking past) therefore never reach the counter.
    const strict = def.strict ?? true, pairAmp = def.pairAmp ?? 2.5, pairDur = def.pairDur ?? 4.5, pairGap = def.pairGap ?? 12;
    const count = p => { reps++; if (!p.inAmps) { amps.push(p.amp); if (amps.length > 8) amps.shift(); } lastRepT = p.t; repTimes.push(p.t); repAmps.push(p.amp); if (p.q && p.q.syMax != null) repSy.set(p.t, p.q.syMax - p.q.syMin); if (p.q && p.q.tN) repTilt.set(p.t, p.q.tSum / p.q.tN); onRep && onRep(reps, p.t); };
    function cleanRep(p) {
      const q = p.q; if (!q || !q.n) return 'noq';
      if (q.bad / q.n > 0.5) return 'vis'; // low visibility / out of frame / dropouts during the rep
      // the person moved sideways through the frame (torso lengths). v8.7: a slow handheld pan/follow drifts the whole body a
      // little per second, so the allowance grows with the rep duration (0.3 torso/s); walking (~2 torso/s) is still caught.
      const drift = 0.3 * (p.dur || 0);
      if (!def.lying && (Math.abs(q.x1 - q.x0) > 0.8 + drift || q.xMax - q.xMin > 1.5 + drift)) return 'travel';
      if (def.posture && q.pose / q.n < (def.poseMin ?? 0.5)) return 'pose';
      // v8.17: the pose flipped upside down repeatedly during the 'rep' (bending over at the frame edge, loading plates): not a squat
      if (def.flipMax != null && (q.flip || 0) / q.n > def.flipMax) return 'flip';
      // body-weight moves (pull-ups, dips, push-ups): the SHOULDERS travel while the hands stay planted; waving the arms
      // around while standing moves only the wrists
      if (def.bodyMove && !(q.syMax - q.syMin >= def.bodyMove * p.amp)) return 'still'; // not in the exercise posture
      if (def.stillBody && q.syMax - q.syMin > def.stillBody * p.amp) return 'body'; // v8.9 curl: the shoulders must stay put
      if (def.hipFollow && def.hipFollow.mode !== 'off' && (q.hN || 0) >= def.hipFollow.minVis * q.n && q.syMax > q.syMin) { // v8.47 HIP_FOLLOW_CFG
        const r = (q.hyMax - q.hyMin) / (q.syMax - q.syMin);
        if (r < def.hipFollow.ratio) { if (def.hipFollow.mode === 'on') return 'hipStill'; if (def.hipFollow.shadowLog.length < 50) def.hipFollow.shadowLog.push({ ex: exId, t: +p.t.toFixed(1), r: +r.toFixed(2) }); } }
      return null;
    }
    function confirm(ok, t) {
      const p = pend; pend = null;
      if (!ok) return;
      // every rep-shaped movement feeds the adaptive thresholds exactly as in the non-strict engine; the strict gates
      // below only decide whether it is COUNTED
      if (!strict) { amps.push(p.amp); if (amps.length > 8) amps.shift(); p.inAmps = true; return count(p); }
      const why = cleanRep(p);
      // v8.13: a movement made out of posture or out of view (unracking/walking out under the bar, glitchy frames) no longer
      // sets the adaptive amplitude, so one huge setup excursion cannot make the set's real (smaller) reps look too shallow
      const slow = def.ampDur && def.ampDur.mode !== 'off' && p.dur > def.ampDur.maxDur;
      if (slow && def.ampDur.mode === 'shadow' && def.ampDur.shadowLog.length < 50) def.ampDur.shadowLog.push({ ex: exId, t: +p.t.toFixed(1), amp: +p.amp.toFixed(2), dur: +p.dur.toFixed(1) });
      if ((!def.cleanAmps || (why !== 'pose' && why !== 'vis')) && !(slow && def.ampDur.mode === 'on')) { ampT = p.t; amps.push(p.amp); if (amps.length > 8) amps.shift(); p.inAmps = true; }
      if (ended && p.t > ended) { rejected++; opts.onReject && opts.onReject('ended', p); return; }
      if (why) { rejected++; opts.onReject && opts.onReject(why, p); return; }
      if (reps > 0) return count(p);
      if (p.q && p.q.topOk === false) { rejected++; opts.onReject && opts.onReject('setup', p); return; } // v8.8: no established top yet
      // pair with an earlier unconfirmed rep of similar amplitude and tempo (a half rep in between is skipped)
      const drop = x => { opts.onReject && opts.onReject('unpaired', x); };
      tents = tents.filter(x => p.t - x.t <= pairGap || (drop(x), false));
      const mates = tents.filter(x => Math.max(p.amp / x.amp, x.amp / p.amp) <= pairAmp && Math.max(p.dur / x.dur, x.dur / p.dur) <= pairDur);
      if (mates.length) { tents.filter(x => !mates.includes(x)).forEach(drop); tents = []; mates.forEach(count); return count(p); }
      // wait for a matching rep
      tents.push(p); if (tents.length > 3) drop(tents.shift());
    }
    // v8.7: the phone itself moved a lot (pick-up, bump, reframing — see createCameraGate). Frames from that segment are
    // ignored: a rep in progress and an unpaired first rep are dropped (never counted), tracking restarts
    // afterwards from a fresh top (the body-size reference is kept: zooming in raises it at once, a pause can also be the
    // athlete getting into position). Confirmed reps are kept.
    function camPause(t) {
      // a rep that had already finished well before the phone started moving is real: confirm it; a later one is dropped
      if (pend) { if (t - pend.t >= 0.3 && !camT) checkPend(t, true); else { opts.onReject && opts.onReject('camera', pend); rejected++; pend = null; } }
      if (!camT) camT = t; 
      // unpaired first reps from before the move stay as candidates (they still need a matching rep within 12 s)
      tents = tents.filter(x => x.t < camT - 0.3 || (opts.onReject && opts.onReject('camera', x), false));
      s = null; s0T = null; state = 'top'; top = []; hist = []; raw3 = []; qa = null; refBuf = []; lastT = t; lastGood = null;
      return out(false);
    }
    function update(lm, tMs, aspect = 1, camMoving = false) {
      const t = tMs / 1000;
      if (camMoving) return camPause(t);
      camT = 0;
      if (def.ampIdle && reps === 0 && amps.length && t - ampT > def.ampIdle) amps = []; // v8.31: before the set's first rep, amplitudes older than ampIdle s are forgotten
      const g = lm && geom(lm, aspect);
      const ok = g && (def.need === 'legs' ? g.legsVis > 0.4 : def.need === 'arms' ? g.armsVis > 0.4 : true);
      if (!ok) { if (qa) { qa.n++; qa.bad++; } checkPend(t, true); return out(false); }
      // v8.21 curl: bending far forward after reps (putting the bar down) ends the set; later arm swings are not reps (def.endBend null = off)
      if (def.endBend && reps > 0) { if (g.torsoTilt > def.endBend.tilt) { bendT ??= t; if (t - bendT >= def.endBend.dur && !ended) ended = bendT; } else bendT = null; }
      const body = def.bodyRef ? Math.max(g.torso, 1.25 * g.shW) : g.torso;
      // v8.13: one-off pose glitches (bar/plates/rack occluding the hips: the torso collapses to under half its recent length
      // for a frame or two; standing leg lifts: the torso flips upside down) are dropped as bad frames, so they cannot fake a huge rep that poisons the adaptive amplitude
      if (def.glitch) { bodyBuf.push([t, g.torso]); while (bodyBuf[0][0] < t - 3) bodyBuf.shift();
        if (bodyBuf.length >= 8) { const m = [...bodyBuf].map(p => p[1]).sort((x, y) => x - y)[Math.floor(bodyBuf.length / 2)];
          if (g.torso < 0.6 * m || (def.need === 'legs' && g.torsoTilt > 120)) { if (qa) { qa.n++; qa.bad++; if (g.torsoTilt > 120) qa.flip = (qa.flip || 0) + 1; } return out(false); } } }
      ref = Math.max(ref * Math.exp(-(lastT == null ? 0 : Math.max(0, t - lastT)) / (def.refTau && body < (def.refTauBelow ?? 0.9) * ref ? def.refTau : 60)), body); // slowly decaying max torso length (v8.13: refTau — faster decay once the body is clearly smaller, e.g. after walking up to the phone)
      if (def.refWin) { refBuf.push([t, body]); while (refBuf[0][0] < t - def.refWin) refBuf.shift(); }
      if (def.tailTop) { shBuf.push([t, g.shM.y / ref, g.wrM.y / ref]); if (shBuf.length > 4000) shBuf.splice(0, 1000); } // v8.31 dismount: shoulder height history
      let raw = def.signal(g, def.refWin ? Math.max(...refBuf.map(p => p[1])) : ref);
      if (raw == null || !isFinite(raw) || (def.valid && !def.valid(raw, g, ref))) { if (qa) { qa.n++; qa.bad++; } checkPend(t, true); return out(false); }
      if (qa) { // frame quality while a rep is in progress
        // the chain the signal needs must be visible, and the shoulders (the body) inside the frame; wrists on the floor may
        // drop just below the frame edge in head-on push-ups, so they only need to be detected
        const chain = def.need === 'legs' ? [g.hip[g.leg], g.kn[g.leg]] : def.need === 'arms' ? [g.sh[g.arm], g.el[g.arm]] : [g.shM, g.hipM];
        const inside = chain.every(k => k && k.visibility > 0.35) && [g.sh[0], g.sh[1]].every(k => k.y > -0.05 && k.y < 1.05 && k.x > -0.05 * aspect && k.x < 1.05 * aspect);
        qa.n++; if (!inside) qa.bad++; const sy = g.shM.y / ref; qa.syMin = Math.min(qa.syMin ?? sy, sy); qa.syMax = Math.max(qa.syMax ?? sy, sy);
        if (def.hipFollow && g.hipM && Math.min(g.hip[0].visibility ?? 0, g.hip[1].visibility ?? 0) > 0.5) { const hy = g.hipM.y / ref; qa.hyMin = Math.min(qa.hyMin ?? hy, hy); qa.hyMax = Math.max(qa.hyMax ?? hy, hy); qa.hN = (qa.hN || 0) + 1; } const hx = g.hipM.x / ref; if (qa.x0 == null) qa.x0 = hx; qa.x1 = hx; qa.xMin = Math.min(qa.xMin, hx); qa.xMax = Math.max(qa.xMax, hx);
        if (!def.posture || def.posture(g, ref)) qa.pose++;
        qa.tSum = (qa.tSum || 0) + g.torsoTilt; qa.tN = (qa.tN || 0) + 1;
      }
      if (lastGood != null && t - lastGood > 1.5) { dropTop = s != null ? { v: Math.max(s, top.length ? hiNow() : s), t: lastGood } : null; checkPend(t, true); s = null; s0T = null; state = 'top'; top = []; hist = []; raw3 = []; qa = null; } // long dropout: restart tracking (keep reps)
      if (FILTER_CFG.medWin) { raw3.push([t, raw]); while (raw3.length > 1 && raw3[0][0] < t - FILTER_CFG.medWin) raw3.shift(); /* v8.26: time-based spike median (frame-rate independent) */
        if (raw3.length >= 3) { const a = raw3.map(p => p[1]).sort((x, y) => x - y); raw = a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2; } }
      else { raw3.push(raw); if (raw3.length > 3) raw3.shift(); if (raw3.length === 3) raw = [...raw3].sort((x, y) => x - y)[1]; }
      const dt = lastT == null ? 0 : Math.max(0, t - lastT); lastT = t; lastGood = t;
      const a = s == null ? 1 : 1 - Math.exp(-dt / tau);
      s = s == null ? raw : s + a * (raw - s);
      if (s0T == null) s0T = t;
      const settled = t - s0T >= 1, aux = def.aux && settled ? def.aux(g, ref) : null, aux2 = def.aux2 && settled ? def.aux2(g, ref) : null; // landmarks settle during the first second of tracking
      hist.push([t, s]); while (hist[0][0] < t - 12) hist.shift();
      const ta = typAmp();
      const thrDown = Math.max(def.minAmp * 0.5, ta ? 0.35 * ta : 0);
      if (pend) { if (s > pend.pk) { pend.pk = s; pend.tPk = t; } checkPend(t, false); }
      if (def.topHold) { topPose.push([t, !def.posture || def.posture(g, ref)]); while (topPose[0][0] < t - 3) topPose.shift(); }
      if (state === 'top') { if (def.countAtTop) wyTop = Math.min(wyTop ?? g.wrM.y, g.wrM.y); // hands on the bar while hanging
        top.push([t, s]); while (top.length && top[0][0] < t - topWin) top.shift();
        const hi = hiNow();
        if (hi - s > thrDown) { if (pend) checkPend(t, true); state = 'down'; lo = s; tDown = t; wy0 = wyTop ?? g.wrM.y; topHit = null; qa = { n: 0, bad: 0, pose: 0, xMin: Infinity, xMax: -Infinity, topOk: topHeld(t) }; top0 = hi; auxLo = aux; auxHi = aux; aux2Lo = aux2; aux2Hi = aux2;
          // v8.56 SLOW_DOWN_CFG: a slow first descent (> topWin s, e.g. 3 s eccentric squat) starts above the 2 s top window: follow the
          // monotone descent back through hist to its real top, so the rep's amplitude is not underestimated (and then rejected as overshoot)
          { const D = SLOW_DOWN_CFG; if (D.mode !== 'off') { let m = hi; for (let j = hist.length - 1; j >= 0 && hist[j][0] >= t - D.back; j--) { if (hist[j][1] < m - D.tol) break; if (hist[j][1] > m) m = hist[j][1]; } if (dropTop && t - dropTop.t <= D.back && dropTop.v > m) m = dropTop.v; dropTop = null;
            if (m - hi > D.minGain) { if (D.mode === 'on') top0 = m; else if (D.shadowLog.length < 50) D.shadowLog.push({ ex: exId, t: +t.toFixed(1), hi: +hi.toFixed(2), top: +m.toFixed(2) }); } } } }
      } else {
        if (s < lo) lo = s;
        // v8.19 pull-ups (countAtTop): remember that the FULL top was reached (deep enough, hands still on the bar). If the hands then
        // leave the bar without a return (final top → half lowering → release), that top is the set's last rep.
        if (def.countAtTop) { const ta1 = typAmp(), hands = (g.wrM.y - wy0) / ref;
          if (!topHit && top0 - s >= Math.max(def.minAmp, ta1 ? def.countAtTop * ta1 : 0) && hands < def.barHold) topHit = { t, amp: top0 - s, q: qa };
          else if (topHit && !pend && hands > def.barDrop && t - tDown >= def.minRep * 0.5) {
            pend = { t, amp: topHit.amp, start: top0, lo, pk: s, tPk: t, dur: Math.max(0.2, t - tDown), q: qa || topHit.q, atTop: true }; topHit = null; qa = null; state = 'top'; top = [[t, s]]; checkPend(t, true); return out(true); } }
        if (aux != null) { auxLo = auxLo == null ? aux : Math.min(auxLo, aux); auxHi = auxHi == null ? aux : Math.max(auxHi, aux); }
        if (aux2 != null) { aux2Lo = aux2Lo == null ? aux2 : Math.min(aux2Lo, aux2); aux2Hi = aux2Hi == null ? aux2 : Math.max(aux2Hi, aux2); }
        const amp = top0 - lo;
        if (t - tDown > def.maxRep) {
          // stuck in 'down' (e.g. the descent started from a spike): re-anchor on the highest point of the last few seconds
          let bi = -1; for (let i = 0; i < hist.length; i++) if (hist[i][0] >= t - 4 && (bi < 0 || hist[i][1] > hist[bi][1])) bi = i;
          top0 = hist[bi][1]; tDown = hist[bi][0]; lo = Math.min(...hist.slice(bi).map(p => p[1]));
          if (top0 - s < thrDown) { state = 'top'; top = hist.slice(bi).filter(p => p[0] >= t - topWin); qa = null; }
          else qa = { n: 0, bad: 0, pose: 0, xMin: Infinity, xMax: -Infinity };
        }
        else if (s - lo > Math.max(def.minAmp * 0.6, Math.min(0.6 * amp, ta ? 0.6 * ta : Infinity, ta ? Infinity : def.riseCap ?? Infinity))) {
          const auxOk = !def.auxOk || def.auxOk(auxLo, auxHi, ref, aux2Lo, aux2Hi);
          if (amp >= def.minAmp && t - tDown >= def.minRep * 0.5 && (ta == null || amp > cntRatio * ta) && auxOk) {
            pend = { t, amp, start: top0, lo, pk: s, tPk: t, dur: Math.max(0.2, t - tDown), q: qa };
          }
          qa = null;
          state = 'top'; top = [[t, s]]; wyTop = null;
        }
      }
      return out(true);
    }
    let top0 = 0, wy0 = 0, wyTop = null, topHit = null, dropTop = null; // v8.56 dropTop: signal level right before a long dropout (SLOW_DOWN_CFG)
    // v8.8: was the exercise posture held (≥80 % of frames) during the top right before this descent? A set that starts
    // tracking at the top (no history yet) passes; only a top seen OUT of posture (kneeling, lowering to the floor) fails.
    function topHeld(t) { if (!def.topHold) return true; const w = topPose.filter(p => p[0] >= t - def.topHold - 0.3 && p[0] < t);
      return w.filter(p => p[1]).length >= 0.8 * w.length; }
    // A pending rep is confirmed when the signal has settled at the top (no new max for 0.35 s), on the next descent, or on dropout/flush.
    // It is rejected if the signal kept rising far above where the descent started (the "top" was not a real top).
    function checkPend(t, force) {
      if (!pend) return;
      const settled = t - pend.tPk > 0.35;
      if (!force && !settled) return;
      confirm(pend.pk - pend.start <= overshoot * pend.amp, t);
    }
    // At the end of a set, optionally drop LEADING "reps" that are much smaller than the rest of the set
    // (setup wiggles with the hands on the racked bar, kicking dumbbells up). Only used for the presses.
    function flush() {
      checkPend(Infinity, true);
      if (tents.length && reps === 0) count(tents[0]); tents = [];
      if (def.trimLead && reps >= 3) {
        let k = 0;
        while (k < reps - 2) {
          const rest = repAmps.slice(k + 1).sort((x, y) => x - y), m = rest[Math.floor(rest.length / 2)];
          if (repAmps[k] < def.trimLead * m) k++; else break;
        }
        if (k) { reps -= k; repTimes.splice(0, k); repAmps.splice(0, k); }
      }
      // v8.9: tempo outliers at either end of the set — a "rep" far slower to follow (lead) or to arrive (tail) than the
      // set's own rhythm is setup/re-racking motion (lying down onto the bench, sitting up, reaching for the bar), not a rep
      // v8.23 dips dismount: a last 'rep' clearly shallower than the set AND arriving late (stepping down off the bars) is dropped
      const tailDrop = () => { if (!(def.tailDrop && reps >= 6)) return false; const am = [...repAmps.slice(0, -1)].sort((x, y) => x - y)[(repAmps.length - 2) >> 1];
        const gs = []; for (let i = 1; i < repTimes.length - 1; i++) gs.push(repTimes[i] - repTimes[i - 1]); gs.sort((x, y) => x - y); const gm = gs[(gs.length - 1) >> 1];
        const L = repTimes.length - 1; if (repAmps[L] < def.tailDrop.amp * am && repTimes[L] - repTimes[L - 1] > def.tailDrop.gap * gm) { reps--; repTimes.pop(); repAmps.pop(); return true; } return false; };
      // v8.31 dismount (def.tailTop, null = off): the shoulders never get back up to the set's top after the last 'rep' (stepping down
      // off the bars: hips/shoulders settle at standing height). Top = highest shoulder (min y/ref) within [t-before, t+after] of each rep.
      let lastBodyCheck = false;
      const topDrop = () => { const T = def.tailTop; if (!T || reps < 6) return false; const top = x => { let m = Infinity; for (const [u, y] of shBuf) if (u >= x - T.before && u <= x + T.after) m = Math.min(m, y); return m; };
        const tops = repTimes.map(top), L = reps - 1, mt = [...tops.slice(0, -1)].sort((x, y) => x - y)[(L - 1) >> 1], ma = [...repAmps.slice(0, -1)].sort((x, y) => x - y)[(L - 1) >> 1];
        // v8.35: hands leaving the bars after the last 'rep' (wrists drop in the wristWin s after it, relative to where they sat at the set's reps) = dismount
        const wAt = x => { let n = 0, sum = 0; for (const [u, , w] of shBuf) if (u >= x && u <= x + T.wristWin) { n++; sum += w; } return n ? sum / n : NaN; };
        const ws = T.wrist != null ? repTimes.map(wAt) : [], mw = ws.slice(0, -1).filter(isFinite).sort((x, y) => x - y), wr = mw.length ? (ws[L] - mw[(mw.length - 1) >> 1]) / ma : NaN;
        const hands = isFinite(wr) && wr > T.wrist && T.wristMode !== 'shadow';
        // v8.38: shoulder travel of the last 'rep' far below the set's (stepping down off the bars: wrists move, shoulders barely) = dismount.
        // T.body = min fraction of the median shoulder travel (measured during each rep) of the other reps; null = off, bodyMode 'shadow' = log only.
                const br = T.body != null ? (() => { const r = repTimes.map(x => repSy.get(x) ?? NaN), o = r.slice(0, -1).filter(isFinite).sort((x, y) => x - y); return o.length >= 4 && isFinite(r[L]) ? r[L] / o[(o.length - 1) >> 1] : NaN; })() : NaN;
        if (lastBodyCheck) { const low = isFinite(br) && br < T.body; if (opts.onTail) opts.onTail({ rule: 'body', t: repTimes[L], body: br, drop: low && T.bodyMode !== 'shadow' }); if (low && T.bodyMode !== 'shadow') { reps--; repTimes.pop(); repAmps.pop(); return true; } return false; }
        const short = (isFinite(tops[L]) && isFinite(mt) && tops[L] - mt > T.frac * ma) || hands; if (opts.onTail) opts.onTail({ t: repTimes[L], top: tops[L], medTop: mt, medAmp: ma, ratio: (tops[L] - mt) / ma, wrist: wr, body: br, drop: short && T.mode !== 'shadow' });
        if (short && T.mode !== 'shadow') { reps--; repTimes.pop(); repAmps.pop(); return true; } return false; };
      const tailDropped = tailDrop() || topDrop();
      if (def.edgeTrim ?? true) {
        // split the set where a gap is far longer than its typical rep-to-rep time (40th percentile, so slow junk at the
        // edges does not inflate it) (L); an edge group is dropped while ≥4
        // reps remain if it is tiny (≤2 reps), or at most half the size of the rest AND cut off by a long pause (≥2 L, ≥6 s).
        // A mid-set pause between two big halves (rest-pause) keeps both.
        const g = []; for (let i = 1; i < repTimes.length; i++) g.push(repTimes[i] - repTimes[i - 1]);
        if (g.length >= 3) {
          const m = [...g].sort((x, y) => x - y)[Math.floor(0.4 * (g.length - 1))], L = Math.max(def.edgeGap ?? 3, (def.edgeRatio ?? 2.6) * m);
          // the last reps of a hard set slow down (grinding): a trailing split needs a gap of at least 4 s
          const Lt = Math.max(def.edgeGapTail ?? 4, L);
          const cl = [[0]], gapBefore = [0]; for (let i = 1; i < repTimes.length; i++) { if (g[i - 1] > (i >= repTimes.length - 2 ? Lt : L)) { cl.push([]); gapBefore.push(g[i - 1]); } cl[cl.length - 1].push(i); }
          let n = reps;
          const drop = (c, gap) => n - c.length >= 4 && (c.length <= 2 || (2 * c.length <= n - c.length && gap >= Math.max(6, 2 * L)));
          while (cl.length > 1 && drop(cl[0], gapBefore[1])) { n -= cl.shift().length; gapBefore.shift(); }
          while (cl.length > 1 && drop(cl[cl.length - 1], gapBefore[cl.length - 1])) { n -= cl.pop().length; gapBefore.pop(); }
          const keep = cl.flat(); if (keep.length < reps) { const k0 = keep[0], k1 = keep[keep.length - 1] + 1;
            repTimes = repTimes.slice(k0, k1); repAmps = repAmps.slice(k0, k1); reps = repTimes.length; }
        }
      }
      // v8.31: the dismount check again once a far-off trailing group is trimmed (mvvfo3h7: shallow step-down 68.8 s sat before a stray 73.6 s 'rep')
      if (!tailDropped) topDrop();
      // v8.38: one last look at the (now) final rep's shoulder travel, after all other end-of-set rules
      if (def.tailTop && def.tailTop.body != null) { lastBodyCheck = true; topDrop(); lastBodyCheck = false; }
      // v8.39 rows (def.tailTilt, null = off; mode 'shadow' = log via opts.onTail): trailing 'reps' done standing upright (torso tilt
      // under T.min°) after a bent-over set (median tilt of the rest ≥ T.set°) = straightening up / putting the bar down (mw14myut 29.2, 30.1 s)
      if (def.tailTilt) { const T = def.tailTilt; while (reps > 4) { const tl = repTimes.map(x => repTilt.get(x) ?? NaN), L = reps - 1, o = tl.slice(0, -1).filter(isFinite).sort((x, y) => x - y), mo = o.length ? o[(o.length - 1) >> 1] : NaN;
        const up = isFinite(tl[L]) && tl[L] < T.min && mo >= T.set; if (opts.onTail) opts.onTail({ rule: 'tilt', t: repTimes[L], tilt: tl[L], setTilt: mo, drop: up && T.mode !== 'shadow' });
        if (!up || T.mode === 'shadow') break; reps--; repTimes.pop(); repAmps.pop(); } } // after trimming a far-off trailing group the real last rep is checked too
      // v8.10: rows — the setup lift (bar from floor/rack to the hang, hinging over) and putting it back are one big, slow
      // excursion at an edge of the set: drop an edge rep much bigger than the set's median AND slower than its rhythm
      // v8.32 lead-in (def.leadGap, null = off; mode 'shadow' = log via opts.onLead only): the first 'rep' sits far before the set's
      // steady rhythm (row: lifting the bar into position, then a pause before rowing) -> dropped. ratio x median gap of the rest.
      if (def.leadGap && reps >= 6) { const gs = []; for (let i = 2; i < repTimes.length; i++) gs.push(repTimes[i] - repTimes[i - 1]); gs.sort((x, y) => x - y);
        const gm = gs[(gs.length - 1) >> 1], g0 = repTimes[1] - repTimes[0], hit = g0 > def.leadGap.ratio * gm && g0 >= def.leadGap.min;
        if (opts.onLead) opts.onLead({ t: repTimes[0], gap: g0, medGap: gm, hit, mode: def.leadGap.mode });
        if (hit && def.leadGap.mode !== 'shadow') { reps--; repTimes.shift(); repAmps.shift(); } }
      if (def.bigEdge && reps >= 6) {
        const big = () => { const a = [...repAmps].sort((x, y) => x - y)[Math.floor(repAmps.length / 2)];
          const g = []; for (let i = 1; i < repTimes.length; i++) g.push(repTimes[i] - repTimes[i - 1]); const gm = [...g].sort((x, y) => x - y)[Math.floor(g.length / 2)];
          return [a, gm, g]; };
        for (let it = 0; it < 2 && reps >= 6; it++) { const [a, gm, g] = big(), L = reps - 1;
          if (repAmps[L] > def.bigEdge * a && (g[L - 1] > 1.4 * gm || repAmps[L - 1] > def.bigEdge * a)) { reps--; repTimes.pop(); repAmps.pop(); }
          else if (repAmps[0] > def.bigEdge * a && (g[0] > 1.4 * gm || repAmps[1] > def.bigEdge * a)) { reps--; repTimes.shift(); repAmps.shift(); } else break; }
      }
      if (def.tailBig && def.tailBig.mode !== 'off' && reps > def.tailBig.minReps) { const T = def.tailBig, L = reps - 1; // v8.44 RDL bar set down
        const a = repAmps.slice(0, -1).sort((x, y) => x - y)[(L - 1) >> 1], g = []; for (let i = 1; i < L; i++) g.push(repTimes[i] - repTimes[i - 1]); g.sort((x, y) => x - y);
        const gm = g.length ? g[(g.length - 1) >> 1] : Infinity, hit = repAmps[L] >= T.ratio * a && repTimes[L] - repTimes[L - 1] >= T.gap * gm;
        if (hit && T.mode === 'shadow') { if (T.shadowLog.length < 50) T.shadowLog.push({ ex: exId, t: +repTimes[L].toFixed(1), amp: +repAmps[L].toFixed(2), med: +a.toFixed(2) }); }
        else if (hit) { reps--; repTimes.pop(); repAmps.pop(); } }
      // v8.56 UPRIGHT_EDGE_CFG (Rune 6.12 teach data): an edge 'rep' done with the torso clearly MORE UPRIGHT than the rest of the set
      // (sitting up off the bench, standing up after rows/V-sits) or with a flipped pose is getting in/out of the exercise, not a rep.
      // Generalises the row-only tailTilt to every exercise and both edges, relative to the set's own median tilt.
      { const U = UPRIGHT_EDGE_CFG; if (U.mode !== 'off' && !(U.skip || []).includes(exId)) for (let it = 0; it < 6 && reps > U.minReps; it++) {
        const tl = repTimes.map(x => repTilt.get(x) ?? NaN), hit = i => { const o = tl.filter((v, j) => j !== i && isFinite(v)).sort((x, y) => x - y); if (o.length < U.minReps || !isFinite(tl[i])) return false;
          const mo = o[(o.length - 1) >> 1];
          if (U.maxMad != null) { const dv = o.map(v => Math.abs(v - mo)).sort((x, y) => x - y); if (dv[(dv.length - 1) >> 1] > U.maxMad) return false; } // the rest of the set has no steady posture: tilt is noise here
          if (i && U.softDeg != null && tl[i] < mo - U.softDeg && reps >= 4) { let k = i; while (k > 1 && tl[k - 1] < mo - U.softDeg) k--; // softer tilt: the trailing run of
            const gs = []; for (let j = 1; j < k; j++) gs.push(repTimes[j] - repTimes[j - 1]); gs.sort((x, y) => x - y); // upright reps starts after a rhythm break
            if (gs.length >= 2 && repTimes[k] - repTimes[k - 1] >= U.gapRatio * gs[(gs.length - 1) >> 1]) return true; }
          if (tl[i] > U.flip && mo < U.flip - 30) return true;
          if (!(tl[i] < mo - Math.max(i ? U.minDeg : U.leadDeg, U.frac * mo))) return false;
          if (U.hardGap == null || tl[i] < mo - U.bigDeg) return true; // a moderate tilt change alone is not enough: the edge rep must also break the rhythm
          const gg = []; for (let j = 1; j < reps; j++) gg.push(repTimes[j] - repTimes[j - 1]); gg.sort((x, y) => x - y);
          const off = v => v < mo - U.minDeg || (v > U.flip && mo < U.flip - 30); let k = i; // the whole edge run of off-posture reps
          if (i) { while (k > 1 && off(tl[k - 1])) k--; } else { while (k < reps - 2 && off(tl[k + 1])) k++; }
          const eg = i ? repTimes[k] - repTimes[k - 1] : repTimes[k + 1] - repTimes[k]; return eg >= U.hardGap * gg[(gg.length - 1) >> 1]; };
        const i = hit(reps - 1) ? reps - 1 : hit(0) ? 0 : -1; if (i < 0) break;
        if (U.mode === 'shadow') { if (U.shadowLog.length < 50) U.shadowLog.push({ ex: exId, t: +repTimes[i].toFixed(1), tilt: Math.round(tl[i]) }); break; }
        reps--; repTimes.splice(i, 1); repAmps.splice(i, 1); } }
      // v8.58 RHYTHM_LOCK_CFG (Rune 8.12 teach data): after all the clean-up above, a real set keeps a steady rhythm (gap CV ≤ 0.48 on
      // 58 teach sets); rigging/loading plates gives 'reps' at uneven intervals (CV 0.52–0.71). Whole set is dropped, not trimmed.
      { const H = RHYTHM_LOCK_CFG; if (H.mode !== 'off' && reps >= H.minReps) { const cv = rhythmCv(repTimes);
        if (cv > H.maxCv) { if (H.mode === 'shadow') { if (H.shadowLog.length < 50) H.shadowLog.push({ ex: exId, reps, cv: +cv.toFixed(2), t: +repTimes[0].toFixed(1) }); }
          else { reps = 0; repTimes = []; repAmps = []; } } } }
      // v8.58 PAIR_GAP_CFG (edge-trim attempt, 8.12): a '2-rep set' whose two reps are > maxGap s apart is two stray movements in a
      // pause (1.12 pullups×2 gap 3.7 s, 8.12 benk×2 gap 5.5 s). General edge trimming was rejected: real last reps reach 4.2 s / 2.2× median.
      { const Q = PAIR_GAP_CFG; if (Q.mode !== 'off' && reps === 2 && repTimes.length === 2 && repTimes[1] - repTimes[0] > Q.maxGap) {
        if (Q.mode === 'shadow') { if (Q.shadowLog.length < 50) Q.shadowLog.push({ ex: exId, gap: +(repTimes[1] - repTimes[0]).toFixed(1), t: +repTimes[0].toFixed(1) }); }
        else { reps = 0; repTimes = []; repAmps = []; } } }
      return reps;
    }
    function out(tracking) { return { reps, state, signal: s, tracking, progress: progress(), pending: !!pend }; }
    function progress() { if (s == null) return 0; const hi = state === 'top' ? hiNow() : top0; const ta = typAmp() || def.minAmp * 1.6; return Math.max(0, Math.min(1, (hi - s) / ta)); }
    // v8.9: drop the counted reps (stale background count) but keep tracking the signal, so a rep in progress survives
    let heldLock = false;
    function forget(allAmps) { heldLock = false; repSy.clear(); repTilt.clear(); if (def.forgetAmps || allAmps) amps = []; reps = 0; repTimes = []; repAmps = []; lastRepT = null; }
    return { update, progress, flush, reset, forget,
      get reps() { return reps; }, get tentative() { return tents.length; }, get rejected() { return rejected; }, get lastRepT() { return lastRepT; }, get repTimes() { return repTimes; }, get repAmps() { return repAmps; }, get repInfo() { return repTimes.map((t, i) => ({ t, amp: repAmps[i], tilt: repTilt.get(t), sy: repSy.get(t) })); }, /* v8.56 diag */ get heldLock() { return heldLock; }, set heldLock(v) { heldLock = !!v; }, def };
  }

  // Best-effort exercise recognition from a sliding window of pose features.
  // v8.41: Bulgarian (rear foot back, Rune 5 Nov «fot strekkes ut bakover»). ankDx was a median (0.5) aimed at side-view
  // gaps ≥1.12 torso; rear45 only spikes intermittently — use high percentile. Kill switch: localStorage repcam.bulgSquat=off|shadow.
  const SPLIT_CFG = { ankDxQ: 0.85, kneeDy: [0.3, 0.42], ankDx: [1.12, 1.3], mode: 'on' };
  function createRecognizer(opts = {}) {
    const win = opts.window ?? 6; // seconds
    const buf = [];
    function update(lm, tMs, aspect = 1, camMoving = false) {
      const t = tMs / 1000, g = !camMoving && lm && geom(lm, aspect);
      if (camMoving) buf.length = 0; // features (travel, foot movement) mix camera and body motion: start over afterwards
      // v8.13: drop one-off pose glitches (torso collapses to <60 % of the window's median, or flips upside down while the
      // window is upright) so they do not blow up tilt/hinge ranges (rack squats were read as rows)
      let glitch = false;
      if (g && buf.length >= 8) { const md = k => { const a = buf.map(k).sort((x, y) => x - y); return a[a.length >> 1]; };
        glitch = md(b => b.g.torsoTilt) < 60 && g.legsVis > 0.4 && (g.torso < 0.6 * md(b => b.g.torso) || g.torsoTilt > 120); }
      if (g && !glitch) buf.push({ t, g });
      while (buf.length && buf[0].t < t - win) buf.shift();
      return classify();
    }
    function q(arr, p) { const a = arr.filter(x => x != null && isFinite(x)).sort((x, y) => x - y); if (!a.length) return null; return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))]; }
    const rng = arr => { const a = q(arr, 0.9), b = q(arr, 0.1); return a == null ? 0 : a - b; };
    function features() {
      if (buf.length < 8) return null;
      const ref = Math.max(...buf.map(b => b.g.torso));
      const n = k => buf.map(b => k(b.g) / ref);
      const f = {
        tilt: q(buf.map(b => b.g.torsoTilt), 0.5), tiltRange: rng(buf.map(b => b.g.torsoTilt)),
        wrUp: q(n(g => g.shM.y - g.wrM.y), 0.5), // wrists above shoulders (+)
        wrHead: q(buf.map(b => b.g.nose ? (b.g.nose.y - b.g.wrM.y) / ref : null), 0.5),
        shMove: rng(n(g => g.shM.y)), hipMove: rng(n(g => g.hipM.y)), hipTravel: rng(n(g => g.hipM.x)), footMove: rng(n(g => (g.an[0].y + g.an[1].y) / 2)), wrMove: rng(n(g => g.wrM.y)),
        wrRel: rng(n(g => g.wrM.y - g.shM.y)), wrDist: rng(n(g => dist(g.wr[g.arm], g.sh[g.arm]))),
        hipKnee: rng(n(g => Math.min(g.kn[0].y, g.kn[1].y) - g.hipM.y)), hinge: rng(n(g => g.hipM.y - g.shM.y)),
        knee: q(buf.map(b => Math.max(b.g.knee[0] ?? 0, b.g.knee[1] ?? 0)), 0.5),
        kneeMin: q(buf.map(b => Math.min(b.g.knee[0] ?? 180, b.g.knee[1] ?? 180)), 0.1),
        // split stance: one knee much lower than the other at some point (any view), or feet far apart front-to-back (side view)
        kneeDy: q(buf.map(b => Math.abs(b.g.kn[0].y - b.g.kn[1].y) / ref), 0.9),
        ankDx: q(buf.map(b => Math.abs(b.g.an[0].x - b.g.an[1].x) / ref), SPLIT_CFG.ankDxQ),
        // vertical torso extent relative to shoulder width: small when lying flat (side view: shoulders level with hips;
        // end views: torso foreshortened), large on an incline bench where the shoulders are well above the hips
        dyShW: q(buf.map(b => Math.abs(b.g.shM.y - b.g.hipM.y) / Math.max(b.g.shW, 1e-3)), 0.5),
        legsVis: q(buf.map(b => b.g.legsVis), 0.5), armsVis: q(buf.map(b => b.g.armsVis), 0.5),
        // head-on views: wrists relative to the hips (push-up hands on the floor sit far BELOW the hips in the image, dips
        // hands grip the bars at hip height) and shoulder width relative to the visible torso (prone torso foreshortens)
        // v8.9: both hands on one bar (EZ curl) keep the wrists level; gesturing/dancing/stretching arms move independently
        wrDy: q(buf.map(b => Math.min(vis(b.g.wr[0]), vis(b.g.wr[1])) > 0.4 ? Math.abs(b.g.wr[0].y - b.g.wr[1].y) / ref : 1), 0.8),
        wrHip: q(n(g => g.wrM.y - g.hipM.y), 0.5),
        // v8.13: feet lifting off the floor relative to the hips (V-situp) and how far the hip angle swings
        legLift: rng(n(g => g.hipM.y - (vis(g.an[g.leg]) > 0.3 ? g.an[g.leg].y : g.kn[g.leg].y))),
        hipAng: rng(buf.map(b => { const a = vis(b.g.an[b.g.leg]) > 0.3 ? b.g.an[b.g.leg] : b.g.kn[b.g.leg]; return angle(b.g.shM, b.g.hipM, a); })), shWt: q(buf.map(b => b.g.shW / b.g.torso), 0.5)
      };
      return f;
    }
    function classify() {
      const f = features(); if (!f) return { best: null, conf: 0, scores: {} };
      const S = {}, sig = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));
      const moving = Math.max(f.shMove, f.hipMove, f.wrMove, f.wrDist);
      // body moves, hands fixed
      const bodyMoves = sig(f.shMove, 0.08, 0.3), handsFixed = 1 - sig(f.wrRel / Math.max(0.05, f.shMove + 0.05), 0.6, 1.2);
      // v8.9: weighted/kipping-free pull-ups filmed from below: the median wrist is only slightly above the shoulders, but it
      // sits far above the hips and the shoulders travel a lot relative to the hands (a squat's hands ride with the shoulders)
      const hang = sig(f.wrUp, -0.05, 0.15) * sig(f.wrRel, 0.4, 0.6) * sig(-f.wrHip, 0.8, 1.0);
      S.pullups = Math.max(sig(Math.max(f.wrHead ?? -1, f.wrUp - 0.25), 0, 0.3), hang) * bodyMoves * (1 - sig(f.tilt, 30, 50)) * (0.5 + 0.5 * sig(f.wrRel, 0.2, 0.5))
        * (1 - sig(f.wrMove / Math.max(0.05, f.shMove), 1.5, 2.5)); // hands hang on a fixed bar (a press from the feet end has moving hands, still shoulders)
      // head-on push-up (camera on the floor in front of the head): torso foreshortened (short vertical torso vs shoulder
      // width), hands planted below the shoulders AND below the hips, legs hidden behind the body. Dips are upright: long
      // vertical torso, hands at hip height, legs hanging below.
      const headOn = (1 - sig(f.tilt, 40, 60)) * (1 - sig(f.dyShW, 1.0, 1.3)) * sig(-f.wrUp, 0.45, 0.75) * sig(f.wrHip, 0.0, 0.2);
      S.dips = (1 - headOn) * Math.max(sig(f.dyShW, 1.0, 1.3), sig(f.tilt, 15, 25)) * (1 - sig(f.wrHip, 0.1, 0.3)) * (1 - sig(f.wrUp, -0.2, 0.1)) * sig(f.wrUp, -1.4, -0.5) * bodyMoves * (1 - sig(f.tilt, 35, 60)) * (1 - sig(f.hipKnee, 0.35, 0.6)) * (1 - 0.6 * sig(f.wrMove / Math.max(0.05, f.shMove), 0.6, 1)) * sig(f.wrRel, 0.1, 0.3) * (1 - sig(f.wrMove, 0.5, 0.65));
      const press = sig(f.wrDist, 0.15, 0.4) * (1 - sig(f.shMove / Math.max(0.05, f.wrMove), 0.5, 0.9)) * sig(f.wrUp, -0.05, 0.12) * (1 - sig(f.wrHead ?? 0, 0.5, 0.9) * 0.5);
      // flat vs incline: side/oblique view -> torso tilt (incline ~25-65 deg from vertical, flat ~70-110, >95 = head-end view);
      // in the tilt band the torso must also rise clearly (dyShW); frontal views (tilt < 25) are flat unless the torso is long
      const incline = Math.max(sig(f.tilt, 20, 30) * (1 - sig(f.tilt, 64, 72)) * sig(f.dyShW, 0.9, 1.05),
        (1 - sig(f.tilt, 20, 30)) * sig(f.dyShW, 1.8, 2.2));
      const proneHoriz = Math.max(sig(f.tilt, 45, 66) * (1 - sig(f.tiltRange, 38, 60)), sig(-f.wrUp, 0.8, 1.2) * (1 - sig(f.dyShW, 1.1, 1.6)), headOn);
      // v8.14: on a bench the feet stay down; V-situps (plate held up above the chest) swing the legs up to the hands
      const legsSwing = sig(f.legLift ?? 0, 1.0, 1.2);
      S.skråbenk = press * incline * (1 - legsSwing);
      S.benkpress = press * (1 - incline) * (1 - legsSwing);
      // v8.9: shallow "standing" rows (torso ~20-30° from vertical, knees soft) count too; a torso past ~80° is lying, not rowing
      S.roing = sig(f.wrDist, 0.1, 0.3) * sig(f.wrMove / Math.max(0.05, f.shMove), 0.6, 1.1) * sig(f.tilt, 14, 24) * (1 - sig(f.tilt, 72, 85)) * (1 - sig(f.tiltRange, 25, 45)) * (1 - sig(f.wrUp, -0.4, 0)) * (1 - sig(f.hinge, 0.35, 0.6));
      // v8.8: a standing hinge shows the legs; a prone body (push-up, esp. head-on with hidden legs) is never an RDL
      S.halvmark = sig(f.legsVis, 0.3, 0.5) * (1 - proneHoriz) * (1 - sig(-f.wrUp, 0.8, 1.1) * (1 - sig(f.dyShW, 0.95, 1.2))) * sig(f.hinge, 0.2, 0.45) * sig(f.tiltRange, 20, 40) * sig(f.knee, 130, 155) * (1 - sig(f.wrUp, -0.3, 0)) * sig(f.kneeMin, 40, 65);
      const squatish = (1 - headOn) * sig(f.legsVis, 0.3, 0.5) * sig(f.hipKnee, 0.15, 0.4) * (1 - sig(f.wrUp, 0.2, 0.6) * 0.3) * (1 - sig(f.tilt, 45, 70))
        * sig(f.kneeMin, 20, 32) * (1 - sig(f.tiltRange, 55, 80));
      const split = Math.max(sig(f.kneeDy, SPLIT_CFG.kneeDy[0], SPLIT_CFG.kneeDy[1]), sig(f.ankDx, SPLIT_CFG.ankDx[0], SPLIT_CFG.ankDx[1]));
      // a row pulls the hands far relative to steady shoulders; in a squat the shoulders travel and the hands ride along
      const rowish = (1 - sig(f.tilt, 72, 85)) * sig(f.tilt, 14, 24) * sig(f.wrDist, 0.25, 0.4) * (1 - sig(f.shMove, 0.3, 0.45));
      S.knebøy = squatish * (1 - split) * (1 - hang) * (1 - rowish);
      S.bulgarsk = squatish * split;
      // push-up: body stays horizontal (high tilt, small tilt range), wrists planted below the shoulders, shoulders travel
      // vertically while the hands stay put, legs ~straight. Separated from dips (upright = low tilt) and bench (wrists up).
      // body reads horizontal (side/oblique) OR, in head/feet-end views where the torso foreshortens, the wrists sit far
      // below the shoulders (hands planted on the floor by the head) with the body prone
      const legsHidden = 1 - sig(f.legsVis, 0.35, 0.6); // head-on: knee angles are noise, do not require straight legs
      S.armhevinger = proneHoriz * (1 - sig(f.wrUp, -0.1, 0.12))
        * bodyMoves * (1 - sig(f.wrMove / Math.max(0.05, f.shMove), 0.8, 1.5)) * Math.max(sig(f.knee, 115, 150), legsHidden, headOn);
      // sit-up: starts lying and rotates upright -> large tilt range and big torso-hinge swing; shoulders move far while the
      // hips stay; knees bent; hands not pressing. Separated from RDL (knees straight, stays standing).
      // v8.13 V-situp: the shoulders AND the feet rise toward each other around still hips (sit-up: the feet stay planted)
      // v8.14 (real clip): with a plate held up the shoulders only curl a little (shMove ~0.13–0.22) while the feet swing far
      S.vsitup = Math.max(sig(f.shMove, 0.16, 0.4) * sig(f.legLift, 0.3, 0.55), sig(f.shMove, 0.06, 0.16) * sig(f.legLift, 0.9, 1.15)) * (1 - sig(f.hipMove / Math.max(0.04, f.shMove), 0.45, 0.85))
        * sig(f.tilt, 35, 50) * sig(f.hipAng, 50, 80) * (1 - sig(f.hipMove, 0.3, 0.5));
      S.situps = (1 - sig(f.legLift, 0.3, 0.55)) * sig(f.shMove, 0.16, 0.4) * (1 - sig(f.hipMove / Math.max(0.04, f.shMove), 0.45, 0.85))
        * sig(f.hinge, 0.25, 0.55) * (1 - sig(f.kneeMin, 110, 145)) * (0.35 + 0.65 * sig(f.tiltRange, 25, 55)) * (0.3 + 0.7 * sig(f.tilt, 38, 55)) * (1 - sig(f.hipMove, 0.3, 0.5));
      // v8.9 EZ curl: upright and steady torso, the wrists swing far relative to the shoulders while the shoulders barely move
      // (dips/pull-ups: hands fixed, shoulders travel), no hip drop (squat) or hinge (RDL), wrists stay below the shoulders
      // (presses/pull-ups/stretching overhead: the median wrist sits well below the shoulders), whole body in view, legs straight
      const curlish = (1 - sig(f.tilt, 15, 28)) * (1 - sig(f.tiltRange, 25, 45)) * sig(f.wrRel, 0.4, 0.55) * sig(f.wrMove / Math.max(0.05, f.shMove), 1.5, 2.5)
        * (1 - sig(f.shMove, 0.25, 0.4)) * (1 - sig(f.wrUp, -0.6, -0.45));
      S.curl = curlish * (1 - sig(f.hinge, 0.25, 0.4)) * (1 - sig(f.hipKnee, 0.3, 0.45)) * sig(f.legsVis, 0.3, 0.5) * sig(f.knee, 145, 160);
      // a squat keeps the hands still on the bar/bell: a curling arm swing is not a squat even if the hip-knee signal wobbles
      S.knebøy *= (1 - 0.8 * curlish * (1 - sig(f.hipKnee, 0.3, 0.45))) * (1 - sig(f.wrMove / Math.max(0.05, f.shMove), 2.2, 3.2) * (1 - sig(f.hipKnee, 0.3, 0.45)));
      // Walking/carrying: the hips travel sideways across the frame. Stationary exercises never do (eval max 0.98 torso).
      const still = 1 - sig(f.hipTravel ?? 0, 1.15, 1.45);
      for (const k in S) if (k !== 'benkpress' && k !== 'skråbenk') S[k] *= still;
      // Feet planted: squats, RDL, rows, floor work never move the feet much; walking toward/away from the camera does.
      const planted = 1 - sig(f.footMove ?? 0, 0.95, 1.1);
      for (const k of ['knebøy', 'bulgarsk', 'halvmark', 'roing', 'situps', 'curl']) if (S[k]) S[k] *= planted;
      if (S.armhevinger) S.armhevinger *= Math.max(planted, legsHidden * headOn); // hidden legs give a noisy foot signal
      let best = null, bs = 0; for (const k in S) if (S[k] > bs) { bs = S[k]; best = k; }
      const sorted = Object.values(S).sort((a, b) => b - a);
      return { best: bs > 0.12 ? best : null, conf: bs ? (sorted[0] - (sorted[1] || 0)) / sorted[0] : 0, scores: S, features: f, moving };
    }
    return { update, classify, features, reset() { buf.length = 0; } };
  }
  // Auto exercise pick shared by the app and the eval: a recognizer guess becomes the active exercise only after it has held
  // for holdMs with a clear score and margin over the runner-up. Weak/ambiguous guesses (random movement) never switch.
  function createPicker(opts = {}) {
    const holdMs = opts.holdMs ?? 1500, minScore = opts.minScore ?? 0.3, minConf = opts.minConf ?? 0.25;
    let cand = null, since = 0, cur = null;
    return {
      update(rc, ts) {
        const ok = rc && rc.best && rc.scores[rc.best] >= minScore && rc.conf >= minConf;
        const b = ok ? rc.best : null;
        if (b !== cand) { cand = b; since = ts; }
        else if (b && b !== cur && ts - since > holdMs) cur = b;
        return cur;
      },
      get current() { return cur; }, reset() { cand = null; since = 0; cur = null; }
    };
  }
  // v8.9: the set is locked to an exercise at 2 reps; if those were setup motion of another exercise (e.g. 2 "squats" while
  // lying down on the bench), the real set used to be cut off by the autosave 9 s later. Re-lock when the picker now shows
  // another exercise whose counter has 3+ reps of its own after the locked exercise's last rep, with the locked one idle ≥5 s
  // (before the 9 s autosave).
  // atSave: called right before the autosave would store the locked set — then a counter with 2+ reps after it and clearly
  // more reps in total (2 more, or any more over a bare 2-rep lock) wins without a recognizer vote (the reps are the evidence).
  // v8.40: mature locked sets (4+ reps) must not be stolen by the v8.13 "ambiguous start" path.
  // mw3uun14 RDL: halvmark locked at 9, then end-of-set dips noise (score spike + inflated dips counter) stole the lock → dips×9.
  // Comment below already said 4+ is never re-assigned, but the steal ran first. Kill switch in app: repcam.halvmarkDips=off|shadow.
  // v8.43: the blanket refusal also blocked three real corrections of a wrong mature lock (mvr3vtnn knebøy→halvmark,
  // mvvf7yz roing→skråbenk, mw15189o bulgarsk→curl): there the stealing counter counts the SAME reps (+0/+1), while the
  // mw3uun14 end-of-set dips counter had picked up extra reps (11 vs 9). A mature lock is now only protected when the pick
  // counts more than matureSlack reps above it. shadow = baseline (v8.13 steal allowed) + log in RELOCK_CFG.shadowLog.
  // (Tried and rejected: waiting for one more pick rep before a mature steal — lost mvr3vtnn.)
  const RELOCK_CFG = { matureMin: 4, matureSlack: 1, mode: 'on' /* on | shadow | off */, shadowLog: [] };
  // v8.47 (mw3ufjnh: a 2-rep 'dips' lock from the walk-in autosaved while the squat counter was mid-set with 2 reps → the app saved
  // dips×2 and lost the squats): at an autosave of a lock with ≤ maxLock reps, a counter with as many reps, all after the lock's last
  // one, whose last rep is under activeS old (still counting), takes over (the save waits for it). Kill switch repcam.relockTie.
  // v8.47 (mw3ub9yv: the autosave of an earlier set fell in the descent of the squat set's first rep; recreating every counter lost
  // that rep): after a saved set the saved exercise's counter starts fresh, the others only forget their counted reps (forget():
  // the movement phase in progress is kept). Kill switch repcam.saveKeep = off | shadow (shadow = baseline: all fresh).
  const SAVE_KEEP_CFG = { mode: 'on' /* on | shadow | off */ };
  const RELOCK_TIE_CFG = { maxLock: 2, activeS: 4, mode: 'on' /* on | shadow | off */, shadowLog: [] };
  function relock(cs, lock, pick, tSec, scores, atSave = false) {
    if (!lock || !cs[lock]) return lock;
    const lt = cs[lock].lastRepT ?? -Infinity;
    // v8.13: the recognizer now clearly shows another exercise whose counter is counting the SAME reps (as many, the last one
    // recent): the 2-rep lock came from an ambiguous start (an RDL picked up from the floor looked like a squat) — follow it
    const steal = pick && pick !== lock && cs[pick] && cs[pick].reps >= Math.max(4, cs[lock].reps) && cs[pick].reps <= cs[lock].reps + 2 && tSec - (cs[pick].lastRepT ?? -Infinity) < 1.5
      && cs[pick].repTimes.length && cs[pick].repTimes[0] <= (cs[lock].repTimes[1] ?? lt) + 1.5
      && scores && (scores[pick] ?? 0) >= 1.5 * (scores[lock] ?? 0) + 0.1;
    const mature = cs[lock].reps >= RELOCK_CFG.matureMin;
    if (steal) {
      const refuse = mature && cs[pick].reps > cs[lock].reps + RELOCK_CFG.matureSlack;
      if (RELOCK_CFG.mode === 'off' || !refuse) return pick;
      if (RELOCK_CFG.mode === 'shadow') { if (RELOCK_CFG.shadowLog.length < 50) RELOCK_CFG.shadowLog.push({ t: +tSec.toFixed(1), lock, pick, lr: cs[lock].reps, pr: cs[pick].reps }); return pick; } // true shadow: baseline
      return lock; // on: refuse steal of a mature set by a counter with extra reps
    }
    if (tSec - lt < 5 || cs[lock].reps > 3) return lock; // a real set (4+ reps) is never re-assigned
    const after = id => cs[id] ? cs[id].repTimes.filter(t => t > lt).length : 0;
    if (pick && pick !== lock && after(pick) >= 3) return pick;
    // the picker can lag (it needs a 1.5 s clear lead): accept a counter that is clearly counting (4+ reps) while the
    // recognizer currently rates its exercise ≥0.3
    let best = lock, bn = 3;
    if (atSave) { // 2+ reps after the locked set's last one and more reps in total than the locked set
      const lr = cs[lock].reps; let bt = lr;
      for (const id in cs) if (id !== lock && after(id) >= 2 && cs[id].reps > bt && (cs[id].reps >= lr + 2 || lr <= 2)) { best = id; bt = cs[id].reps; }
      if (best === lock && RELOCK_TIE_CFG.mode !== 'off' && lr <= RELOCK_TIE_CFG.maxLock) { // v8.47 tie with a counter still counting
        let tie = null; for (const id in cs) if (id !== lock && cs[id].reps >= Math.max(2, lr) && after(id) === cs[id].reps && tSec - (cs[id].lastRepT ?? -Infinity) < RELOCK_TIE_CFG.activeS && (!tie || cs[id].lastRepT > cs[tie].lastRepT)) tie = id;
        if (tie) { if (RELOCK_TIE_CFG.mode === 'on') return tie; if (RELOCK_TIE_CFG.shadowLog.length < 50) RELOCK_TIE_CFG.shadowLog.push({ t: +tSec.toFixed(1), lock, tie, lr, tr: cs[tie].reps }); } }
      return best;
    }
    for (const id in cs) if (id !== lock && scores && (scores[id] || 0) >= 0.3 && after(id) > bn) { best = id; bn = after(id); }
    return best;
  }
  // v8.7 camera-motion gate. Handheld filming (tremor, slow pan/follow, gentle drift/zoom) is tolerated: the rep signals are
  // body-relative (differences between keypoints divided by the torso length), so a moderate global shift/zoom cancels out.
  // Only LARGE or ABRUPT phone motion (picking it up, bumping it, re-propping, big rotation/reframing) pauses counting:
  //  * sensor: DeviceMotion rotation rate (deg/s) / acceleration without gravity (m/s²), when available;
  //  * vision fallback: every body part — including the ones an exercise keeps still (feet, hands on the bar/floor, hips on
  //    the bench) — translates/scales/rotates together by a lot within 0.4 s. Real exercises always keep some part anchored.
  // While moving and for `settleMs` afterwards, update() returns { ok:false } and the app/eval feed counters camMoving=true.
  function createCameraGate(opts = {}) {
    const win = opts.window ?? 0.4, minDisp = opts.minDisp ?? 0.5, minScale = opts.minScale ?? 0.3, minRot = opts.minRot ?? 10, holdMs = opts.holdMs ?? 400;
    const gyroMax = opts.gyroMax ?? 90, accMax = opts.accMax ?? 4.5, gyroLow = opts.gyroLow ?? 30, accLow = opts.accLow ?? 1.5, settleMs = opts.settleMs ?? 600;
    const buf = []; let until = -Infinity, why = null, sensorHits = 0, visT = null, lastD = 0;
    const parts = g => {
      const P = [], add = (p, k) => { if (p && p.visibility > 0.5) P.push([k, p]); };
      add(g.nose, 'nose'); add(g.shM, 'sh'); add(g.hipM, 'hip');
      add(vis(g.wr[0]) > 0.5 && vis(g.wr[1]) > 0.5 ? g.wrM : (vis(g.wr[0]) >= vis(g.wr[1]) ? g.wr[0] : g.wr[1]), 'wr');
      const an = vis(g.an[0]) > 0.5 && vis(g.an[1]) > 0.5 ? mid(g.an[0], g.an[1]) : (vis(g.an[0]) >= vis(g.an[1]) ? g.an[0] : g.an[1]);
      add(an, 'an'); return P;
    };
    function vision(lm, t, aspect) {
      const g = lm && geom(lm, aspect); lastD = 0; if (!g) return null;
      buf.push({ t, g, P: Object.fromEntries(parts(g)) });
      while (buf.length > 2 && buf[1].t <= t - win) buf.shift();
      const a = buf[0]; if (t - a.t < win * 0.5) return null;
      const T = Math.max(a.g.torso, g.torso), keys = Object.keys(a.P).filter(k => buf[buf.length - 1].P[k]);
      if (keys.length < 3) return null;
      const b = buf[buf.length - 1].P;
      const kS = !opts.normSpan ? 1 : win / Math.max(win, t - a.t); /* v8.26: per-window rate, so 10 Hz (span ≈ win + 1 frame) = 30 Hz */
      const d = keys.map(k => kS * dist(a.P[k], b[k]) / T), dMin = Math.min(...d); lastD = dMin;
      // zoom: every body length (torso, shoulder width, thighs, shins, upper arms) scales the same way — a hinge, sit-up or
      // squat changes some lengths (foreshortening) but not all of them in the same direction
      const lens = gg => [gg.torso, gg.shW, dist(gg.hip[0], gg.kn[0]), dist(gg.hip[1], gg.kn[1]), dist(gg.kn[0], gg.an[0]), dist(gg.kn[1], gg.an[1]), dist(gg.sh[0], gg.el[0]), dist(gg.sh[1], gg.el[1])];
      const okLen = gg => [1, gg.shW > 0.3 * gg.torso, vis(gg.kn[0]) > 0.5, vis(gg.kn[1]) > 0.5, vis(gg.an[0]) > 0.5 && vis(gg.kn[0]) > 0.5, vis(gg.an[1]) > 0.5 && vis(gg.kn[1]) > 0.5, vis(gg.el[0]) > 0.5, vis(gg.el[1]) > 0.5];
      const l0 = lens(a.g), l1 = lens(g), o0 = okLen(a.g), o1 = okLen(g), zr = [];
      for (let i = 0; i < l0.length; i++) if (o0[i] && o1[i] && l0[i] > 0.02 && l1[i] > 0.02) zr.push(kS * Math.log(l1[i] / l0[i]));
      const zoomed = zr.length >= 3 && (zr.every(x => x > 0.5 * minScale) || zr.every(x => x < -0.5 * minScale)) && Math.abs(zr.sort((x, y) => x - y)[zr.length >> 1]) > minScale;
      if (dMin > minDisp) return 'shift';
      // roll: shoulder line, hip line, torso and hip→ankle axis all turn by the same angle (a body turns them differently)
      const ang = (p, q) => Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI, dA = (x, y) => ((x - y) % 360 + 540) % 360 - 180;
      const L = gg => [gg.shW > 0.3 * gg.torso ? [gg.sh[0], gg.sh[1]] : null, dist(gg.hip[0], gg.hip[1]) > 0.2 * gg.torso ? [gg.hip[0], gg.hip[1]] : null,
        [gg.shM, gg.hipM], b.an ? [gg.hipM, b.an] : null];
      const L0 = L(a.g), L1 = L(g), r = [];
      for (let i = 0; i < 4; i++) if (L0[i] && L1[i] && (i < 3 || a.P.an)) r.push(kS * dA(ang(...L1[i]), ang(i === 3 ? a.g.hipM : L0[i][0], i === 3 ? a.P.an : L0[i][1])));
      if (r.length >= 3 && (r.every(x => x > minRot) || r.every(x => x < -minRot)) && Math.min(...r.map(Math.abs)) > 0.6 * Math.max(...r.map(Math.abs))) return 'rotate';
      if (zoomed) return 'zoom';
      return null;
    }
    function update(lm, tMs, aspect = 1, sensor = null) {
      const t = tMs / 1000;
      let w = null;
      if (sensor && ((sensor.gyro ?? 0) > gyroMax || (sensor.acc ?? 0) > accMax)) { if (++sensorHits >= 2) w = 'sensor'; } else sensorHits = 0;
      // vision: the global shift has to persist for holdMs (single-frame landmark glitches are not camera motion)
      const v0 = vision(lm, t, aspect); if (!v0) visT = null; else if (visT == null) visT = t; const vw = v0 && t - visT >= holdMs / 1000 ? v0 : null; w = w || vw;
      // hysteresis: once moving, the gate stays closed until the phone is really still again (sensor below gyroLow/accLow,
      // body parts no longer drifting together), then for settleMs — the tail of a pick-up is slow but still moves the image
      if (!w && t < until && ((sensor && ((sensor.gyro ?? 0) > gyroLow || (sensor.acc ?? 0) > accLow)) || lastD > 0.5 * minDisp)) w = why;
      if (w) { until = t + settleMs / 1000; why = w; }
      const moving = t < until;
      if (moving && w) buf.splice(0, Math.max(0, buf.length - 1)); // measure the next motion from where the camera is now
      return { ok: !moving, moving: !!w, settling: moving && !w, why: moving ? why : null };
    }
    return { update, reset() { buf.length = 0; until = -Infinity; why = null; sensorHits = 0; visT = null; lastD = 0; } };
  }
  // Legacy knee-angle counter API kept for backward compat (v1 tests)
  function createAngleCounter(opts = {}) {
    const down = opts.down ?? 100, up = opts.up ?? 160, alpha = opts.alpha ?? 0.4, minFrames = opts.minFrames ?? 3;
    let s = null, state = 'up', reps = 0, cnt = 0;
    return {
      update(a) {
        if (a == null || isNaN(a)) return { reps, state, angle: s };
        s = s == null ? a : alpha * a + (1 - alpha) * s;
        if (state === 'up' && s < down) { if (++cnt >= minFrames) { state = 'down'; cnt = 0; } }
        else if (state === 'down' && s > up) { if (++cnt >= minFrames) { state = 'up'; reps++; cnt = 0; } }
        else cnt = 0;
        return { reps, state, angle: s };
      },
      reset() { reps = 0; state = 'up'; cnt = 0; }, get reps() { return reps; }
    };
  }
  // v8.13: an auto-saved short set (≤5 reps) must have a set's rhythm. Rigging/rest motion (loading plates, stretching, walking
  // around the rack) produces a few sparse "reps" with long, uneven gaps (e.g. 7 s, 17 s, 19 s); a real set — even a slow heavy
  // one — keeps its reps within a few seconds of each other.
  // v8.20 tempo gate: rigging / rest / phone handling gives 'reps' far slower than a real set of that exercise. Median gap
  // between reps above maxMedGap[ex] (s) = not a set. mode 'shadow' = only reported (app logs it in feedback meta), 'on' = enforced.
  const FILTER_CFG = { medWin: null }; // v8.26: s; null = old median-of-3 frames
  const TEMPO_CFG = { mode: 'on', /* v8.24: on by default (Rune 31 Oct); localStorage repcam.tempo=off = kill switch, =shadow = log only */ maxMedGap: { roing: 1.7, curl: 3, dips: 2.5, halvmark: 4 } };
  function tempoSlow(ex, times) {
    const lim = TEMPO_CFG.maxMedGap[ex]; if (!lim || !times || times.length < 2) return false;
    const g = []; for (let i = 1; i < times.length; i++) g.push(times[i] - times[i - 1]); g.sort((a, b) => a - b);
    return g[(g.length - 1) >> 1] > lim;
  }
  function plausibleSet(times) {
    if (!times || times.length < 2 || times.length > 5) return true;
    const g = []; for (let i = 1; i < times.length; i++) g.push(times[i] - times[i - 1]);
    const mx = Math.max(...g), mn = Math.min(...g), md = [...g].sort((a, b) => a - b)[(g.length - 1) >> 1];
    return !(md > 5.5 || (mx > 6 && mx > 2 * mn));
  }
  // v8.35: smallest auto-detected set per exercise (default 2). Curl: standing arm movements between sets (belt, chalk, reaching for the
  // dip bars) made a false 'curl 2'; real curl sets are never doubles. Kill switch in the app: localStorage repcam.minSet = off.
  const MIN_SET = { curl: 3 };
  const minSet = ex => Math.max(2, MIN_SET[ex] || 2);
  // v8.51: a completed background set is saved (and the clip is cut) before forget() drops it, so each set
  // gets its own clip (mwrqaujj: two Bulgarian sets sat inside one 355 s recording). Kill switch in the app:
  // localStorage repcam.splitSets = off | shadow | on. Threshold afterMs lives in this config.
  const CUT_SAVE_CFG = { mode: 'on', afterMs: 9000, skipOverlap: true, requireLock: true };
  function readySets(cs, tSec, except) {
    const after = (CUT_SAVE_CFG.afterMs || 9000) / 1000, cand = [];
    const overlap = (a, b) => a && b && a.length && b.length && a[0] <= b[b.length - 1] && b[0] <= a[a.length - 1];
    const exTimes = except && cs[except] && cs[except].reps > 0 ? cs[except].repTimes : null;
    for (const id of IDS) {
      if (except && id === except) continue;
      const c = cs && cs[id]; if (!c || c.reps < minSet(id)) continue;
      if (!plausibleSet(c.repTimes)) continue;
      if (!(c.plateEnded || (c.lastRepT != null && tSec - c.lastRepT >= after))) continue;
      if (CUT_SAVE_CFG.skipOverlap && overlap(c.repTimes, exTimes)) continue;
      if (CUT_SAVE_CFG.requireLock && !c.heldLock) continue;
      cand.push(id);
    }
    cand.sort((a, b) => cs[b].reps - cs[a].reps || (cs[a].repTimes[0] ?? 0) - (cs[b].repTimes[0] ?? 0));
    const out = [];
    for (const id of cand) {
      if (CUT_SAVE_CFG.skipOverlap && out.some(x => overlap(cs[id].repTimes, cs[x].repTimes))) continue;
      out.push(id);
    }
    return out.sort((a, b) => (cs[a].repTimes[0] ?? 0) - (cs[b].repTimes[0] ?? 0));
  }
  // v8.38 kinematic signature (Rune 3 Nov: «avstand regler, akse bevegelse regler på punktene?»): a set-level check over
  // the set's frames. Body orientation (torso tilt from vertical), wrists above/below the shoulders, and horizontal travel
  // of the hips (walking around = rigging, not a set). Ranges measured on the eval set (3 Nov, 87 clips), units = torso length.
  // mode: 'off' | 'shadow' (log only) | 'on'. travel → the set is dropped; a signature mismatch → the best-matching other
  // exercise that also counted a set takes over (no match → the set is kept as is).
  const SIG_CFG = { mode: 'on', travelMax: 1.2, vetoOn: true, travelOn: false, dropTilt: 25, /* v8.38: drop a set whose torso tilt is ≥ 25° outside its exercise's range and no other exercise fits */ pre: 1.2, post: 0.3,
    ex: { benkpress: { tilt: [70, 180], wrAb: [0.2, 9] }, skråbenk: { tilt: [45, 72], wrAb: [0.15, 9] }, vsitup: { tilt: [70, 180], wrAb: [0.2, 9] },
      pullups: { tilt: [0, 22], wrAb: [0.15, 9] }, armhevinger: { tilt: [40, 80], wrAb: [-9, -0.6] }, dips: { tilt: [0, 40], wrAb: [-9, -0.4], hy: [0.38, 9] },
      roing: { tilt: [10, 45], wrAb: [-9, -0.4] }, curl: { tilt: [0, 20], wrAb: [-9, -0.3] }, knebøy: { tilt: [0, 35], wrAb: [-0.3, 0.4] },
      halvmark: { tilt: [0, 40], wrAb: [-9, -0.55] } } };
  function createSigTracker() {
    const buf = []; const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    function update(lm, ms, asp) { if (!lm || !lm[24]) return; const t = ms / 1000, sh = mid(lm[11], lm[12]), hp = mid(lm[23], lm[24]), wr = mid(lm[15], lm[16]);
      const tx = (sh.x - hp.x) * asp, ty = sh.y - hp.y, L = Math.hypot(tx, ty); if (!(L > 1e-4)) return;
      const kn = Math.max(angle(lm[23], lm[25], lm[27]) || 0, angle(lm[24], lm[26], lm[28]) || 0);
      buf.push([t, Math.abs(Math.atan2(tx, -ty) * 180 / Math.PI), (sh.y - wr.y) / L, hp.x * asp, L, hp.y, wr.y, sh.y, kn]); while (buf.length && buf[0][0] < t - 180) buf.shift(); }
    const med = a => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; }, q = (a, f) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(f * (b.length - 1))]; };
    function stats(times, opt) { if (!times || !times.length) return null; const pre = opt && opt.pre != null ? opt.pre : SIG_CFG.pre, post = opt && opt.post != null ? opt.post : SIG_CFG.post;
      const qLo = opt && opt.qLo != null ? opt.qLo : 0.1, qHi = opt && opt.qHi != null ? opt.qHi : 0.9;
      const t0 = times[0] - pre, t1 = times[times.length - 1] + post, F = buf.filter(f => f[0] >= t0 && f[0] <= t1); if (F.length < 8) return null;
      const L = med(F.map(f => f[4])), hx = F.map(f => f[3]), rng = i => (q(F.map(f => f[i] / L), qHi) - q(F.map(f => f[i] / L), qLo));
      const wrMove = rng(6), shMove = rng(7), wrRel = (q(F.map(f => (f[6] - f[7]) / L), qHi) - q(F.map(f => (f[6] - f[7]) / L), qLo));
      const hinge = (q(F.map(f => (f[5] - f[7]) / L), qHi) - q(F.map(f => (f[5] - f[7]) / L), qLo));
      return { tilt: med(F.map(f => f[1])), wrAb: med(F.map(f => f[2])), travel: (q(hx, 0.95) - q(hx, 0.05)) / L, iqr: (q(hx, 0.75) - q(hx, 0.25)) / L, hy: (q(F.map(f => f[5]), 0.95) - q(F.map(f => f[5]), 0.05)) / L, n: F.length,
        wrMove, shMove, wrRatio: wrMove / Math.max(0.05, shMove), wrRel, knee: med(F.map(f => f[8])), hinge }; }
    const fits = (ex, st) => { const r = SIG_CFG.ex[ex]; if (!r || !st) return true; return (!r.tilt || (st.tilt >= r.tilt[0] && st.tilt <= r.tilt[1])) && (!r.wrAb || (st.wrAb >= r.wrAb[0] && st.wrAb <= r.wrAb[1])) && (!r.hy || (st.hy >= r.hy[0] && st.hy <= r.hy[1])); };
    // verdict for a set the app is about to save: {drop, ex (possibly replaced), why, st}
    function check(ex, times, cs, minOf) { const st = stats(times); if (!st) return { ex, why: null, st };
      if (SIG_CFG.travelOn && st.iqr > SIG_CFG.travelMax) return { drop: true, ex, why: 'travel', st };
      if (LEG_TRAVEL_CFG.mode !== 'off' && LEG_TRAVEL_CFG.ex.includes(ex) && st.iqr > LEG_TRAVEL_CFG.iqrMax) { // v8.47
        if (LEG_TRAVEL_CFG.mode === 'on') return { drop: true, ex, why: 'legTravel', st };
        if (LEG_TRAVEL_CFG.shadowLog.length < 50) LEG_TRAVEL_CFG.shadowLog.push({ ex, iqr: +st.iqr.toFixed(2) }); }
      if (!SIG_CFG.vetoOn || fits(ex, st)) return { ex, why: null, st };
      const alt = Object.keys(SIG_CFG.ex).filter(id => id !== ex && fits(id, st) && cs && cs[id] && cs[id].reps >= (minOf ? minOf(id) : 2)).sort((a, b) => cs[b].reps - cs[a].reps)[0];
      const r = SIG_CFG.ex[ex], off = r && r.tilt ? Math.max(r.tilt[0] - st.tilt, st.tilt - r.tilt[1], 0) : 0;
      if (!alt && SIG_CFG.dropTilt != null && off >= SIG_CFG.dropTilt) return { drop: true, ex, why: 'posture', off, st }; // body orientation clearly wrong (standing 'push-ups')
      return { ex: alt || ex, why: alt ? 'veto→' + alt : 'veto-noalt', st }; }
    return { update, stats, fits, check, reset: () => { buf.length = 0; } };
  }
  // v8.52a: end the CURRENT locked set after a long pause (station change), so a later exercise
  // is not absorbed into the same count (mwv461fe: dips 8 then curl 10 was saved as dips 19).
  // splitSets (8.51) only harvests a *background* counter; this rule applies to the current set.
  // Kill switch in the app: localStorage repcam.pauseEnd = off | shadow | on. Thresholds here.
  const PAUSE_END_CFG = { mode: 'shadow', gapMs: 8000, gapFactor: 3, requireLock: true };
  function medianGap(times) {
    if (!times || times.length < 2) return 0;
    const g = []; for (let i = 1; i < times.length; i++) g.push(times[i] - times[i - 1]);
    g.sort((a, b) => a - b); return g[(g.length - 1) >> 1];
  }
  function pauseReady(c, tSec, exId) {
    if (!c || c.reps < minSet(exId)) return false;
    if (PAUSE_END_CFG.requireLock && !c.heldLock && !c.plateEnded) return false;
    if (c.lastRepT == null || tSec == null || tSec - c.lastRepT < 0) return false;
    const pause = tSec - c.lastRepT, gap = (PAUSE_END_CFG.gapMs || 8000) / 1000;
    if (pause < gap) return false;
    const med = medianGap(c.repTimes);
    if (med > 0 && PAUSE_END_CFG.gapFactor && pause < PAUSE_END_CFG.gapFactor * med) return false;
    if (!plausibleSet(c.repTimes)) return false;
    return true;
  }
  // v8.52b: do not auto-save a 2-rep knebøy/halvmark set (typical walk/setup, not a real set).
  // Does not raise the global min (bench, dips, pull-ups, rows can still be 2). Manual ✓ still saves.
  // Kill switch: localStorage repcam.shortJunk = off | shadow | on. Default shadow.
  const SHORT_JUNK_CFG = { mode: 'shadow', maxReps: 2, exercises: ['knebøy', 'halvmark'] };
  function isShortJunk(ex, reps) {
    if (!ex || !SHORT_JUNK_CFG.exercises.includes(ex)) return false;
    return reps >= 2 && reps <= (SHORT_JUNK_CFG.maxReps || 2);
  }
  // v8.52c: at save time, relabel a set whose body motion is clearly curl or row.
  // Front/oblique EZ-curl often looks like squat/Bulgarian (2D hip-knee and uneven knees) while the
  // wrists swing far and the torso stays upright. A standing row can be locked as dips (hands move, shoulders don't).
  // Kill switch: localStorage repcam.exFix = off | shadow | on. Default on.
  const EX_FIX_CFG = { mode: 'on', pre: 0, post: 0, qLo: 0.2, qHi: 0.8,
    curl: { wrRatio: 2.2, maxTilt: 18, minKnee: 160, minWrRel: 0.4, maxHinge: 0.22, from: ['knebøy', 'bulgarsk', 'halvmark', 'roing'] },
    row: { wrRatio: 1.5, maxShMove: 0.35, minKnee: 150, from: ['dips'] } };
  function fixWin() { return { pre: EX_FIX_CFG.pre, post: EX_FIX_CFG.post, qLo: EX_FIX_CFG.qLo, qHi: EX_FIX_CFG.qHi }; }
  function fixExercise(ex, st) {
    if (!ex || !st) return ex;
    const C = EX_FIX_CFG.curl, R0 = EX_FIX_CFG.row;
    const wr = st.wrRatio, tilt = st.tilt, kn = st.knee, rel = st.wrRel, hg = st.hinge, sh = st.shMove;
    const curlLike = wr >= C.wrRatio && tilt <= C.maxTilt && kn >= C.minKnee && rel >= C.minWrRel && (hg == null || hg <= C.maxHinge);
    if (curlLike && C.from.includes(ex)) return 'curl';
    const rowLike = wr >= R0.wrRatio && sh <= R0.maxShMove && kn >= R0.minKnee;
    if (rowLike && R0.from.includes(ex)) return 'roing';
    return ex;
  }
  const api = { PAIR_GAP_CFG, ELBOW_SIG_CFG, elbowSig, RHYTHM_LOCK_CFG, rhythmCv, TYP_AMP_CFG, SLOW_DOWN_CFG, UPRIGHT_EDGE_CFG, SAVE_KEEP_CFG, RELOCK_TIE_CFG, LEG_TRAVEL_CFG, HIP_FOLLOW_CFG, AUTO_RESET_CFG, SIG_CFG, createSigTracker, RELOCK_CFG, SPLIT_CFG, BULG_COUNT_CFG, AMP_DUR_CFG, RDL_TAIL_CFG, MIN_SET, minSet, CUT_SAVE_CFG, readySets, PAUSE_END_CFG, pauseReady, SHORT_JUNK_CFG, isShortJunk, EX_FIX_CFG, fixWin, fixExercise, FILTER_CFG, TEMPO_CFG, tempoSlow, angle, geom, EX, IDS, relock, plausibleSet, createCounter, createCameraGate, createRecognizer, createPicker, createAngleCounter };
  if (typeof module !== 'undefined') module.exports = api; else root.Reps = api;
})(this);
