/* Motor Wiring Practice - circuit model, simulator, checker, hints.
   Pure JS (no DOM) so it can be unit tested with node. */
(function (root) {
'use strict';

var LEVELS = {
  1: { id: 1, title: 'Level 1 - Basic start/stop', stations: ['A'], ol: false },
  2: { id: 2, title: 'Level 2 - Add the overload relay', stations: ['A'], ol: true },
  3: { id: 3, title: 'Level 3 - Two start/stop stations', stations: ['A', 'B'], ol: true }
};

function terminals(level) {
  var L = LEVELS[level];
  var ids = ['S1', 'S2', 'S3', 'L1', 'L2', 'L3', 'T1', 'T2', 'T3', 'U', 'V', 'W',
             'CP1', 'CP2', 'A1', 'A2', '13', '14'];
  if (L.ol) ids.push('95', '96');
  L.stations.forEach(function (s) { ['1', '2', '3', '4'].forEach(function (n) { ids.push('S' + s + n); }); });
  return ids;
}

function UF(ids) {
  this.p = {};
  for (var i = 0; i < ids.length; i++) this.p[ids[i]] = ids[i];
}
UF.prototype.find = function (x) {
  if (!(x in this.p)) return '?' + x;
  while (this.p[x] !== x) { this.p[x] = this.p[this.p[x]]; x = this.p[x]; }
  return x;
};
UF.prototype.union = function (a, b) {
  if (!(a in this.p) || !(b in this.p)) return;
  a = this.find(a); b = this.find(b);
  if (a !== b) this.p[a] = b;
};

function nm(id, level, volt) {
  var L = LEVELS[level], multi = L.stations.length > 1, m;
  if (id === 'CP1') return volt === '240' ? 'control L1' : 'control HOT';
  if (id === 'CP2') return volt === '240' ? 'control L2' : 'control NEUTRAL';
  if (/^S[123]$/.test(id)) return 'supply L' + id[1];
  if (/^L[123]$/.test(id)) return 'starter L' + id[1];
  if (/^T[123]$/.test(id)) return 'starter T' + id[1];
  if (id === 'U' || id === 'V' || id === 'W') return 'motor lead ' + id;
  if (id === 'A1' || id === 'A2') return 'coil ' + id;
  if (id === '13' || id === '14') return 'seal-in contact ' + id;
  if (id === '95' || id === '96') return 'overload contact ' + id;
  m = /^S([AB])([1-4])$/.exec(id);
  if (m) return (m[2] < 3 ? 'STOP' : 'START') + (multi ? ' ' + m[1] : '') + ' terminal ' + m[2];
  return id;
}

function freshInput() {
  return { stop: {}, start: {}, tripped: false };
}

/* Build nets for one set of switch positions. coil = is the contactor pulled in. */
function evaluate(level, wires, inp, coil, opt) {
  opt = opt || {};
  var L = LEVELS[level], uf = new UF(terminals(level));
  wires.forEach(function (w) { uf.union(w.a, w.b); });
  L.stations.forEach(function (s) {
    if (!(inp.stop && inp.stop[s])) uf.union('S' + s + '1', 'S' + s + '2');   // STOP is normally closed
    if (inp.start && inp.start[s]) uf.union('S' + s + '3', 'S' + s + '4');    // START is normally open
  });
  if (coil) {
    if (!opt.skipAux) uf.union('13', '14');
    uf.union('L1', 'T1'); uf.union('L2', 'T2'); uf.union('L3', 'T3');
  }
  if (L.ol && !inp.tripped) uf.union('95', '96');
  var ev = { uf: uf, coil: !!coil };
  ev.n1 = uf.find('CP1'); ev.n2 = uf.find('CP2');
  var s = [uf.find('S1'), uf.find('S2'), uf.find('S3')];
  ev.supplyNets = s;
  ev.shortKind = null;
  if (ev.n1 === ev.n2) ev.shortKind = 'control';
  else if (s[0] === s[1] || s[1] === s[2] || s[0] === s[2]) ev.shortKind = 'phase';
  else if (s.indexOf(ev.n1) >= 0 || s.indexOf(ev.n2) >= 0) ev.shortKind = 'cross';
  var a1 = uf.find('A1'), a2 = uf.find('A2');
  ev.coilVolts = !ev.shortKind && ((a1 === ev.n1 && a2 === ev.n2) || (a1 === ev.n2 && a2 === ev.n1));
  // motor
  var mt = ['U', 'V', 'W'], idx = [], live = 0, i, j;
  for (i = 0; i < 3; i++) { idx.push(s.indexOf(uf.find(mt[i]))); if (idx[i] >= 0) live++; }
  ev.motorIdx = idx;
  ev.liveLeads = live;
  var distinct = idx[0] >= 0 && idx[1] >= 0 && idx[2] >= 0 && idx[0] !== idx[1] && idx[1] !== idx[2] && idx[0] !== idx[2];
  var pwrShort = ev.shortKind === 'phase' || ev.shortKind === 'cross';
  ev.motorRuns = !pwrShort && distinct;
  var inv = 0;
  if (distinct) for (i = 0; i < 3; i++) for (j = i + 1; j < 3; j++) if (idx[i] > idx[j]) inv++;
  ev.reverse = distinct && (inv % 2 === 1);
  ev.motorPartial = !pwrShort && !distinct && live > 0;
  return ev;
}

function newState() { return { coil: false, tripped: false, chatter: false, shortKind: null, ev: null }; }

/* Settle the relay logic for the given inputs, starting from the previous coil state. */
function step(level, wires, st, inp) {
  var ev, coil;
  if (st.tripped) {
    ev = evaluate(level, wires, inp, false);
    return { coil: false, tripped: true, chatter: false, shortKind: st.shortKind, ev: st.ev || ev };
  }
  coil = st.coil;
  for (var i = 0; i < 12; i++) {
    ev = evaluate(level, wires, inp, coil);
    if (ev.shortKind) return { coil: false, tripped: true, chatter: false, shortKind: ev.shortKind, ev: ev };
    if (ev.coilVolts === coil) return { coil: coil, tripped: false, chatter: false, shortKind: null, ev: ev };
    coil = ev.coilVolts;
  }
  ev = evaluate(level, wires, inp, coil);
  return { coil: coil, tripped: false, chatter: true, shortKind: null, ev: ev };
}

/* ---------- reference solution (used for hints / show solution) ---------- */
function solution(level) {
  var L = LEVELS[level], multi = L.stations.length > 1, w = [];
  function add(a, b, why) { w.push({ a: a, b: b, why: why }); }
  add('S1', 'L1', 'Supply L1 feeds the starter\'s L1 power pole.');
  add('S2', 'L2', 'Supply L2 feeds the starter\'s L2 power pole.');
  add('S3', 'L3', 'Supply L3 feeds the starter\'s L3 power pole.');
  add('T1', 'U', 'Starter T1 goes to motor lead U.');
  add('T2', 'V', 'Starter T2 goes to motor lead V.');
  add('T3', 'W', 'Starter T3 goes to motor lead W.');
  add('CP1', 'SA1', 'Control power goes into the STOP button first (terminal 1), so STOP can break everything after it.');
  if (!multi) {
    add('SA2', 'SA3', 'STOP out (2) feeds START in (3).');
    add('SA2', '13', 'Seal-in: aux contact 13 connects to the STOP/START junction (same point as START terminal 3).');
  } else {
    add('SA2', 'SB1', 'Multiple STOP buttons wire in SERIES: STOP A out (2) goes to STOP B in (1).');
    add('SB2', 'SA3', 'STOP B out (2) feeds START A in (3).');
    add('SB2', 'SB3', 'Multiple START buttons wire in PARALLEL: STOP B out (2) also feeds START B in (3).');
    add('SB2', '13', 'Seal-in: aux contact 13 connects to the same junction as the START inputs.');
  }
  add('SA4', 'A1', 'START out (4) goes to coil A1.');
  if (multi) add('SB4', 'A1', 'START B out (4) also goes to coil A1 (parallel with START A).');
  add('14', 'A1', 'Seal-in: aux contact 14 goes to the START output / coil side, so the 13/14 contact is in parallel with START.');
  if (L.ol) {
    add('A2', '95', 'Coil A2 goes through the overload contact: A2 to 95.');
    add('96', 'CP2', 'Overload 96 returns to the other leg of control power.');
  } else {
    add('A2', 'CP2', 'Coil A2 returns to the other leg of control power.');
  }
  return w;
}

/* ---------- checker ---------- */
function check(level, wires, volt) {
  volt = volt || '120';
  var L = LEVELS[level], multi = L.stations.length > 1, ids = terminals(level);
  var errors = [], warns = [], passes = [], flags = { short: false };
  var req = { start: false, hold: false, stop: false, ol: !L.ol, power: false, rest: false };
  function N(id) { return nm(id, level, volt); }
  function err(m) { if (errors.indexOf(m) < 0) errors.push(m); }
  function ok(m) { if (passes.indexOf(m) < 0) passes.push(m); }
  function sn(s) { return multi ? ' ' + s : ''; }

  if (!wires.length) {
    errors.push('Nothing is wired yet. Tap a terminal, then another terminal, to run a wire. Start with the power circuit (supply to starter to motor), then the control circuit.');
    return { ok: false, errors: errors, warnings: warns, passes: passes, flags: flags };
  }
  var touched = {};
  wires.forEach(function (w) { touched[w.a] = 1; touched[w.b] = 1; });
  var wn = new UF(ids);
  wires.forEach(function (w) { wn.union(w.a, w.b); });
  function same(a, b) { return wn.find(a) === wn.find(b); }

  // --- static problems ---
  if (same('A1', 'A2')) {
    err('Short across the coil: ' + N('A1') + ' and ' + N('A2') + ' are connected together by your wiring, so the coil can never get voltage and the starter will never pull in.');
    flags.short = true;
  }
  if (same('CP1', 'CP2')) {
    err('Dead short: ' + N('CP1') + ' is wired directly to ' + N('CP2') + ' with nothing (no coil) between them. The breaker would trip.');
    flags.short = true;
  }

  // --- control circuit behaviour ---
  function parallelStop(t) {
    return L.stations.some(function (s) {
      return (same('S' + t + '1', 'S' + s + '3') && same('S' + t + '2', 'S' + s + '4')) ||
             (same('S' + t + '1', 'S' + s + '4') && same('S' + t + '2', 'S' + s + '3'));
    });
  }
  function unwiredStation(s) {
    var m = [];
    if (!touched['S' + s + '1'] || !touched['S' + s + '2']) m.push('STOP' + sn(s) + ' (terminals 1 and 2) isn\'t wired in');
    if (!touched['S' + s + '3'] || !touched['S' + s + '4']) m.push('START' + sn(s) + ' (terminals 3 and 4) isn\'t wired in');
    return m;
  }
  function mkInp(o) {
    var inp = freshInput();
    (o.start || []).forEach(function (s) { inp.start[s] = true; });
    (o.stop || []).forEach(function (s) { inp.stop[s] = true; });
    inp.tripped = !!o.trip;
    return inp;
  }
  var st = newState(), halt = false;
  function P(o, ctx) {
    var r = step(level, wires, st, mkInp(o));
    if (r.tripped && !st.tripped) {
      flags.short = true; halt = true;
      var why;
      if (r.shortKind === 'control') why = 'Dead short: ' + N('CP1') + ' is connected straight to ' + N('CP2') + ' without passing through the coil (' + ctx + '). The breaker would trip. Look for a contact or button wired across the supply, or the coil being skipped.';
      else if (r.shortKind === 'phase') why = 'Dead short between two supply phases (' + ctx + '). Check the power wiring: two of L1/L2/L3 end up connected together.';
      else why = 'Control power is tied into the 3-phase power circuit (' + ctx + '). Keep the control wiring separate from L1/L2/L3 and T1/T2/T3.';
      err(why);
    }
    st = r.tripped ? newState() : r;
    return r;
  }
  function reset() { st = newState(); }

  // rest state
  var r = P({}, 'with nothing pressed');
  if (!halt) {
    if (r.coil) {
      var cause;
      if (L.stations.some(function (s) { return parallelStop(s); })) cause = 'Your STOP is wired in parallel with START, like a normally-open button. STOP is normally CLOSED and must go in SERIES with the coil.';
      else if (L.stations.some(function (s) { return same('S' + s + '3', 'S' + s + '4'); })) cause = 'START (terminals 3 and 4) is jumpered together, so it acts as if it is always pressed.';
      else cause = 'A wire path feeds the coil from control power without going through START (a jumper around START, or the coil wired straight to power).';
      err('The starter pulls in with nothing pressed - the motor would start as soon as control power is on. ' + cause);
    } else if (r.chatter) {
      err('The coil chatters (buzzes in and out) with nothing pressed. Check for wires across the coil.');
    } else req.rest = true;
  }

  // reasons a START press fails to pull in the coil
  function whyNoPull(ev, s) {
    var m = [], a1 = ev.uf.find('A1'), a2 = ev.uf.find('A2');
    unwiredStation(s).forEach(function (x) { m.push(x + '.'); });
    L.stations.forEach(function (t) { if (t !== s) unwiredStation(t).forEach(function (x) { if (/STOP/.test(x)) m.push(x + ' (every STOP is in series, so an open one blocks all starts).'); }); });
    if (!touched.A1 || !touched.A2) m.push('Coil terminal ' + (!touched.A1 ? 'A1' : 'A2') + ' isn\'t wired.');
    else {
      var h1 = (a1 === ev.n1 || a2 === ev.n1), h2 = (a1 === ev.n2 || a2 === ev.n2);
      if (!h1 && !h2) m.push('The coil isn\'t connected to control power: there is no path from ' + N('CP1') + ' through STOP and START to the coil, or from the coil back to ' + N('CP2') + '.');
      else if (h1 && !h2) m.push('The coil has no return path to ' + N('CP2') + (L.ol ? ' (coil A2 should go through the overload contact 95/96 to ' + N('CP2') + ')' : ' (wire coil A2 to ' + N('CP2') + ')') + '.');
      else if (!h1 && h2) m.push(N('CP1').replace(/^./, function (c) { return c.toUpperCase(); }) + ' isn\'t reaching the coil. The path must be ' + N('CP1') + ' to STOP to START to the coil (A1).');
    }
    if (L.ol && (!touched['95'] || !touched['96'])) m.push('The overload contact 95/96 isn\'t wired into the coil circuit (it is normally closed, so it must be in series with the coil).');
    return m;
  }

  var startOK = [], holdOK = [];
  if (!halt) {
    L.stations.forEach(function (s) {
      if (halt) return;
      reset();
      var r1 = P({ start: [s] }, 'while START' + sn(s) + ' is held');
      if (halt) return;
      if (r1.chatter) {
        err('The starter chatters when START' + sn(s) + ' is pressed: as soon as it pulls in, something shorts out the coil so it drops out again. Check that the seal-in contact 13/14 isn\'t wired across the coil (A1/A2).');
        return;
      }
      if (!r1.coil) {
        var rs = whyNoPull(r1.ev, s);
        err('Pressing START' + sn(s) + ' does not pull in the starter.' + (rs.length ? ' ' + rs.join(' ') : ' Trace the path: ' + N('CP1') + ' to STOP, START, coil, (overload), ' + N('CP2') + '.'));
        return;
      }
      startOK.push(s);
      var r2 = P({}, 'after START' + sn(s) + ' is released');
      if (halt) return;
      if (!r2.coil) {
        if (!touched['13'] || !touched['14']) err('No seal-in: the auxiliary contact 13/14 isn\'t wired (or only one side is). The starter pulls in while you hold START but drops out when you let go, so the motor would only run while START is held.');
        else err('The seal-in contact 13/14 is wired, but it doesn\'t hold the starter in after START' + sn(s) + ' is released. It must be in PARALLEL with START: 13 to the STOP/START junction, 14 to the START output (coil A1 side).');
      } else holdOK.push(s);
    });
  }

  if (!halt && startOK.length) {
    var s0 = startOK[0];
    var allStopOK = true;
    L.stations.forEach(function (t) {
      if (halt) return;
      var stopBad = false;
      // stop priority with every working START
      startOK.forEach(function (s) {
        if (halt) return;
        reset();
        P({ start: [s] }, 'while START' + sn(s) + ' is held');
        if (halt) return;
        var rr = P({ start: [s], stop: [t] }, 'while STOP' + sn(t) + ' and START' + sn(s) + ' are both held');
        if (halt) return;
        if (rr.coil) {
          stopBad = true;
          var ev2 = evaluate(level, wires, mkInp({ start: [s], stop: [t] }), true, { skipAux: true });
          var msg;
          if (!touched['S' + t + '1'] || !touched['S' + t + '2']) msg = 'STOP' + sn(t) + ' (terminals 1 and 2) isn\'t wired in, so it can\'t stop anything.';
          else if (parallelStop(t)) msg = 'STOP' + sn(t) + ' is wired in parallel with START like a normally-open button. STOP is normally CLOSED: it must be in SERIES with the coil so pressing it opens the circuit.';
          else if (!ev2.coilVolts) msg = 'The seal-in contact is wired around STOP' + sn(t) + ' (13 connects ahead of STOP). Pressing STOP can\'t drop the coil. Connect 13 to the junction AFTER STOP.';
          else msg = 'STOP' + sn(t) + ' is not in series with the coil, so pressing it does not stop the motor' + (multi ? ' (all STOP buttons must be wired in series, and START buttons in parallel)' : '') + '. Wire it ' + N('CP1') + ' to STOP to START to coil.';
          err(msg);
        }
      });
      // stop with motor running via seal-in
      if (!halt && holdOK.length) {
        reset();
        P({ start: [holdOK[0]] }, 'while START is held');
        P({}, 'after START is released');
        if (!halt) {
          var rr2 = P({ stop: [t] }, 'while STOP' + sn(t) + ' is held');
          if (!halt) {
            if (rr2.coil) {
              stopBad = true;
              err('Once running, pressing STOP' + sn(t) + ' does not stop it. The seal-in is probably wired around STOP, or STOP isn\'t in series with the coil.');
            } else {
              var rr3 = P({}, 'after STOP' + sn(t) + ' is released');
              if (!halt && rr3.coil && req.rest) { stopBad = true; err('The starter pulls back in by itself after STOP' + sn(t) + ' is released.'); }
            }
          }
        }
      }
      if (stopBad) allStopOK = false;
    });
    if (allStopOK && !halt) req.stop = true;

    if (L.ol && !halt) {
      reset();
      var hs = holdOK.length ? holdOK[0] : s0;
      P({ start: [hs] }, 'while START is held');
      if (holdOK.length) P({}, 'after START is released');
      var rt = P({ start: holdOK.length ? [] : [hs], trip: true }, 'with the overload tripped');
      if (!halt) {
        var rt2 = P({ start: [hs], trip: true }, 'with the overload tripped and START held');
        if (!halt) {
          if (rt.coil || rt2.coil) err('The overload contact (95/96) isn\'t actually in series with the coil: when the overload trips, the starter stays pulled in (or START can still start it). Put 95/96 in series with coil A2: A2 to 95, 96 to ' + N('CP2') + '.');
          else req.ol = true;
        }
      }
    }
  }
  if (startOK.length === L.stations.length) { req.start = true; ok(multi ? 'Each START button pulls in the starter' : 'START pulls in the starter'); }
  else if (startOK.length) ok('START' + sn(startOK[0]) + ' pulls in the starter');
  if (holdOK.length === L.stations.length) { req.hold = true; ok('Seal-in contact holds the starter in after START is released'); }
  if (req.rest) ok('Starter stays off when nothing is pressed');
  if (req.stop) ok(multi ? 'Every STOP drops the starter out (stops in series, and STOP wins over START)' : 'STOP drops the starter out (and wins over START)');
  if (L.ol && req.ol) ok('Overload contact (95/96) shuts the starter off when it trips');

  // --- power circuit ---
  var evOn = evaluate(level, wires, freshInput(), true);
  var evOff = evaluate(level, wires, freshInput(), false);
  var pmsg = [];
  if (evOn.shortKind === 'phase' || evOff.shortKind === 'phase') {
    err('Dead short in the power circuit: two supply phases (L1/L2/L3) end up connected together' + (evOff.shortKind === 'phase' ? '.' : ' once the starter closes (look for T1/T2/T3 or the motor leads tied together).'));
    flags.short = true;
  } else if (evOn.shortKind !== 'cross') {
    if (evOff.liveLeads > 0) err('The motor leads are live even when the starter is open: a wire bypasses the starter\'s power contacts (supply wired straight to the motor, or L wired straight to T). Power must pass through L-to-T inside the starter.');
    if (!evOn.motorRuns) {
      [1, 2, 3].forEach(function (i) {
        var ls = ['S1', 'S2', 'S3'].some(function (x) { return same('L' + i, x); });
        if (!touched['S' + i]) pmsg.push('Supply L' + i + ' isn\'t wired to the starter.');
        else if (!ls) pmsg.push('Starter L' + i + ' isn\'t connected to a supply phase.');
        if (!['U', 'V', 'W'].some(function (x) { return same('T' + i, x); })) pmsg.push('Starter T' + i + ' isn\'t connected to the motor.');
      });
      ['U', 'V', 'W'].forEach(function (x) {
        if (!['T1', 'T2', 'T3'].some(function (t) { return same(x, t); })) pmsg.push('Motor lead ' + x + ' isn\'t connected to a starter T terminal.');
      });
      err('The motor does not get all three phases when the starter pulls in' + (evOn.liveLeads ? ' (it would hum on a partial supply)' : '') + '. ' + (pmsg.length ? pmsg.join(' ') : 'Check for crossed or doubled power wires: each supply phase L1/L2/L3 must go through its own starter pole to a different motor lead.'));
    } else {
      if (evOff.liveLeads === 0) { req.power = true; ok('Motor gets L1/L2/L3 through the starter poles only when the coil is pulled in'); }
      if (evOn.reverse) warns.push('Two phases are swapped compared to the standard wiring (L1-T1-U, L2-T2-V, L3-T3-W), so the motor would turn the opposite direction. That is fine if it is intentional; swap any two leads to reverse it.');
    }
  }
  if (volt === '120') warns.push('120V control tip: switch the HOT side (STOP/START/seal-in) and take the coil return to NEUTRAL. In the real world, the overload contact and coil sit on the neutral/return side.');
  var good = errors.length === 0 && req.start && req.hold && req.stop && req.ol && req.power && req.rest;
  if (!good && errors.length === 0) errors.push('The circuit didn\'t pass every test. Press Hint for the next wire.');
  return { ok: good, errors: errors, warnings: warns, passes: passes, flags: flags };
}

/* ---------- hints ---------- */
function hint(level, wires, volt) {
  volt = volt || '120';
  var res = check(level, wires, volt);
  if (res.ok) return { kind: 'done', text: 'Your wiring already passes every test. Try Test run!' };
  var sol = solution(level), ids = terminals(level);
  var sn = new UF(ids); sol.forEach(function (w) { sn.union(w.a, w.b); });
  var wn = new UF(ids); wires.forEach(function (w) { wn.union(w.a, w.b); });
  var foreign = wires.filter(function (w) { return sn.find(w.a) !== sn.find(w.b); });
  var i, w, rest;
  for (i = 0; i < foreign.length; i++) {
    rest = wires.filter(function (x) { return x !== foreign[i]; });
    if (check(level, rest, volt).errors.length < res.errors.length || check(level, rest, volt).ok) {
      w = foreign[i];
      return { kind: 'remove', wire: w, a: w.a, b: w.b,
        text: 'This wire probably doesn\'t belong: ' + nm(w.a, level, volt) + ' to ' + nm(w.b, level, volt) + '. Tap it to delete it, then press Hint again.' };
    }
  }
  for (i = 0; i < sol.length; i++) {
    if (wn.find(sol[i].a) !== wn.find(sol[i].b)) {
      return { kind: 'add', a: sol[i].a, b: sol[i].b,
        text: 'Next wire: ' + nm(sol[i].a, level, volt) + ' to ' + nm(sol[i].b, level, volt) + '. ' + sol[i].why };
    }
  }
  if (foreign.length) {
    w = foreign[0];
    return { kind: 'remove', wire: w, a: w.a, b: w.b,
      text: 'All the needed connections exist, but an extra wire is causing trouble: ' + nm(w.a, level, volt) + ' to ' + nm(w.b, level, volt) + '. Tap it to delete it.' };
  }
  return { kind: 'none', text: 'All needed connections exist. Press Check wiring to see what\'s still wrong.' };
}

var api = { LEVELS: LEVELS, terminals: terminals, nm: nm, evaluate: evaluate, step: step, newState: newState,
            freshInput: freshInput, solution: solution, check: check, hint: hint, UF: UF };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.Checker = api;
})(typeof window !== 'undefined' ? window : this);
