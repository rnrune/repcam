// Synthetic skeleton for e2e tests (the same pose() as the rep-engine unit tests in test.js, extracted at runtime so it never drifts).
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'test.js'), 'utf8');
const a = src.indexOf('let seed = 1;'), b = src.indexOf('\n}\n', src.indexOf('function pose(')) + 3;
const pose = new Function(src.slice(a, b) + '; return pose;')();
// frames [tSec, x0, y0, v0, ...] for k reps (cosine profile like test.js play/reps)
function repFrames(ex, k, { fps = 15, down = 1, up = 1, rest = 0.6, tail = 1.5 } = {}) {
  const segs = [[rest, 0, 0]]; for (let i = 0; i < k; i++) segs.push([down, 0, 1], [up, 1, 0], [0.3, 0, 0]); segs.push([tail, 0, 0]);
  const out = []; let t = 0;
  for (const [dur, p0, p1] of segs) for (let i = 0; i < dur * fps; i++, t += 1 / fps) {
    const p = p0 + (p1 - p0) * (0.5 - 0.5 * Math.cos(Math.PI * i / (dur * fps)));
    out.push([+t.toFixed(3), ...pose(ex, p).flatMap(q => [q[0], q[1], q[3]])]);
  }
  return out;
}
module.exports = { pose, repFrames };
