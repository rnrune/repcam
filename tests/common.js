// Felles hjelpere for v9-testene.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
function mem(init) { const m = Object.assign({}, init || {}); return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i] || null, get length() { return Object.keys(m).length; }, m }; }
const fixture = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'ls-858.json'), 'utf8')).localStorage;
let fails = 0, passes = 0;
function ok(c, msg) { if (c) { passes++; } else { fails++; console.log('FAIL ' + msg); } }
function eq(a, b, msg) { const x = JSON.stringify(a), y = JSON.stringify(b); if (x === y) passes++; else { fails++; console.log('FAIL ' + msg + '\n  fikk:     ' + x + '\n  forventet: ' + y); } }
function done(name) { console.log((fails ? 'FEILET ' : 'OK ') + name + ': ' + passes + ' sjekker bestått, ' + fails + ' feil'); process.exit(fails ? 1 : 0); }
module.exports = { ROOT, mem, fixture, ok, eq, done };
