(function () {
'use strict';
var C = window.Checker;
var W = 360, H = 620;
var $ = function (id) { return document.getElementById(id); };
var cv = $('cv'), ctx = cv.getContext('2d');
var PALETTE = ['#4cc2ff', '#ffb454', '#b8e986', '#ff7eb6', '#c59bff', '#5eead4', '#ffd166', '#ff8a65'];
var DESC = {
  1: 'Wire the power circuit (supply > starter > motor), then the 3-wire control circuit: STOP (NC) in series, START (NO) with the seal-in contact 13/14 across it, then the coil.',
  2: 'Level 1 plus the overload relay: its normally-closed contact 95/96 goes in series with the coil.',
  3: 'Two stations: all STOP buttons in SERIES, all START buttons in PARALLEL (with the seal-in). Overload included.'
};

var S = { level: 1, volt: '120', wires: { 1: [], 2: [], 3: [] }, hist: { 1: [], 2: [], 3: [] }, sel: null, mode: 'edit',
          hint: null, showSol: false, nid: 1, resetArm: 0,
          tst: null, inp: null, prevAny: {}, why: '' , everPressed: false};

/* ---------- persistence ---------- */
function save() { try { localStorage.setItem('mwp', JSON.stringify({ level: S.level, volt: S.volt, wires: S.wires, nid: S.nid })); } catch (e) {} }
function load() {
  try {
    var d = JSON.parse(localStorage.getItem('mwp') || 'null');
    if (d) { S.level = d.level || 1; S.volt = d.volt || '120'; S.wires = d.wires || S.wires; S.nid = d.nid || 1; }
  } catch (e) {}
}

/* ---------- layout ---------- */
var LAY = {};
function layout() {
  var L = C.LEVELS[S.level], P = {};
  function t(id, x, y, dir, lab, lp) { P[id] = { id: id, x: x, y: y, dx: 0, dy: dir, lab: lab, lp: lp || (dir < 0 ? 'above' : 'below') }; }
  [50, 100, 150].forEach(function (x, i) {
    t('S' + (i + 1), x, 62, 1, 'L' + (i + 1), 'above');
    t('L' + (i + 1), x, 160, -1, 'L' + (i + 1), 'above');
    t('T' + (i + 1), x, 310, 1, 'T' + (i + 1), 'below');
    t(['U', 'V', 'W'][i], x, 384, -1, ['U', 'V', 'W'][i], 'above');
  });
  t('CP1', 250, 62, 1, S.volt === '120' ? 'HOT' : 'L1', 'above');
  t('CP2', 320, 62, 1, S.volt === '120' ? 'NEUT' : 'L2', 'above');
  t('A1', 215, 160, -1, 'A1', 'above'); t('A2', 215, 310, 1, 'A2', 'below');
  t('13', 270, 160, -1, '13', 'above'); t('14', 270, 310, 1, '14', 'below');
  if (L.ol) { t('95', 325, 160, -1, '95', 'above'); t('96', 325, 310, 1, '96', 'below'); }
  var xs = { A: [45, 115], B: [225, 295] };
  L.stations.forEach(function (s) {
    t('S' + s + '1', xs[s][0], 514, -1, '1', 'right'); t('S' + s + '2', xs[s][0], 578, 1, '2', 'right');
    t('S' + s + '3', xs[s][1], 514, -1, '3', 'right'); t('S' + s + '4', xs[s][1], 578, 1, '4', 'right');
  });
  LAY = P;
}

/* ---------- helpers ---------- */
var scale = 1, dpr = 1;
function resize() {
  dpr = window.devicePixelRatio || 1;
  var w = cv.parentElement.clientWidth;
  scale = w / W;
  cv.style.height = (H * scale) + 'px';
  cv.width = Math.round(w * dpr); cv.height = Math.round(H * scale * dpr);
}
function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.remove('show'); }, 2200); }
function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
function wires() { return S.wires[S.level]; }
function nm(id) { return C.nm(id, S.level, S.volt); }

function bez(a, b) {
  var p1 = LAY[a], p2 = LAY[b];
  var d = Math.hypot(p2.x - p1.x, p2.y - p1.y), k = Math.max(26, Math.min(110, d * 0.45));
  return [p1.x, p1.y, p1.x, p1.y + p1.dy * k, p2.x, p2.y + p2.dy * k, p2.x, p2.y];
}
function bpt(c, t) {
  var u = 1 - t;
  return [u * u * u * c[0] + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6],
          u * u * u * c[1] + 3 * u * u * t * c[3] + 3 * u * t * t * c[5] + t * t * t * c[7]];
}
function distSeg(px, py, ax, ay, bx, by) {
  var dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function hitTerminal(p) {
  var best = null, bd = 27;
  for (var id in LAY) { var t = LAY[id], d = Math.hypot(t.x - p.x, t.y - p.y); if (d < bd) { bd = d; best = id; } }
  return best;
}
function hitWire(p) {
  var best = -1, bd = 15, ws = wires();
  ws.forEach(function (w, i) {
    if (!LAY[w.a] || !LAY[w.b]) return;
    var c = bez(w.a, w.b), prev = bpt(c, 0);
    for (var s = 1; s <= 28; s++) {
      var q = bpt(c, s / 28), d = distSeg(p.x, p.y, prev[0], prev[1], q[0], q[1]);
      if (d < bd) { bd = d; best = i; }
      prev = q;
    }
  });
  return best;
}

/* ---------- edit actions ---------- */
function pushHist() { var h = S.hist[S.level]; h.push(JSON.stringify(wires())); if (h.length > 60) h.shift(); }
function addWire(a, b) {
  if (a === b) return;
  var ws = wires();
  if (ws.some(function (w) { return (w.a === a && w.b === b) || (w.a === b && w.b === a); })) { toast('That wire already exists'); return; }
  pushHist(); ws.push({ a: a, b: b, id: S.nid++ }); S.hint = null; save();
}
function onTap(e) {
  if (S.mode !== 'edit') return;
  var r = cv.getBoundingClientRect(), p = { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  var tid = hitTerminal(p);
  if (tid) {
    if (!S.sel) { S.sel = tid; }
    else if (S.sel === tid) { S.sel = null; }
    else { addWire(S.sel, tid); S.sel = null; }
    return;
  }
  var wi = S.sel ? -1 : hitWire(p);
  if (wi >= 0) { pushHist(); wires().splice(wi, 1); S.hint = null; save(); toast('Wire deleted (Undo to restore)'); }
  else S.sel = null;
}
cv.addEventListener('click', onTap);

/* ---------- drawing ---------- */
function rrect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function txt(s, x, y, size, col, align, bold) {
  ctx.font = (bold ? '700 ' : '500 ') + size + 'px system-ui,Roboto,sans-serif'; ctx.fillStyle = col; ctx.textAlign = align || 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText(s, x, y);
}
function box(x, y, w, h, title, col) {
  rrect(x, y, w, h, 10); ctx.fillStyle = '#141c25'; ctx.fill(); ctx.strokeStyle = col || '#2f3d4c'; ctx.lineWidth = 1.5; ctx.stroke();
  if (title) txt(title, x + 10, y + 15, 10.5, '#8fa1b3', 'left', true);
}
function line(x1, y1, x2, y2, col, w) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = col; ctx.lineWidth = w || 2.5; ctx.lineCap = 'round'; ctx.stroke(); }
function contact(x, closed, lit, lab) {
  var col = lit ? '#ffd166' : '#9fb3c8';
  line(x, 160, x, 205, col, 3); line(x, 265, x, 310, col, 3);
  ctx.beginPath(); ctx.arc(x, 205, 3.5, 0, 6.3); ctx.arc(x, 265, 3.5, 0, 6.3); ctx.fillStyle = col; ctx.fill();
  line(x, 265, closed ? x : x + 22, closed ? 207 : 213, col, 3.5);
  if (lab) txt(lab, x + (closed ? 14 : 4), 240, 9, '#8fa1b3', 'left');
}
function energized(id) { return S.mode === 'test' && S.tst && S.tst.coil; }

var T0 = 0, spin = 0, lastT = 0;
function draw(t) {
  requestAnimationFrame(draw);
  var dt = Math.min(0.1, (t - lastT) / 1000 || 0); lastT = t;
  var L = C.LEVELS[S.level], test = S.mode === 'test', tst = S.tst, ev = tst && tst.ev;
  var coil = test && tst && tst.coil;
  var running = test && tst && !tst.tripped && ev && ev.motorRuns && coil;
  if (running) spin += dt * 9 * (ev.reverse ? -1 : 1);
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  ctx.clearRect(0, 0, W, H);
  var pulse = 0.5 + 0.5 * Math.sin(t / 200);

  // boxes
  box(8, 6, 200, 78, '3-PHASE SUPPLY');
  box(215, 6, 137, 78, 'CONTROL ' + S.volt + 'V');
  box(8, 92, 344, 254, 'MOTOR STARTER (CONTACTOR' + (L.ol ? ' + OVERLOAD' : '') + ')', coil ? '#b7791f' : '#2f3d4c');
  box(8, 356, 200, 110, '');
  txt('POWER POLES', 100, 128, 9.5, '#6f8296'); txt('COIL', 215, 128, 9.5, '#6f8296'); txt('AUX NO', 270, 128, 9.5, '#6f8296');
  if (L.ol) txt('OL NC', 325, 128, 9.5, '#6f8296');
  else txt('(no OL in L1)', 325, 160, 9, '#4d5d6d');

  // power poles
  [50, 100, 150].forEach(function (x) { contact(x, coil, coil && running, ''); });
  // aux contact
  contact(270, coil, coil, ''); 
  // overload
  if (L.ol) {
    var trip = test && S.inp && S.inp.tripped;
    contact(325, !trip, false, ''); txt('OL', 305, 240, 9.5, trip ? '#ff5d5d' : '#8fa1b3', 'right', true);
    if (trip) txt('TRIPPED', 325, 345, 9, '#ff5d5d', 'center', true);
  }
  // coil
  ctx.beginPath(); ctx.arc(215, 235, 24, 0, 6.3);
  var g = ctx.createRadialGradient(215, 235, 2, 215, 235, 30);
  if (coil) { g.addColorStop(0, '#ffe08a'); g.addColorStop(1, '#e07b00'); } else { g.addColorStop(0, '#222c38'); g.addColorStop(1, '#1a232d'); }
  ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = coil ? '#ffd166' : '#9fb3c8'; ctx.lineWidth = 3; ctx.stroke();
  txt('K', 215, 241, 16, coil ? '#3a2400' : '#9fb3c8', 'center', true);
  line(215, 160, 215, 211, '#9fb3c8', 3); line(215, 259, 215, 310, '#9fb3c8', 3);

  // motor
  line(50, 384, 50, 406, '#6f8296', 2); line(100, 384, 100, 406, '#6f8296', 2); line(150, 384, 150, 406, '#6f8296', 2);
  ctx.beginPath(); ctx.arc(100, 432, 25, 0, 6.3); ctx.fillStyle = running ? '#12301c' : '#1a232d'; ctx.fill();
  ctx.strokeStyle = running ? '#3fb950' : '#9fb3c8'; ctx.lineWidth = 3; ctx.stroke();
  ctx.save(); ctx.translate(100, 432); ctx.rotate(spin);
  for (var b = 0; b < 3; b++) { ctx.rotate(2.094); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -18); ctx.strokeStyle = running ? '#7ee787' : '#6f8296'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.stroke(); }
  ctx.restore();
  ctx.beginPath(); ctx.arc(100, 432, 4, 0, 6.3); ctx.fillStyle = '#9fb3c8'; ctx.fill();
  var mtxt = !test ? 'MOTOR' : (tst.tripped ? 'BREAKER TRIPPED' : running ? (ev.reverse ? 'RUNNING (REVERSE)' : 'RUNNING') : (coil && ev && ev.motorPartial ? 'HUMMING (1-2 phases)' : 'STOPPED'));
  txt(mtxt, 160, 436, 9.5, running ? '#3fb950' : (test && tst.tripped ? '#ff5d5d' : '#8fa1b3'), 'left', true);

  // info panel
  box(215, 356, 137, 110, test ? 'COIL' : 'HOW TO');
  if (test) {
    ctx.beginPath(); ctx.arc(283, 405, 24, 0, 6.3); ctx.fillStyle = coil ? '#ffb020' : '#222c38'; ctx.fill(); ctx.strokeStyle = '#9fb3c8'; ctx.lineWidth = 2; ctx.stroke();
    txt(coil ? 'ON' : 'OFF', 283, 410, 14, coil ? '#3a2400' : '#8fa1b3', 'center', true);
    txt(coil ? 'starter pulled in' : 'starter open', 283, 449, 10, '#8fa1b3');
  } else {
    txt('Tap a terminal, then', 283, 392, 10.5, '#b6c4d2'); txt('another to wire them.', 283, 406, 10.5, '#b6c4d2');
    txt('Tap a wire to delete.', 283, 424, 10.5, '#b6c4d2'); txt('Yellow = selected.', 283, 446, 10, '#8fa1b3');
  }

  // stations
  var xs = { A: [45, 115], B: [225, 295] }, bx = { A: [10, 150], B: [190, 160] };
  L.stations.forEach(function (s) {
    box(bx[s][0], 476, bx[s][1], 136, L.stations.length > 1 ? 'STATION ' + s : 'START / STOP STATION');
    var sp = test && S.inp.stop[s], st = test && S.inp.start[s];
    function pb(x, pressed, col, name, sub) {
      line(x, 514, x, 530, '#9fb3c8', 3); line(x, 562, x, 578, '#9fb3c8', 3);
      ctx.beginPath(); ctx.arc(x, 546, pressed ? 14 : 17, 0, 6.3); ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = pressed ? '#fff' : '#0003'; ctx.lineWidth = 3; ctx.stroke();
      txt(sub, x, 550, 9, '#fff', 'center', true);
      txt(name, x, 603, 9.5, '#8fa1b3', 'center', true);
    }
    pb(xs[s][0], sp, '#c0392b', 'STOP', 'NC'); pb(xs[s][1], st, '#1e9e4a', 'START', 'NO');
    // draw NO/NC internal contact (the stop's internal bridge)
  });
  if (L.stations.length === 1) {
    txt('STOP = normally CLOSED (NC)', 262, 520, 10.5, '#b6c4d2', 'center'); txt('START = normally OPEN (NO)', 262, 538, 10.5, '#b6c4d2', 'center');
    txt('3-wire control:', 262, 566, 10.5, '#8fa1b3', 'center', true); txt('STOP in series, START', 262, 581, 10, '#8fa1b3'); txt('with 13/14 seal-in across', 262, 595, 10, '#8fa1b3');
  }

  // solution overlay
  if (S.showSol && !test) {
    C.solution(S.level).forEach(function (w) { if (LAY[w.a] && LAY[w.b]) { var c = bez(w.a, w.b); ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.bezierCurveTo(c[2], c[3], c[4], c[5], c[6], c[7]); ctx.setLineDash([7, 6]); ctx.strokeStyle = '#3fb950'; ctx.lineWidth = 3; ctx.globalAlpha = .85; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; } });
  }

  // wires
  var colors = ev ? { hot: '#ffe066', neu: '#8fb4d9', p: ['#f5a623', '#e8546a', '#4aa3ff'] } : null;
  wires().forEach(function (w, i) {
    if (!LAY[w.a] || !LAY[w.b]) return;
    var c = bez(w.a, w.b), col = PALETTE[(w.id || i) % PALETTE.length], width = 4;
    if (test && ev) {
      var net = ev.uf.find(w.a);
      if (tst.tripped) col = '#ff5d5d';
      else if (net === ev.n1) col = colors.hot;
      else if (net === ev.n2) col = colors.neu;
      else { var k = ev.supplyNets.indexOf(net); col = k >= 0 ? colors.p[k] : '#4a5866'; }
    }
    if (S.hint && S.hint.kind === 'remove' && S.hint.wire && S.hint.wire.id === w.id) { col = '#ff5d5d'; width = 4 + 3 * pulse; }
    ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.bezierCurveTo(c[2], c[3], c[4], c[5], c[6], c[7]);
    ctx.strokeStyle = '#000a'; ctx.lineWidth = width + 3; ctx.lineCap = 'round'; ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = width; ctx.stroke();
  });
  // hint ghost
  if (S.hint && S.hint.kind === 'add' && LAY[S.hint.a] && LAY[S.hint.b]) {
    var hc = bez(S.hint.a, S.hint.b); ctx.beginPath(); ctx.moveTo(hc[0], hc[1]); ctx.bezierCurveTo(hc[2], hc[3], hc[4], hc[5], hc[6], hc[7]);
    ctx.setLineDash([8, 6]); ctx.strokeStyle = '#3fb950'; ctx.lineWidth = 4; ctx.globalAlpha = .5 + .5 * pulse; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  // terminals
  var used = {}; wires().forEach(function (w) { used[w.a] = 1; used[w.b] = 1; });
  for (var id in LAY) {
    var p = LAY[id], isSel = S.sel === id, isHint = S.hint && S.hint.kind === 'add' && (S.hint.a === id || S.hint.b === id);
    var r = 9;
    if (isHint) { ctx.beginPath(); ctx.arc(p.x, p.y, 13 + 5 * pulse, 0, 6.3); ctx.strokeStyle = '#3fb950'; ctx.lineWidth = 3; ctx.stroke(); }
    if (isSel) { ctx.beginPath(); ctx.arc(p.x, p.y, 14 + 3 * pulse, 0, 6.3); ctx.fillStyle = '#ffd16655'; ctx.fill(); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.3);
    ctx.fillStyle = isSel ? '#ffd166' : used[id] ? '#dfe7ef' : '#0e1318'; ctx.fill();
    ctx.strokeStyle = '#c9d6e2'; ctx.lineWidth = 2.5; ctx.stroke();
    var lx = p.x, ly = p.y, al = 'center';
    if (p.lp === 'above') ly = p.y - 15; else if (p.lp === 'below') ly = p.y + 24; else { lx = p.x + 15; ly = p.y + 4; al = 'left'; }
    txt(p.lab, lx, ly, 11.5, '#e8eef5', al, true);
  }
}

/* ---------- sheet ---------- */
function showSheet(title, html, actions) {
  $('sheettitle').textContent = title; $('sheetbody').innerHTML = html; $('sheet').hidden = false;
  var a = $('sheetactions'); a.innerHTML = '';
  (actions || []).forEach(function (x) { var b = document.createElement('button'); b.textContent = x.label; b.onclick = x.fn; a.appendChild(b); });
  $('sheetbody').scrollTop = 0;
  sizeSpacer();
}
function hideSheet() { $('sheet').hidden = true; sizeSpacer(); }
function sizeSpacer() { $('spacer').style.height = (S.mode === 'test' ? 320 : $('sheet').hidden ? 12 : $('sheet').offsetHeight + 12) + 'px'; }
$('sheetclose').onclick = function () { hideSheet(); };

/* ---------- toolbar actions ---------- */
function setActive() {
  [].forEach.call(document.querySelectorAll('#levels button'), function (b) { b.classList.toggle('on', +b.dataset.l === S.level); });
  [].forEach.call(document.querySelectorAll('#volt button'), function (b) { b.classList.toggle('on', b.dataset.v === S.volt); });
  $('bTest').classList.toggle('on', S.mode === 'test'); $('bTest').textContent = S.mode === 'test' ? 'Edit' : 'Test run';
  $('bSol').textContent = S.showSol ? 'Hide sol.' : 'Solution';
  $('lvdesc').textContent = DESC[S.level];
  ['bCheck', 'bHint', 'bSol', 'bUndo', 'bReset'].forEach(function (id) { $(id).disabled = S.mode === 'test'; $(id).style.opacity = S.mode === 'test' ? .4 : 1; });
}
function setLevel(l) {
  if (S.mode === 'test') stopTest();
  S.level = l; S.sel = null; S.hint = null; S.showSol = false; hideSheet(); layout(); save(); setActive();
}
[].forEach.call(document.querySelectorAll('#levels button'), function (b) { b.onclick = function () { setLevel(+b.dataset.l); }; });
[].forEach.call(document.querySelectorAll('#volt button'), function (b) { b.onclick = function () { S.volt = b.dataset.v; layout(); save(); setActive(); if (S.mode === 'test') testUpdate(); }; });

$('bCheck').onclick = function () {
  S.hint = null;
  var r = C.check(S.level, wires(), S.volt), h = '';
  if (r.ok) h += '<div class="it good"><span class="ok">Wiring is electrically correct!</span><br>It passes every test. Try Test run to watch it work, or move up a level.</div>';
  else h += '<div class="it bad"><b>Not quite yet.</b> ' + r.errors.length + ' problem' + (r.errors.length > 1 ? 's' : '') + ' found:</div>';
  if (!r.ok) r.errors.forEach(function (e) { h += '<div class="it bad">' + esc(e) + '</div>'; });
  if (r.passes.length) { h += '<h4>Working</h4>'; r.passes.forEach(function (e) { h += '<div class="it good">' + esc(e) + '</div>'; }); }
  if (r.warnings.length) { h += '<h4>Notes</h4>'; r.warnings.forEach(function (e) { h += '<div class="it warn">' + esc(e) + '</div>'; }); }
  showSheet(r.ok ? 'Check wiring: PASS' : 'Check wiring: needs work', h);
};
$('bHint').onclick = function () {
  var h = C.hint(S.level, wires(), S.volt);
  S.hint = (h.kind === 'add' || h.kind === 'remove') ? h : null;
  showSheet('Hint', '<div class="it info">' + esc(h.text) + '</div>' + (S.hint ? '<div class="it">The highlighted terminals' + (h.kind === 'add' ? ' (pulsing green, with a dashed guide line)' : '') + ' show where to look.</div>' : ''));
};
$('bSol').onclick = function () {
  if (S.showSol) { S.showSol = false; hideSheet(); setActive(); return; }
  S.showSol = true; setActive();
  var h = '<div class="it info">Dashed green lines on the diagram show one correct wiring. Others work too.</div>';
  C.solution(S.level).forEach(function (w, i) { h += '<div class="it"><b>' + (i + 1) + '. ' + esc(nm(w.a)) + ' &rarr; ' + esc(nm(w.b)) + '</b><br><span style="color:#8fa1b3">' + esc(w.why) + '</span></div>'; });
  showSheet('Solution', h, [{ label: 'Use this wiring', fn: function () { pushHist(); S.wires[S.level] = C.solution(S.level).map(function (w) { return { a: w.a, b: w.b, id: S.nid++ }; }); S.showSol = false; save(); hideSheet(); setActive(); toast('Solution wiring loaded'); } },
    { label: 'Hide', fn: function () { S.showSol = false; hideSheet(); setActive(); } }]);
};
$('bUndo').onclick = function () {
  var h = S.hist[S.level];
  if (!h.length) { toast('Nothing to undo'); return; }
  S.wires[S.level] = JSON.parse(h.pop()); S.hint = null; S.sel = null; save();
};
$('bReset').onclick = function () {
  if (!wires().length) { toast('Already empty'); return; }
  if (Date.now() - S.resetArm > 3000) { S.resetArm = Date.now(); toast('Tap Reset again to clear all wires'); return; }
  pushHist(); S.wires[S.level] = []; S.sel = null; S.hint = null; S.resetArm = 0; save(); toast('All wires cleared (Undo to restore)');
};


function bindHold(btn, onDown, onUp) {
  var held = false;
  function down(e) {
    if (e && e.cancelable) e.preventDefault();
    if (held) return;
    held = true;
    onDown();
  }
  function up(e) {
    if (e && e.cancelable) e.preventDefault();
    if (!held) return;
    held = false;
    document.removeEventListener('touchend', up, true);
    document.removeEventListener('touchcancel', up, true);
    onUp();
  }
  // iOS Safari: use touch events (pointer capture is unreliable there).
  btn.addEventListener('touchstart', function (e) {
    down(e);
    document.addEventListener('touchend', up, true);
    document.addEventListener('touchcancel', up, true);
  }, { passive: false });
  // Pointer / mouse for desktop and Android; ignore touch to avoid a double fire.
  btn.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'touch') return;
    down(e);
    try { if (e.pointerId != null) btn.setPointerCapture(e.pointerId); } catch (er) {}
  });
  btn.addEventListener('pointerup', function (e) { if (e.pointerType === 'touch') return; up(e); });
  btn.addEventListener('pointercancel', function (e) { if (e.pointerType === 'touch') return; up(e); });
  btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
}

/* ---------- test run ---------- */
$('bTest').onclick = function () { if (S.mode === 'test') stopTest(); else startTest(); };
function resetInputs() { S.inp = C.freshInput(); S.tst = C.newState(); S.prevAny = { start: false, stop: false, coil: false }; S.everPressed = false; }
function startTest() {
  hideSheet(); S.mode = 'test'; S.sel = null; S.hint = null; S.showSol = false; resetInputs();
  var r = C.check(S.level, wires(), S.volt);
  buildBar();
  testUpdate();
  $('testbar').hidden = false;
  S.why = r.ok ? 'Wiring checks out. Press START, then STOP.' : 'This wiring has ' + r.errors.length + ' problem' + (r.errors.length > 1 ? 's' : '') + '. Try it and see what happens.';
  showWhy(S.why); setActive(); sizeSpacerTest();
}
function stopTest() { S.mode = 'edit'; $('testbar').hidden = true; setActive(); sizeSpacerTest(); }
function sizeSpacerTest() { sizeSpacer(); setTimeout(function () { resize(); if (S.mode === 'test') { var m = $('main'); m.scrollTop = Math.max(0, cv.offsetTop + 88 * scale - 4); } }, 40); }
function buildBar() {
  var L = C.LEVELS[S.level], b = $('btns'); b.innerHTML = '';
  L.stations.forEach(function (s) {
    var g = document.createElement('div'); g.className = 'grp' + (L.stations.length > 1 ? ' two' : '');
    [['stop', 'STOP' + (L.stations.length > 1 ? ' ' + s : '')], ['start', 'START' + (L.stations.length > 1 ? ' ' + s : '')]].forEach(function (x) {
      var btn = document.createElement('button'); btn.type = 'button'; btn.className = x[0]; btn.textContent = x[1];
      bindHold(btn,
        function () { btn.classList.add('down'); S.inp[x[0]][s] = true; S.everPressed = true; testUpdate(); },
        function () { if (!S.inp[x[0]][s]) return; btn.classList.remove('down'); S.inp[x[0]][s] = false; testUpdate(); });
      g.appendChild(btn);
    });
    b.appendChild(g);
  });
  var g2 = document.createElement('div'); g2.className = 'grp';
  if (L.ol) { var t = document.createElement('button'); t.className = 'aux'; t.id = 'bTrip'; t.textContent = 'Trip overload'; t.onclick = function () { S.inp.tripped = !S.inp.tripped; t.classList.toggle('on', S.inp.tripped); t.textContent = S.inp.tripped ? 'Reset overload' : 'Trip overload'; S.everPressed = true; testUpdate(); }; g2.appendChild(t); }
  var rb = document.createElement('button'); rb.className = 'aux'; rb.id = 'bBrk'; rb.textContent = 'Reset breaker'; rb.onclick = function () { S.tst = C.newState(); testUpdate(); showWhy('Breaker reset.'); }; g2.appendChild(rb);
  b.appendChild(g2);
}
function showWhy(s) { $('why').textContent = s; }
function anyOf(o) { for (var k in o) if (o[k]) return true; return false; }
function testUpdate() {
  var prev = S.prevAny, wasTripped = S.tst.tripped;
  var r = C.step(S.level, wires(), S.tst, S.inp);
  S.tst = r;
  var ev = r.ev, st = $('status'), why = '';
  var anyStart = anyOf(S.inp.start), anyStop = anyOf(S.inp.stop);
  var run = !r.tripped && r.coil && ev.motorRuns;
  if (r.tripped) { st.textContent = 'SHORT CIRCUIT: breaker tripped'; st.style.color = '#ff5d5d'; }
  else if (r.chatter) { st.textContent = 'Coil chattering (buzzing)'; st.style.color = '#e3b341'; }
  else if (run) { st.textContent = 'Motor RUNNING' + (ev.reverse ? ' (reverse)' : ''); st.style.color = '#3fb950'; }
  else if (r.coil) { st.textContent = 'Starter closed, motor not running'; st.style.color = '#e3b341'; }
  else { st.textContent = 'Motor stopped'; st.style.color = '#e8eef5'; }
  $('bBrk').style.display = r.tripped ? '' : 'none';

  if (r.tripped && !wasTripped) {
    var k = r.shortKind;
    why = k === 'control' ? 'Control HOT hit NEUTRAL/L2 without the coil in between. In real life that trips the breaker or blows the control fuse. Check what is across the supply.' : k === 'phase' ? 'Two power phases got connected together.' : 'Control power is tied into the power circuit.';
  } else if (r.tripped) why = S.why;
  else if (r.chatter) why = 'The starter pulls in, then its own contact shorts the coil so it drops out, over and over. Check that 13/14 is not across the coil.';
  else if (r.coil && !run) why = ev.motorPartial ? 'The poles are closed but the motor only gets some phases: it would hum and overheat. Check the power wiring (supply to L, T to motor).' : 'The coil is energized but the motor leads are not getting 3 phases.';
  else if (r.coil && !S.everPressed) why = 'It is running and you have not pressed anything! Something bypasses START (a jumper, or the coil wired straight to power).';
  else if (r.coil && S.inp.tripped) why = 'Overload is tripped but the starter is still on: the OL contact 95/96 is not in series with the coil.';
  else if (r.coil && anyStop && anyStart) why = 'STOP and START are both held, yet the starter stays on: STOP is not in series (or START bypasses it).';
  else if (r.coil && anyStop) why = 'STOP is pressed but the starter stays pulled in: STOP is not breaking the coil circuit.';
  else if (r.coil && prev.start && !anyStart) why = 'Sealed in! The 13/14 contact keeps the coil energized after START is released. Press STOP to drop it out.';
  else if (r.coil && anyStart) why = 'Starter pulled in. Release START: it should keep running thanks to the seal-in.';
  else if (!r.coil && prev.coil && prev.start && !anyStart) why = 'It dropped out the moment START was released: there is no working seal-in, so the motor only runs while START is held.';
  else if (!r.coil && prev.coil && S.inp.tripped) why = 'Overload tripped: the NC contact opened and dropped the coil out.';
  else if (!r.coil && prev.coil && anyStop) why = 'STOP opened the circuit, the coil dropped out and the seal-in released. Motor stops.';
  else if (!r.coil && prev.coil) why = 'The starter dropped out.';
  else if (!r.coil && anyStart && !anyStop && !S.inp.tripped) why = 'START is pressed but nothing happens: the coil circuit is open. Run Check wiring to find the break.';
  else if (!r.coil && anyStart && anyStop) why = 'STOP wins over START, as it should (STOP is normally closed and in series).';
  else if (!r.coil && anyStart && S.inp.tripped) why = 'Overload is tripped, so START cannot pull the starter in. Correct.';
  else if (!r.coil) why = S.why || 'Press START.';
  if (why && !(r.tripped && wasTripped)) S.why = why;
  showWhy(S.why);
  S.prevAny = { start: anyStart, stop: anyStop, coil: r.coil };
}


function fitApp() {
  var el = $('app');
  if (!el) return;
  var h = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
  el.style.height = h + 'px';
  el.style.maxHeight = h + 'px';
  // The free ship.page host draws a badge over the bottom of the page; lift our chrome above it.
  if (/\.ship\.place$/.test(location.hostname)) {
    var safe = 0;
    try { safe = parseFloat(getComputedStyle(el).paddingBottom) || 0; } catch (e) {}
    el.style.paddingBottom = Math.max(safe, 72) + 'px';
  }
}
/* ---------- boot ---------- */
function onWinResize() { fitApp(); resize(); sizeSpacer(); }
window.addEventListener('resize', onWinResize);
if (window.visualViewport) window.visualViewport.addEventListener('resize', onWinResize);
document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
document.addEventListener('gesturechange', function (e) { e.preventDefault(); });
document.addEventListener('dblclick', function (e) { e.preventDefault(); });
(function () {
  var tip = $('ios-tip');
  if (!tip) return;
  var standalone = window.navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  var isiOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var hide = false;
  try { hide = !!localStorage.getItem('mwp-ios-tip-hide'); } catch (e) {}
  if (isiOS && !standalone && !hide) tip.hidden = false;
  var x = $('ios-tip-x');
  if (x) x.onclick = function () { tip.hidden = true; try { localStorage.setItem('mwp-ios-tip-hide', '1'); } catch (e) {} };
})();
window.__app = { S: S, lay: function () { return LAY; }, scale: function () { return scale; } };
fitApp(); load(); layout(); resize(); setActive();
requestAnimationFrame(draw);
})();
