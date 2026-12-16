/* ============================================================
   PLAY VIEWER: A TOP-DOWN 2D FIELD FOR COACH AND WATCH MODE

   The engine decides every play first (sim/game-engine.js) and
   logs what happened: run or pass, how deep, how many yards, a
   sack, a pick. This file only acts that result out with 22 dots
   on a canvas, so the picture always matches the box score.

   The away team drives left to right, the same as the field strip.
   Positions are in yards: x runs from -10 (left end line) to 110,
   y runs across the field from 0 to 53.3.

   Anything that looks random here (which receiver, which hole) is
   picked from a hash of the play's text, never from Math.random,
   so watching a game never changes how it plays out.
   ============================================================ */
(function () {
  var FIELD_W = 53.33;
  var C = FIELD_W / 2;

  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }
  function ease(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }
  function hash(str) {
    var h = 2166136261;
    str = String(str || '');
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h;
  }
  /* Field x for a team's yard line (yard counts from that team's own goal) */
  function absX(poss, yard) {
    return poss === 1 ? yard : 100 - yard;
  }

  /* A path through keyframes [{t, x, y}], eased between them */
  function path(keys) {
    keys.sort(function (a, b) {
      return a.t - b.t;
    });
    return function (t) {
      if (t <= keys[0].t) return keys[0];
      for (var i = 1; i < keys.length; i++) {
        var k = keys[i];
        if (t <= k.t) {
          var p = keys[i - 1];
          var u = k.t === p.t ? 1 : ease((t - p.t) / (k.t - p.t));
          return { x: lerp(p.x, k.x, u), y: lerp(p.y, k.y, u) };
        }
      }
      return keys[keys.length - 1];
    };
  }
  function at(t, x, y) {
    return { t: t, x: x, y: clamp(y, 1, FIELD_W - 1) };
  }

  /* Pre-snap spots relative to the line of scrimmage.
     dx is yards behind the line (offense) or off the ball (defense). */
  var OFF_SET = [
    { dx: 1, dy: -4, role: 'ol' },
    { dx: 1, dy: -2, role: 'ol' },
    { dx: 1, dy: 0, role: 'ol' },
    { dx: 1, dy: 2, role: 'ol' },
    { dx: 1, dy: 4, role: 'ol' },
    { dx: 4.5, dy: 0, role: 'qb' },
    { dx: 7, dy: 0, role: 'rb' },
    { dx: 1, dy: -20, role: 'wr' },
    { dx: 1, dy: 20, role: 'wr' },
    { dx: 1.5, dy: -12, role: 'wr' },
    { dx: 1, dy: 6.5, role: 'te' },
  ];
  var DEF_SET = [
    { dx: 1, dy: -5, role: 'dl' },
    { dx: 1, dy: -1.7, role: 'dl' },
    { dx: 1, dy: 1.7, role: 'dl' },
    { dx: 1, dy: 5, role: 'dl' },
    { dx: 5, dy: -6, role: 'lb' },
    { dx: 5, dy: 0, role: 'lb' },
    { dx: 5, dy: 6, role: 'lb' },
    { dx: 6, dy: -20, role: 'cb' },
    { dx: 6, dy: 20, role: 'cb' },
    { dx: 13, dy: -9, role: 's' },
    { dx: 12, dy: 9, role: 's' },
  ];
  var QB = 5,
    RB = 6;

  function lineup(x0, d, kind) {
    var off = OFF_SET.map(function (p) {
      var dx = p.dx;
      if (kind === 'kneel' && p.role === 'qb') dx = 1.3;
      if (kind === 'kneel' && p.role === 'rb') dx = 4;
      return { x: x0 - d * dx, y: C + p.dy };
    });
    var def = DEF_SET.map(function (p) {
      return { x: x0 + d * p.dx, y: C + p.dy };
    });
    if (kind === 'punt') {
      off[QB] = { x: x0 - d * 6, y: C };
      off[RB] = { x: x0 - d * 14, y: C };
      def[9] = { x: x0 + d * 40, y: C };
      def[10] = { x: x0 + d * 30, y: C - 8 };
    }
    if (kind === 'fg') {
      off[QB] = { x: x0 - d * 7, y: C - 0.5 }; /* holder */
      off[RB] = { x: x0 - d * 9.5, y: C - 2.5 }; /* kicker */
      off[7] = { x: x0 - d * 1, y: C - 6 };
      off[8] = { x: x0 - d * 1, y: C + 6 };
      off[9] = { x: x0 - d * 2, y: C - 7.5 };
      def[7] = { x: x0 + d * 1, y: C - 7 };
      def[8] = { x: x0 + d * 1, y: C + 7 };
      def[9] = { x: x0 + d * 8, y: C - 3 };
      def[10] = { x: x0 + d * 8, y: C + 3 };
    }
    return { off: off, def: def };
  }

  function kindFor(type) {
    if (type === 'punt') return 'punt';
    if (type === 'fg' || type === 'xp') return 'fg';
    if (type === 'kneel') return 'kneel';
    return 'play';
  }

  /* ── Build the motion for one logged play ── */
  function plan(entry) {
    var a = entry.anim;
    var b = entry.before;
    if (!a) return null;
    var poss, yard;
    if (a.type === 'xp' || a.type === 'two') {
      poss = a.poss;
      yard = a.type === 'xp' ? 85 : 98;
    } else if (b) {
      poss = b.poss;
      yard = b.yard;
    } else return null;
    var d = poss === 1 ? 1 : -1;
    var x0 = absX(poss, yard);
    var h = hash(entry.text + '|' + entry.clock + '|' + entry.q);
    var side = h % 2 ? 1 : -1;
    var type = a.type;
    if (type === 'two') type = a.good ? (h % 3 ? 'pass' : 'run') : 'incomplete';
    var gain = a.gain || 0;
    if (a.type === 'two') gain = a.good ? 2 : 0;
    var start = lineup(x0, d, kindFor(type));
    var off = start.off,
      def = start.def;
    var offKeys = off.map(function (p) {
      return [at(0, p.x, p.y), at(0.1, p.x, p.y)];
    });
    var defKeys = def.map(function (p) {
      return [at(0, p.x, p.y), at(0.1, p.x, p.y)];
    });
    var ball = []; /* segments: {t0, t1, from, to, arc, holder} */
    var ownGoalX = d > 0 ? 0 : 100; /* the offense's own goal line */
    var goalX = d > 0 ? 100 : 0;
    var dur = 2.4;
    var endT = 0.92;
    var carrier = null; /* index into off (or 'd' + index for the defense) */
    var tackleAt = null; /* where the play ends */
    var tackleT = endT;
    var decideT = 0.4; /* when the defense starts to chase */
    var fade = null;
    var text = '';

    function O(i, t, x, y) {
      offKeys[i].push(at(t, x, y));
    }
    function D(i, t, x, y) {
      defKeys[i].push(at(t, x, y));
    }
    /* Linemen and anyone without a job: a step or two, then hold */
    function blockers(pass) {
      for (var i = 0; i < 5; i++) {
        O(i, 0.3, off[i].x + d * (pass ? -1.2 : 1.3), off[i].y);
        O(i, endT, off[i].x + d * (pass ? -1.6 : 2), off[i].y + (pass ? 0 : side * 0.6));
      }
      O(10, 0.3, off[10].x + d * (pass ? -0.8 : 1.5), off[10].y);
    }
    function rushers(qbSpot, pass) {
      for (var i = 0; i < 4; i++) {
        var tx = pass ? lerp(def[i].x, qbSpot.x, 0.55) : def[i].x - d * 0.4;
        D(i, 0.35, tx, lerp(def[i].y, qbSpot.y, pass ? 0.25 : 0.1));
      }
    }
    function routes(skip, depthFor) {
      [7, 8, 9, 10, RB].forEach(function (i, n) {
        if (i === skip) return;
        if ((i === 10 || i === RB) && !depthFor) return;
        var dep = depthFor ? depthFor(i, n) : 10;
        var px = off[i].x + d * dep;
        O(i, 0.45, px, off[i].y);
        O(i, 0.75, px + d * 3, off[i].y + (off[i].y < C ? 4 : -4));
      });
    }
    function coverage(skipDef) {
      for (var i = 4; i < 11; i++) {
        if (i === skipDef) continue;
        var drop = i >= 9 ? 6 : i >= 7 ? 5 : 4;
        D(i, 0.45, def[i].x + d * drop, def[i].y + (i < 7 ? (def[i].y < C ? -2 : 2) : 0));
      }
    }

    if (type === 'run') {
      var holeY = C + side * (a.lane === 'out' ? 13 : a.lane === 'in' ? 2.5 : h % 4 === 0 ? 11 : 3);
      var endX = x0 + d * gain;
      var td = endX * d >= goalX * d;
      if (td) endX = goalX + d * 3;
      var endY = holeY + side * Math.min(7, Math.abs(gain) * 0.25);
      var mesh = { x: x0 - d * 3.6, y: C + side * 0.8 };
      O(RB, 0.24, mesh.x, mesh.y);
      O(RB, 0.42, x0 - d * 0.3, holeY);
      O(RB, 0.6, x0 + d * Math.max(0.5, Math.min(gain, 4)), lerp(holeY, endY, 0.3));
      O(RB, endT, endX, endY);
      O(QB, 0.24, mesh.x + d * 0.3, mesh.y - side * 0.8);
      O(QB, 0.5, x0 - d * 6, C - side * 3); /* carries out the fake */
      blockers(false);
      rushers({ x: mesh.x, y: mesh.y }, false);
      routes(-1, null);
      carrier = RB;
      decideT = 0.3;
      tackleAt = td ? null : { x: endX, y: endY };
      ball.push({ t0: 0, t1: 0.1, holder: 'snap' });
      ball.push({ t0: 0.1, t1: 0.24, holder: QB });
      ball.push({ t0: 0.24, t1: 1, holder: RB });
      if (a.fumble) text = 'Fumble';
    } else if (type === 'pass' || type === 'incomplete' || type === 'int') {
      var depth = a.depth || (h % 5 === 0 ? 'deep' : h % 5 < 3 ? 'short' : 'med');
      var air;
      if (type === 'int') air = clamp(a.air || 12, 4, 45);
      else if (depth === 'screen') air = -2;
      else if (depth === 'deep') air = type === 'pass' ? Math.max(16, Math.round(gain * 0.85)) : 22 + (h % 12);
      else if (depth === 'med') air = type === 'pass' ? Math.max(7, Math.round(gain * 0.8)) : 9 + (h % 6);
      else air = type === 'pass' ? (gain <= 1 ? Math.max(-1, gain) : Math.min(gain, 2 + (h % 6))) : 3 + (h % 5);
      var pool =
        depth === 'screen' ? [RB] : depth === 'deep' ? [7, 8, 9] : depth === 'med' ? [7, 8, 9, 10] : [9, 10, RB, 7, 8];
      var target = pool[h % pool.length];
      var drop = depth === 'deep' ? 4 : depth === 'med' ? 2.5 : 1.2;
      var tThrow = depth === 'deep' ? 0.42 : depth === 'med' ? 0.36 : 0.3;
      var qbSpot = { x: off[QB].x - d * drop, y: C };
      var tCatch = clamp(tThrow + 0.07 + Math.abs(air) / 140, 0.38, 0.72);
      var pull = depth === 'deep' ? 0.15 : depth === 'med' ? 0.3 : 0.4;
      var catchPt = { x: x0 + d * air, y: lerp(off[target].y, C, pull) };
      if (target === RB) catchPt.y = C + side * (depth === 'screen' ? 9 : 5);
      O(QB, tThrow, qbSpot.x, qbSpot.y);
      O(QB, endT, qbSpot.x + d * 1, qbSpot.y);
      /* The target's route: release, break, catch spot */
      O(target, lerp(0.1, tCatch, 0.55), lerp(off[target].x, catchPt.x, 0.6), off[target].y);
      O(target, tCatch, catchPt.x, catchPt.y);
      blockers(true);
      rushers(qbSpot, true);
      routes(target, function (i, n) {
        return i === RB ? 3 : 7 + ((h >> (n + 2)) % 4) * 3;
      });
      /* The defender who is on the target */
      var cover = target === 7 ? 7 : target === 8 ? 8 : target === 9 ? 9 : target === 10 ? 6 : 5;
      coverage(cover);
      D(cover, tCatch, catchPt.x + d * (type === 'int' ? 0 : 1.2), catchPt.y + (type === 'int' ? 0 : side * 0.8));
      ball.push({ t0: 0, t1: 0.1, holder: 'snap' });
      ball.push({ t0: 0.1, t1: tThrow, holder: QB });
      if (type === 'pass') {
        var endXp = x0 + d * gain;
        var tdp = endXp * d >= goalX * d;
        if (tdp) endXp = goalX + d * 3;
        var endYp = catchPt.y + side * Math.min(4, Math.max(0, gain - air) * 0.2);
        ball.push({ t0: tThrow, t1: tCatch, from: qbSpot, to: catchPt, arc: depth === 'deep' ? 1 : 0.5 });
        ball.push({ t0: tCatch, t1: 1, holder: target });
        if (gain - air > 0.5) O(target, endT, endXp, endYp);
        else O(target, Math.min(endT, tCatch + 0.12), endXp, endYp);
        carrier = target;
        decideT = tCatch;
        tackleAt = tdp ? null : { x: endXp, y: endYp };
        tackleT = gain - air > 0.5 ? endT : Math.min(endT, tCatch + 0.12);
        if (a.fumble) text = 'Fumble';
      } else if (type === 'incomplete') {
        var miss = { x: catchPt.x + d * 2.5, y: catchPt.y + side * 1.5 };
        ball.push({ t0: tThrow, t1: tCatch + 0.04, from: qbSpot, to: miss, arc: depth === 'deep' ? 1 : 0.5 });
        ball.push({ t0: tCatch + 0.04, t1: 1, rest: miss });
        fade = tCatch + 0.1;
        decideT = 2; /* nobody chases */
        dur = 2.0;
        endT = Math.min(0.9, tCatch + 0.2);
        text = 'Incomplete';
      } else {
        /* Interception: the defender undercuts the route, then returns it */
        var picker = cover;
        var retEnd = a.six
          ? { x: ownGoalX - d * 3, y: catchPt.y }
          : { x: catchPt.x - d * (a.ret || 0), y: catchPt.y - side * 3 };
        retEnd.x = clamp(retEnd.x, -8, 108);
        ball.push({ t0: tThrow, t1: tCatch, from: qbSpot, to: catchPt, arc: 0.6 });
        ball.push({ t0: tCatch, t1: 1, holder: 'd' + picker });
        D(picker, endT, retEnd.x, retEnd.y);
        O(target, endT, lerp(catchPt.x, retEnd.x, 0.8), retEnd.y + side * 1.5);
        O(QB, endT, lerp(qbSpot.x, retEnd.x, 0.5), lerp(qbSpot.y, retEnd.y, 0.5));
        carrier = 'd' + picker;
        decideT = tCatch;
        tackleAt = a.six ? null : retEnd;
        text = 'Intercepted';
      }
    } else if (type === 'sack') {
      var sackPt = { x: x0 + d * gain, y: C + side * 1.5 };
      O(QB, 0.3, off[QB].x - d * 2, C);
      O(QB, 0.55, sackPt.x, sackPt.y);
      O(QB, endT, sackPt.x, sackPt.y);
      blockers(true);
      rushers({ x: off[QB].x - d * 2, y: C }, true);
      D(1, 0.55, sackPt.x + d * 0.8, sackPt.y);
      D(2, 0.62, sackPt.x + d * 1, sackPt.y - side * 1.5);
      routes(-1, function (i, n) {
        return 6 + n * 2;
      });
      coverage(-1);
      ball.push({ t0: 0, t1: 0.1, holder: 'snap' });
      ball.push({ t0: 0.1, t1: 1, holder: QB });
      carrier = QB;
      decideT = 0.55;
      tackleT = 0.55;
      tackleAt = sackPt;
      text = a.fumble ? 'Strip sack' : 'Sack';
      dur = 2.0;
    } else if (type === 'scramble') {
      var sx = x0 + d * gain;
      var tds = sx * d >= goalX * d;
      if (tds) sx = goalX + d * 3;
      var sy = C + side * (8 + (h % 6));
      O(QB, 0.3, off[QB].x - d * 2, C);
      O(QB, 0.48, x0 - d * 3.5, C + side * 6);
      O(QB, endT, sx, sy);
      blockers(true);
      rushers({ x: off[QB].x - d * 2, y: C }, true);
      routes(-1, function (i, n) {
        return 6 + n * 3;
      });
      coverage(-1);
      ball.push({ t0: 0, t1: 0.1, holder: 'snap' });
      ball.push({ t0: 0.1, t1: 1, holder: QB });
      carrier = QB;
      decideT = 0.48;
      tackleAt = tds ? null : { x: sx, y: sy };
    } else if (type === 'kneel') {
      O(QB, 0.3, off[QB].x - d * 0.8, C);
      ball.push({ t0: 0, t1: 0.1, holder: 'snap' });
      ball.push({ t0: 0.1, t1: 1, holder: QB });
      dur = 1.3;
      decideT = 2;
      text = 'Kneel';
    } else if (type === 'punt') {
      var land = clamp(x0 + d * (a.dist || 40), -8, 108);
      var punter = off[RB];
      var landPt = { x: land, y: C + side * 4 };
      var retX = a.six ? ownGoalX - d * 3 : land - d * (a.ret || 0);
      var retPt = { x: clamp(retX, -8, 108), y: landPt.y + side * 5 };
      ball.push({ t0: 0, t1: 0.08, from: { x: x0, y: C }, to: punter, arc: 0 });
      ball.push({ t0: 0.08, t1: 0.2, holder: RB });
      ball.push({ t0: 0.2, t1: 0.58, from: { x: punter.x + d * 1, y: punter.y }, to: landPt, arc: 2.2 });
      var returner = 9;
      D(returner, 0.58, landPt.x, landPt.y);
      var touchback = !a.six && (land * d >= goalX * d || (a.ret === 0 && Math.abs(goalX - land) < 6));
      if (!a.ret && !a.six) {
        D(returner, endT, landPt.x, landPt.y);
        ball.push({ t0: 0.58, t1: 1, holder: 'd' + returner });
        tackleAt = touchback ? null : landPt;
        text = touchback ? 'Touchback' : 'Fair catch';
      } else {
        D(returner, endT, retPt.x, retPt.y);
        ball.push({ t0: 0.58, t1: 1, holder: 'd' + returner });
        tackleAt = a.six ? null : retPt;
      }
      carrier = 'd' + returner;
      decideT = 0.3;
      /* The coverage team runs down the field */
      for (var c = 0; c < 11; c++) {
        if (c === RB) continue;
        var spread = (c - 5) * 3;
        O(c, 0.6, lerp(off[c].x, landPt.x, 0.7), C + spread);
      }
      for (var r = 0; r < 9; r++) D(r, 0.5, def[r].x + d * 12, def[r].y);
      dur = 3.2;
    } else if (type === 'fg' || type === 'xp') {
      var postX = d > 0 ? 110 : -10;
      var holder = off[QB];
      var aimY = a.good ? C + (h % 3) - 1 : C + side * 7;
      ball.push({ t0: 0, t1: 0.15, from: { x: x0, y: C }, to: holder, arc: 0 });
      ball.push({ t0: 0.15, t1: 0.3, rest: holder });
      ball.push({ t0: 0.3, t1: 0.8, from: holder, to: { x: postX, y: aimY }, arc: 2.6 });
      ball.push({ t0: 0.8, t1: 1, rest: { x: postX + d * 3, y: aimY } });
      O(RB, 0.3, holder.x - d * 0.6, holder.y - 0.6);
      for (var k = 0; k < 4; k++) D(k, 0.32, def[k].x - d * 1.5, def[k].y);
      decideT = 2;
      dur = 2.4;
      text = a.good ? (a.type === 'xp' ? 'Extra point is good' : 'Field goal is good') : 'No good';
    } else {
      return null;
    }

    /* The chase: once the ball is out, the other team closes on where the
       play ends (or on the runner's last spot when nobody catches him) */
    if (decideT < 1 && carrier != null) {
      var carrierIsDef = typeof carrier === 'string';
      var cKeys = carrierIsDef ? defKeys[+carrier.slice(1)] : offKeys[carrier];
      var finish = tackleAt || path(cKeys.slice())(1);
      var chasers = carrierIsDef ? offKeys : defKeys;
      var tEnd = Math.max(decideT + 0.08, Math.min(tackleT, endT));
      chasers.forEach(function (k, i) {
        var tFrom = Math.max(decideT, k[k.length - 1].t);
        if (tFrom > tEnd - 0.06) return; /* already running its own route to the end */
        var from = path(k.slice())(tFrom);
        var dist = Math.hypot(finish.x - from.x, finish.y - from.y);
        var reach = dist < 15 ? (tackleAt ? 0.9 : 0.7) : 0.45;
        k.push(
          at(
            tEnd,
            lerp(from.x, finish.x, reach) + ((i % 3) - 1) * 0.9,
            lerp(from.y, finish.y, reach) + ((i % 2) * 2 - 1) * 0.9,
          ),
        );
      });
    }

    return {
      poss: poss,
      d: d,
      x0: x0,
      yard: yard,
      dur: dur,
      off: offKeys.map(path),
      def: defKeys.map(path),
      ball: ball,
      carrier: carrier,
      fade: fade,
      text: text,
      big: entry.kind === 'td' ? 'Touchdown' : entry.kind === 'turnover' ? 'Turnover' : '',
    };
  }

  /* ── Drawing ── */
  function Viewer(canvas, teams) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.teams = teams; /* [home, away] each {color, text, abbr} */
    this.cam = 50;
    this.state = null;
    this.anim = null;
    this.raf = 0;
    this.resize();
  }
  Viewer.prototype.resize = function () {
    var cssW = this.canvas.clientWidth || this.canvas.parentNode.clientWidth || 360;
    var cssH = Math.round(clamp(cssW * 0.7, 220, 360));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.style.height = cssH + 'px';
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.W = cssW;
    this.H = cssH;
    this.dpr = dpr;
    this.span = cssW < 420 ? 40 : cssW < 700 ? 46 : 56; /* yards across the view */
    this.draw();
  };
  Viewer.prototype.px = function (x) {
    return (x - this.cam) * (this.W / this.span) + this.W / 2;
  };
  Viewer.prototype.py = function (y) {
    return 6 + (y / FIELD_W) * (this.H - 12);
  };
  Viewer.prototype.aim = function (x) {
    var half = this.span / 2;
    return clamp(x, -10 + half, 110 - half);
  };

  /* Static picture before the next snap. st: {poss, yard, down, togo} or null */
  Viewer.prototype.setState = function (st, opts) {
    this.state = st;
    this.anim = null;
    this.big = opts && opts.final ? 'Final' : '';
    if (st) this.cam = this.aim(absX(st.poss, st.yard) + (st.poss === 1 ? 6 : -6));
    this.draw();
  };

  Viewer.prototype.play = function (entry, speed, done) {
    var p = plan(entry);
    if (!p) return false; /* nothing to act out: the caller moves on */
    var self = this;
    this.cancel();
    this.anim = { p: p, start: 0, t: 0, done: done, speed: speed || 1 };
    this.cam = this.aim(p.x0 + p.d * 6);
    var first = true;
    function frame(now) {
      if (!self.anim) return;
      if (first) {
        self.anim.start = now;
        first = false;
      }
      var t = (now - self.anim.start) / ((p.dur * 1000) / self.anim.speed);
      self.anim.t = Math.min(1, t);
      self.draw();
      if (t >= 1) {
        var cb = self.anim.done;
        self.raf = 0;
        if (cb) cb();
        return;
      }
      self.raf = window.requestAnimationFrame(frame);
    }
    this.raf = window.requestAnimationFrame(frame);
    return true;
  };
  Viewer.prototype.cancel = function () {
    if (this.raf && window.cancelAnimationFrame) window.cancelAnimationFrame(this.raf);
    this.raf = 0;
  };
  /* Jump to the end of the play in progress */
  Viewer.prototype.skip = function () {
    if (!this.anim) return;
    this.cancel();
    this.anim.t = 1;
    this.draw();
    var cb = this.anim.done;
    this.anim.done = null;
    if (cb) cb();
  };
  Viewer.prototype.destroy = function () {
    this.cancel();
    this.anim = null;
  };

  Viewer.prototype.ballAt = function (p, t, offPos, defPos) {
    for (var i = 0; i < p.ball.length; i++) {
      var s = p.ball[i];
      if (t < s.t0 || t > s.t1) continue;
      if (s.holder === 'snap') return { x: p.x0, y: C, h: 0 };
      if (s.rest) return { x: s.rest.x, y: s.rest.y, h: 0 };
      if (s.holder != null) {
        var who = typeof s.holder === 'string' ? defPos[+s.holder.slice(1)] : offPos[s.holder];
        return { x: who.x, y: who.y, h: 0, held: true };
      }
      var u = s.t1 === s.t0 ? 1 : (t - s.t0) / (s.t1 - s.t0);
      return {
        x: lerp(s.from.x, s.to.x, u),
        y: lerp(s.from.y, s.to.y, u),
        h: Math.sin(Math.PI * u) * (s.arc || 0),
      };
    }
    return { x: p.x0, y: C, h: 0 };
  };

  Viewer.prototype.draw = function () {
    var g = this.ctx;
    if (!g) return;
    var W = this.W,
      H = this.H,
      self = this;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    var a = this.anim,
      p = a && a.p,
      t = a ? a.t : 0;
    var offPos = null,
      defPos = null,
      ball = null;
    if (p) {
      offPos = p.off.map(function (f) {
        return f(t);
      });
      defPos = p.def.map(function (f) {
        return f(t);
      });
      ball = this.ballAt(p, t, offPos, defPos);
      var want = this.aim(ball.x + p.d * 4);
      this.cam += (want - this.cam) * 0.08;
    }

    /* Grass and end zones */
    var unit = W / this.span;
    g.fillStyle = '#2f6b33';
    g.fillRect(0, 0, W, H);
    for (var x = 0; x < 100; x += 5) {
      if ((x / 5) % 2) continue;
      g.fillStyle = '#357539';
      g.fillRect(this.px(x), 0, unit * 5, H);
    }
    var home = this.teams[0],
      away = this.teams[1];
    g.fillStyle = away.color;
    g.fillRect(this.px(-10), 0, unit * 10, H);
    g.fillStyle = home.color;
    g.fillRect(this.px(100), 0, unit * 10, H);
    g.save();
    g.font = '700 ' + Math.round(clamp(unit * 3.2, 14, 30)) + 'px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    [
      [-5, away],
      [105, home],
    ].forEach(function (z) {
      g.save();
      g.translate(self.px(z[0]), H / 2);
      g.rotate(z[0] < 50 ? -Math.PI / 2 : Math.PI / 2);
      g.fillStyle = z[1].text;
      g.globalAlpha = 0.85;
      g.fillText(z[1].abbr, 0, 0);
      g.restore();
    });
    g.restore();

    /* Yard lines, hash marks and numbers */
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = 1;
    for (var yl = 0; yl <= 100; yl += 5) {
      var X = this.px(yl);
      if (X < -2 || X > W + 2) continue;
      g.globalAlpha = yl % 10 ? 0.5 : 0.9;
      g.beginPath();
      g.moveTo(X, 0);
      g.lineTo(X, H);
      g.stroke();
    }
    g.globalAlpha = 0.6;
    for (var hm = 1; hm < 100; hm++) {
      var HX = this.px(hm);
      if (HX < 0 || HX > W) continue;
      [this.py(FIELD_W * 0.39), this.py(FIELD_W * 0.61)].forEach(function (Y) {
        g.beginPath();
        g.moveTo(HX, Y - 2);
        g.lineTo(HX, Y + 2);
        g.stroke();
      });
    }
    g.globalAlpha = 0.7;
    g.fillStyle = '#fff';
    g.font = '600 ' + Math.round(clamp(unit * 1.6, 9, 16)) + 'px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (var n = 10; n < 100; n += 10) {
      var NX = this.px(n);
      if (NX < -20 || NX > W + 20) continue;
      var label = String(n <= 50 ? n : 100 - n);
      g.fillText(label, NX, this.py(FIELD_W * 0.12));
      g.fillText(label, NX, this.py(FIELD_W * 0.88));
    }
    g.globalAlpha = 1;

    /* Goal posts at the end lines */
    g.strokeStyle = '#f5d142';
    g.lineWidth = 3;
    [-10, 110].forEach(function (gx) {
      var GX = self.px(gx);
      if (GX < -5 || GX > W + 5) return;
      g.beginPath();
      g.moveTo(GX, self.py(C - 3.1));
      g.lineTo(GX, self.py(C + 3.1));
      g.stroke();
    });

    /* Line of scrimmage and first down line */
    var st = p ? { poss: p.poss, yard: p.yard } : this.state;
    if (st) {
      var losX = this.px(absX(st.poss, st.yard));
      g.lineWidth = 2;
      g.strokeStyle = '#4ea4ff';
      g.beginPath();
      g.moveTo(losX, 0);
      g.lineTo(losX, H);
      g.stroke();
      var togo = p ? null : st.togo;
      if (togo && st.yard + togo < 100) {
        var fdX = this.px(absX(st.poss, st.yard + togo));
        g.strokeStyle = '#ffd400';
        g.beginPath();
        g.moveTo(fdX, 0);
        g.lineTo(fdX, H);
        g.stroke();
      }
    }

    /* Players */
    if (!p && st) {
      var lu = lineup(absX(st.poss, st.yard), st.poss === 1 ? 1 : -1, 'play');
      offPos = lu.off;
      defPos = lu.def;
      ball = { x: absX(st.poss, st.yard), y: C, h: 0 };
    }
    if (offPos) {
      var possTeam = this.teams[(p || st).poss],
        defTeam = this.teams[1 - (p || st).poss];
      var r = clamp(Math.min(unit, (H - 12) / FIELD_W) * 0.95, 3.5, 8);
      var carrierPos =
        p && p.carrier != null && t > 0.2
          ? typeof p.carrier === 'string'
            ? defPos[+p.carrier.slice(1)]
            : offPos[p.carrier]
          : null;
      /* Offense: solid in its color. Defense: white with a ring in its
         color, so two teams in similar colors still read apart. */
      var dot = function (pos, team, onDefense, ring) {
        var X = self.px(pos.x),
          Y = self.py(pos.y);
        if (X < -r - 4 || X > W + r + 4) return;
        if (ring) {
          g.beginPath();
          g.arc(X, Y, r + 2.5, 0, Math.PI * 2);
          g.lineWidth = 2;
          g.strokeStyle = '#ffd400';
          g.stroke();
        }
        g.beginPath();
        g.arc(X, Y, r, 0, Math.PI * 2);
        g.fillStyle = onDefense ? '#fff' : team.color;
        g.fill();
        g.lineWidth = onDefense ? 2.5 : 1.5;
        g.strokeStyle = onDefense ? team.color : '#fff';
        g.stroke();
      };
      defPos.forEach(function (pos) {
        dot(pos, defTeam, true, pos === carrierPos);
      });
      offPos.forEach(function (pos) {
        dot(pos, possTeam, false, pos === carrierPos);
      });
    }

    /* Ball: a shadow on the grass and the ball above it in flight */
    if (ball) {
      var fadeOut = p && p.fade != null && t > p.fade ? Math.max(0, 1 - (t - p.fade) * 6) : 1;
      var BX = this.px(ball.x),
        BY = this.py(ball.y);
      var lift = ball.h * unit * 2.2;
      g.globalAlpha = 0.35 * fadeOut;
      g.fillStyle = '#000';
      g.beginPath();
      g.ellipse(BX, BY + 1, 3, 1.6, 0, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = fadeOut;
      g.fillStyle = '#8a4b1f';
      g.strokeStyle = '#fff';
      g.lineWidth = 1;
      var size = 1 + ball.h * 0.25;
      g.beginPath();
      g.ellipse(BX, BY - lift - (ball.held ? 0 : 0), 4 * size, 2.6 * size, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.globalAlpha = 1;
    }

    /* A word on how the play ended */
    var word = p && t > 0.7 ? p.big || p.text : this.big;
    if (word) {
      g.font = '800 ' + Math.round(clamp(W / 16, 16, 30)) + 'px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.strokeText(word.toUpperCase(), W / 2, H * 0.2);
      g.fillStyle = p && p.big === 'Turnover' ? '#ff8a80' : '#fff';
      g.fillText(word.toUpperCase(), W / 2, H * 0.2);
    }
  };

  window.CapPlayViewer = {
    supported: function () {
      return (
        typeof window.CanvasRenderingContext2D === 'function' && typeof window.requestAnimationFrame === 'function'
      );
    },
    create: function (canvas, teams) {
      var v = new Viewer(canvas, teams);
      return v.ctx ? v : null;
    },
    plan: plan,
  };
})();
