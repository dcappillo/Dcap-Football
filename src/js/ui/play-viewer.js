/* ============================================================
   PLAY VIEWER: A BROADCAST-CAMERA FIELD FOR COACH AND WATCH MODE

   The engine decides every play first (sim/game-engine.js) and
   logs what happened: run or pass, how deep, how many yards, a
   sack, a pick. This file only acts that result out with 22 little
   players on a canvas, so the picture always matches the box score.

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
    var tThrowAt = null; /* when the QB lets a pass go */
    var passDepth = null;
    var tKick = null; /* when the kicker or punter's foot meets the ball */
    var catchBy = null; /* who reaches for the ball in the air, and when */
    var tCatchAt = 0;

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
      /* a receiver the user picked: the ball goes to him, where his ring was */
      var picked = a.slot && SLOT_SPOT[a.slot];
      if (picked) {
        target = picked.idx;
        if (type === 'incomplete' && a.air != null) air = a.air;
      }
      var drop = depth === 'deep' ? 4 : depth === 'med' ? 2.5 : 1.2;
      var tThrow = depth === 'deep' ? 0.42 : depth === 'med' ? 0.36 : 0.3;
      tThrowAt = tThrow;
      passDepth = depth;
      var qbSpot = { x: off[QB].x - d * drop, y: C };
      var tCatch = clamp(tThrow + 0.07 + Math.abs(air) / 140, 0.38, 0.72);
      var pull = depth === 'deep' ? 0.15 : depth === 'med' ? 0.3 : 0.4;
      var catchPt = { x: x0 + d * air, y: lerp(off[target].y, C, pull) };
      if (target === RB) catchPt.y = C + side * (depth === 'screen' ? 9 : 5);
      if (picked) catchPt.y = picked.y;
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
      var cover = picked
        ? picked.cover
        : target === 7
          ? 7
          : target === 8
            ? 8
            : target === 9
              ? 9
              : target === 10
                ? 6
                : 5;
      coverage(cover);
      D(cover, tCatch, catchPt.x + d * (type === 'int' ? 0 : 1.2), catchPt.y + (type === 'int' ? 0 : side * 0.8));
      ball.push({ t0: 0, t1: 0.1, holder: 'snap' });
      ball.push({ t0: 0.1, t1: tThrow, holder: QB });
      catchBy = target;
      tCatchAt = tCatch;
      if (type === 'pass') {
        var endXp = x0 + d * gain;
        var tdp = endXp * d >= goalX * d;
        if (tdp) endXp = goalX + d * 3;
        var endYp = catchPt.y + side * Math.min(4, Math.max(0, gain - air) * 0.2);
        ball.push({ t0: tThrow, t1: tCatch, from: qbSpot, to: catchPt, arc: depth === 'deep' ? 1 : 0.5, pass: 1 });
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
        ball.push({ t0: tThrow, t1: tCatch + 0.04, from: qbSpot, to: miss, arc: depth === 'deep' ? 1 : 0.5, pass: 1 });
        ball.push({ t0: tCatch + 0.04, t1: 1, rest: miss, bounce: d });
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
        ball.push({ t0: tThrow, t1: tCatch, from: qbSpot, to: catchPt, arc: 0.6, pass: 1 });
        ball.push({ t0: tCatch, t1: 1, holder: 'd' + picker });
        D(picker, endT, retEnd.x, retEnd.y);
        O(target, endT, lerp(catchPt.x, retEnd.x, 0.8), retEnd.y + side * 1.5);
        O(QB, endT, lerp(qbSpot.x, retEnd.x, 0.5), lerp(qbSpot.y, retEnd.y, 0.5));
        carrier = 'd' + picker;
        catchBy = 'd' + picker;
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
      tKick = 0.2;
      var returner = 9;
      D(returner, 0.58, landPt.x, landPt.y);
      var touchback = !a.six && (land * d >= goalX * d || (a.ret === 0 && Math.abs(goalX - land) < 6));
      if (!a.ret && !a.six) {
        D(returner, endT, landPt.x, landPt.y);
        ball.push({ t0: 0.58, t1: 1, holder: 'd' + returner });
        tackleAt = null; /* a fair catch or touchback: nobody hits him */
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
      tKick = 0.3;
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
      catchBy: catchBy,
      tThrow: tThrowAt,
      depth: passDepth,
      tKick: tKick,
      fgHold: type === 'fg' || type === 'xp',
      kneel: type === 'kneel',
      tCatch: tCatchAt,
      tackleAt: carrier != null && decideT < 1 ? tackleAt : null,
      tackleT: Math.max(decideT + 0.08, Math.min(tackleT, endT)),
      fade: fade,
      /* for the sounds: what kind of play, how it came out */
      kind: type,
      good: !!a.good,
      fumble: !!a.fumble,
      firstDown:
        !!b &&
        b.togo != null &&
        (type === 'run' || type === 'pass' || type === 'scramble') &&
        gain >= b.togo &&
        entry.kind !== 'td' &&
        entry.kind !== 'turnover',
      text: text,
      big: entry.kind === 'td' ? 'Touchdown' : entry.kind === 'turnover' ? 'Turnover' : '',
    };
  }

  /* ── Colors and uniforms ── */
  function rgbOf(c) {
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c || '');
    if (m) {
      var hx = m[1].length === 3 ? m[1].replace(/(.)/g, '$1$1') : m[1];
      var n = parseInt(hx, 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    m = /hsl\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%/i.exec(c || '');
    if (m) {
      var hh = +m[1] / 360,
        ss = +m[2] / 100,
        ll = +m[3] / 100;
      var q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss,
        pp = 2 * ll - q;
      var f = function (t) {
        t = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
        if (t < 1 / 6) return pp + (q - pp) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return pp + (q - pp) * (2 / 3 - t) * 6;
        return pp;
      };
      return [Math.round(f(hh + 1 / 3) * 255), Math.round(f(hh) * 255), Math.round(f(hh - 1 / 3) * 255)];
    }
    m = /rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(c || '');
    if (m) return [+m[1], +m[2], +m[3]];
    return [110, 110, 120];
  }
  /* k > 0 mixes toward white, k < 0 toward black */
  function tone(rgb, k) {
    return (
      'rgb(' +
      rgb
        .map(function (v) {
          return Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k));
        })
        .join(',') +
      ')'
    );
  }
  function bright(rgb) {
    return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  }
  /* The home team wears its color, the visitors wear white, the way real
     teams do. That also keeps two teams in similar colors apart. */
  function kit(team, home) {
    var c = rgbOf(team.color);
    var light = bright(c) > 175;
    var white = [242, 243, 246];
    var dark = [Math.round(c[0] * 0.55), Math.round(c[1] * 0.55), Math.round(c[2] * 0.55)];
    return {
      jersey: home ? c : white,
      num: home ? (light ? [24, 24, 28] : [255, 255, 255]) : light ? dark : c,
      edge: home ? (light ? dark : [255, 255, 255]) : light ? dark : c,
      pants: home ? [226, 227, 232] : light ? dark : c,
      helmet: c,
      stripe: light ? dark : [255, 255, 255],
      mask: [150, 152, 160],
    };
  }

  /* Shapes lit from the top left, which is what makes them look solid */
  function orb(g, x, y, rx, ry, rgb) {
    var gr = g.createRadialGradient(x - rx * 0.4, y - ry * 0.45, Math.min(rx, ry) * 0.1, x, y, Math.max(rx, ry) * 1.1);
    gr.addColorStop(0, tone(rgb, 0.45));
    gr.addColorStop(0.45, tone(rgb, 0));
    gr.addColorStop(1, tone(rgb, -0.5));
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2);
    g.fill();
  }
  function pill(g, x, y, w, h, rgb, tilt) {
    g.save();
    g.translate(x, y);
    if (tilt) g.rotate(tilt);
    /* gradients follow the transform in place when they are used */
    var gr = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    gr.addColorStop(0, tone(rgb, 0.35));
    gr.addColorStop(0.4, tone(rgb, 0));
    gr.addColorStop(1, tone(rgb, -0.45));
    var r = Math.min(w, h) / 2,
      l = -w / 2,
      tp = -h / 2;
    g.beginPath();
    g.moveTo(l + r, tp);
    g.arcTo(l + w, tp, l + w, tp + h, r);
    g.arcTo(l + w, tp + h, l, tp + h, r);
    g.arcTo(l, tp + h, l, tp, r);
    g.arcTo(l, tp, l + w, tp, r);
    g.closePath();
    g.fillStyle = gr;
    g.fill();
    g.restore();
  }

  /* One little player. (X, Y) is where his feet touch the grass and r is
     about one yard on screen there. pose: {k: 1 faces right, -1 left;
     step: stride angle; amp: 0 standing to 1 sprinting; fall: 0 up to 1
     on the ground; fallDir; reach: arms up for a catch; ball; num} */
  function player(g, X, Y, r, kt, pose) {
    var k = pose.k || 1;
    var sw = Math.sin(pose.step || 0) * (pose.amp || 0);
    g.save();
    g.translate(X, Y);
    if (pose.fall) g.rotate((pose.fallDir || 1) * pose.fall * 1.35);
    var lean = (pose.amp || 0) * 0.16 * r * k;
    var cy = -0.55 * r;
    /* legs and shoes */
    for (var i = 0; i < 2; i++) {
      var off = (i ? sw : -sw) * 0.26 * r;
      var lx = -0.17 * r + i * 0.34 * r + off * k;
      var lift = Math.max(0, i ? -sw : sw) * 0.12 * r;
      pill(g, lx, cy + 0.2 * r - lift * 0.5, 0.3 * r, 0.72 * r, kt.pants, off * 0.02 * k);
      g.fillStyle = '#18181c';
      g.beginPath();
      g.ellipse(lx + 0.04 * r * k, -lift, 0.2 * r, 0.1 * r, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.translate(lean, 0);
    /* arms: up for a catch, otherwise at the sides and swinging */
    for (var s = -1; s <= 1; s += 2) {
      if (pose.reach) pill(g, s * 0.42 * r + 0.1 * r * k, cy - 1.05 * r, 0.25 * r, 0.7 * r, kt.jersey, s * 0.25);
      else pill(g, s * 0.58 * r, cy - 0.32 * r + s * sw * 0.06 * r, 0.25 * r, 0.6 * r, kt.jersey, -s * sw * 0.25);
    }
    /* body and shoulder pads */
    pill(g, 0, cy - 0.3 * r, 1.05 * r, 0.95 * r, kt.jersey);
    orb(g, 0, cy - 0.62 * r, 0.62 * r, 0.24 * r, kt.jersey);
    if (r >= 6 && pose.num != null) {
      g.font = '800 ' + Math.round(r * 0.46) + 'px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = Math.max(1, r * 0.06);
      g.strokeStyle = tone(kt.edge, 0);
      g.strokeText(String(pose.num), 0, cy - 0.24 * r);
      g.fillStyle = tone(kt.num, 0);
      g.fillText(String(pose.num), 0, cy - 0.24 * r);
    }
    /* helmet, stripe, facemask and a glint */
    var hy = cy - 1.05 * r,
      hr = 0.44 * r;
    orb(g, 0, hy, hr, hr * 0.95, kt.helmet);
    g.lineCap = 'round';
    g.strokeStyle = tone(kt.stripe, 0);
    g.lineWidth = Math.max(1, hr * 0.24);
    g.beginPath();
    g.moveTo(-hr * 0.1 * k, hy - hr * 0.9);
    g.lineTo(-hr * 0.1 * k, hy + hr * 0.45);
    g.stroke();
    g.strokeStyle = tone(kt.mask, 0);
    g.lineWidth = Math.max(1, hr * 0.2);
    g.beginPath();
    g.moveTo(hr * 0.78 * k, hy - hr * 0.15);
    g.lineTo(hr * 1.08 * k, hy + hr * 0.55);
    g.moveTo(hr * 0.35 * k, hy + hr * 0.25);
    g.lineTo(hr * 1.05 * k, hy + hr * 0.25);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.ellipse(-hr * 0.3, hy - hr * 0.35, hr * 0.2, hr * 0.13, 0, 0, Math.PI * 2);
    g.fill();
    /* the ball, tucked under an arm */
    if (pose.ball) football(g, 0.52 * r * k, cy - 0.35 * r, 0.3 * r, 0);
    g.restore();
  }
  /* The ball, drawn in the same cel-shaded look as the players: a dark
     outline, flat tones lit from the upper left, a shine and white laces.
     It is all shapes, so it stays sharp at any zoom. a turns the long
     axis. roll turns the ball about that axis, the way a spiral does.
     squash shortens it when it points toward or away from the camera. */
  var BALL = {
    line: '#1c0c06',
    dark: '#3d1d11',
    base: '#6a3b2a',
    lite: '#8f5644',
    shine: 'rgba(240,206,186,0.9)',
    lace: '#f4efe8',
    stitch: 'rgba(28,12,6,0.55)',
  };
  function ballShape(g, rx, ry) {
    g.beginPath();
    g.moveTo(-rx, 0);
    g.bezierCurveTo(-rx * 0.84, -ry * 1.32, rx * 0.84, -ry * 1.32, rx, 0);
    g.bezierCurveTo(rx * 0.84, ry * 1.32, -rx * 0.84, ry * 1.32, -rx, 0);
    g.closePath();
  }
  /* Derek's drawn football (ball-sprites.js). The side views s0 to s3 turn
     through one spiral; the tilted views keep the light up and to the left
     when the ball points another way. Shrunk copies keep it smooth at any size. */
  var BSP = window.CapBallSprites || null;
  var ballImg = null;
  function ballSheet() {
    if (!BSP || typeof Image === 'undefined' || typeof document === 'undefined') return null;
    if (!ballImg) {
      ballImg = new Image();
      ballImg.src = BSP.src;
    }
    if (!(ballImg.complete && ballImg.naturalWidth)) return null;
    if (!ballImg._mips) {
      var mips = [ballImg],
        m = ballImg;
      while (m.width > 128 && mips.length < 5) {
        var n = document.createElement('canvas');
        var nx = n.getContext ? n.getContext('2d') : null;
        if (!nx) break;
        n.width = Math.ceil(m.width / 2);
        n.height = Math.ceil(m.height / 2);
        nx.imageSmoothingEnabled = true;
        nx.imageSmoothingQuality = 'high';
        nx.drawImage(m, 0, 0, m.width, m.height, 0, 0, m.width / 2, m.height / 2);
        mips.push(n);
        m = n;
      }
      ballImg._mips = mips;
    }
    return ballImg;
  }
  /* the tilted views, by the angle the long axis points on screen */
  var BALL_TILTS = [
    ['s0', 0],
    ['t1', (48 * Math.PI) / 180],
    ['t2', Math.PI / 2],
    ['t3', (-47 * Math.PI) / 180],
  ];
  function drawnFootball(g, x, y, rx, a, roll, squash) {
    var img = ballSheet();
    if (!img) return false;
    /* the ball looks the same end for end, so keep the angle within a half turn */
    while (a > Math.PI / 2) a -= Math.PI;
    while (a <= -Math.PI / 2) a += Math.PI;
    var name = 's0',
      rest = a;
    if (roll != null) {
      /* one spiral turn in four views: laces facing us, on top, hidden, underneath */
      var turn = (roll + 0.5) / (Math.PI * 2);
      name = 's' + ((((Math.floor(turn * 4 + 0.5) % 4) + 4) % 4) | 0);
    } else {
      var best = 9;
      BALL_TILTS.forEach(function (tv) {
        var d = a - tv[1];
        while (d > Math.PI / 2) d -= Math.PI;
        while (d <= -Math.PI / 2) d += Math.PI;
        if (Math.abs(d) < Math.abs(best)) {
          best = d;
          name = tv[0];
        }
      });
      rest = best;
    }
    var rc = BSP.rects[name];
    if (!rc) return false;
    /* drawn at 85% of the old ball's length (Derek's call) */
    var f = (0.85 * 2 * rx) / BSP.len;
    var lv = 0;
    while (lv + 1 < img._mips.length && f * sprDpr * (1 << (lv + 1)) <= 1) lv++;
    var q = 1 / (1 << lv);
    g.save();
    g.translate(x, y);
    g.rotate(rest);
    if (roll != null && squash && squash < 1) g.scale(Math.max(0.62, squash), 1);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(
      img._mips[lv],
      rc[0] * q,
      rc[1] * q,
      rc[2] * q,
      rc[3] * q,
      -rc[4] * f,
      -rc[5] * f,
      rc[2] * f,
      rc[3] * f,
    );
    g.restore();
    return true;
  }
  function football(g, x, y, rx, a, roll, squash) {
    rx = Math.max(3, rx);
    a = a || 0;
    if (drawnFootball(g, x, y, rx, a, roll, squash)) return;
    var ry = rx * 0.6,
      len = Math.max(ry * 1.05, rx * (squash || 1));
    g.save();
    g.translate(x, y);
    g.rotate(a);
    ballShape(g, len, ry);
    g.fillStyle = BALL.base;
    g.fill();
    /* the light stays up and to the left on screen however the ball turns */
    var lx = -0.6 * Math.cos(a) - 0.8 * Math.sin(a),
      ly = 0.6 * Math.sin(a) - 0.8 * Math.cos(a);
    g.save();
    g.scale(lx < 0 ? 1 : -1, ly < 0 ? 1 : -1);
    g.fillStyle = BALL.dark;
    g.beginPath();
    g.moveTo(-len, 0);
    g.bezierCurveTo(-len * 0.84, ry * 1.32, len * 0.84, ry * 1.32, len, 0);
    g.bezierCurveTo(len * 0.58, ry * 0.72, -len * 0.58, ry * 0.72, -len, 0);
    g.fill();
    g.fillStyle = BALL.lite;
    g.beginPath();
    g.moveTo(-len * 0.86, -ry * 0.22);
    g.bezierCurveTo(-len * 0.5, -ry * 1.08, len * 0.38, -ry * 1.1, len * 0.78, -ry * 0.34);
    g.bezierCurveTo(len * 0.3, -ry * 0.66, -len * 0.42, -ry * 0.62, -len * 0.86, -ry * 0.22);
    g.fill();
    if (rx >= 4) {
      g.fillStyle = BALL.shine;
      g.beginPath();
      g.ellipse(-len * 0.38, -ry * 0.6, len * 0.17, ry * 0.11, -0.12, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    /* the laces ride around the ball as it spins; z is how much they face us */
    var th = (roll || 0) + 0.5,
      ly2 = -ry * 0.9 * Math.sin(th),
      z = Math.cos(th);
    if (z > 0.12) {
      var half = len * 0.32 * Math.sqrt(Math.max(0, 1 - (ly2 / ry) * (ly2 / ry)));
      g.globalAlpha *= Math.min(1, (z - 0.12) * 3);
      g.strokeStyle = BALL.lace;
      g.lineCap = 'round';
      g.lineWidth = Math.max(0.8, ry * 0.15);
      g.beginPath();
      g.moveTo(-half, ly2);
      g.lineTo(half, ly2);
      g.stroke();
      if (rx >= 4.5) {
        var tall = ry * 0.24 * z;
        g.lineWidth = Math.max(0.6, ry * 0.09);
        g.beginPath();
        for (var i = 0; i < 5; i++) {
          var sx = -half * 0.8 + (half * 1.6 * i) / 4;
          g.moveTo(sx, ly2 - tall);
          g.lineTo(sx, ly2 + tall);
        }
        g.stroke();
        g.strokeStyle = BALL.stitch;
        g.lineWidth = Math.max(0.4, ry * 0.05);
        g.beginPath();
        g.moveTo(-half, ly2 + ry * 0.1);
        g.lineTo(half, ly2 + ry * 0.1);
        g.stroke();
      }
    }
    ballShape(g, len, ry);
    g.strokeStyle = BALL.line;
    g.lineJoin = 'round';
    g.lineWidth = Math.max(0.7, rx * 0.09);
    g.stroke();
    g.restore();
  }

  /* ── Drawn players ──
     player-sprites.js holds Derek's drawn players: gear in white over one
     layer, skin in another. Each team gets its own sheet with the gear
     multiplied by its kit color. Until the picture has loaded, or where a
     browser can't load it, the shaded minis above stand in. */
  var SPR = window.CapPlayerSprites || null;
  var sprImg = null;
  function spriteImage() {
    if (!SPR || typeof Image === 'undefined') return null;
    if (!sprImg) {
      sprImg = new Image();
      sprImg.src = SPR.src;
    }
    return sprImg.complete && sprImg.naturalWidth ? sprImg : null;
  }
  function tintSheet(img, rgb) {
    var c = document.createElement('canvas');
    var x = c.getContext ? c.getContext('2d') : null;
    if (!x) return null;
    var w = img.naturalWidth,
      h = SPR.skinY;
    c.width = w;
    c.height = h;
    x.drawImage(img, 0, 0, w, h, 0, 0, w, h);
    x.globalCompositeOperation = 'multiply';
    x.fillStyle = 'rgb(' + rgb.join(',') + ')';
    x.fillRect(0, 0, w, h);
    /* multiply paints the clear corners too, so cut back to the gear's shape */
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(img, 0, 0, w, h, 0, 0, w, h);
    x.globalCompositeOperation = 'source-over';
    x.drawImage(img, 0, h, w, h, 0, 0, w, h);
    c._tint = rgb;
    /* Smaller copies, each half the last, made in smooth steps. A player is only a few
       dozen pixels tall, and shrinking the full sheet that far in one go skips pixels
       and looks gritty, so each draw starts from the copy nearest its size. */
    c._mips = [c];
    var m = c;
    while (m.width > 64 && c._mips.length < 4) {
      var n = document.createElement('canvas');
      var nx = n.getContext ? n.getContext('2d') : null;
      if (!nx) break;
      n.width = Math.ceil(m.width / 2);
      n.height = Math.ceil(m.height / 2);
      nx.imageSmoothingEnabled = true;
      nx.imageSmoothingQuality = 'high';
      nx.drawImage(m, 0, 0, m.width, m.height, 0, 0, m.width / 2, m.height / 2);
      n._tint = rgb;
      c._mips.push(n);
      m = n;
    }
    return c;
  }
  /* A standing player is about 2.5 yards tall on screen (r is one yard). */
  var SPR_TALL = 2.5;
  /* pixels per screen point on the canvas being drawn */
  var sprDpr = 1;
  /* Same pose fields as player(), plus front: running toward or away from
     the camera (away: up the field), throwing: the QB about to let it go,
     line: an offensive or defensive lineman, set: a lineman down in his
     stance before the snap, and dive: the tackler leaving his feet. */
  /* poses whose art already has the ball tucked or in hand */
  var SPR_BALL = {
    carry: 1,
    carryRun: 1,
    carryReady: 1,
    fallForward: 1,
    throw: 1,
    catchReach: 1,
    qbUnder: 1,
    qbSnap: 1,
    qbGun: 1,
    qbDrop1: 1,
    qbDrop2: 1,
    qbSet: 1,
    qbWind: 1,
    qbCock: 1,
    qbRotate: 1,
    qbRelease: 1,
    qbFake: 1,
    qbScramble: 1,
    qbRun: 1,
    qbRoll: 1,
    kneel: 1,
  };

  /* The quarterback's moment by moment: the snap, the drop, the set, the four beats of
     the throw and the follow-through, the mesh on a handoff, and a scramble. */
  function qbPose(pose, amp, phase) {
    if (!pose.ball) return pose.afterThrow ? 'qbFollow' : null;
    if (pose.throwT != null) {
      var b = pose.throwT;
      if (b < -0.075) return 'qbWind';
      if (b < -0.05) return 'qbCock';
      if (b < -0.02) return 'qbRotate';
      return 'qbRelease';
    }
    if (pose.handoff) return 'qbFake';
    if (pose.snapping && amp < 0.4) return pose.under ? 'qbSnap' : 'qbGun';
    if (pose.backward && amp > 0.15) return phase > 0 ? 'qbDrop1' : 'qbDrop2';
    if (amp > 0.55) {
      if (pose.front) return pose.away ? 'runBack' : 'runFront';
      if (pose.diag) return 'qbRoll';
      return phase > 0 ? 'qbRun' : 'qbScramble';
    }
    if (amp > 0.15) return phase > 0 ? 'qbDrop1' : 'qbSet';
    return 'qbSet';
  }

  /* q.i: offense 0-4 line, 5 QB, 6 RB, 7-10 receivers; defense (11+) 11-14 line,
     15-17 linebackers, 18-21 defensive backs */
  function roleOf(i) {
    if (i < 5) return 'ol';
    if (i === QB) return 'qb';
    if (i === RB) return 'rb';
    if (i < 11) return 'wr';
    if (i < 15) return 'dl';
    if (i < 18) return 'lb';
    return 'db';
  }

  /* Picks the pose a player is in right now, from his job and the moment in the play. */
  function spritePose(pose) {
    var amp = pose.amp || 0,
      step = pose.step || 0,
      phase = Math.sin(step * 2),
      out = { name: 'side', lift: 0, mirror: (pose.k || 1) < 0, rot: 0 };
    var bob = Math.abs(Math.cos(step * 2)) * 0.12 * amp;
    if (pose.kick != null) {
      /* the approach, the plant, the swing through the ball, the follow-through */
      var d = pose.kick;
      if (d < -0.08) out.name = amp > 0.15 ? 'kApproach' : 'ready';
      else if (d < -0.035) out.name = 'kPlant';
      else if (d < -0.01) out.name = 'kSwing';
      else if (d < 0.02) out.name = 'kContact';
      else if (d < 0.15) out.name = 'kFollow';
      else out.name = 'side';
      if (out.name === 'kApproach') out.lift = bob;
      return out;
    }
    if (pose.dive) {
      /* up off his feet, then laid out on the grass */
      out.name = pose.fall < 0.25 ? 'run' : 'dive';
      out.lift = out.name === 'dive' ? Math.sin(Math.min(1, pose.fall) * Math.PI) * 0.45 : 0.1;
      return out;
    }
    if (pose.fall && pose.ball) {
      out.name = 'fallForward';
      out.rot = (pose.fallDir || 1) * Math.max(0, pose.fall - 0.4) * 0.9;
      return out;
    }
    if (pose.fall) {
      out.rot = (pose.fallDir || 1) * pose.fall * 1.35;
      return out;
    }
    if (pose.holdT != null && pose.holdT < 0.06) {
      /* the holder down on a knee, hands out for the snap, ball on the spot */
      out.name = 'qbUnder';
      return out;
    }
    if (pose.kneel && SPR && SPR.rects.kneel) {
      /* victory formation: the QB down on a knee, ball tucked (Derek's Secure & Rise pose) */
      out.name = 'kneel';
      return out;
    }
    if (pose.presnap) {
      /* down in a three-point stance on the line, crouched and ready elsewhere; a
         shotgun QB stands tall in Derek's 3/4 view waiting for the snap */
      if (pose.line) out.name = 'stance';
      else if (pose.role === 'qb') out.name = pose.under ? 'qbUnder' : SPR && SPR.rects.qbStand ? 'qbStand' : 'ready';
      else out.name = 'ready';
      return out;
    }
    if (pose.role === 'qb' && !pose.holdKick) {
      var qb = qbPose(pose, amp, phase);
      if (qb) {
        out.name = qb;
        if (/Run|Scramble|Roll|Drop/.test(qb)) out.lift = bob * 0.6;
        if (qb === 'runFront' || qb === 'runBack') out.mirror = phase > 0;
        return out;
      }
    }
    if (pose.reach) {
      /* the ball arriving: arms out while it is in the air, hauled in once it lands */
      if (pose.caught) out.name = 'catchReach';
      else out.name = amp > 0.3 && !pose.front ? 'catchSide' : 'catchLow';
      out.lift = 0.15;
      return out;
    }
    if (pose.throwing) {
      out.name = 'throw';
      return out;
    }
    if (pose.line && amp < 0.6) {
      out.name = 'block';
      return out;
    }
    if (pose.ball) {
      /* the ball carrier: tucked and running, cutting toward us, braced for contact */
      if (pose.brace || amp < 0.2) out.name = 'carryReady';
      else if (pose.front) {
        out.name = pose.away ? 'runBack' : 'runFront';
        out.mirror = phase > 0;
      } else if (pose.diag && !pose.away) out.name = 'cut';
      else out.name = phase > 0 ? 'carry' : 'carryRun';
      out.lift = out.name === 'carryReady' ? 0 : bob;
      return out;
    }
    if (amp > 0.15) {
      /* two frames, legs out and legs passing, swapped quickly: a stride */
      if (pose.front) {
        out.name = pose.away ? 'runBack' : 'runFront';
        out.mirror = phase > 0;
      } else if (pose.backward) out.name = amp > 0.5 ? 'side' : 'ready';
      else if (pose.gait != null && SPR && SPR.rects.sprint0) {
        /* Derek's 12-frame sprint, stepped by how far he has run so his feet stay planted */
        out.name = 'sprint' + (Math.floor(pose.gait / SPRINT_YD) % 12);
        return out;
      } else out.name = phase > 0 ? 'run' : 'stride';
      out.lift = bob;
      return out;
    }
    /* standing still: backs and defenders stay in a ready crouch */
    out.name = pose.role === 'ol' || pose.role === 'qb' ? 'side' : 'ready';
    return out;
  }

  /* Yards a runner covers per sprint frame: the planted foot slides back about a
     third of a yard each frame at the size players are drawn, so the cycle moves on
     with the ground under him. Movement and play speed don't change, only the legs.
     A slow jog steps through the frames slowly; at full speed each frame is held
     80 ms, the timing on Derek's sheet, so the legs never flicker. */
  var SPRINT_YD = 0.3,
    SPRINT_MS = 80;
  /* Distance each player has run so far this play, from his path, built once per play
     so a rewind or a skip lands on the same frame. */
  function gaitDist(p, key, t) {
    if (p.liveGait) return p.liveGait[key] || 0;
    var list = key.charAt(0) === 'd' ? p.def : p.off,
      i = key.charAt(0) === 'd' ? +key.slice(1) : +key,
      f = list && list[i];
    if (!f) return null;
    p._gait = p._gait || {};
    var tab = p._gait[key];
    if (!tab) {
      tab = [0];
      var a = f(0),
        cap = (SPRINT_YD / (SPRINT_MS / 1000)) * ((p.dur || 1) / 200);
      for (var j = 1; j <= 200; j++) {
        var b = f(j / 200);
        tab.push(tab[j - 1] + Math.min(cap, Math.hypot(b.x - a.x, b.y - a.y)));
        a = b;
      }
      p._gait[key] = tab;
    }
    var u = clamp(t, 0, 1) * 200,
      j0 = Math.min(199, Math.floor(u));
    return tab[j0] + (tab[j0 + 1] - tab[j0]) * (u - j0);
  }

  function spritePlayer(g, sheet, X, Y, r, pose) {
    var f = (SPR_TALL * r) / SPR.rects.side[3];
    var k = pose.k || 1;
    var o = spritePose(pose);
    var name = SPR.rects[o.name] ? o.name : 'side';
    var rc = SPR.rects[name],
      lift = o.lift * r;
    /* the smallest copy that is still at least as big as the drawing */
    var mips = sheet._mips || [sheet],
      lv = 0;
    /* f is in screen points; a phone or retina screen packs sprDpr pixels into each */
    while (lv + 1 < mips.length && f * sprDpr * (1 << (lv + 1)) <= 1) lv++;
    var src = mips[lv],
      q = 1 / (1 << lv);
    var loose = pose.ball && !SPR_BALL[name] && name !== 'dive';
    if (loose && name === 'runBack') {
      /* running away from the camera: the ball is tucked against his chest,
         right behind his belly, so his back hides it */
      football(g, X, Y - lift - 1.3 * r, 0.3 * r, -Math.PI / 2);
      loose = false;
    }
    g.save();
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.translate(X, Y - lift);
    if (o.rot) g.rotate(o.rot);
    if (o.mirror) g.scale(-1, 1);
    g.drawImage(src, rc[0] * q, rc[1] * q, rc[2] * q, rc[3] * q, (-rc[2] * f) / 2, -rc[3] * f, rc[2] * f, rc[3] * f);
    g.restore();
    if (loose) {
      var down = pose.fall || 0;
      football(
        g,
        X + 0.42 * r * k + down * 0.9 * r * (pose.fallDir || 1),
        Y - lift - 1.15 * r * (1 - down * 0.8),
        0.3 * r,
        0,
      );
    }
  }

  /* ── The broadcast camera ──
     Seen from high above the near sideline, the way a game looks on TV.
     The far sideline is smaller and higher up the screen. Only the drawing
     changes: every play keeps the same paths and timing as before. */
  function Viewer(canvas, teams) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.teams = teams; /* [home, away] each {color, text, abbr} */
    this.kits = [kit(teams[0], true), kit(teams[1], false)];
    var self = this;
    if (SPR && !spriteImage() && sprImg && sprImg.addEventListener) {
      /* redraw once the drawn players arrive */
      sprImg.addEventListener('load', function () {
        if (!self.dead) self.draw();
      });
    }
    this.cam = 50;
    this.state = null;
    this.anim = null;
    this.raf = 0;
    this.resize();
    if (window.visualViewport && window.visualViewport.addEventListener) {
      /* sharpen the picture once a pinch zoom settles */
      this.onZoom = function () {
        clearTimeout(self.zoomWait);
        self.zoomWait = setTimeout(function () {
          if (!self.dead) self.resize();
        }, 150);
      };
      window.visualViewport.addEventListener('resize', this.onZoom);
    }
    /* Pinch the field to zoom the camera in on the football */
    this.zoom = savedZoom();
    this.fx = null;
    this.fy = null;
    this.zoomedAt = 0;
    this.listenZoom();
  }
  var ZOOM_MAX = 6,
    ZOOM_KEY = 'cap_watch_zoom';
  function savedZoom() {
    try {
      var z = parseFloat(window.localStorage.getItem(ZOOM_KEY));
      return z >= 1 ? Math.min(ZOOM_MAX, z) : 1;
    } catch (e) {
      return 1;
    }
  }
  Viewer.prototype.setZoom = function (z) {
    z = clamp(z, 1, ZOOM_MAX);
    if (Math.abs(z - 1) < 0.04) z = 1;
    this.zoom = z;
    this.zoomedAt = Date.now();
    try {
      window.localStorage.setItem(ZOOM_KEY, String(Math.round(z * 100) / 100));
    } catch (e) {
      /* private mode: the zoom just isn't remembered */
    }
    if (!this.raf) this.draw();
  };
  /* True for a moment after a pinch, so lifting the fingers isn't taken as a tap */
  Viewer.prototype.recentZoom = function () {
    return Date.now() - this.zoomedAt < 400;
  };
  Viewer.prototype.listenZoom = function () {
    var c = this.canvas,
      self = this,
      pinch = null;
    if (!c.addEventListener) return;
    /* one finger still scrolls the page; two fingers zoom the camera */
    if (c.style) c.style.touchAction = 'pan-y';
    function gap(ts) {
      return Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY) || 1;
    }
    c.addEventListener(
      'touchstart',
      function (e) {
        if (e.touches.length === 2) {
          pinch = { d: gap(e.touches), z: self.zoom };
          self.zoomedAt = Date.now();
        }
      },
      { passive: true },
    );
    c.addEventListener(
      'touchmove',
      function (e) {
        if (!pinch || e.touches.length !== 2) return;
        if (e.cancelable) e.preventDefault();
        self.setZoom((pinch.z * gap(e.touches)) / pinch.d);
      },
      { passive: false },
    );
    function end(e) {
      if (pinch && e.touches.length < 2) {
        pinch = null;
        self.zoomedAt = Date.now();
      }
    }
    c.addEventListener('touchend', end);
    c.addEventListener('touchcancel', end);
    /* a trackpad pinch on a computer arrives as ctrl + wheel */
    c.addEventListener(
      'wheel',
      function (e) {
        if (!e.ctrlKey) return;
        e.preventDefault();
        self.setZoom(self.zoom * Math.exp(-e.deltaY * 0.01));
      },
      { passive: false },
    );
  };
  var Z_NEAR = 45,
    Z_RATE = 0.62;
  Viewer.prototype.resize = function () {
    var cssW = this.canvas.clientWidth || this.canvas.parentNode.clientWidth || 360;
    var cssH = Math.round(clamp(cssW * 0.62, 230, 380));
    /* pinch zoom on a phone magnifies the page, so draw with more pixels to match */
    var vv = window.visualViewport;
    var zoom = vv && vv.scale > 1 ? vv.scale : 1;
    var dpr = Math.min(6, (window.devicePixelRatio || 1) * zoom);
    if (dpr === this.dpr && cssW === this.W) return this.draw();
    this.canvas.style.height = cssH + 'px';
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.W = cssW;
    this.H = cssH;
    this.dpr = dpr;
    this.span = cssW < 420 ? 40 : cssW < 700 ? 46 : 56; /* yards across the view */
    /* Screen height for each depth: Y = A + B / z */
    var zFar = Z_NEAR + (FIELD_W + 4) * Z_RATE;
    var yNear = cssH - 6,
      yFar = cssH * 0.2;
    this.B = (yNear - yFar) / (1 / Z_NEAR - 1 / zFar);
    this.A = yNear - this.B / Z_NEAR;
    this.F = (cssW / (this.span * 0.78)) * Z_NEAR;
    this.draw();
  };
  /* Field spot (x yards, y yards across) to the screen. s is how many
     pixels one yard takes up at that depth. */
  Viewer.prototype.proj = function (x, y) {
    var z = Z_NEAR + (FIELD_W + 2 - y) * Z_RATE;
    var s = this.F / z;
    return { X: this.W / 2 + (x - this.cam) * s, Y: this.A + this.B / z, s: s };
  };
  Viewer.prototype.aim = function (x) {
    /* the camera may look a little past the end lines to keep the ball in the middle */
    var z = this.zoom || 1,
      half = this.span / 2 / z,
      edge = 10;
    return clamp(x, -10 - edge + half, 110 + edge - half);
  };

  /* Static picture before the next snap. st: {poss, yard, down, togo} or null */
  Viewer.prototype.setState = function (st, opts) {
    this.state = st;
    this.anim = null;
    this.throwing = null;
    this.big = opts && opts.final ? 'Final' : '';
    if (st) this.cam = this.aim(absX(st.poss, st.yard));
    this.draw();
  };

  Viewer.prototype.play = function (entry, speed, done) {
    var p = plan(entry);
    if (!p) return false; /* nothing to act out: the caller moves on */
    var self = this;
    this.cancel();
    this.anim = { p: p, start: 0, t: 0, done: done, speed: speed || 1 };
    this.cam = this.aim(p.x0);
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
    if (!this.anim || this.liveState) return;
    if (this.throwing) {
      this.cancel();
      this.endThrow();
      return;
    }
    this.cancel();
    this.anim.t = 1;
    this.draw();
    var cb = this.anim.done;
    this.anim.done = null;
    if (cb) cb();
  };
  Viewer.prototype.destroy = function () {
    if (this.sfxFlight && window.CapSfx) window.CapSfx.throwEnd();
    if (this.sfxRunning && window.CapSfx) window.CapSfx.runStop();
    if (window.CapSfx && window.CapSfx.playOver) window.CapSfx.playOver();
    this.sfxFlight = null;
    this.sfxRunning = false;
    if (this.liveOff) this.liveOff();
    this.cancel();
    this.anim = null;
    this.dead = true;
    clearTimeout(this.zoomWait);
    if (this.onZoom) window.visualViewport.removeEventListener('resize', this.onZoom);
  };

  /* A thrown ball points along its flight on screen, nose up as it climbs
     and nose down as it drops, and spins about that line. It looks shorter
     when it flies toward or away from the camera. */
  function spinRate(flightSec) {
    return flightSec > 0 ? clamp(3 / flightSec, 5, 12) : 5;
  }
  Viewer.prototype.spiral = function (p, ball, X, Y) {
    var e = 0.01;
    var q = this.proj(ball.x + ball.vx * e, ball.y + ball.vy * e);
    var h1 = ball.h + ball.vh * e;
    var X1 = q.X,
      Y1 = q.Y - (h1 * 3.5 + 1) * q.s - q.s * 0.12;
    var dX = X1 - X,
      dY = Y1 - Y,
      s = this.proj(ball.x, ball.y).s;
    var seen = Math.sqrt(dX * dX + dY * dY),
      real = s * e * Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy + 12.25 * ball.vh * ball.vh);
    return {
      a: seen > 1e-6 ? Math.atan2(dY, dX) : 0,
      /* five turns a second on a long throw; a short, quick throw spins
         up to twelve so it still turns over a few times in the air. Twelve is
         about the most the four spiral views can show without it looking like
         a wobble or spinning backward. */
      roll: ball.tAir * (p ? p.dur : 1) * Math.PI * 2 * spinRate(ball.flight * (p ? p.dur : 1)),
      squash: real > 1e-6 ? clamp(seen / real, 0.62, 1) : 1,
    };
  };

  /* Where the ball is: h is its height (0 on the ground), holder is who
     carries it (an offense index, or 'd' and a defense index) */
  Viewer.prototype.ballAt = function (p, t, offPos, defPos) {
    for (var i = 0; i < p.ball.length; i++) {
      var s = p.ball[i];
      if (t < s.t0 || t > s.t1) continue;
      if (s.holder === 'snap') return { x: p.x0, y: C, h: 0 };
      if (s.rest) {
        if (s.bounce) {
          /* an incomplete pass skips off the turf and dies */
          var u0 = (t - s.t0) / 0.14;
          var uu = Math.min(1, u0);
          return {
            x: s.rest.x + s.bounce * 1.8 * uu,
            y: s.rest.y,
            h: u0 < 1 ? Math.abs(Math.sin(uu * Math.PI * 2)) * 0.3 * (1 - uu) : 0,
            spin: uu * 6,
          };
        }
        return { x: s.rest.x, y: s.rest.y, h: 0 };
      }
      if (s.holder != null) {
        var who = typeof s.holder === 'string' ? defPos[+s.holder.slice(1)] : offPos[s.holder];
        return { x: who.x, y: who.y, h: 0, held: true, holder: s.holder };
      }
      var u = s.t1 === s.t0 ? 1 : (t - s.t0) / (s.t1 - s.t0);
      return {
        x: lerp(s.from.x, s.to.x, u),
        y: lerp(s.from.y, s.to.y, u),
        h: Math.sin(Math.PI * u) * (s.arc || 0),
        air: true,
        spin: u * 9,
        /* a pass flies nose first: how fast it moves per unit of t */
        pass: !!s.pass,
        vx: (s.to.x - s.from.x) / (s.t1 - s.t0 || 1),
        vy: (s.to.y - s.from.y) / (s.t1 - s.t0 || 1),
        vh: (Math.cos(Math.PI * u) * Math.PI * (s.arc || 0)) / (s.t1 - s.t0 || 1),
        tAir: t - s.t0,
        flight: s.t1 - s.t0,
      };
    }
    return { x: p.x0, y: C, h: 0 };
  };

  /* A painted line on the grass from (x1, y1) to (x2, y2) */
  Viewer.prototype.line = function (x1, y1, x2, y2) {
    var a = this.proj(x1, y1),
      b = this.proj(x2, y2);
    var g = this.ctx;
    g.beginPath();
    g.moveTo(a.X, a.Y);
    g.lineTo(b.X, b.Y);
    g.stroke();
  };
  Viewer.prototype.quad = function (x1, y1, x2, y2, fill) {
    var g = this.ctx;
    var a = this.proj(x1, y1),
      b = this.proj(x2, y1),
      c = this.proj(x2, y2),
      d = this.proj(x1, y2);
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(a.X, a.Y);
    g.lineTo(b.X, b.Y);
    g.lineTo(c.X, c.Y);
    g.lineTo(d.X, d.Y);
    g.closePath();
    g.fill();
  };
  /* Text painted flat on the grass, squashed to the camera angle */
  Viewer.prototype.paint = function (txt, x, y, yards, color, alpha) {
    var g = this.ctx;
    var a = this.proj(x, y),
      b = this.proj(x, y + 1);
    var squash = clamp((b.Y - a.Y) / a.s, 0.15, 1);
    g.save();
    g.translate(a.X, a.Y);
    g.scale(1, squash * 1.4);
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.font = '800 ' + Math.max(6, Math.round(yards * a.s)) + 'px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(txt, 0, 0);
    g.restore();
  };

  Viewer.prototype.drawField = function (st) {
    var g = this.ctx,
      W = this.W,
      H = this.H,
      self = this;
    var home = this.teams[0],
      away = this.teams[1];
    var homeRGB = rgbOf(home.color);

    /* Stands behind the far sideline */
    var sky = g.createLinearGradient(0, 0, 0, H * 0.25);
    sky.addColorStop(0, '#0d1118');
    sky.addColorStop(1, '#232c3b');
    g.fillStyle = sky;
    g.fillRect(-W, -H, W * 3, H * 2);
    var left = this.cam - this.span * 1.6,
      right = this.cam + this.span * 1.6;
    for (var row = 0; row < 7; row++) {
      var depth = -4.5 - row * 2.2;
      var step = 0.9;
      for (var cx = Math.floor(left / step) * step; cx < right; cx += step) {
        var hs = hash(row * 1000 + Math.round(cx * 10));
        if (hs % 5 === 0) continue;
        var pt = this.proj(cx + ((hs >> 3) % 5) * 0.1, depth);
        var lift = row * 1.4 * pt.s + 1.2 * pt.s;
        g.fillStyle = hs % 3 === 0 ? tone(homeRGB, 0.15) : hs % 3 === 1 ? '#c9ccd4' : '#5d6678';
        g.globalAlpha = 0.55;
        g.fillRect(pt.X, pt.Y - lift, Math.max(1, pt.s * 0.45), Math.max(1, pt.s * 0.55));
      }
    }
    g.globalAlpha = 1;
    /* The wall in front of the stands */
    var wl = this.proj(-30, -3.2);
    g.fillStyle = tone(homeRGB, -0.35);
    g.fillRect(0, wl.Y - wl.s * 1.1, W, wl.s * 1.1);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(0, wl.Y - wl.s * 1.1, W, Math.max(1, wl.s * 0.12));

    /* Grass beyond the lines, the field stripes and the end zones */
    this.quad(-30, -3.2, 130, FIELD_W + 6, '#2a5f2e');
    for (var x = 0; x < 100; x += 5) this.quad(x, 0, x + 5, FIELD_W, (x / 5) % 2 ? '#357539' : '#2f6b33');
    this.quad(-10, 0, 0, FIELD_W, away.color);
    this.quad(100, 0, 110, FIELD_W, home.color);
    this.paint(away.abbr, -5, C, 4.5, away.text, 0.85);
    this.paint(home.abbr, 105, C, 4.5, home.text, 0.85);

    /* Lines, hashes and numbers */
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 2;
    this.line(-10, 0, 110, 0);
    this.line(-10, FIELD_W, 110, FIELD_W);
    this.line(-10, 0, -10, FIELD_W);
    this.line(110, 0, 110, FIELD_W);
    for (var yl = 0; yl <= 100; yl += 5) {
      g.globalAlpha = yl % 10 ? 0.55 : 0.9;
      g.lineWidth = yl === 0 || yl === 100 ? 2.5 : 1.2;
      this.line(yl, 0, yl, FIELD_W);
    }
    g.globalAlpha = 0.6;
    g.lineWidth = 1;
    for (var hm = 1; hm < 100; hm++) {
      if (Math.abs(hm - this.cam) > this.span * 1.4) continue;
      [0.6, FIELD_W * 0.39, FIELD_W * 0.61, FIELD_W - 0.6].forEach(function (Y) {
        self.line(hm, Y - 0.35, hm, Y + 0.35);
      });
    }
    g.globalAlpha = 1;
    for (var n = 10; n < 100; n += 10) {
      if (Math.abs(n - this.cam) > this.span * 1.4) continue;
      var label = String(n <= 50 ? n : 100 - n);
      this.paint(label, n, FIELD_W * 0.86, 2.2, '#ffffff', 0.75);
      this.paint(label, n, FIELD_W * 0.14, 2.2, '#ffffff', 0.6);
    }

    /* Line of scrimmage and first down line */
    if (st) {
      var lx = absX(st.poss, st.yard);
      g.lineWidth = 2.5;
      g.strokeStyle = '#4ea4ff';
      this.line(lx, 0, lx, FIELD_W);
      if (st.togo && st.yard + st.togo < 100) {
        var fx = absX(st.poss, st.yard + st.togo);
        g.strokeStyle = '#ffd400';
        this.line(fx, 0, fx, FIELD_W);
      }
    }
  };

  /* Goal posts stand up off the end lines */
  Viewer.prototype.drawPosts = function () {
    var g = this.ctx,
      self = this;
    [-10, 110].forEach(function (gx) {
      var base = self.proj(gx, C),
        l = self.proj(gx, C - 3.1),
        r = self.proj(gx, C + 3.1);
      if (base.X < -60 || base.X > self.W + 60) return;
      var bar = 3.3,
        top = 10;
      g.strokeStyle = '#f5d142';
      g.lineCap = 'round';
      g.lineWidth = Math.max(1.5, base.s * 0.2);
      g.beginPath();
      g.moveTo(base.X, base.Y);
      g.lineTo(base.X, base.Y - bar * base.s);
      g.moveTo(l.X, l.Y - bar * l.s);
      g.lineTo(r.X, r.Y - bar * r.s);
      g.moveTo(l.X, l.Y - bar * l.s);
      g.lineTo(l.X, l.Y - top * l.s);
      g.moveTo(r.X, r.Y - bar * r.s);
      g.lineTo(r.X, r.Y - top * r.s);
      g.stroke();
    });
  };

  /* Magnify the picture around the football. The window that shows stays
     inside the normal picture, so near the end zones the ball sits off
     center rather than showing past the end of the field. */
  Viewer.prototype.zoomTo = function (b) {
    var z = this.zoom || 1,
      d = this.dpr || 1;
    sprDpr = d * z;
    if (z === 1 || !b) {
      this.fx = this.fy = null;
      this.win = null;
      this.ctx.setTransform(d, 0, 0, d, 0, 0);
      return;
    }
    var bp = this.proj(b.x, b.y);
    var up = b.air ? (b.h * 3.5 + 1) * bp.s : (b.h || 0) * 3.5 * bp.s;
    var X = bp.X,
      Y = bp.Y - up - bp.s * (b.held ? 1.1 : 0.12); /* a carried ball is up in his arms */
    this.fx = X;
    this.fy = Y;
    var w = this.W / z,
      h = this.H / z;
    /* up into the sky for a high kick, but never below the near sideline */
    var left = clamp(X - w / 2, 0, this.W - w),
      top = clamp(Y - h / 2, -this.H * 0.6, this.H - h);
    this.win = { left: left, top: top, z: z };
    this.ctx.setTransform(d * z, 0, 0, d * z, -left * d * z, -top * d * z);
  };
  Viewer.prototype.draw = function () {
    var g = this.ctx;
    if (!g) return;
    var W = this.W,
      H = this.H,
      self = this;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    sprDpr = this.dpr || 1;
    /* each team's sheet of drawn players, made once the picture is in */
    var img = spriteImage();
    if (img && !this.sheetsMade) {
      this.sheetsMade = true;
      this.kits.forEach(function (kt) {
        kt.sheet = tintSheet(img, kt.jersey);
      });
    }
    var a = this.anim,
      p = a && a.p,
      t = a ? a.t : 0;
    var offPos = null,
      defPos = null,
      ball = null,
      offPrev = null,
      defPrev = null;
    if (p) {
      var tp = Math.max(0, t - 0.02);
      offPos = p.off.map(function (f) {
        return f(t);
      });
      defPos = p.def.map(function (f) {
        return f(t);
      });
      offPrev = p.off.map(function (f) {
        return f(tp);
      });
      defPrev = p.def.map(function (f) {
        return f(tp);
      });
      ball = this.ballAt(p, t, offPos, defPos);
      /* keep the football in the middle of the picture */
      this.cam = this.aim(ball.x);
    }
    var st = p ? { poss: p.poss, yard: p.yard } : this.state;
    if (!p && st) this.cam = this.aim(absX(st.poss, st.yard));
    this.zoomTo(p ? ball : st ? { x: absX(st.poss, st.yard), y: C, h: 0 } : null);
    this.drawField(p ? st : this.state);
    this.drawPosts();

    if (!p && st) {
      var lu = lineup(absX(st.poss, st.yard), st.poss === 1 ? 1 : -1, 'play');
      offPos = lu.off;
      defPos = lu.def;
      ball = { x: absX(st.poss, st.yard), y: C, h: 0 };
      if (this.targets) {
        var tg = this.targetSpots(st);
        offPos[QB] = tg.qb;
        ball = { x: tg.qb.x, y: tg.qb.y, h: 0, held: true, holder: String(QB) };
        tg.spots.forEach(function (sp) {
          offPos[sp.idx] = { x: sp.x, y: sp.y };
          if (sp.cover != null) defPos[sp.cover] = sp.cov;
        });
        defPos.slice(0, 4).forEach(function (q, i) {
          defPos[i] = { x: lerp(q.x, tg.qb.x, 0.45), y: q.y };
        });
        if (this.throwing) ball = this.throwBallAt();
      }
    }
    this.passSound(p, ball);
    this.playSounds(p, t, ball, offPos, offPrev, defPos, defPrev);

    if (offPos) {
      var possIdx = (p || st).poss,
        d = possIdx === 1 ? 1 : -1;
      var offKit = this.kits[possIdx],
        defKit = this.kits[1 - possIdx];
      var OFF_NUMS = [72, 65, 55, 66, 78, 12, 28, 81, 11, 17, 88],
        DEF_NUMS = [97, 93, 91, 99, 54, 52, 50, 24, 21, 31, 33];
      var holder = ball && ball.held ? String(ball.holder) : null;

      /* Who brings the runner down: the nearest chaser when the play ends */
      var tackle = null;
      if (p && p.tackleAt && p.carrier != null) {
        if (p.tackler == null) {
          var chasers = typeof p.carrier === 'string' ? p.off : p.def;
          var best = 1e9;
          p.tackler = 0;
          chasers.forEach(function (f, i) {
            var q = f(p.tackleT);
            var dd = Math.hypot(q.x - p.tackleAt.x, q.y - p.tackleAt.y);
            if (dd < best) {
              best = dd;
              p.tackler = i;
            }
          });
        }
        /* the hit as he goes down (the sack hit on a sack), heard once and only as
           it happens (not when the play is skipped to its end) */
        if (!p.hitHeard && t >= p.tackleT) {
          p.hitHeard = true;
          if (t - p.tackleT < (a && a.pace ? 0.15 : 0.08) && window.CapSfx) {
            window.CapSfx.hit(p.kind === 'sack' ? 'sack' : 'tackle');
            if (p.fumble) window.CapSfx.fumble();
          }
        }
        tackle = {
          carrier: String(p.carrier),
          tackler: (typeof p.carrier === 'string' ? '' : 'd') + p.tackler,
          down: clamp((t - p.tackleT) / 0.05, 0, 1),
          dive: clamp((t - (p.tackleT - 0.06)) / 0.08, 0, 1),
        };
      }
      var carrierPos =
        p && p.carrier != null && t > 0.2
          ? typeof p.carrier === 'string'
            ? defPos[+p.carrier.slice(1)]
            : offPos[p.carrier]
          : null;

      var people = [];
      offPos.forEach(function (pos, i) {
        people.push({
          key: String(i),
          pos: pos,
          prev: offPrev && offPrev[i],
          kt: offKit,
          face: d,
          num: OFF_NUMS[i],
          i: i,
        });
      });
      defPos.forEach(function (pos, i) {
        people.push({
          key: 'd' + i,
          pos: pos,
          prev: defPrev && defPrev[i],
          kt: defKit,
          face: -d,
          num: DEF_NUMS[i],
          i: i + 11,
        });
      });
      /* The tackler launches himself at the runner */
      if (tackle && tackle.dive > 0) {
        var tk = people.filter(function (q) {
          return q.key === tackle.tackler;
        })[0];
        var cr = people.filter(function (q) {
          return q.key === tackle.carrier;
        })[0];
        if (tk && cr) {
          var pull = tackle.dive * 0.55;
          tk.pos = { x: lerp(tk.pos.x, cr.pos.x, pull), y: lerp(tk.pos.y, cr.pos.y, pull) };
        }
      }
      people.forEach(function (q) {
        q.at = self.proj(q.pos.x, q.pos.y);
      });
      people.sort(function (u, v) {
        return u.at.Y - v.at.Y;
      });

      /* A ball on the grass (the snap, a dead incompletion) goes under everyone */
      var ballDrawn = false;
      var drawBall = function () {
        if (!ball || ballDrawn || ball.held) return;
        ballDrawn = true;
        var fadeOut = p && p.fade != null && t > p.fade ? Math.max(0, 1 - (t - p.fade) * 6) : 1;
        if (fadeOut <= 0) return;
        var bp = self.proj(ball.x, ball.y);
        var up = ball.air ? (ball.h * 3.5 + 1) * bp.s : ball.h * 3.5 * bp.s;
        g.globalAlpha = 0.35 * fadeOut;
        g.fillStyle = '#000';
        g.beginPath();
        g.ellipse(bp.X + bp.s * 0.2, bp.Y, Math.max(2, bp.s * 0.35), Math.max(1, bp.s * 0.14), 0, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = fadeOut;
        var bx = bp.X,
          by = bp.Y - up - bp.s * 0.12;
        if (ball.pass) {
          var pose = self.spiral(p, ball, bx, by);
          football(g, bx, by, bp.s * 0.32, pose.a, pose.roll, pose.squash);
        } else football(g, bx, by, bp.s * 0.32, (ball.spin || 0) * 0.35 - 0.3);
        g.globalAlpha = 1;
      };
      if (ball && !ball.air) drawBall();

      var cadence = p ? t * p.dur * Math.PI * 2 * 2.3 : 0;
      people.forEach(function (q) {
        var at = q.at;
        if (at.X < -40 || at.X > W + 40) return;
        var r = Math.max(3.5, at.s * 0.95);
        /* speed and direction from where he was a moment ago */
        var vx = 0,
          vy = 0,
          v = 0;
        if (p && q.prev) {
          var dtSec = Math.max(0.001, (t - Math.max(0, t - 0.02)) * p.dur);
          vx = (q.pos.x - q.prev.x) / dtSec;
          vy = (q.pos.y - q.prev.y) / dtSec;
          v = Math.hypot(q.pos.x - q.prev.x, q.pos.y - q.prev.y) / dtSec;
        }
        /* face the way he runs, but a drop back or a backpedal keeps his eyes on the play,
           and the QB always looks downfield, squared up to his target when he lets it go */
        var vk = vx > 0 ? 1 : -1;
        /* in a live run everyone turns and runs the way he is going, so a chase never looks like a backpedal */
        var liveRun = !!(p && p.liveGait);
        var k =
          Math.abs(vx) > (liveRun ? 1.2 : 4.5) &&
          (vk === q.face || (Math.abs(vx) > (liveRun ? 1.2 : 7.5) && q.i !== QB))
            ? vk
            : q.face;
        if (q.i === QB && p && p.catchBy != null && t <= p.tThrow) {
          var tgt = people.filter(function (z) {
            return z.key === String(p.catchBy);
          })[0];
          if (tgt && Math.abs(tgt.at.X - at.X) > 2) k = tgt.at.X > at.X ? 1 : -1;
          else k = q.face;
        }
        if (q.i === RB && p && p.tKick != null && t > p.tKick - 0.3) k = q.face;
        var lineman = q.i < 5 || (q.i >= 11 && q.i < 15);
        var role = roleOf(q.i);
        var catcher = !!(p && p.catchBy != null && String(p.catchBy) === q.key);
        var throwing = !!(p && p.tThrow != null && holder === q.key && t > p.tThrow - 0.1 && t <= p.tThrow);
        var pose = {
          k: k,
          step: cadence + q.i * 1.7,
          gait: p ? gaitDist(p, q.key, t) + q.i * 0.37 : null,
          amp: clamp(v / 5, 0, 1),
          num: q.num,
          role: role,
          front: Math.abs(vy) > Math.abs(vx) * 1.5,
          diag: Math.abs(vy) > Math.abs(vx) * 0.6,
          away: vy < 0,
          throwing: throwing,
          line: lineman,
          backward: vx * k < -0.6,
          presnap: !p || t < 0.08,
          holdKick: !!(p && p.fgHold && q.i === QB),
          kneel: !!(p && p.kneel && q.i === QB && t > 0.26),
          holdT: p && p.fgHold && q.i === QB && p.tKick != null ? t - p.tKick : null,
          kick: p && p.tKick != null && q.i === RB && t > p.tKick - 0.3 ? t - p.tKick : null,
          ball: holder === q.key,
          under: !!(p && Math.abs(q.pos.x - p.x0) < 2.2),
          snapping: !!(p && t < 0.16),
          throwT: throwing ? t - p.tThrow : null,
          afterThrow: !!(p && p.tThrow != null && q.i === QB && t > p.tThrow && t < p.tThrow + 0.07),
          handoff: !!(
            p &&
            q.i === QB &&
            p.carrier === RB &&
            p.catchBy == null &&
            p.tKick == null &&
            t > 0.15 &&
            t < 0.26
          ),
          brace: !!(p && p.tackleT != null && holder === q.key && t > p.tackleT - 0.05),
          reach: catcher && t > p.tCatch - (p.depth > 15 ? 0.1 : 0.07) && t < p.tCatch + 0.03,
          caught: catcher && t >= p.tCatch,
        };
        if (tackle && q.key === tackle.carrier && tackle.down > 0) {
          pose.fall = tackle.down;
          pose.fallDir = k;
          pose.amp *= 1 - tackle.down;
        }
        if (tackle && q.key === tackle.tackler && tackle.dive > 0) {
          var cp = people.filter(function (z) {
            return z.key === tackle.carrier;
          })[0];
          pose.fall = Math.min(1, tackle.dive * 1.1);
          pose.fallDir = cp && cp.at.X < at.X ? -1 : 1;
          pose.k = pose.fallDir;
          pose.dive = true;
        }
        /* shadow, stretched out once he is on the ground */
        var fl = pose.fall || 0;
        g.fillStyle = 'rgba(0,0,0,0.32)';
        g.beginPath();
        g.ellipse(
          at.X + r * 0.3 + (pose.fallDir || 0) * fl * r * 0.8,
          at.Y + r * 0.04,
          r * (0.7 + fl * 0.6),
          r * 0.26,
          0,
          0,
          Math.PI * 2,
        );
        g.fill();
        if (carrierPos && q.pos === carrierPos) {
          g.strokeStyle = '#ffd400';
          g.lineWidth = Math.max(1.5, r * 0.14);
          g.beginPath();
          g.ellipse(at.X, at.Y, r * 1.15, r * 0.42, 0, 0, Math.PI * 2);
          g.stroke();
        }
        if (q.kt.sheet) spritePlayer(g, q.kt.sheet, at.X, at.Y, r, pose);
        else player(g, at.X, at.Y, r, q.kt, pose);
      });

      /* A ball in the air goes over everyone */
      drawBall();
      if (!p && st && this.targets && !this.throwing) this.drawTargets(st);
    }

    /* A word on how the play ended, drawn at normal size over the zoomed picture */
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    var word = p && t > 0.7 ? p.big || p.text : this.big;
    /* the crowd roars once when the Touchdown banner goes up */
    var tdKey = p || this.throwing;
    if ((word === 'Touchdown' || word === 'Turnover') && tdKey && this.tdHeard !== tdKey) {
      this.tdHeard = tdKey;
      if (window.CapSfx) {
        if (word === 'Touchdown') window.CapSfx.touchdown();
        else window.CapSfx.groan();
      }
    }
    if (word) {
      g.font = '800 ' + Math.round(clamp(W / 16, 16, 30)) + 'px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.strokeText(word.toUpperCase(), W / 2, H * 0.12);
      g.fillStyle = p && p.big === 'Turnover' ? '#ff8a80' : '#fff';
      g.fillText(word.toUpperCase(), W / 2, H * 0.12);
    }
  };

  /* ── Pick your receiver ─────────────────────────────────────
     The picture freezes at the throw: each receiver stands at the spot
     his route takes him, with a ring that shows how open he is. */
  var SLOT_SPOT = {
    WR1: { idx: 7, y: C - 20, cover: 7 },
    WR2: { idx: 8, y: C + 20, cover: 8 },
    WR3: { idx: 9, y: C - 12, cover: 9 },
    TE: { idx: 10, y: C + 6.5, cover: 6 },
    RB: { idx: RB, y: C - 9, cover: 4 },
  };
  function openColor(open) {
    return open >= 0.6 ? '#4ade80' : open >= 0.35 ? '#facc15' : '#f87171';
  }
  Viewer.prototype.showTargets = function (st, targets) {
    this.anim = null;
    this.state = st;
    var fresh = !this.lastPick || this.lastPick.targets !== targets; /* a new pick, not a redraw */
    this.targets = targets && targets.length ? targets : null;
    /* the coach's own pass play: the ball is snapped and the line blocks while he picks */
    if (this.targets && fresh && window.CapSfx) window.CapSfx.snap(30);
    /* kept so the throw can start from this picture once a receiver is picked */
    this.lastPick = this.targets ? { st: st, targets: this.targets } : null;
    this.big = '';
    this.draw();
  };
  /* The pass after a pick that falls incomplete, is picked off or is thrown away:
     the ball leaves the quarterback in the same picture, with no new snap. */
  Viewer.prototype.throwPick = function (entry, speed, done) {
    var a = entry.anim || {},
      lp = this.lastPick;
    if (!lp || this.dead) return false;
    var st = lp.st,
      d = st.poss === 1 ? 1 : -1;
    this.targets = lp.targets;
    var tg = this.targetSpots(st);
    var spot = null;
    tg.spots.forEach(function (sp, i) {
      if (lp.targets[i] && lp.targets[i].slot === a.slot) spot = sp;
    });
    var from = { x: tg.qb.x, y: tg.qb.y },
      to,
      after = null;
    if (a.away || !spot) {
      /* out over the sideline, nowhere near anyone */
      to = { x: from.x + d * 10, y: from.y < C ? -3 : FIELD_W + 3 };
    } else if (a.type === 'int') {
      to = { x: spot.cov.x, y: spot.cov.y };
      after = { holder: 'd' + spot.cover };
    } else if (a.type === 'pass') {
      /* caught, in the end zone */
      to = { x: spot.x, y: spot.y };
      after = { holder: String(spot.idx) };
    } else {
      to = { x: spot.x + d * 2.5, y: spot.y + (spot.y < C ? -1.2 : 1.2) };
      after = { bounce: d };
    }
    var flight = clamp(0.35 + Math.hypot(to.x - from.x, to.y - from.y) / 45, 0.4, 1.1);
    var total = flight + 0.7;
    var self = this;
    this.cancel();
    this.state = st;
    this.throwing = { from: from, to: to, flight: flight, after: after, t: 0, speed: speed || 1 };
    this.anim = { throwPick: true, done: done };
    var start = 0;
    function frame(now) {
      if (self.dead || !self.throwing || !self.anim || !self.anim.throwPick) return;
      if (!start) start = now;
      var t = ((now - start) / 1000) * (speed || 1);
      self.throwing.t = t;
      if (entry.kind === 'td' && t >= flight) self.big = 'Touchdown';
      self.draw();
      if (t >= total) {
        self.raf = 0;
        self.endThrow();
        return;
      }
      self.raf = window.requestAnimationFrame(frame);
    }
    this.raf = window.requestAnimationFrame(frame);
    return true;
  };
  Viewer.prototype.endThrow = function () {
    var cb = this.anim && this.anim.done;
    if (window.CapSfx && window.CapSfx.playOver) window.CapSfx.playOver();
    this.throwing = null;
    this.targets = null;
    this.lastPick = null;
    this.anim = null;
    if (cb) cb();
  };
  /* The whoosh starts when a pass leaves the hand and lasts as long as the ball is in
     the air; the smack plays when someone catches it. A jump to the end of the play
     stops the whoosh with no catch. */
  Viewer.prototype.passSound = function (p, ball) {
    var S = window.CapSfx;
    if (!S) return;
    var key = p || this.throwing,
      f = this.sfxFlight;
    if (key && ball && ball.air && ball.pass) {
      var a = this.anim || {};
      var scale =
        this.throwing && !p ? 1 / (this.throwing.speed || 1) : a.pace ? 1 / a.pace : (p.dur || 1) / (a.speed || 1);
      var sec = ball.flight * scale,
        gone = ball.tAir * scale;
      if (!f || f.key !== key || f.flight !== ball.flight) {
        this.sfxFlight = f = { key: key, flight: ball.flight, sec: sec, seen: gone };
        S.throwStart(sec, gone);
      }
      f.seen = gone;
      return;
    }
    if (!f) return;
    this.sfxFlight = null;
    var natural = f.key === key && f.seen >= f.sec * 0.7;
    if (natural && ball && ball.held) S.caught(String(ball.holder).charAt(0) === 'd');
    else if (natural && ball && !ball.held) S.incomplete();
    else S.throwEnd();
  };
  /* The rest of a play's sounds, each heard once, only as it happens: the snap, the
     boot on a kick, the field goal result, the whistle (and a first down), and the
     cleats while the ball carrier runs. */
  Viewer.prototype.playSounds = function (p, t, ball, offPos, offPrev, defPos, defPrev) {
    var S = window.CapSfx;
    if (!S) return;
    var a = this.anim || {};
    var running = false;
    if (p) {
      var late = a.pace ? 0.2 : 0.06;
      var SNAPS = { run: 1, pass: 1, incomplete: 1, int: 1, sack: 1, scramble: 1, kneel: 1 };
      if (SNAPS[p.kind] && !p.sfxSnap) {
        p.sfxSnap = true;
        if (t < 0.12) S.snap();
      }
      if (p.tKick != null && !p.sfxKick && t >= p.tKick) {
        p.sfxKick = true;
        if (t - p.tKick < late) S.kick(p.kind === 'punt');
      }
      if (p.fgHold && !p.sfxFg && t >= 0.8) {
        p.sfxFg = true;
        if (t < 0.8 + late) S.fieldGoal(p.good);
      }
      var dead = p.tackleAt ? p.tackleT + (a.pace ? 0.25 : 0.08) : p.kind === 'incomplete' ? p.tCatch + 0.15 : null;
      /* the linemen stop when the play is over, whistle or not (a touchdown, a kick) */
      if (p.sfxSnap && !p.sfxLineOver && !a.pace && t >= 0.97) {
        p.sfxLineOver = true;
        S.playOver();
      }
      if (dead != null && !p.sfxDead && t >= dead) {
        p.sfxDead = true;
        if (t - dead < late) {
          S.whistle();
          if (p.firstDown) S.firstDown();
        }
      }
      /* cleats: the man with the ball is moving at a run */
      var who = ball && ball.held && ball.holder != null ? String(ball.holder) : null;
      if (who && offPrev && defPrev && t < p.tackleT && !(p.tThrow != null && t <= p.tThrow)) {
        var isDef = who.charAt(0) === 'd',
          i = +(isDef ? who.slice(1) : who),
          now = (isDef ? defPos : offPos)[i],
          was = (isDef ? defPrev : offPrev)[i];
        if (now && was) {
          var step = a.pace ? 0.02 : 0.02 * (p.dur || 1);
          running = Math.hypot(now.x - was.x, now.y - was.y) / step > 3;
        }
      }
    }
    if (running !== !!this.sfxRunning) {
      this.sfxRunning = running;
      if (running) S.runStart();
      else S.runStop();
    }
  };
  /* Where the ball is during that throw */
  Viewer.prototype.throwBallAt = function () {
    var w = this.throwing,
      t = w.t;
    if (t < w.flight) {
      var u = t / w.flight;
      return {
        x: lerp(w.from.x, w.to.x, u),
        y: lerp(w.from.y, w.to.y, u),
        h: Math.sin(Math.PI * u) * 0.8,
        air: true,
        spin: u * 9,
        pass: true,
        vx: (w.to.x - w.from.x) / w.flight,
        vy: (w.to.y - w.from.y) / w.flight,
        vh: (Math.cos(Math.PI * u) * Math.PI * 0.8) / w.flight,
        tAir: t,
        flight: w.flight,
      };
    }
    if (w.after && w.after.holder) return { x: w.to.x, y: w.to.y, h: 0, held: true, holder: w.after.holder };
    if (w.after && w.after.bounce) {
      var uu = Math.min(1, (t - w.flight) / 0.14);
      return {
        x: w.to.x + w.after.bounce * 1.8 * uu,
        y: w.to.y,
        h: Math.abs(Math.sin(uu * Math.PI * 2)) * 0.3 * (1 - uu),
        spin: uu * 6,
      };
    }
    return { x: w.to.x, y: w.to.y, h: 0 };
  };
  Viewer.prototype.clearTargets = function () {
    this.targets = null;
    this.draw();
  };
  Viewer.prototype.targetSpots = function (st) {
    var x0 = absX(st.poss, st.yard),
      d = st.poss === 1 ? 1 : -1;
    var spots = [];
    (this.targets || []).forEach(function (t, n) {
      var sl = SLOT_SPOT[t.slot];
      if (!sl) return;
      var x = clamp(x0 + d * Math.max(t.air, -2), -9, 109);
      var y = clamp(sl.y, 2, FIELD_W - 2);
      /* his defender is close when he is covered, a few steps off when open */
      var gapY = 1 + t.open * 5;
      spots.push({
        n: n,
        idx: sl.idx,
        x: x,
        y: y,
        open: t.open,
        cover: sl.cover,
        cov: { x: x + d * (0.6 + t.open * 2.5), y: clamp(y + (y < C ? gapY : -gapY), 1, FIELD_W - 1) },
      });
    });
    return { spots: spots, qb: { x: x0 - d * 6, y: C } };
  };
  Viewer.prototype.drawTargets = function (st) {
    var g = this.ctx,
      self = this;
    this.targetSpots(st).spots.forEach(function (sp) {
      var at = self.proj(sp.x, sp.y);
      var r = Math.max(3.5, at.s * 0.95);
      g.strokeStyle = openColor(sp.open);
      g.lineWidth = Math.max(2, r * 0.22);
      g.beginPath();
      g.ellipse(at.X, at.Y, r * 1.6, r * 0.6, 0, 0, Math.PI * 2);
      g.stroke();
      var ly = at.Y - r * 3.3;
      g.fillStyle = openColor(sp.open);
      g.beginPath();
      g.arc(at.X, ly, Math.max(7, r * 0.75), 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#111';
      g.font = '800 ' + Math.round(Math.max(9, r * 0.95)) + 'px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(sp.n + 1), at.X, ly + 0.5);
    });
  };
  /* Which receiver a tap on the picture landed on, or null */
  Viewer.prototype.pickAt = function (clientX, clientY) {
    if (!this.targets || !this.state || !this.canvas.getBoundingClientRect) return null;
    var rc = this.canvas.getBoundingClientRect();
    var w = this.win;
    var px = clientX - rc.left,
      py = clientY - rc.top;
    if (w) {
      px = px / w.z + w.left;
      py = py / w.z + w.top;
    }
    var best = null,
      bd = 1e9,
      self = this;
    this.targetSpots(this.state).spots.forEach(function (sp) {
      var at = self.proj(sp.x, sp.y);
      var dd = Math.hypot(at.X - px, at.Y - at.s * 1.5 - py);
      if (dd < bd) {
        bd = dd;
        best = sp.n;
      }
    });
    return bd < Math.max(36, this.W / 8) ? best : null;
  };

  /* ── Run with the ball ──────────────────────────────────────
     After a catch or a handoff the user steers the ball carrier: he runs
     downfield on his own, a finger held on the field pulls him toward
     that spot across the field, and a quick tap jukes. The nearest
     defenders chase him at speeds from their ratings; when one reaches
     him, his break-tackle rating against the defender's tackling decides
     whether he slips free. All in yards and seconds. */
  var DEF_SLOT = { dl: [0, 1, 2, 3], lb: [4, 5, 6], cb: [7, 8], s: [9, 10] };
  function liveSim(info, st, rng) {
    rng = rng || Math.random;
    var d = st.poss === 1 ? 1 : -1;
    var x0 = absX(st.poss, st.yard);
    var goalX = absX(st.poss, 100);
    var c = info.carrier;
    var catchKind = info.kind === 'catch';
    var slot = catchKind ? info.slot : null;
    var cIdx = catchKind ? (SLOT_SPOT[slot] || SLOT_SPOT.WR1).idx : c.pos === 'QB' ? QB : RB;
    var startX = catchKind ? x0 + d * info.air : x0;
    var lu = lineup(x0, d, 'play');
    var off = lu.off.map(function (q) {
      return { x: q.x, y: q.y, vx: 0, vy: 0, gait: 0 };
    });
    var def = lu.def.map(function (q) {
      return { x: q.x, y: q.y, vx: 0, vy: 0, gait: 0, on: false };
    });
    function speedOf(spd) {
      return 5.6 + (clamp(spd, 30, 99) - 60) * 0.075;
    }
    /* who is who on defense */
    var used = { dl: 0, lb: 0, cb: 0, s: 0 };
    (info.defenders || []).forEach(function (dd) {
      var list = DEF_SLOT[dd.role];
      if (!list) return;
      var i = list[used[dd.role]++];
      if (i == null) return;
      var q = def[i];
      q.on = true;
      q.id = dd.id;
      q.vmax = speedOf(dd.spd);
      q.acc = 7 + (clamp(dd.acc, 30, 99) - 60) * 0.12;
      q.tkl = dd.tkl;
      q.react = 0.12 + rng() * 0.3 + (dd.role === 's' ? 0.15 : 0);
      q.stun = 0;
    });
    var car = off[cIdx];
    var sweepSide = 0;
    car.vmax = speedOf(c.spd) * (c.pos === 'QB' ? 0.95 : 1);
    car.acc = 8 + (clamp(c.acc, 30, 99) - 60) * 0.14;
    car.lat = 3.2 + (clamp(c.agi, 30, 99) - 60) * 0.07;
    if (catchKind) {
      var sl = SLOT_SPOT[slot] || SLOT_SPOT.WR1;
      car.x = startX;
      car.y = clamp(sl.y, 2, FIELD_W - 2);
      car.vx = d * car.vmax * 0.8;
      off[QB] = { x: x0 - d * 6, y: C, vx: 0, vy: 0, gait: 0 };
      /* the other receivers are downfield on their routes */
      [7, 8, 9, 10].forEach(function (i) {
        if (i === cIdx) return;
        off[i].x = x0 + d * (4 + rng() * 10);
      });
      /* By the time the ball arrives the defense has closed on him: his own
         man as close as the coverage was tight, the rest rallying from
         around the catch, closer on a deep ball where the safeties sit. */
      var open = info.open != null ? info.open : 0.5;
      var deepBall = info.air >= 16;
      function around(q, rMin, rMax, aMin, aMax) {
        var r = rMin + rng() * (rMax - rMin);
        var a = ((aMin + rng() * (aMax - aMin)) * Math.PI) / 180;
        q.x = car.x + d * Math.cos(a) * r;
        q.y = clamp(car.y + Math.sin(a) * r * (rng() < 0.5 ? -1 : 1), 0.5, FIELD_W - 0.5);
      }
      def.forEach(function (q, i) {
        if (i === sl.cover) {
          q.x = car.x + d * (0.6 + open * 3.5);
          q.y = clamp(car.y + (car.y < C ? 1 : -1) * (0.4 + open * 2.5), 0.5, FIELD_W - 0.5);
        } else if (i < 4) {
          q.x = x0 - d * 2; /* the pass rush is back by the quarterback */
          q.y = C + (i - 1.5) * 3;
        } else if (i < 7) around(q, 4 + open * 3, 9 + open * 4, 100, 170); /* underneath, coming from behind */
        else if (i < 9) around(q, 6 + open * 4, 14 + open * 6, 20, 120);
        else around(q, deepBall ? 3 + open * 4 : 7 + open * 4, deepBall ? 9 + open * 6 : 15 + open * 6, 0, 70);
        q.react = Math.min(q.react, 0.2);
      });
    } else {
      var scramble = info.kind === 'scramble';
      var sweep = scramble || info.lane === 'out'; /* a scramble rolls out to the edge like an outside run */
      car.x = x0 - d * (scramble ? 6 : 3.5);
      car.y = C;
      if (sweep) {
        /* an outside run: he heads for the edge on his own, then it's yours */
        sweepSide = rng() < 0.5 ? -1 : 1;
        car.y = C + sweepSide * 0.8;
      }
      car.vx = d * car.vmax * (scramble ? 0.25 : 0.6); /* takes the handoff on the move */
      if (cIdx !== QB) off[QB] = { x: x0 - d * 3, y: C, vx: 0, vy: 0, gait: 0 };
      /* the line holds its blocks for a while; a better line holds longer */
      var block = info.block != null ? info.block : 0.5;
      if (scramble) {
        /* the pocket is breaking down and the coverage has dropped deep */
        off[RB] = { x: x0 - d * 2, y: C + 3, vx: 0, vy: 0, gait: 0 };
        [7, 8, 9, 10].forEach(function (i) {
          off[i].x = x0 + d * (6 + rng() * 12); /* still out on their routes */
        });
        def.forEach(function (q, i) {
          if (i < 4) q.blocked = 0.2 + block * 0.8 + rng() * 0.3;
          else {
            q.blocked = 0;
            q.react = 0.35 + rng() * 0.35; /* eyes on the receivers until he runs */
            q.x = x0 + d * (i < 7 ? 5 + rng() * 3 : i < 9 ? 8 + rng() * 4 : 14 + rng() * 6);
          }
        });
      } else
        def.forEach(function (q, i) {
          if (i < 4) {
            q.blocked = 0.6 + block * 1.6 + rng() * 0.6;
            if (rng() > block * 1.3) q.blocked *= 0.45; /* this one gets off his block */
          } else if (i < 7) {
            q.blocked = rng() < block ? 0.5 + rng() * 0.8 : 0; /* a lineman climbs to him */
            q.react = 0.35 + rng() * 0.3; /* he reads run first */
          } else q.blocked = 0;
        });
    }
    var sim = {
      sweep: sweepSide ? { side: sweepSide } : null,
      d: d,
      x0: x0,
      startX: startX,
      cIdx: cIdx,
      off: off,
      def: def,
      t: 0,
      over: false,
      result: null,
      juke: 0,
      jukeCd: 0,
      jukeDir: 0,
      flight: catchKind ? 0.35 + Math.max(0, info.air) * 0.022 : 0,
      ballFrom: catchKind ? { x: off[QB].x, y: off[QB].y } : null,
      broken: 0,
    };
    function end(oob, td, tackler) {
      sim.over = true;
      var x = td ? goalX : car.x + (oob || td ? 0 : d * 0.6); /* falls forward */
      sim.result = {
        yards: Math.round((x - startX) * d),
        oob: !!oob,
        td: !!td,
        tackler: tackler != null ? tackler.id : null,
        tacklerIdx: tackler != null ? def.indexOf(tackler) : null,
      };
    }
    sim.juke = function () {
      if (sim.over || sim.jukeCd > 0 || sim.t < sim.flight) return false;
      /* juke away from the closest defender */
      var near = null,
        nd = 1e9;
      def.forEach(function (q) {
        if (!q.on) return;
        var dd = Math.hypot(q.x - car.x, q.y - car.y);
        if (dd < nd) {
          nd = dd;
          near = q;
        }
      });
      sim.jukeDir = near ? (near.y > car.y ? -1 : 1) : 1;
      if (car.y < 4) sim.jukeDir = 1;
      if (car.y > FIELD_W - 4) sim.jukeDir = -1;
      sim.jukeT = 0.28;
      /* a juke takes a moment to reset, so it has to be timed, not tapped over and over */
      sim.jukeCd = 2 - (clamp(c.agi, 30, 99) - 60) * 0.015;
      return true;
    };
    sim.step = function (dt, steerY) {
      if (sim.over) return;
      sim.t += dt;
      /* while the ball is in the air the defense breaks on it */
      var inAir = sim.t < sim.flight;
      if (!inAir) sim.runCarrier(dt, steerY);
      if (sim.over) return;
      sim.runDefense(dt, inAir);
      if (sim.t > 20) end(false, false, null);
    };
    sim.runCarrier = function (dt, steerY) {
      sim.jukeCd = Math.max(0, sim.jukeCd - dt);
      sim.jukeT = Math.max(0, (sim.jukeT || 0) - dt);
      if (sim.sweep) {
        /* outside run: he bends toward the sideline behind the line until he is
           clear of the tackles, then the finger takes over */
        if (Math.abs(car.y - C) >= 6.5 || (car.x - x0) * d > 1.5) sim.sweep = null;
        else steerY = { x: x0 + d * 0.5, y: C + sim.sweep.side * 10 };
      }
      /* he cannot change direction in an instant: how fast depends on his agility */
      var cut = (sim.jukeT > 0 ? 30 : 10) + (clamp(c.agi, 30, 99) - 60) * 0.15;
      var wantX, wantY;
      if (steerY != null && typeof steerY === 'object' && sim.jukeT <= 0) {
        /* the finger is a spot on the field: he runs at it, cutbacks included */
        var gx = steerY.x - car.x,
          gy = steerY.y - car.y,
          gn = Math.hypot(gx, gy);
        var pace = gn < 1 ? gn : 1; /* eases up as he reaches it */
        wantX = gn > 0.01 ? (gx / gn) * car.vmax * pace : 0;
        wantY = gn > 0.01 ? (gy / gn) * car.vmax * pace : 0;
        car.vy += clamp(wantY - car.vy, -cut * dt, cut * dt);
        var turn = Math.max(car.acc, cut * 0.8); /* braking to cut back */
        car.vx += clamp(wantX - car.vx, -turn * dt, turn * dt);
      } else {
        /* no finger: he keeps running downfield */
        var lat = 0;
        if (sim.jukeT > 0) lat = sim.jukeDir * (car.lat + 2);
        else if (typeof steerY === 'number') lat = clamp((steerY - car.y) * 3, -car.lat, car.lat);
        car.vy += clamp(lat - car.vy, -cut * dt, cut * dt);
        var fwd = Math.sqrt(Math.max(0, car.vmax * car.vmax - car.vy * car.vy));
        car.vx += clamp(d * fwd - car.vx, -car.acc * dt, car.acc * dt);
      }
      car.x += car.vx * dt;
      car.y += car.vy * dt;
      car.gait += Math.hypot(car.vx, car.vy) * dt;
      if (car.y < 0.25 || car.y > FIELD_W - 0.25) return end(true, false, null);
      if ((car.x - goalX) * d >= 0) return end(false, true, null);
      /* run back through his own end zone: down there for a safety */
      if ((car.x - (goalX - d * 100)) * d <= -1) return end(false, false, null);
    };
    sim.runDefense = function (dt, inAir) {
      /* blockers ride the defenders they are blocking */
      off.forEach(function (q, i) {
        if (i === cIdx || i === QB) return;
        if (i < 5) {
          var dl = def[i < 4 ? i : 3];
          if (dl && dl.blocked > sim.t) {
            q.x = dl.x - d * 0.9;
            q.y = dl.y;
          }
        } else if (i > 6) {
          q.vx = d * 3;
          q.x += q.vx * dt;
          q.gait += 3 * dt;
        }
      });
      /* defenders: chase the spot he is running to */
      var hit = null;
      var swarm = 0;
      def.forEach(function (q) {
        if (!q.on) return;
        if (q.stun > 0) {
          q.stun -= dt;
          q.vx *= 0.9;
          q.vy *= 0.9;
        } else if (q.blocked && q.blocked > sim.t) {
          q.vx = 0;
          q.vy = 0;
        } else if (sim.t > q.react) {
          /* run to where he will meet the carrier: the earliest time T
             that the carrier, holding his course, is vmax * T away */
          var rx = car.x - q.x,
            ry = car.y - q.y;
          var A = car.vx * car.vx + car.vy * car.vy - q.vmax * q.vmax,
            Bq = 2 * (rx * car.vx + ry * car.vy),
            Cq = rx * rx + ry * ry;
          var T = 0;
          if (Math.abs(A) < 1e-6) T = Bq < 0 ? -Cq / Bq : 0;
          else {
            var disc = Bq * Bq - 4 * A * Cq;
            if (disc >= 0) {
              var r1 = (-Bq - Math.sqrt(disc)) / (2 * A),
                r2 = (-Bq + Math.sqrt(disc)) / (2 * A);
              T = Math.min(r1 > 0 ? r1 : 1e9, r2 > 0 ? r2 : 1e9);
              if (T > 1e8) T = 0;
            }
          }
          T = clamp(T, 0, 1.5);
          if (rx * rx + ry * ry < 16) T = 0.12; /* close: go straight at him */
          /* half way between where he is and where he is going, so a cutback still finds him */
          var tx = car.x + car.vx * T * 0.6,
            ty = car.y + car.vy * T * 0.5;
          var dx = tx - q.x,
            dy = ty - q.y,
            dn = Math.hypot(dx, dy) || 1;
          q.vx += clamp((dx / dn) * q.vmax - q.vx, -q.acc * dt, q.acc * dt);
          q.vy += clamp((dy / dn) * q.vmax - q.vy, -q.acc * dt, q.acc * dt);
        }
        q.x += q.vx * dt;
        q.y = clamp(q.y + q.vy * dt, 0.3, FIELD_W - 0.3);
        q.gait += Math.hypot(q.vx, q.vy) * dt;
        var dd = Math.hypot(car.x - q.x, car.y - q.y);
        if (dd < 2.2 && q.stun <= 0) swarm++;
        /* a blocked defender can still reach out and grab him if he runs right past */
        var held = q.blocked > sim.t;
        var reach = held ? TACKLE_R * 0.65 : TACKLE_R;
        if (dd < reach && q.stun <= 0 && (!hit || dd < hit.dd)) hit = { q: q, dd: dd, arm: held };
      });
      if (hit && !inAir) {
        var jukeOn = sim.jukeT > 0 || sim.t - (sim.lastJuke || -9) < 0.4;
        var pBreak = 0.14 + (c.brk - hit.q.tkl) * 0.008 - (swarm - 1) * 0.12;
        if (jukeOn) pBreak += 0.14 + (c.elu - 60) * 0.005;
        if (hit.arm) pBreak += 0.3; /* only an arm free */
        if (rng() < clamp(pBreak, 0.03, hit.arm ? 0.8 : 0.55)) {
          hit.q.stun = 0.6;
          /* he stumbles to a stop rather than bouncing backwards */
          hit.q.vx *= 0.2;
          hit.q.vy *= 0.2;
          car.vx *= 0.7;
          sim.broken++;
        } else end(false, false, hit.q);
      }
    };
    var jk = sim.juke;
    sim.juke = function () {
      var ok = jk();
      if (ok) sim.lastJuke = sim.t;
      return ok;
    };
    return sim;
  }

  var LIVE_PACE = 0.8;
  /* how close a defender has to get to wrap him up, in yards */
  var TACKLE_R = 1.4;
  /* A spot on the picture (CSS pixels on the canvas) back to the field */
  Viewer.prototype.fieldAt = function (sx, sy) {
    var w = this.win;
    if (w) {
      sx = sx / w.z + w.left;
      sy = sy / w.z + w.top;
    }
    var z = this.B / Math.max(1, sy - this.A);
    var y = clamp(FIELD_W + 2 - (z - Z_NEAR) / Z_RATE, 0, FIELD_W);
    z = Z_NEAR + (FIELD_W + 2 - y) * Z_RATE;
    var s = this.F / z;
    return { x: this.cam + (sx - this.W / 2) / s, y: y };
  };
  /* Plays the run out on the picture: a finger on the field steers. done(result). */
  Viewer.prototype.live = function (info, st, done) {
    if (info && info.kind === 'run' && window.CapSfx) window.CapSfx.snap();
    this.cancel();
    this.targets = null;
    this.lastPick = null;
    this.throwing = null;
    this.state = st;
    var self = this;
    var sim = liveSim(info, st);
    var keyOf = function (i, isDef) {
      return (isDef ? 'd' : '') + i;
    };
    var P = {
      poss: st.poss,
      d: sim.d,
      x0: sim.x0,
      yard: st.yard,
      dur: 1,
      liveGait: {},
      off: sim.off.map(function (q, i) {
        return function (tt) {
          return tt >= P._t ? { x: q.x, y: q.y } : { x: q.x - q.vx * 0.02, y: q.y - q.vy * 0.02 };
        };
      }),
      def: sim.def.map(function (q) {
        return function (tt) {
          return tt >= P._t ? { x: q.x, y: q.y } : { x: q.x - q.vx * 0.02, y: q.y - q.vy * 0.02 };
        };
      }),
      ball: [],
      carrier: sim.cIdx,
      catchBy: info.kind === 'catch' ? sim.cIdx : null,
      tThrow: info.kind === 'catch' ? 0.001 : null,
      tCatch: sim.flight,
      depth: info.air || 0,
      tKick: null,
      tackleAt: null,
      tackleT: null,
      text: '',
      big: '',
      _t: 0,
    };
    var car = sim.off[sim.cIdx];
    if (info.kind === 'catch')
      P.ball.push({
        t0: 0,
        t1: sim.flight,
        from: sim.ballFrom,
        to: { x: car.x, y: car.y },
        arc: Math.min(1.6, 0.3 + Math.max(0, info.air) * 0.05),
        pass: true,
      });
    P.ball.push({ t0: sim.flight, t1: 1e9, holder: sim.cIdx });
    this.liveState = { sim: sim };
    this.anim = { p: P, t: 0, speed: 1, pace: LIVE_PACE };
    var last = 0,
      endAt = null;
    function frame(now) {
      if (self.dead || !self.anim || self.anim.p !== P) return;
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      if (!sim.over) {
        /* small steps keep the chase steady on a slow phone */
        /* a touch of slow motion gives a thumb time to steer */
        var sdt = dt * LIVE_PACE;
        var n = Math.ceil(sdt / 0.01);
        var aim = self.liveSteer ? self.fieldAt(self.liveSteer.sx, self.liveSteer.sy) : null;
        for (var k = 0; k < n; k++) sim.step(sdt / n, aim);
      }
      P._t = sim.t;
      self.anim.t = sim.t;
      sim.off.forEach(function (q, i) {
        P.liveGait[keyOf(i)] = q.gait;
      });
      sim.def.forEach(function (q, i) {
        P.liveGait[keyOf(i, true)] = q.gait;
      });
      if (sim.over && endAt == null) {
        endAt = sim.t;
        var r = sim.result;
        if (r.tacklerIdx != null) {
          P.tackleAt = { x: car.x, y: car.y };
          P.tackleT = sim.t;
          P.tackler = r.tacklerIdx;
        }
        P.big = r.td ? 'Touchdown' : '';
        P.text = r.td ? '' : r.oob ? 'Out of bounds' : '';
      }
      if (endAt != null) {
        /* the clock in the picture keeps going so the tackle plays out */
        sim.t += dt;
        P._t = sim.t;
        self.anim.t = sim.t;
      }
      self.draw();
      if (endAt != null && sim.t - endAt > 0.8) {
        self.raf = 0;
        self.endLive();
        if (done) done(sim.result);
        return;
      }
      self.raf = window.requestAnimationFrame(frame);
    }
    this.listenLive();
    this.raf = window.requestAnimationFrame(frame);
    return sim;
  };
  Viewer.prototype.endLive = function () {
    var c = this.canvas;
    if (window.CapSfx && window.CapSfx.playOver) window.CapSfx.playOver();
    if (this.liveOff) this.liveOff();
    this.liveOff = null;
    this.liveSteer = null;
    this.liveState = null;
    if (c.style) c.style.touchAction = 'pan-y';
    this.anim = null;
  };
  /* Finger or mouse on the picture: drag to steer him to that spot, a quick tap to juke */
  Viewer.prototype.listenLive = function () {
    var c = this.canvas,
      self = this;
    if (!c.addEventListener) return;
    if (c.style) c.style.touchAction = 'none';
    var down = null;
    /* kept as a spot on the screen, so a still finger stays ahead of him as the camera follows */
    function spot(e) {
      var rc = c.getBoundingClientRect();
      return { sx: e.clientX - rc.left, sy: e.clientY - rc.top };
    }
    function onDown(e) {
      down = { t: Date.now(), x: e.clientX, y: e.clientY };
      self.liveSteer = spot(e);
      if (c.setPointerCapture && e.pointerId != null) {
        try {
          c.setPointerCapture(e.pointerId);
        } catch (err) {
          /* not every browser allows it */
        }
      }
      if (e.cancelable) e.preventDefault();
    }
    function onMove(e) {
      if (!down) return;
      self.liveSteer = spot(e);
      if (e.cancelable) e.preventDefault();
    }
    function onUp(e) {
      if (down && Date.now() - down.t < 220 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 14) {
        if (self.liveState && self.liveState.sim.juke() && window.CapSfx) window.CapSfx.juke();
      }
      down = null;
      self.liveSteer = null;
    }
    c.addEventListener('pointerdown', onDown);
    c.addEventListener('pointermove', onMove);
    c.addEventListener('pointerup', onUp);
    c.addEventListener('pointercancel', onUp);
    this.liveOff = function () {
      c.removeEventListener('pointerdown', onDown);
      c.removeEventListener('pointermove', onMove);
      c.removeEventListener('pointerup', onUp);
      c.removeEventListener('pointercancel', onUp);
    };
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
    /* the run-with-the-ball physics on its own, for testing */
    liveSim: liveSim,
  };
})();
