const C = require('../checker.js');
const assert = require('assert');
let pass = 0, fail = 0;
function W(s) { if(!s.trim()) return []; return s.trim().split(/\s+/).map(x => { const [a, b] = x.split('-'); return { a, b }; }); }
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '\n  ', e.message); } }
const POWER = 'S1-L1 S2-L2 S3-L3 T1-U T2-V T3-W';
function res(level, s, v) { return C.check(level, W(s), v || '120'); }
function good(name, level, s, v) { t(name, () => { const r = res(level, s, v); assert(r.ok, JSON.stringify(r.errors)); }); }
function bad(name, level, s, re, v) { t(name, () => { const r = res(level, s, v); assert(!r.ok, 'should fail'); assert(r.errors.some(e => re.test(e)), 'expected ' + re + ' got ' + JSON.stringify(r.errors)); }); }

// reference solutions pass for all levels / voltages
[1, 2, 3].forEach(l => ['120', '240'].forEach(v => t('solution L' + l + ' ' + v, () => {
  const r = C.check(l, C.solution(l), v); assert(r.ok, JSON.stringify(r)); })));

// equivalent wirings (level 1)
good('L1 classic', 1, POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2');
good('L1 coil reversed polarity', 1, POWER + ' CP2-SA1 SA2-SA3 SA2-13 SA4-A2 14-A2 A1-CP1');
good('L1 seal-in swapped 13/14 + other jumper pattern', 1, POWER + ' CP1-SA1 SA2-SA3 SA2-14 SA4-A1 13-SA4 A2-CP2');
good('L1 stop/start order swapped (START first)', 1, POWER + ' CP1-SA3 SA4-SA1 CP1-13 14-SA1 SA2-A1 A2-CP2');
good('L1 stop on neutral side (A2 side) w/ seal-in', 1, POWER + ' CP1-SA3 CP1-13 SA4-A1 14-A1 A2-SA1 SA2-CP2'.replace('SA4-A1 14-A1', 'SA4-A1 14-A1'));
good('L1 power phases rotated (reverse) still ok', 1, 'S1-L1 S2-L2 S3-L3 T1-V T2-U T3-W CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2');
good('L1 extra redundant wire', 1, POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2 SA3-13');
t('reverse warns', () => { const r = res(1, 'S1-L1 S2-L2 S3-L3 T1-V T2-U T3-W CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2'); assert(r.warnings.some(w => /opposite direction/.test(w))); });
// level 2
good('L2 OL on A2 side', 2, POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-95 96-CP2');
good('L2 OL reversed pins', 2, POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-96 95-CP2');
good('L2 OL on hot side', 2, POWER + ' CP1-95 96-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2');
// level 3
good('L3 chain', 3, POWER + ' CP1-SA1 SA2-SB1 SB2-SA3 SB2-SB3 SB2-13 SA4-A1 SB4-A1 14-A1 A2-95 96-CP2');
good('L3 stops reversed order', 3, POWER + ' CP1-SB1 SB2-SA1 SA2-SA3 SA2-SB3 SA2-13 SA4-A1 SB4-A1 14-A1 A2-95 96-CP2');
good('L3 stop B first', 3, POWER + ' CP1-SB1 SB2-SA1 SA2-SA3 SA2-SB3 SA2-13 SA4-SB4 SB4-14 SB4-A1 A2-95 96-CP2');

// failures
bad('no wires', 1, '', /Nothing is wired/);
bad('no seal-in', 1, POWER + ' CP1-SA1 SA2-SA3 SA4-A1 A2-CP2', /No seal-in/);
bad('seal-in wrong place', 1, POWER + ' CP1-SA1 SA2-SA3 SA4-A1 A2-CP2 13-CP1 14-CP2', /./);
bad('seal-in around stop', 1, POWER + ' CP1-SA1 SA2-SA3 CP1-13 SA4-A1 14-A1 A2-CP2', /(around STOP|STOP)/);
bad('seal-in not parallel with start', 1, POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-CP2 A2-CP2', /./);
bad('stop in parallel with start (NO)', 1, POWER + ' CP1-SA1 CP1-SA3 SA2-SA4 SA4-A1 CP1-13 14-A1 A2-CP2', /parallel with START/);
bad('stop not in circuit', 1, POWER + ' CP1-SA3 CP1-13 SA4-A1 14-A1 A2-CP2', /STOP/);
bad('short across coil', 1, POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2 A1-A2', /Short across the coil/);
bad('short across supply', 1, POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2 CP1-CP2', /Dead short/);
bad('start jumpered => always runs', 1, POWER + ' CP1-SA1 SA2-SA3 SA3-SA4 SA4-A1 A2-CP2', /nothing pressed/);
bad('coil straight to power => always runs', 1, POWER + ' CP1-A1 A2-CP2 CP1-SA1 SA2-SA3 SA4-A1', /nothing pressed|Dead short/);
bad('start across supply (dead short when pressed)', 1, POWER + ' CP1-SA1 SA2-SA3 SA4-CP2 SA2-13 14-A1 A1-SA4 A2-CP2', /Dead short|./);
bad('missing coil return', 1, POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1', /A2/);
bad('missing power T2', 1, 'S1-L1 S2-L2 S3-L3 T1-U T3-W CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2', /T2/);
bad('supply bypasses starter', 1, POWER + ' S1-U CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2', /./);
bad('power wires only', 1, POWER, /Pressing START/);
bad('L2 OL missing', 2, POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2', /overload/i);
bad('L2 OL not wired but coil path broken', 2, POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1', /./);
bad('L3 starts in series (B unreachable)', 3, POWER + ' CP1-SA1 SA2-SB1 SB2-SA3 SA4-SB3 SB4-A1 SB2-13 14-A1 A2-95 96-CP2', /./);
bad('L3 stops in parallel', 3, POWER + ' CP1-SA1 CP1-SB1 SA2-SA3 SB2-SA3 SA2-13 SA4-A1 SB4-A1 14-A1 A2-95 96-CP2', /STOP/);
bad('L3 start B not wired', 3, POWER + ' CP1-SA1 SA2-SB1 SB2-SA3 SB2-13 SA4-A1 14-A1 A2-95 96-CP2', /START B/);
bad('phase short', 1, POWER + ' L1-L2 CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2', /short|phases/i);
bad('control tied to power', 1, POWER + ' CP1-S1 CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2', /./);
bad('coil shorted by aux (chatter)', 1, POWER + ' CP1-SA1 SA2-SA3 SA4-A1 A2-CP2 13-A1 14-A2', /Dead short|chatter/);

// simulation
t('sim latch', () => {
  const w = C.solution(2); let st = C.newState();
  const mk = (o) => { const i = C.freshInput(); Object.assign(i.start, o.start || {}); Object.assign(i.stop, o.stop || {}); i.tripped = !!o.trip; return i; };
  let r = C.step(2, w, st, mk({})); assert(!r.coil);
  r = C.step(2, w, r, mk({ start: { A: true } })); assert(r.coil && r.ev.motorRuns);
  r = C.step(2, w, r, mk({})); assert(r.coil);
  r = C.step(2, w, r, mk({ stop: { A: true } })); assert(!r.coil);
  r = C.step(2, w, r, mk({})); assert(!r.coil);
  r = C.step(2, w, r, mk({ start: { A: true } })); r = C.step(2, w, r, mk({})); assert(r.coil);
  r = C.step(2, w, r, mk({ trip: true })); assert(!r.coil);
});
// hints walk to solution
[1, 2, 3].forEach(l => t('hint walk L' + l, () => {
  let wires = []; for (let n = 0; n < 30; n++) { const h = C.hint(l, wires, '120'); if (h.kind === 'done') return; assert(h.kind === 'add', h.kind + h.text); wires.push({ a: h.a, b: h.b }); }
  throw new Error('no convergence');
}));
t('hint removes bad wire', () => {
  const wires = W(POWER + ' CP1-SA1 SA2-SA3 SA2-13 SA4-A1 14-A1 A2-CP2 A1-A2'); const h = C.hint(1, wires, '120'); assert(h.kind === 'remove' && /A1|A2/.test(h.a + h.b), JSON.stringify(h));
});
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
