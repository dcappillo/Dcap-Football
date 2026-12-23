/* ============================================================
   GAME ENGINE: DRIVE BY DRIVE, PLAY BY PLAY

   Plays a full game as a series of possessions. Each possession
   is a run of plays with field position, down and distance and a
   game clock, ending in a touchdown, field goal, punt, turnover,
   turnover on downs, safety or the end of a half. Score, box score
   and player stats all come from the same plays, so they always
   agree.

   Who wins each play depends on position-group matchups:
     passing    QB + receivers        vs coverage
     protection offensive line        vs pass rush
     running    offensive line + RB   vs run defense
   plus coaching (coordinators, head coach leadership, chemistry,
   scheme fit, scheme matchups), the weekly strategy (with trade-
   offs, not free bonuses) and a small home-field edge.

   Kickers matter: field goal odds fall with distance and depend on
   kick accuracy and power. Overtime follows the NFL's current rule
   that both teams get the ball: regular-season games can still end
   tied after 10 minutes, playoff games keep going until someone wins.

   Coach mode (ui/coach-mode.js) plays the same game through
   createLiveGame, which pauses before each of the user's snaps for a
   play call. Simmed games never pause and use no calls.

   Calibrated against NFL per-team-game averages (2024-25):
   about 23 points, 218 passing and 120 rushing yards, 33 pass
   attempts, 27 carries, 1.7 field goals made, 1.2 turnovers.
   ============================================================ */
(function () {
  /* ── Tuning ──────────────────────────────────────────────── */
  var T = {
    homeEdge: 0.9 /* rating points added to every home unit */,
    passRate: 0.53 /* neutral-situation pass rate */,
    sackBase: 0.05,
    sackSlope: 0.04 /* per rating point of protection edge (log scale) */,
    intBase: 0.017,
    intSlope: 0.04,
    compBase: 0.655,
    compSlope: 0.0055,
    runShift: 0.065 /* yards per carry per rating point of run edge */,
    fumbleRun: 0.0065,
    fumbleCatch: 0.004,
    sackFumbleLost: 0.05,
    fgMid: 52.8 /* distance with 50% make odds for an average kicker */,
    fgSpread: 5.2,
    xpBase: 0.945,
    twoPtBase: 0.47,
    secRun: 40,
    secComplete: 37,
    secIncomplete: 7,
    secSack: 37,
    secHurryRun: 22,
    secHurryComplete: 14,
  };
  window.GAME_ENGINE_TUNING = T;

  /* ── Coach mode play calls ───────────────────────────────
     Each offensive call bends the normal odds: sack and interception
     rates (multipliers), completion odds (added), how often a catch
     is deep or intermediate, run edge in rating points, stuff and
     boom odds. Each defensive call then adds its own bend against
     that kind of play (vs), so calls work like rock, paper, scissors
     on top of the players' ratings. */
  var NEUTRAL = {
    sack: 1,
    int: 1,
    comp: 0,
    deep: null,
    med: null,
    yards: 1,
    runEdge: 0,
    stuff: 0,
    boom: 0,
    boomMult: 1,
    scramble: 1,
    deepYds: 0,
    yac: 0,
    screen: false,
    carrierAttr: null,
  };
  var OFF_CALLS = {
    run_in: {
      label: 'Inside run',
      blurb: 'Steady yards. A loaded box stops it.',
      pass: false,
      runEdge: 0.8,
      stuff: -0.02,
      boomMult: 0.75,
      carrierAttr: 'trucking',
    },
    run_out: {
      label: 'Outside run',
      blurb: 'Boom or bust. A fast back can break it.',
      pass: false,
      runEdge: 0,
      stuff: 0.03,
      boomMult: 1.7,
      carrierAttr: 'speed',
    },
    pass_quick: {
      label: 'Quick pass',
      blurb: 'Short and safe. Out before the blitz.',
      pass: true,
      sack: 0.45,
      int: 0.8,
      comp: 0.08,
      deep: 0,
      med: 0.08,
      scramble: 0.3,
    },
    pass_med: {
      label: 'Intermediate',
      blurb: 'Moves the chains if the line holds.',
      pass: true,
      sack: 1.1,
      comp: -0.08,
      deep: 0.08,
      med: 0.72,
    },
    pass_deep: {
      label: 'Deep shot',
      blurb: 'Big gain or nothing. Risky into coverage.',
      pass: true,
      sack: 1.5,
      int: 1.7,
      comp: -0.28,
      deep: 1,
      deepYds: -4,
      scramble: 1.4,
    },
    play_action: {
      label: 'Play action',
      blurb: 'Fake the run, look deep. Burns a loaded box.',
      pass: true,
      sack: 1.35,
      int: 1.1,
      comp: -0.1,
      deep: 0.25,
      med: 0.5,
    },
    screen: {
      label: 'Screen',
      blurb: 'Let the rush come, then dump it off.',
      pass: true,
      sack: 0.25,
      int: 0.6,
      comp: 0.14,
      screen: true,
      yac: 0,
      scramble: 0.2,
    },
  };
  var DEF_CALLS = {
    base: { label: 'Base', blurb: 'Balanced. Sniffs out screens.', vs: { screen: { comp: -0.03, yac: -1.5 } } },
    blitz: {
      label: 'Blitz',
      blurb: 'Pressure the QB. Screens and quick throws beat it.',
      vs: {
        pass: { sack: 1.9, comp: -0.03, deepYds: 5 },
        pass_quick: { sack: 1.25, comp: 0.02 },
        screen: { comp: 0.05, yac: 7 },
        play_action: { sack: 1.6, deepYds: 6 },
        run_in: { stuff: 0.04, runEdge: -1 },
        run_out: { boomMult: 1.5, boom: 0.01 },
      },
    },
    run: {
      label: 'Stack the box',
      blurb: 'Stops the run. Play action burns it.',
      vs: {
        run: { runEdge: -4.5, stuff: 0.07, boomMult: 0.55 },
        play_action: { comp: 0.11, deepYds: 6, sack: 0.8 },
        pass: { comp: 0.03 },
        screen: { comp: 0.02, yac: 1 },
      },
    },
    pass: {
      label: 'Extra coverage',
      blurb: 'Takes away throws. Runs find room.',
      vs: {
        pass: { comp: -0.06, int: 1.25, sack: 1.1 },
        pass_deep: { comp: -0.08, int: 1.4, sack: 1.2 },
        pass_quick: { comp: -0.02 },
        screen: { yac: 1 },
        run: { runEdge: 5.5, stuff: -0.05, boomMult: 1.3 },
      },
    },
    prevent: {
      label: 'Prevent',
      blurb: 'Nothing deep. Gives up short gains.',
      vs: {
        pass_deep: { comp: -0.16, int: 1.6, deepYds: -6 },
        play_action: { comp: -0.08, deep: -0.25 },
        pass_med: { comp: 0.07, sack: 0.7 },
        pass_quick: { comp: 0.08, yac: 1.5 },
        screen: { comp: 0.06, yac: 3 },
        run: { runEdge: 6, stuff: -0.06, boomMult: 0.8 },
        pass: {},
      },
    },
  };
  window.COACH_CALLS = { offense: OFF_CALLS, defense: DEF_CALLS };

  /* ── Small helpers ───────────────────────────────────────── */
  function rnd() {
    return Math.random();
  }
  function ri(a, b) {
    return a + Math.floor(Math.random() * (b - a + 1));
  }
  function expo(mean) {
    return -Math.log(1 - Math.random()) * mean;
  }
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  function ovr(p) {
    return (p && p.attributes && p.attributes.overall) || 55;
  }
  function isOut(p) {
    return (p.injury && p.injury.weeksRemaining > 0) || (p.suspension && p.suspension.weeksRemaining > 0);
  }
  function pick(list, weights) {
    var sum = 0,
      i;
    for (i = 0; i < weights.length; i++) sum += weights[i];
    if (sum <= 0) return list[0];
    var r = Math.random() * sum;
    for (i = 0; i < list.length; i++) {
      r -= weights[i];
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  }
  /* Star players get the ball more: 70 OVR = 1.0, 80 = 1.5, 90 = 2.1 */
  function talent(p, power, pos) {
    /* a flex player is worth what he rates at the spot he is playing */
    var o = pos && typeof ovrAtPos === 'function' ? ovrAtPos(p, pos) : ovr(p);
    return Math.pow(Math.max(0.3, (o - 40) / 30), power || 1.4);
  }
  /* Flash plays: a player with a better dev trait has a small extra chance
     to turn a touch into a big play, whatever his rating. His rating still
     decides an ordinary snap. Chance per carry or catch. */
  var FLASH_CHANCE = { Normal: 0, Star: 0.015, Superstar: 0.03, 'X-Factor': 0.05 };
  function flashes(p) {
    return !!p && rnd() < (FLASH_CHANCE[p.devTrait] || 0);
  }
  function attr(p, key, fallback) {
    var g = p && p.granularAttrs;
    if (g && typeof g[key] === 'number') return g[key];
    return fallback != null ? fallback : ovr(p);
  }

  /* Healthy players at a position, in depth-chart order. Flex players
     (listed at the position as a secondary role) sit wherever the depth
     chart ranks them there. */
  function depth(team, pos, n, used, outFn) {
    var gone = outFn || isOut;
    var out = depthOrderAt(team, pos)
      .filter(function (p) {
        return !gone(p) && !used[p.id];
      })
      .slice(0, n);
    out.forEach(function (p) {
      used[p.id] = true;
    });
    return out;
  }

  /* ── Units: what each side brings to the matchup ─────────── */
  /* How many players each group carries: starters, then backups */
  var GROUP_SIZE = {
    QB: 1,
    RB: 3,
    WR: 4,
    TE: 2,
    T: 2,
    G: 2,
    C: 1,
    EDGE: 3,
    DT: 4,
    LB: 4,
    CB: 4,
    FS: 2,
    SS: 2,
    K: 1,
    P: 1,
  };
  var GROUP_STARTERS = {
    QB: 1,
    RB: 1,
    WR: 3,
    TE: 1,
    T: 2,
    G: 2,
    C: 1,
    EDGE: 2,
    DT: 2,
    LB: 3,
    CB: 3,
    FS: 1,
    SS: 1,
    K: 1,
    P: 1,
  };
  /* outFn: who can't play (injured or suspended, or hurt earlier in this game) */
  function buildSide(team, outFn) {
    var gone = outFn || isOut;
    /* Starters exactly as the depth chart page shows them: a flex player
       starts at only one position (the first one filled). */
    var lineup = startingLineup(team, GROUP_STARTERS, gone);
    var startsAt = {};
    Object.keys(lineup).forEach(function (g) {
      lineup[g].forEach(function (p) {
        startsAt[p.id] = g;
      });
    });
    var s = { team: team, startsAt: startsAt };
    var listed = {};
    Object.keys(GROUP_SIZE).forEach(function (g) {
      var list = (lineup[g] || []).slice();
      var inList = {};
      list.forEach(function (p) {
        inList[p.id] = true;
      });
      /* Backups in depth-chart order. A flex player who starts somewhere else
         still backs up here, so a slot receiver listed RB2 spells the RB. */
      depthOrderAt(team, g).forEach(function (p) {
        if (list.length >= GROUP_SIZE[g] || inList[p.id] || gone(p)) return;
        list.push(p);
        inList[p.id] = true;
      });
      list.forEach(function (p) {
        listed[p.id] = true;
      });
      s[g] = list;
    });
    /* Next men up, for blowouts: the backups not already listed above */
    s.bench = {};
    ['QB', 'RB', 'WR', 'T', 'G', 'C', 'EDGE', 'DT', 'LB', 'CB'].forEach(function (g) {
      s.bench[g] = depth(team, g, 1, listed, gone);
    });
    return rateSide(s);
  }

  /* Unit ratings from whoever is on the field in each slot */
  function rateSide(s) {
    function r(group, i, missing) {
      /* a flex player counts at what he is worth in this slot, not at his own position */
      var p = s[group][i];
      if (!p) return missing || 50;
      return typeof ovrAtPos === 'function' ? ovrAtPos(p, group) : ovr(p);
    }
    var ol = [r('T', 0), r('T', 1), r('G', 0), r('G', 1), r('C', 0)];
    var olMean = (ol[0] + ol[1] + ol[2] + ol[3] + ol[4]) / 5;
    s.u = {
      qb: r('QB', 0, 45),
      rec: 0.4 * r('WR', 0) + 0.3 * r('WR', 1) + 0.15 * r('WR', 2) + 0.15 * r('TE', 0),
      rb: r('RB', 0),
      ol: 0.75 * olMean + 0.25 * Math.min.apply(null, ol) /* the weakest lineman gets exposed */,
      rush: 0.33 * r('EDGE', 0) + 0.25 * r('EDGE', 1) + 0.23 * r('DT', 0) + 0.19 * r('DT', 1),
      runD:
        0.2 * r('DT', 0) +
        0.17 * r('DT', 1) +
        0.22 * r('LB', 0) +
        0.14 * r('LB', 1) +
        0.07 * r('EDGE', 0) +
        0.07 * r('EDGE', 1) +
        0.13 * r('SS', 0),
      cover:
        0.27 * r('CB', 0) +
        0.23 * r('CB', 1) +
        0.14 * r('CB', 2) +
        0.15 * r('FS', 0) +
        0.11 * r('SS', 0) +
        0.1 * r('LB', 0),
    };
    var k = s.K[0],
      p = s.P[0];
    s.kick = {
      acc: k ? attr(k, 'kickAccuracy') : 50,
      pow: k ? attr(k, 'kickPower') : 50,
    };
    s.punt = { pow: p ? attr(p, 'kickPower') : 50, acc: p ? attr(p, 'kickAccuracy') : 50 };
    s.qbMobility = s.QB[0] ? (attr(s.QB[0], 'speed', 60) + attr(s.QB[0], 'elusiveness', 60)) / 2 : 55;
    s.qbArm = s.QB[0] ? attr(s.QB[0], 'throwPower') : 55;
    return s;
  }

  /* ── Rotation ───────────────────────────────────────────────
     Blowouts: once a fourth-quarter margin reaches BLOWOUT_MARGIN, both
     teams send in their backups. The unit ratings are recomputed for the
     backups, so the second unit plays like a second unit.
     Fatigue: each snap, a starting DT, EDGE or RB may take a breather and
     the next man up plays that snap. Lower stamina means more breathers. */
  var BLOWOUT_MARGIN = 21;
  /* Fatigue, per touch (before stamina). Ten straight carries leave an
     average back near 0.55, about five rating points down; a few snaps on
     the sideline or a defensive series brings him back. */
  /* In-game injuries. Only the 22 players on the field for a snap can get
     hurt; the ball carrier, the receiver and the tacklers most of all.
     A player below the breather line (75% energy) is more at risk, more so
     the more tired he is. Tuned to about the injury count of the old
     once-a-week roll (players/injuries.js). */
  var INJURY = {
    perSnap: 0.0008,
    tiredSlope: 6 /* at 60% energy: about twice the risk */,
  };
  var INJ_TOUCH = {
    rushAttempts: 7,
    receptions: 5,
    sacksTaken: 3,
    tackles: 3,
    sacks: 3,
    targets: 1.5,
    passAttempts: 1.2,
  };
  var FATIGUE = {
    carry: 0.04,
    catch: 0.03,
    target: 0.012,
    dropback: 0.003,
    route: 0.003,
    /* defenders, every snap on the field: the big men up front tire fastest */
    snapDL: 0.018,
    snapLB: 0.01,
    snapDB: 0.008,
    tackle: 0.02,
    restBench: 0.07 /* each snap on the sideline */,
    restDefense: 0.05 /* each snap his defense is on the field */,
    floor: 0.5,
    wear: 0.2 /* share of each drain that lasts the whole game */,
    points: 12 /* rating points lost when fully spent */,
    tired: 0.75 /* below this he needs a breather */,
    autoSub: 0.85 /* a coach running the team himself sits a player a bit sooner */,
  };
  function blowoutSide(s) {
    /* Garbage time rests the starters, so a flex player who starts at
       another position does not lead the second unit here either. */
    var startsAt = s.startsAt || {};
    function backupsFirst(starters, n, bench, g) {
      var a = starters || [];
      var subs = a.slice(n).filter(function (p) {
        return !startsAt[p.id] || startsAt[p.id] === g;
      });
      return subs.concat(bench || [], a.slice(0, n));
    }
    var b = s.bench || {};
    function swapIn(group) {
      return (b[group] || []).concat(s[group]).slice(0, Math.max(s[group].length, 1));
    }
    var v = {};
    Object.keys(s).forEach(function (k) {
      v[k] = s[k];
    });
    v.QB = b.QB && b.QB.length ? b.QB : s.QB;
    v.RB = backupsFirst(s.RB, 1, b.RB, 'RB');
    v.WR = backupsFirst(s.WR, 2, b.WR, 'WR');
    v.TE = backupsFirst(s.TE, 1, null, 'TE');
    v.T = swapIn('T');
    v.G = swapIn('G');
    v.C = swapIn('C');
    v.EDGE = backupsFirst(s.EDGE, 2, b.EDGE, 'EDGE');
    v.DT = backupsFirst(s.DT, 2, b.DT, 'DT');
    v.LB = backupsFirst(s.LB, 3, b.LB, 'LB');
    v.CB = backupsFirst(s.CB, 3, b.CB, 'CB');
    v.FS = backupsFirst(s.FS, 1, null, 'FS');
    v.SS = backupsFirst(s.SS, 1, null, 'SS');
    v.blowout = true;
    return rateSide(v);
  }
  /* ── Coaching and strategy, in rating points ─────────────── */
  function realCoach(c, key) {
    return c && typeof c[key] === 'number' ? c[key] : 70;
  }
  function schemeFitAvg(players, team) {
    if (typeof calculateSchemeFit !== 'function' || !players.length) return 50;
    var sum = 0;
    players.forEach(function (p) {
      try {
        sum += calculateSchemeFit(p, team);
      } catch (e) {
        sum += 50;
      }
    });
    return sum / players.length;
  }

  function coachingEdges(side, opp, strat, oppStrat, isHome) {
    var team = side.team;
    if (typeof window.ensureTeamCoordinators === 'function') window.ensureTeamCoordinators(team);
    var oc = team.oc || {},
      dc = team.dc || {},
      hc = team.coach || {};
    var lead = (realCoach(hc, 'leadership') - 75) * 0.04;
    var chem = typeof getTeamChemistryOVRModifier === 'function' ? getTeamChemistryOVRModifier(team) * 0.25 : 0;
    var off = (realCoach(oc, 'offenseRating') - 75) * 0.06 + lead + chem;
    var def = (realCoach(dc, 'defenseRating') - 75) * 0.06 + lead + chem;

    /* Scheme fit: players who suit the coordinator's scheme play better */
    var offStarters = side.QB.concat(
      side.RB.slice(0, 1),
      side.WR.slice(0, 3),
      side.TE.slice(0, 1),
      side.T,
      side.G,
      side.C,
    );
    var defStarters = side.EDGE.slice(0, 2).concat(
      side.DT.slice(0, 2),
      side.LB.slice(0, 3),
      side.CB.slice(0, 3),
      side.FS.slice(0, 1),
      side.SS.slice(0, 1),
    );
    side.offFit = schemeFitAvg(offStarters, team);
    side.defFit = schemeFitAvg(defStarters, team);
    off += clamp((side.offFit - 58) * 0.04, -1.5, 1.5);
    def += clamp((side.defFit - 58) * 0.04, -1.5, 1.5);

    /* Running a playbook your coordinator doesn't know costs a little */
    var offPB = strat.offPlaybook || strat.offensivePlaybook || oc.scheme;
    var defPB = strat.defPlaybook || strat.defensivePlaybook || dc.scheme;
    if (oc.scheme && offPB && offPB !== oc.scheme) off -= 0.75;
    if (dc.scheme && defPB && defPB !== dc.scheme) def -= 0.75;

    /* Scheme vs scheme and defensive style vs offense (see scheme-matchup-effects.js) */
    var oppOffPB = oppStrat.offPlaybook || oppStrat.offensivePlaybook || (opp.team.oc && opp.team.oc.scheme);
    var oppDefPB = oppStrat.defPlaybook || oppStrat.defensivePlaybook || (opp.team.dc && opp.team.dc.scheme);
    if (typeof window.schemeMatchupEdge === 'function') {
      off += window.schemeMatchupEdge(offPB, oppDefPB) * 0.25;
      def -= window.schemeMatchupEdge(oppOffPB, defPB) * 0.25;
      def += window.defStyleEdge(strat.defensiveStyle || strat.defStyle, oppOffPB) * 0.25;
    }

    if (isHome) {
      off += T.homeEdge;
      def += T.homeEdge;
    }

    /* Weekly style: trade-offs only */
    var offStyle = strat.offensiveStyle || strat.offStyle || 'Balanced';
    var defStyle = strat.defensiveStyle || strat.defStyle || 'Balanced';
    var style = { passLean: 0, rush: 0, cover: 0, runD: 0, bigPlay: 0 };
    if (offStyle === 'Pass Heavy') style.passLean = 0.08;
    if (offStyle === 'Run Heavy') style.passLean = -0.08;
    if (defStyle === 'Blitz Heavy') {
      style.rush = 4;
      style.cover = -3;
      style.bigPlay = 0.03;
    } else if (defStyle === 'Defend Run') {
      style.runD = 3;
      style.cover = -1.5;
      style.rush = -0.5;
    } else if (defStyle === 'Defend Pass') {
      style.cover = 2.5;
      style.runD = -2.5;
    }
    return { off: off, def: def, style: style };
  }

  /* League-average units, so every matchup is measured against an
     average team. Refreshed every 16 games (about once a week). */
  var baseline = null,
    baselineAge = 0;
  function leagueBaseline() {
    if (baseline && baselineAge++ < 16) return baseline;
    baselineAge = 0;
    var tm = typeof teamMap !== 'undefined' && teamMap ? teamMap : null;
    var keys = ['qb', 'rec', 'rb', 'ol', 'rush', 'runD', 'cover'];
    var sum = {},
      n = 0;
    keys.forEach(function (k) {
      sum[k] = 0;
    });
    if (tm) {
      Object.keys(tm).forEach(function (id) {
        var t = tm[id];
        if (!t || !t.roster || !t.roster.length) return;
        var u = buildSide(t).u;
        keys.forEach(function (k) {
          sum[k] += u[k];
        });
        n++;
      });
    }
    baseline = {};
    keys.forEach(function (k) {
      baseline[k] = n ? sum[k] / n : 72;
    });
    return baseline;
  }

  /* Matchup edges for one offense against one defense, in rating points
     above or below what an average offense gets against an average defense */
  function matchup(offSide, defSide) {
    var o = offSide.u,
      d = defSide.u,
      b = leagueBaseline(),
      oe = offSide.edge,
      de = defSide.edge;
    var passOff = 0.55 * (o.qb - b.qb) + 0.45 * (o.rec - b.rec);
    var runOff = 0.55 * (o.ol - b.ol) + 0.45 * (o.rb - b.rb);
    return {
      pass: passOff + oe.off - (d.cover - b.cover + de.style.cover + de.def),
      prot: o.ol - b.ol + oe.off * 0.5 - (d.rush - b.rush + de.style.rush + de.def * 0.5),
      run: runOff + oe.off - (d.runD - b.runD + de.style.runD + de.def),
      passLean: oe.style.passLean,
      bigPlay: de.style.bigPlay,
    };
  }

  /* ── Stats bookkeeping ───────────────────────────────────── */
  function newTotals() {
    return {
      passAtt: 0,
      passCmp: 0,
      passYds: 0,
      passTDs: 0,
      intThrown: 0,
      sacksTaken: 0,
      sackYds: 0,
      rushAtt: 0,
      rushYds: 0,
      rushTDs: 0,
      fumbles: 0,
      fgAtt: 0,
      fgMade: 0,
      fgLong: 0,
      xpAtt: 0,
      xpMade: 0,
      xpMissed: 0,
      twoPtAtt: 0,
      twoPtMade: 0,
      punts: 0,
      firstDowns: 0,
      plays: 0,
      safeties: 0 /* safeties this team scored */,
      defTDs: 0 /* return touchdowns this team scored */,
      fourthAtt: 0,
      fourthConv: 0,
      thirdAtt: 0,
      thirdConv: 0,
      timeOfPossession: 0,
      teamTackles: 0 /* tackles made against this offense */,
    };
  }

  /* ── The game ────────────────────────────────────────────── */
  function* playGame(home, away, homeStrat, awayStrat, opts) {
    var control = opts.control === 0 || opts.control === 1 ? opts.control : -1;
    /* Players hurt during this game: out from the next snap on */
    var hurt = {};
    var injuries = [];
    function outNow(p) {
      return isOut(p) || !!hurt[p.id];
    }
    var base = [buildSide(home, outNow), buildSide(away, outNow)];
    var strats = [homeStrat || {}, awayStrat || {}];
    base[0].edge = coachingEdges(base[0], base[1], strats[0], strats[1], true);
    base[1].edge = coachingEdges(base[1], base[0], strats[1], strats[0], false);
    var baseMu = [matchup(base[0], base[1]), matchup(base[1], base[0])];
    /* sides and mu are who is on the field for the current snap (see setLineups) */
    var sides = base.slice();
    var mu = baseMu.slice();
    var blow = null; /* both teams' second units, built the first time a game gets out of hand */
    var blowMu = null;
    var tot = [newTotals(), newTotals()];
    var score = [0, 0];
    var quarters = [[], []];
    var ps = {}; /* playerId -> stat deltas */
    var played = {};

    var lastGain = {}; /* playerId -> yards on his latest carry or catch */

    /* ── Fatigue ──
       Every player starts the game fresh (1). Carries, catches, scrambles and
       routes wear him down; snaps on the sideline bring him back. A tired
       player plays a few rating points below himself. */
    var energy = {}; /* playerId -> 0.5..1 */
    var touched = {}; /* playerId -> how hard he was in on this snap */
    var energyCap = {}; /* playerId -> the most he can get back to this game */
    function en(p) {
      return p && energy[p.id] != null ? energy[p.id] : 1;
    }
    function tire(p, amt) {
      if (!p) return;
      /* stamina 90 tires about a third slower than stamina 60 */
      var k = clamp(1.25 - (attr(p, 'stamina', 70) - 60) * 0.012, 0.6, 1.5);
      energy[p.id] = Math.max(FATIGUE.floor, en(p) - amt * k);
      /* part of it stays all game: a workhorse back comes back to the
         huddle a little less fresh each series */
      var cap = energyCap[p.id] != null ? energyCap[p.id] : 1;
      energyCap[p.id] = Math.max(FATIGUE.floor + 0.15, cap - amt * k * FATIGUE.wear);
    }
    function rest(p, amt) {
      if (p && energy[p.id] != null) {
        var cap = energyCap[p.id] != null ? energyCap[p.id] : 1;
        energy[p.id] = Math.min(cap, energy[p.id] + amt);
      }
    }
    function tiredPts(p) {
      return (1 - en(p)) * FATIGUE.points;
    }
    function add(p, key, n) {
      if (!p) return;
      /* who was in on the play, for injuries: the ball and the hits */
      if (INJ_TOUCH[key] && !(touched[p.id] >= INJ_TOUCH[key])) touched[p.id] = INJ_TOUCH[key];
      if (key === 'rushAttempts') tire(p, FATIGUE.carry);
      else if (key === 'receptions') tire(p, FATIGUE.catch);
      else if (key === 'targets') tire(p, FATIGUE.target);
      else if (key === 'tackles' || key === 'sacks') tire(p, FATIGUE.tackle);
      else if (key === 'passAttempts') {
        tire(p, FATIGUE.dropback);
        /* everyone out on a route */
        var on = sides[st.poss];
        on.WR.slice(0, 3)
          .concat(on.TE.slice(0, 1), on.RB.slice(0, 1))
          .forEach(function (r) {
            tire(r, FATIGUE.route);
          });
      }
      var s = ps[p.id] || (ps[p.id] = {});
      s[key] = (s[key] || 0) + (n == null ? 1 : n);
      played[p.id] = true;
      /* Big plays feed player development (players/attribute-growth.js) */
      if (key === 'rushingYards' || key === 'receivingYards') {
        lastGain[p.id] = n || 0;
        if (n >= 20) s.bigPlays = (s.bigPlays || 0) + 1;
      } else if ((key === 'rushingTD' || key === 'receivingTD') && lastGain[p.id] >= 40) {
        s.longTD = (s.longTD || 0) + 1;
      }
    }

    /* Everyone who suits up and gets snaps */
    function suitUp(s) {
      ['QB', 'T', 'G', 'C', 'K', 'P'].forEach(function (g) {
        s[g].forEach(function (p) {
          played[p.id] = true;
        });
      });
      s.RB.slice(0, 2)
        .concat(s.WR, s.TE, s.EDGE, s.DT, s.LB, s.CB, s.FS, s.SS)
        .forEach(function (p) {
          played[p.id] = true;
        });
    }
    base.forEach(suitUp);

    /* A coach can change the depth chart mid-game: rebuild both sides
       from the depth charts as they stand now, starting with this snap. */
    if (opts.hooks) {
      opts.hooks.relineup = function () {
        base = [buildSide(home, outNow), buildSide(away, outNow)];
        base[0].edge = coachingEdges(base[0], base[1], strats[0], strats[1], true);
        base[1].edge = coachingEdges(base[1], base[0], strats[1], strats[0], false);
        baseMu = [matchup(base[0], base[1]), matchup(base[1], base[0])];
        blow = null;
        blowMu = null;
        base.forEach(suitUp);
        if (st && !st.over) setLineups();
      };
    }

    /* Who gets the ball */
    function chooseTarget(s) {
      var list = [],
        w = [];
      /* only the players on the field: a backup gets the ball once he is subbed in */
      var slotW = { WR: [0.9, 0.75, 0.55], TE: [0.6], RB: [0.38] };
      Object.keys(slotW).forEach(function (g) {
        s[g].forEach(function (p, i) {
          if (slotW[g][i] == null) return;
          /* a flex player listed in two groups is one target, at his bigger role */
          var at = list.indexOf(p);
          var wt = slotW[g][i] * talent(p, 1.3, g);
          if (at >= 0) {
            w[at] = Math.max(w[at], wt);
            return;
          }
          list.push(p);
          w.push(wt);
        });
      });
      return list.length ? pick(list, w) : null;
    }
    function chooseCarrier(s) {
      var list = [],
        w = [];
      /* the back on the field gets the handoff; his backup spells him through subs */
      if (s.RB[0]) {
        list.push(s.RB[0]);
        w.push(0.97);
      }
      if (s.QB[0]) {
        list.push(s.QB[0]);
        w.push(0.035 + Math.max(0, s.qbMobility - 70) * 0.004);
      }
      if (s.WR[0]) {
        list.push(s.WR[0]);
        w.push(0.02);
      }
      return list.length ? pick(list, w) : null;
    }
    function tackler(def, onPass) {
      var list = [],
        w = [];
      function push(group, weights) {
        def[group].forEach(function (p, i) {
          if (weights[i] == null) return;
          list.push(p);
          w.push(weights[i] * talent(p, 0.8, group));
        });
      }
      /* only the eleven on the field: backups get in through subs */
      if (onPass) {
        push('CB', [1.3, 1.15, 0.8]);
        push('FS', [1.1]);
        push('SS', [1.1]);
        push('LB', [1.0, 0.75, 0.35]);
        push('EDGE', [0.12, 0.12]);
        push('DT', [0.06, 0.06]);
      } else {
        push('LB', [1.35, 1.2, 0.65]);
        push('SS', [1.15]);
        push('FS', [0.8]);
        push('DT', [0.6, 0.55]);
        push('EDGE', [0.6, 0.55]);
        push('CB', [0.5, 0.45, 0.25]);
      }
      return list.length ? pick(list, w) : null;
    }
    function creditTackle(def, o, onPass) {
      var t = tackler(def, onPass);
      if (t) {
        add(t, 'tackles');
        tot[o].teamTackles++;
      }
      if (rnd() < 0.25) {
        var t2 = tackler(def, onPass);
        if (t2 && t2 !== t) {
          add(t2, 'tackles');
          tot[o].teamTackles++;
        }
      }
    }
    function sacker(def) {
      var list = [],
        w = [];
      function push(group, weights) {
        def[group].forEach(function (p, i) {
          if (weights[i] == null) return;
          list.push(p);
          w.push(weights[i] * talent(p, 1.0, group));
        });
      }
      push('EDGE', [1.3, 1.1]);
      push('DT', [0.9, 0.75]);
      push('LB', [0.5, 0.3, 0.12]);
      push('SS', [0.15]);
      push('CB', [0.05, 0.05]);
      return list.length ? pick(list, w) : null;
    }
    function interceptor(def) {
      var list = [],
        w = [];
      function push(group, weights) {
        def[group].forEach(function (p, i) {
          if (weights[i] == null) return;
          list.push(p);
          w.push(weights[i] * talent(p, 1.0, group));
        });
      }
      push('CB', [1.2, 1.1, 0.7]);
      push('FS', [1.2]);
      push('SS', [0.75]);
      push('LB', [0.35, 0.25, 0.1]);
      return list.length ? pick(list, w) : null;
    }

    /* ── Game state ── */
    var st = {
      q: 1,
      clock: 900,
      poss: rnd() < 0.5 ? 0 : 1,
      yard: 30,
      down: 1,
      togo: 10,
      over: false,
      ot: false,
      otPoss: [0, 0],
      otLimit: opts.isPlayoff ? 0 : 1 /* regular season: one 10-minute period */,
      otPeriods: 0,
    };
    var openingReceiver = st.poss;

    function diffFor(o) {
      return score[o] - score[1 - o];
    }
    function hurry(o) {
      var d = diffFor(o);
      return (
        (st.q === 2 && st.clock < 120) ||
        (st.q === 4 && st.clock < 240 && d < 0) ||
        (st.q === 4 && st.clock < 120 && d <= 0) ||
        (st.ot && d <= 0 && st.clock < 120)
      );
    }
    function milk(o) {
      return st.q === 4 && st.clock < 300 && diffFor(o) > 0;
    }
    function spend(sec) {
      st.clock -= sec;
      tot[st.poss].timeOfPossession += sec;
    }
    function addScore(o, pts) {
      score[o] += pts;
      var qi = st.ot ? 4 : st.q - 1;
      quarters[o][qi] = (quarters[o][qi] || 0) + pts;
    }

    /* Sudden death and end-of-overtime checks after any score */
    function otCheckAfterScore() {
      if (!st.ot) return;
      if (st.otPoss[0] > 0 && st.otPoss[1] > 0 && score[0] !== score[1]) st.over = true;
    }

    function kickoff(kickingTeam) {
      var recv = 1 - kickingTeam;
      st.poss = recv;
      /* Onside kick: trailing late by up to two scores */
      var kd = diffFor(kickingTeam);
      if (st.q === 4 && st.clock < 180 && kd < 0 && kd >= -16) {
        if (rnd() < 0.1) {
          st.poss = kickingTeam;
          st.yard = 48;
          note(kickingTeam, 'big', 'Onside kick recovered by the kicking team');
        } else {
          st.yard = 52;
        }
      } else if (rnd() < 0.002) {
        /* Kick return touchdown */
        spend(12);
        startPossession(recv, false);
        note(recv, 'td', 'Kickoff returned all the way for a touchdown');
        touchdown(recv, null, 'return');
        return;
      } else {
        st.yard = clamp(Math.round(29 + (rnd() - 0.5) * 12 + (rnd() < 0.05 ? expo(15) : 0)), 15, 60);
      }
      spend(5);
      startPossession(st.poss, true);
    }

    function startPossession(o, fresh) {
      st.poss = o;
      st.down = 1;
      st.togo = Math.min(10, 100 - st.yard);
      if (st.ot) st.otPoss[o]++;
      if (fresh) {
        /* nothing else to reset */
      }
    }

    function changePossession(newYardForNewTeam) {
      var o = 1 - st.poss;
      st.yard = clamp(Math.round(newYardForNewTeam), 1, 99);
      if (st.ot && st.otPoss[0] > 0 && st.otPoss[1] > 0 && score[0] !== score[1]) {
        st.over = true;
        return;
      }
      startPossession(o);
    }

    function tryExtraPoint(o) {
      var d = diffFor(o);
      var goFor2 = false;
      if (st.q === 4 || st.ot) {
        /* Standard late-game chart */
        if ([-2, -5, -10, 1, 5, -9, -12].indexOf(d) !== -1) goFor2 = true;
      } else if (rnd() < 0.09) goFor2 = true;
      if (st.ot && st.otPoss[0] > 0 && st.otPoss[1] > 0 && d !== 0) return; /* game already decided */
      if (goFor2) {
        tot[o].twoPtAtt++;
        var m = mu[o];
        if (rnd() < clamp(T.twoPtBase + m.pass * 0.005, 0.3, 0.65)) {
          tot[o].twoPtMade++;
          addScore(o, 2);
          note(o, 'score', 'Two-point try is good', null, { type: 'two', good: true, poss: o });
        } else note(o, 'play', 'Two-point try fails', null, { type: 'two', good: false, poss: o });
      } else {
        var k = sides[o].kick;
        tot[o].xpAtt++;
        var pXP = clamp(T.xpBase + (k.acc - 75) * 0.0025, 0.85, 0.995);
        if (rnd() < pXP) {
          tot[o].xpMade++;
          addScore(o, 1);
          if (sides[o].K[0]) add(sides[o].K[0], 'xpMade');
          note(o, 'play', 'Extra point is good', null, { type: 'xp', good: true, poss: o });
        } else {
          tot[o].xpMissed++;
          note(o, 'play', 'Extra point is no good', null, { type: 'xp', good: false, poss: o });
          if (sides[o].K[0]) add(sides[o].K[0], 'xpMissed');
        }
      }
    }

    function touchdown(o, how, kind) {
      addScore(o, 6);
      if (kind === 'return') tot[o].defTDs++;
      if (st.ot && st.otPoss[1 - o] > 0) {
        st.over = true; /* both teams have had the ball */
        return;
      }
      tryExtraPoint(o);
      if (st.ot && st.otPoss[0] > 0 && st.otPoss[1] > 0 && score[0] !== score[1]) {
        st.over = true;
        return;
      }
      if (!st.over) kickoff(o);
    }

    function safety(scoringTeam) {
      addScore(scoringTeam, 2);
      tot[scoringTeam].safeties++;
      otCheckAfterScore();
      if (st.ot) {
        st.over = true;
        return;
      }
      /* Free kick from the 20: the team that gave up the safety kicks */
      st.poss = scoringTeam;
      st.yard = clamp(Math.round(40 + (rnd() - 0.5) * 14), 25, 60);
      spend(6);
      startPossession(scoringTeam);
    }

    function fieldGoal(o) {
      var s = sides[o];
      var dist = 100 - st.yard + 17;
      var k = s.kick;
      var mid = T.fgMid + (k.acc - 75) * 0.3 + (k.pow - 75) * 0.15;
      var p = 1 / (1 + Math.exp((dist - mid) / T.fgSpread));
      p = clamp(p, 0.02, 0.995);
      tot[o].fgAtt++;
      preSnap(o);
      spend(5);
      if (rnd() < p) {
        note(o, 'score', nm(s.K[0]) + ' ' + dist + '-yard field goal is good', null, { type: 'fg', good: true });
        tot[o].fgMade++;
        tot[o].fgLong = Math.max(tot[o].fgLong, dist);
        if (s.K[0]) add(s.K[0], 'fieldGoalsMade');
        if (s.K[0] && dist >= 50) add(s.K[0], 'fieldGoalsLong');
        addScore(o, 3);
        if (st.ot) {
          if (st.otPoss[1 - o] > 0 && score[o] > score[1 - o]) {
            st.over = true;
            return;
          }
        }
        kickoff(o);
      } else {
        if (s.K[0]) add(s.K[0], 'fieldGoalsMissed');
        note(o, 'play', nm(s.K[0]) + ' ' + dist + '-yard field goal is no good', null, { type: 'fg', good: false });
        /* Opponent takes over at the spot of the kick, or their 20 */
        changePossession(Math.max(20, 100 - (st.yard - 7)));
      }
    }

    function punt(o) {
      var s = sides[o];
      tot[o].punts++;
      var gross = 45 + (s.punt.pow - 75) * 0.15 + (rnd() - 0.5) * 16;
      var land = st.yard + gross;
      preSnap(o);
      spend(7);
      if (land >= 100 || (land >= 97 && rnd() < 0.6)) {
        note(o, 'play', 'Punt into the end zone. Touchback.', null, { type: 'punt', dist: 100 - st.yard + 5, ret: 0 });
        changePossession(20); /* touchback */
        return;
      }
      if (rnd() < 0.003) {
        /* Punt return touchdown */
        note(o, 'td', 'Punt returned for a touchdown', null, { type: 'punt', dist: Math.round(gross), six: true });
        st.poss = 1 - o;
        startPossession(1 - o);
        touchdown(1 - o, null, 'return');
        return;
      }
      var ret = land > 90 ? 0 : rnd() < 0.4 ? 0 : expo(8);
      note(
        o,
        'play',
        'Punt of ' +
          Math.round(land - st.yard) +
          ' yards' +
          (ret >= 1 ? ', returned ' + Math.round(ret) : ', no return'),
        null,
        { type: 'punt', dist: Math.round(land - st.yard), ret: Math.round(ret) },
      );
      changePossession(100 - land + ret);
    }

    function canKick(o) {
      var k = sides[o].kick;
      var range = 53 + (k.pow - 75) * 0.3;
      return 100 - st.yard + 17 <= range;
    }

    function decideFourth(o) {
      var d = diffFor(o);
      var fgOk = canKick(o);
      var late = st.q === 4 || st.ot;
      /* Desperation */
      if (late && st.clock < 150 && d < 0 && !(fgOk && d >= -3)) return 'go';
      if (st.ot && st.otPoss[1 - o] > 0 && d < 0 && !(fgOk && d === -3)) return 'go';
      if (late && st.clock < 360 && d <= -9) return 'go';
      if (st.togo <= 1 && st.yard >= 45 && rnd() < 0.55) return 'go';
      if (st.togo <= 2 && st.yard >= 60 && rnd() < 0.35) return 'go';
      if (st.togo <= 1 && st.yard >= 30 && rnd() < 0.15) return 'go';
      if (st.yard >= 97 && st.togo <= 2 && rnd() < 0.4) return 'go';
      if (fgOk) return 'fg';
      if (st.yard >= 60 && st.togo <= 4 && rnd() < 0.35) return 'go';
      return 'punt';
    }

    function choosePass(o) {
      var m = mu[o];
      var p = T.passRate + m.passLean;
      if (st.down === 3) p = st.togo >= 7 ? 0.88 : st.togo >= 4 ? 0.72 : st.togo <= 1 ? 0.3 : 0.55;
      else if (st.down === 4) p = st.togo >= 4 ? 0.85 : 0.45;
      else if (st.down === 2 && st.togo >= 8) p += 0.12;
      else if (st.down === 2 && st.togo <= 3) p -= 0.12;
      if (st.yard >= 95) p = 0.3;
      else if (st.yard >= 88) p *= 0.72;
      var d = diffFor(o);
      if (hurry(o)) p = d < -8 ? 0.92 : 0.8;
      else if (milk(o)) p = 0.25;
      else if (st.q >= 3 && d <= -14) p = Math.max(p, 0.72);
      else if (st.q >= 3 && d >= 14) p = Math.min(p, 0.42);
      return rnd() < clamp(p + (st.down < 3 ? m.passLean * 0.5 : 0), 0.1, 0.95);
    }

    /* ── Coach mode: called plays ────────────────────────────
       A call is { off, def } with keys from OFF_CALLS and DEF_CALLS.
       With no call the engine picks plays itself and every number
       below stays neutral, so simmed games play exactly as before. */
    function callMods(call) {
      if (!call || !call.off || !call.def) return NEUTRAL;
      var oc = OFF_CALLS[call.off] || {},
        dc = DEF_CALLS[call.def] || {};
      var M = {};
      Object.keys(NEUTRAL).forEach(function (k) {
        M[k] = oc[k] != null ? oc[k] : NEUTRAL[k];
      });
      var vs = (dc.vs && (dc.vs[call.off] || dc.vs[oc.pass ? 'pass' : 'run'])) || {};
      ['sack', 'int', 'yards', 'boomMult', 'scramble'].forEach(function (k) {
        if (vs[k] != null) M[k] *= vs[k];
      });
      ['comp', 'runEdge', 'stuff', 'boom', 'deepYds', 'yac'].forEach(function (k) {
        if (vs[k] != null) M[k] += vs[k];
      });
      if (vs.deep != null && M.deep != null) M.deep = clamp(M.deep + vs.deep, 0, 1);
      return M;
    }

    /* The CPU's side of a called play, from the down, distance, score and its weekly plan */
    /* The user's last ten calls on each side. The CPU notices tendencies
       and leans toward the counter, so one play called over and over
       stops working. */
    var userOffCalls = [],
      userDefCalls = [];
    function remember(list, key) {
      list.push(key);
      if (list.length > 10) list.shift();
    }
    function share(list, keys) {
      if (list.length < 3) return 0;
      var n = 0;
      list.forEach(function (k) {
        if (keys.indexOf(k) !== -1) n++;
      });
      return n / list.length;
    }

    function cpuDefCall(o) {
      var dS = sides[1 - o].edge.style,
        d = diffFor(o);
      var w = { base: 3, blitz: 1.1, run: 1, pass: 1, prevent: 0 };
      var runS = share(userOffCalls, ['run_in', 'run_out']),
        deepS = share(userOffCalls, ['pass_deep', 'play_action']),
        midS = share(userOffCalls, ['pass_med']),
        shortS = share(userOffCalls, ['pass_quick', 'screen']);
      w.run += 5 * runS * runS * 2;
      w.pass += 5 * (deepS + midS);
      w.prevent += 2.5 * deepS;
      w.blitz += 3 * midS;
      w.base += 3 * shortS;
      if (st.togo <= 2) w.run += 2.5;
      else if (st.down === 1) w.run += 0.8;
      if (st.togo >= 8) w.pass += 1.6;
      if (st.down === 3 && st.togo >= 6) w.blitz += 1.2;
      if (dS.rush > 0) w.blitz += 1.5;
      if (dS.runD > 0) w.run += 1.2;
      if (dS.cover > 0) w.pass += 1.2;
      if (hurry(o) && d < 0) w.prevent += st.clock < 60 ? 6 : 2.5;
      var keys = Object.keys(w);
      return pick(
        keys,
        keys.map(function (k) {
          return w[k];
        }),
      );
    }
    function cpuOffCall(o) {
      var w;
      var blitzS = share(userDefCalls, ['blitz']),
        boxS = share(userDefCalls, ['run']),
        coverS = share(userDefCalls, ['pass']),
        preventS = share(userDefCalls, ['prevent']);
      var passing = choosePass(o);
      if (!passing && boxS > 0 && rnd() < boxS * 0.5) passing = true;
      else if (passing && coverS + preventS > 0 && st.togo <= 9 && rnd() < (coverS + preventS) * 0.75) passing = false;
      if (passing) {
        w = { pass_quick: 3, pass_med: 3, pass_deep: 1.1, play_action: st.down < 3 ? 1.3 : 0.2, screen: 0.8 };
        w.screen += 3 * blitzS;
        w.pass_quick += 3 * blitzS + 2 * coverS + 2 * preventS;
        w.pass_med += 3 * preventS;
        w.pass_deep *= 1 - 0.8 * (coverS + preventS);
        w.play_action += 4 * boxS;
        w.pass_deep += 1.5 * boxS;
        if (st.togo <= 4) w.pass_quick += 2;
        if (st.togo >= 6 && st.togo <= 12) w.pass_med += 1;
        if (st.togo >= 15 || (hurry(o) && diffFor(o) < -3)) w.pass_deep += 1.6;
        if (st.yard >= 80) w.pass_deep *= 0.35;
      } else {
        w = { run_in: 1.4, run_out: 1 };
        if (st.togo <= 2) w.run_in += 1.5;
      }
      var keys = Object.keys(w);
      return pick(
        keys,
        keys.map(function (k) {
          return w[k];
        }),
      );
    }

    /* ── Play log (only kept when a coach mode game asks for it) ── */
    var LOG = Array.isArray(opts.log) ? opts.log : null;
    var pre = '';
    var preSt = null;
    function nm(p) {
      if (!p || !p.name) return 'a teammate';
      var parts = String(p.name).split(' ');
      return parts.length > 1 ? parts[0].charAt(0) + '. ' + parts.slice(1).join(' ') : p.name;
    }
    function spot(o, yard) {
      if (yard === 50) return 'midfield';
      return (yard < 50 ? 'own ' : 'opp ') + (yard < 50 ? yard : 100 - yard);
    }
    function preSnap(o) {
      if (!LOG) return;
      var ord = ['', '1st', '2nd', '3rd', '4th'][st.down] || '';
      var togo = st.yard + st.togo >= 100 ? 'goal' : st.togo;
      pre = ord + ' & ' + togo + ' at ' + spot(o, st.yard);
      preSt = { poss: o, yard: st.yard, down: st.down, togo: st.togo };
    }
    function yds(n) {
      if (n === 0) return 'no gain';
      if (n < 0) return 'a loss of ' + -n;
      return n + (n === 1 ? ' yard' : '');
    }
    /* anim describes the play for the 2D viewer. It only copies values the
       engine already drew, so a logged game plays out exactly like a
       simmed one. */
    function note(o, kind, text, call, anim) {
      if (!LOG) return;
      LOG.push({
        team: o,
        kind: kind,
        text: text,
        situation: pre,
        q: st.ot ? 5 : st.q,
        clock: Math.max(0, st.clock),
        score: [score[0], score[1]],
        off: call && call.off ? (OFF_CALLS[call.off] || {}).label : null,
        def: call && call.def ? (DEF_CALLS[call.def] || {}).label : null,
        before: preSt,
        anim: anim || null,
        after: null,
      });
      pre = '';
      preSt = null;
    }
    /* Where things stand once a snap (and any kick after it) is over */
    function stamp() {
      if (!LOG) return;
      var a = {
        poss: st.poss,
        yard: st.yard,
        down: st.down,
        togo: st.togo,
        clock: Math.max(0, st.clock),
        q: st.ot ? 5 : st.q,
        score: [score[0], score[1]],
      };
      for (var i = LOG.length - 1; i >= 0 && !LOG[i].after; i--) LOG[i].after = a;
    }

    function runPlay(o, carrierOverride, M) {
      M = M || NEUTRAL;
      var off = sides[o],
        def = sides[1 - o],
        m = mu[o];
      var c = carrierOverride || chooseCarrier(off);
      /* a tired runner loses a step; a tired front seven gives up a few yards */
      var front = defTired(def, [
        ['DT', 2],
        ['EDGE', 2],
        ['LB', 3],
      ]);
      var edge = m.run + M.runEdge - tiredPts(c) + front;
      if (M !== NEUTRAL && c && M.carrierAttr) edge += (attr(c, M.carrierAttr) - 75) * 0.12;
      var y;
      var r = rnd();
      var stuff = clamp(0.17 - 0.004 * edge + M.stuff, 0.08, M === NEUTRAL ? 0.28 : 0.36);
      var boom = clamp((0.035 + 0.0012 * edge) * M.boomMult + M.boom, 0.015, M === NEUTRAL ? 0.07 : 0.12);
      if (c && c.positions[0] === 'QB') boom += 0.02;
      if (r < stuff) y = -ri(0, 3);
      else if (r < stuff + boom) y = Math.round(11 + expo(13));
      else y = Math.round(1.5 + expo(3.75) + edge * T.runShift);
      /* a flash of greatness: he breaks one */
      if (r >= stuff + boom && flashes(c)) y = Math.max(y, Math.round(11 + expo(13)));
      if (st.yard >= 90) y = Math.min(y, Math.round(2 + expo(2.5))); /* compressed field */
      if (st.yard + y <= 0 && rnd() < 0.75) y = 1 - st.yard; /* backed up: the runner falls forward */
      return { carrier: c, yards: y };
    }

    /* ── Live plays (coach mode) ──────────────────────────────
       When the user calls a play in coach mode, the snap pauses twice:
       at the throw, so the user picks the receiver ('target'), and once
       a ball carrier has the ball, so the user runs with it ('carry').
       The screen plays out the run and answers with the yards gained.
       A null answer at either pause plays the snap the normal way. */
    function rate(p, key) {
      return p ? attr(p, key, ovr(p)) : 55;
    }
    var LIVE_AIR = {
      pass_quick: { WR1: 6, WR2: 5, WR3: 4, TE: 5, RB: 2 },
      pass_med: { WR1: 13, WR2: 11, WR3: 9, TE: 10, RB: 3 },
      pass_deep: { WR1: 28, WR2: 24, WR3: 14, TE: 12, RB: 3 },
      play_action: { WR1: 22, WR2: 14, WR3: 10, TE: 9, RB: 2 },
      screen: { WR1: 3, WR2: 2, WR3: 1, TE: 2, RB: -1 },
    };
    function passTargets(o, call) {
      var off = sides[o],
        def = sides[1 - o];
      var air = LIVE_AIR[call.off] || { WR1: 10, WR2: 8, WR3: 6, TE: 7, RB: 2 };
      var slots = [
        { g: 'WR', i: 0, slot: 'WR1', vs: def.CB[0] },
        { g: 'WR', i: 1, slot: 'WR2', vs: def.CB[1] },
        { g: 'WR', i: 2, slot: 'WR3', vs: def.CB[2] || def.SS[0] },
        { g: 'TE', i: 0, slot: 'TE', vs: def.LB[0] || def.SS[0] },
        { g: 'RB', i: 0, slot: 'RB', vs: def.LB[1] || def.LB[0] },
      ];
      var seen = {};
      var out = [];
      slots.forEach(function (sl) {
        var p = off[sl.g][sl.i];
        if (!p || seen[p.id]) return;
        seen[p.id] = true;
        var rec = (rate(p, 'routeRunning') + rate(p, 'release') + rate(p, 'speed')) / 3;
        var cov = sl.vs
          ? (Math.max(rate(sl.vs, 'manCoverage'), rate(sl.vs, 'zoneCoverage')) + rate(sl.vs, 'speed')) / 2
          : 55;
        var a = Math.round(air[sl.slot] + (rnd() - 0.5) * 4);
        var depthCost = a >= 18 ? -0.12 : a >= 10 ? -0.04 : 0.06;
        var open = clamp(0.58 + (rec - cov) * 0.015 + depthCost + (rnd() - 0.5) * 0.6, 0.05, 0.95);
        out.push({ p: p, slot: sl.slot, air: Math.min(a, 100 - st.yard), open: open, vs: sl.vs });
      });
      return out;
    }
    function carryInfo(o, c, kind, air) {
      var off = sides[o],
        def = sides[1 - o];
      var list = [];
      function push(p, role) {
        if (!p) return;
        list.push({
          id: p.id,
          name: nm(p),
          role: role,
          spd: rate(p, 'speed'),
          acc: rate(p, 'acceleration'),
          tkl: (rate(p, 'tackle') + rate(p, 'pursuit')) / 2,
        });
      }
      push(def.EDGE[0], 'dl');
      push(def.DT[0], 'dl');
      push(def.DT[1], 'dl');
      push(def.EDGE[1], 'dl');
      def.LB.slice(0, 3).forEach(function (p) {
        push(p, 'lb');
      });
      def.CB.slice(0, 2).forEach(function (p) {
        push(p, 'cb');
      });
      push(def.FS[0], 's');
      push(def.SS[0], 's');
      return {
        kind: kind,
        air: air,
        yard: st.yard,
        togo: st.togo,
        /* how well the line is blocking: more free defenders when it is losing */
        block: clamp(0.5 + (off.u.ol - def.u.runD) * 0.025, 0.15, 0.85),
        carrier: {
          id: c.id,
          name: nm(c),
          pos: c.positions[0],
          /* a tired carrier is a step slower */
          spd: rate(c, 'speed') - tiredPts(c),
          acc: rate(c, 'acceleration') - tiredPts(c),
          agi: rate(c, 'agility') - tiredPts(c),
          elu: (rate(c, 'elusiveness') + rate(c, 'jukeMoves')) / 2 - tiredPts(c),
          brk: (rate(c, 'trucking') + rate(c, 'carrying')) / 2 - tiredPts(c),
          energy: Math.round(en(c) * 100),
        },
        defenders: list,
      };
    }
    /* The screen's answer: yards past the spot the carrier started */
    function carryResult(ans, o, start) {
      if (!ans || typeof ans.yards !== 'number' || isNaN(ans.yards)) return null;
      var y = Math.round(clamp(ans.yards, -15, 110));
      var tackler = null;
      if (ans.tackler != null) {
        var def = sides[1 - o];
        ['EDGE', 'DT', 'LB', 'CB', 'FS', 'SS'].forEach(function (g) {
          (def[g] || []).forEach(function (p) {
            if (String(p.id) === String(ans.tackler)) tackler = p;
          });
        });
      }
      return { yards: Math.max(y, -(st.yard + start)), tackler: tackler, oob: !!ans.oob };
    }
    function slotOf(off, p) {
      var w = off.WR.indexOf(p);
      if (w >= 0 && w < 3) return 'WR' + (w + 1);
      if (off.TE.indexOf(p) >= 0) return 'TE';
      if (off.RB.indexOf(p) >= 0) return 'RB';
      return 'WR1';
    }
    function tackleBy(def, o, onPass, p) {
      if (!p) return creditTackle(def, o, onPass);
      add(p, 'tackles');
      tot[o].teamTackles++;
    }

    /* One snap. Returns nothing; updates state. */
    function* snap(call) {
      var o = st.poss,
        off = sides[o],
        def = sides[1 - o],
        m = mu[o];
      var M = callMods(call);
      var t = tot[o];
      var h = hurry(o);
      preSnap(o);
      t.plays++;
      if (st.down === 3) t.thirdAtt++;
      if (st.down === 4) t.fourthAtt++;
      var startDown = st.down;
      var gain = 0;
      var clockSec;
      var qb = off.QB[0];
      var isPass = M !== NEUTRAL ? !!(OFF_CALLS[call.off] || {}).pass : choosePass(o);

      if (isPass) {
        /* ── Pass play ── */
        var sackP = clamp(T.sackBase * Math.exp(-T.sackSlope * m.prot) * M.sack, 0.025, M === NEUTRAL ? 0.14 : 0.24);
        if (rnd() < sackP) {
          var loss = Math.round(4 + rnd() * 6);
          t.sacksTaken++;
          t.sackYds += loss;
          add(qb, 'sacksTaken');
          var sk = sacker(def);
          add(sk, 'sacks');
          gain = -loss;
          clockSec = h ? 18 : T.secSack;
          if (rnd() < T.sackFumbleLost) {
            t.fumbles++;
            spend(clockSec);
            var recYard = st.yard - loss;
            note(o, 'turnover', nm(qb) + ' sacked by ' + nm(sk) + ' and fumbles. The defense recovers.', call, {
              type: 'sack',
              gain: -loss,
              fumble: true,
            });
            if (recYard <= 0) {
              st.poss = 1 - o;
              touchdown(1 - o, null, 'return');
              return;
            }
            changePossession(100 - recYard);
            return;
          }
          note(o, 'sack', nm(qb) + ' sacked by ' + nm(sk) + ' for ' + yds(-loss), call, { type: 'sack', gain: -loss });
        } else if (rnd() < (0.03 + Math.max(0, off.qbMobility - 70) * 0.0015) * M.scramble) {
          /* Scramble */
          var sc = runPlay(o, qb);
          gain = Math.max(0, sc.yards) + 2;
          t.rushAtt++;
          add(qb, 'rushAttempts');
          clockSec = h ? T.secHurryRun : T.secRun;
          if (st.yard + gain >= 100) {
            gain = 100 - st.yard;
            t.rushYds += gain;
            t.rushTDs++;
            add(qb, 'rushingYards', gain);
            add(qb, 'rushingTD');
            spend(clockSec);
            note(o, 'td', nm(qb) + ' scrambles ' + gain + ' yards for a touchdown', call, {
              type: 'scramble',
              gain: gain,
            });
            touchdown(o);
            return;
          }
          t.rushYds += gain;
          add(qb, 'rushingYards', gain);
          creditTackle(def, o, false);
          note(o, 'play', nm(qb) + ' scrambles for ' + yds(gain), call, { type: 'scramble', gain: gain });
        } else {
          var picked = null,
            scrambled = false;
          if (call && call.live) {
            var choices = passTargets(o, call);
            if (choices.length) {
              var pickAns = yield ask('target', {
                targets: choices.map(function (c) {
                  return {
                    id: c.p.id,
                    name: nm(c.p),
                    pos: c.p.positions[0],
                    slot: c.slot,
                    air: c.air,
                    open: Math.round(c.open * 100) / 100,
                  };
                }),
              });
              if (pickAns && pickAns.target != null && choices[pickAns.target]) picked = choices[pickAns.target];
              else if (pickAns && pickAns.away) {
                /* nobody open: he throws it away. An incompletion, never a pick. */
                t.passAtt++;
                add(qb, 'passAttempts');
                gain = 0;
                clockSec = T.secIncomplete;
                note(o, 'play', nm(qb) + ' throws it away', call, { type: 'incomplete', depth: null, away: true });
                scrambled = true; /* the snap is over: the down advances below */
              } else if (pickAns && pickAns.run) {
                /* he tucks it and takes off */
                var sAns = yield ask('carry', carryInfo(o, qb, 'scramble', 0));
                var sr = carryResult(sAns, o, 0);
                var sy = sr ? sr.yards : Math.max(0, runPlay(o, qb).yards) + 2;
                clockSec = h ? T.secHurryRun : T.secRun;
                if (sy < 0) {
                  /* brought down behind the line: a sack */
                  t.sacksTaken++;
                  t.sackYds -= sy;
                  add(qb, 'sacksTaken');
                  if (sr && sr.tackler) add(sr.tackler, 'sacks');
                  gain = sy;
                  note(o, 'sack', nm(qb) + ' scrambles and is brought down for ' + yds(sy), call, {
                    type: 'sack',
                    gain: sy,
                    live: !!sr,
                  });
                } else {
                  gain = Math.min(sy, 100 - st.yard);
                  t.rushAtt++;
                  add(qb, 'rushAttempts');
                  t.rushYds += gain;
                  add(qb, 'rushingYards', gain);
                  if (st.yard + gain >= 100) {
                    t.rushTDs++;
                    add(qb, 'rushingTD');
                    spend(clockSec);
                    note(o, 'td', nm(qb) + ' scrambles ' + gain + ' yards for a touchdown', call, {
                      type: 'scramble',
                      gain: gain,
                      live: !!sr,
                    });
                    touchdown(o);
                    return;
                  }
                  tackleBy(def, o, false, sr && sr.tackler);
                  note(o, 'play', nm(qb) + ' scrambles for ' + yds(gain), call, {
                    type: 'scramble',
                    gain: gain,
                    live: !!sr,
                  });
                }
                scrambled = true;
              }
            }
          }
          if (scrambled) {
            /* he threw it away or ran: the ball advances below */
          } else {
            t.passAtt++;
            add(qb, 'passAttempts');
            var target = picked ? picked.p : chooseTarget(off);
            /* where the picture shows this throw going: the user's pick, or the
               QB's own choice among the receivers on the pick screen */
            var shown = picked;
            if (!shown && call && call.live && choices && choices.length) {
              choices.forEach(function (c) {
                if (c.p === target) shown = c;
              });
              if (!shown) {
                shown = choices[0];
                target = shown.p;
              }
            }
            var shownSlot = shown ? shown.slot : null;
            add(target, 'targets');
            var intP = clamp(T.intBase * Math.exp(-T.intSlope * m.pass) * M.int, 0.008, M === NEUTRAL ? 0.05 : 0.09);
            /* throwing into coverage is how picks happen; an open man is safe */
            if (picked) intP = clamp(intP * (picked.open < 0.3 ? 2.6 : picked.open < 0.55 ? 1.1 : 0.45), 0.004, 0.25);
            if (rnd() < intP) {
              t.intThrown++;
              add(qb, 'interceptionsThrown');
              var picker = picked && picked.vs && rnd() < 0.7 ? picked.vs : interceptor(def);
              add(picker, 'interceptions');
              var air = picked ? Math.max(3, picked.air) : 8 + expo(9);
              var at = st.yard + air;
              spend(h ? 8 : 10);
              if (at >= 100) {
                note(o, 'turnover', nm(qb) + ' intercepted in the end zone by ' + nm(picker) + '. Touchback.', call, {
                  type: 'int',
                  air: Math.round(air),
                  slot: shownSlot,
                  ret: 0,
                });
                changePossession(20); /* intercepted in the end zone: touchback */
                return;
              }
              var retY = expo(9);
              if (rnd() < 0.065) {
                note(o, 'turnover', nm(qb) + ' intercepted by ' + nm(picker) + ', returned for a touchdown', call, {
                  type: 'int',
                  air: Math.round(air),
                  slot: shownSlot,
                  six: true,
                });
                st.poss = 1 - o;
                touchdown(1 - o, null, 'return');
                return;
              }
              note(o, 'turnover', nm(qb) + ' intercepted by ' + nm(picker), call, {
                type: 'int',
                air: Math.round(air),
                slot: shownSlot,
                ret: Math.round(retY),
              });
              changePossession(100 - at + retY);
              return;
            }
            /* tired receivers and quarterbacks miss more; tired coverage misses more too */
            var cover = defTired(def, [
              ['CB', 3],
              ['FS', 1],
              ['SS', 1],
            ]);
            var recOvr = (target ? ovr(target) - tiredPts(target) : 60) - tiredPts(qb) * 0.5 + cover;
            var compP = clamp(
              T.compBase + T.compSlope * m.pass + (recOvr - 75) * 0.002 + M.comp,
              M === NEUTRAL ? 0.45 : 0.22,
              M === NEUTRAL ? 0.82 : 0.9,
            );
            if (picked) compP = clamp(compP + (picked.open - 0.55) * 0.7, 0.08, 0.96);
            var liveTackler = null,
              liveOob = null,
              livePlay = false;
            if (rnd() < compP) {
              var rr = rnd();
              var deep =
                M.deep != null ? M.deep : clamp(0.1 + 0.004 * m.pass + m.bigPlay + (off.qbArm - 75) * 0.002, 0.04, 0.2);
              var med = M.med != null ? M.med : 0.33;
              var y;
              var depth = M.screen ? 'screen' : rr < deep ? 'deep' : rr < deep + med ? 'med' : 'short';
              if (M.screen) y = rnd() < 0.12 ? -ri(1, 4) : 1 + expo(4.2 + M.yac);
              else if (rr < deep) y = 20 + expo(12.5) + M.deepYds;
              else if (rr < deep + med) y = 8 + expo(5.5);
              else y = rnd() < 0.08 ? -ri(1, 3) : 1.2 + expo(4.6 + M.yac);
              /* a flash of greatness: he breaks a tackle and keeps going */
              if (flashes(target)) y = Math.max(y, 0) + 8 + expo(10);
              /* On third and fourth down, receivers run their routes to the
               sticks, so many short throws land past the marker. */
              if (st.down >= 3 && st.togo >= 3 && st.togo <= 12 && y < st.togo && rnd() < 0.45) y = st.togo + ri(0, 2);
              y = Math.round(y * (1 + 0.008 * m.pass) * M.yards);
              if (st.yard >= 90) y = Math.min(y, 100 - st.yard);
              if (call && call.live) {
                /* the ball arrives at the catch point, then the user runs with it */
                var airY = picked
                  ? picked.air
                  : depth === 'deep'
                    ? 20 + ri(0, 8)
                    : depth === 'med'
                      ? 9 + ri(0, 5)
                      : depth === 'screen'
                        ? ri(-2, 1)
                        : 3 + ri(0, 4);
                airY = Math.min(airY, 100 - st.yard);
                if (st.yard + airY < 100) {
                  var cInfo = carryInfo(o, target, 'catch', airY);
                  cInfo.slot = picked ? picked.slot : slotOf(off, target);
                  cInfo.open = picked ? Math.round(picked.open * 100) / 100 : 0.5;
                  var cAns = yield ask('carry', cInfo);
                  var cr = carryResult(cAns, o, airY);
                  if (cr) {
                    y = airY + cr.yards;
                    liveTackler = cr.tackler;
                    liveOob = cr.oob;
                    livePlay = true;
                  }
                } else y = airY;
              }
              gain = y;
              t.passCmp++;
              add(qb, 'passCompletions');
              add(target, 'receptions');
              var outOfBounds = liveOob != null ? liveOob : rnd() < (h ? 0.55 : 0.22);
              clockSec = h ? (outOfBounds ? 8 : T.secHurryComplete) : outOfBounds ? 9 : T.secComplete;
              if (st.yard + gain >= 100) {
                gain = 100 - st.yard;
                t.passYds += gain;
                t.passTDs++;
                add(qb, 'passingYards', gain);
                add(qb, 'passingTD');
                add(target, 'receivingYards', gain);
                add(target, 'receivingTD');
                spend(clockSec);
                note(o, 'td', nm(qb) + ' throws ' + gain + ' yards to ' + nm(target) + ' for a touchdown', call, {
                  type: 'pass',
                  depth: depth,
                  gain: gain,
                  live: livePlay,
                  /* caught in the end zone after a pick: thrown from the pick picture */
                  slot: !livePlay && call && call.live ? shownSlot : null,
                });
                touchdown(o);
                return;
              }
              t.passYds += gain;
              add(qb, 'passingYards', gain);
              add(target, 'receivingYards', gain);
              if (!livePlay && rnd() < T.fumbleCatch) {
                t.fumbles++;
                creditTackle(def, o, true);
                spend(clockSec);
                note(
                  o,
                  'turnover',
                  nm(target) + ' catches it for ' + yds(gain) + ' but fumbles. The defense recovers.',
                  call,
                  { type: 'pass', depth: depth, gain: gain, fumble: true },
                );
                changePossession(100 - (st.yard + gain));
                return;
              }
              tackleBy(def, o, true, liveTackler);
              note(o, 'play', nm(qb) + ' to ' + nm(target) + ' for ' + yds(gain), call, {
                type: 'pass',
                depth: depth,
                gain: gain,
                live: livePlay,
              });
            } else {
              clockSec = T.secIncomplete;
              note(o, 'play', nm(qb) + ' incomplete, intended for ' + nm(target), call, {
                type: 'incomplete',
                depth: call && call.off === 'pass_deep' ? 'deep' : call && call.off === 'screen' ? 'screen' : null,
                /* the receiver the user picked, so the picture throws to him */
                slot: shownSlot,
                air: shown ? shown.air : null,
              });
            }
          }
        }
      } else {
        /* ── Run play ── */
        var rp = runPlay(o, null, M);
        var runTackler = null,
          runLive = false;
        /* a stuffed run is stopped at the line; otherwise the user takes the handoff */
        if (call && call.live && rp.carrier && rp.yards > 0) {
          var rInfo = carryInfo(o, rp.carrier, 'run', 0);
          rInfo.lane = call.off === 'run_out' ? 'out' : 'in';
          var rAns = yield ask('carry', rInfo);
          var rr2 = carryResult(rAns, o, 0);
          if (rr2) {
            rp.yards = rr2.yards;
            runTackler = rr2.tackler;
            runLive = true;
          }
        }
        gain = rp.yards;
        t.rushAtt++;
        add(rp.carrier, 'rushAttempts');
        clockSec = h ? T.secHurryRun : milk(o) ? 40 : T.secRun;
        var how = M !== NEUTRAL && call.off === 'run_out' ? ' runs outside' : M !== NEUTRAL ? ' runs inside' : ' runs';
        var runAnim = {
          type: 'run',
          live: runLive,
          gain: gain,
          lane: M !== NEUTRAL ? (call.off === 'run_out' ? 'out' : 'in') : null,
        };
        if (st.yard + gain >= 100) {
          gain = 100 - st.yard;
          t.rushYds += gain;
          t.rushTDs++;
          add(rp.carrier, 'rushingYards', gain);
          add(rp.carrier, 'rushingTD');
          spend(clockSec);
          runAnim.gain = gain;
          note(o, 'td', nm(rp.carrier) + how + ' ' + gain + ' yards for a touchdown', call, runAnim);
          touchdown(o);
          return;
        }
        if (st.yard + gain <= 0) {
          t.rushYds += gain;
          add(rp.carrier, 'rushingYards', gain);
          spend(clockSec);
          note(o, 'score', nm(rp.carrier) + ' is tackled in the end zone. Safety.', call, runAnim);
          safety(1 - o);
          return;
        }
        t.rushYds += gain;
        add(rp.carrier, 'rushingYards', gain);
        if (!runLive && rnd() < T.fumbleRun) {
          t.fumbles++;
          creditTackle(def, o, false);
          spend(clockSec);
          runAnim.fumble = true;
          note(
            o,
            'turnover',
            nm(rp.carrier) + ' fumbles after ' + yds(gain) + '. The defense recovers.',
            call,
            runAnim,
          );
          changePossession(100 - (st.yard + gain));
          return;
        }
        tackleBy(def, o, false, runTackler);
        note(o, 'play', nm(rp.carrier) + how + ' for ' + yds(gain), call, runAnim);
      }

      /* Advance the ball */
      spend(clockSec);
      if (st.yard + gain <= 0) {
        note(o, 'score', 'Brought down in the end zone. Safety.');
        safety(1 - o);
        return;
      }
      st.yard += gain;
      if (gain >= st.togo) {
        t.firstDowns++;
        if (startDown === 3) t.thirdConv++;
        if (startDown === 4) t.fourthConv++;
        st.down = 1;
        st.togo = Math.min(10, 100 - st.yard);
      } else {
        st.down++;
        st.togo -= gain;
        if (st.down > 4) {
          note(o, 'turnover', 'Turnover on downs');
          changePossession(100 - st.yard); /* turnover on downs */
          return;
        }
      }
    }

    function endOfHalfKick(o) {
      /* Last seconds of a half: kick if in range and it helps */
      if (st.clock > 20 || !canKick(o)) return false;
      var d = diffFor(o);
      if (st.q === 2) return true;
      if (st.q === 4 && d >= -3 && d <= 0) return true;
      if (st.ot && d >= -3 && d <= 0) return true;
      return false;
    }

    /* What a coach mode game pauses to ask for */
    function ask(need, extra) {
      var o = st.poss;
      var a = {
        need: need,
        fourth: st.down === 4,
        canKick: canKick(o),
        fgDistance: 100 - st.yard + 17,
      };
      if (extra)
        Object.keys(extra).forEach(function (k) {
          a[k] = extra[k];
        });
      return a;
    }

    /* Before each snap: second units in a fourth-quarter blowout, then a
       breather or two for tired DL, EDGE and RB starters */
    /* After an injury: the next man up takes his spot from the next snap */
    function rebuild() {
      base = [buildSide(home, outNow), buildSide(away, outNow)];
      base[0].edge = coachingEdges(base[0], base[1], strats[0], strats[1], true);
      base[1].edge = coachingEdges(base[1], base[0], strats[1], strats[0], false);
      baseMu = [matchup(base[0], base[1]), matchup(base[1], base[0])];
      blow = null;
      blowMu = null;
      base.forEach(suitUp);
    }
    function snapCrew(s, offense) {
      var g = offense
        ? [
            ['QB', 1],
            ['RB', 1],
            ['WR', 3],
            ['TE', 1],
            ['T', 2],
            ['G', 2],
            ['C', 1],
          ]
        : [
            ['EDGE', 2],
            ['DT', 2],
            ['LB', 3],
            ['CB', 3],
            ['FS', 1],
            ['SS', 1],
          ];
      var out = [];
      g.forEach(function (x) {
        (s[x[0]] || []).slice(0, x[1]).forEach(function (p) {
          if (p && out.indexOf(p) < 0) out.push(p);
        });
      });
      return out;
    }
    /* Every defender on the field for the snap wears down a little */
    function tireDefense(o) {
      snapCrew(sides[1 - o], false).forEach(function (p) {
        var g = p.positions[0];
        tire(p, g === 'DT' || g === 'EDGE' ? FATIGUE.snapDL : g === 'LB' ? FATIGUE.snapLB : FATIGUE.snapDB);
      });
    }
    /* How tired a defense's front or its coverage is, in rating points */
    function defTired(def, groups) {
      var n = 0,
        sum = 0;
      groups.forEach(function (x) {
        (def[x[0]] || []).slice(0, x[1]).forEach(function (p) {
          n++;
          sum += tiredPts(p);
        });
      });
      return n ? sum / n : 0;
    }
    /* Did anyone get hurt on the snap that was just run? */
    function injuryCheck(o) {
      var any = false;
      [o, 1 - o].forEach(function (k) {
        var team = k === 0 ? home : away;
        snapCrew(sides[k], k === o).forEach(function (p) {
          if (hurt[p.id]) return;
          var risk = typeof window.capInjuryRisk === 'function' ? window.capInjuryRisk(p) / 0.025 : 1;
          var tired = en(p) < FATIGUE.tired ? 1 + (FATIGUE.tired - en(p)) * INJURY.tiredSlope : 1;
          if (rnd() >= INJURY.perSnap * risk * tired * (touched[p.id] || 1)) return;
          hurt[p.id] = true;
          any = true;
          var inj = typeof window.capInjuryRoll === 'function' ? window.capInjuryRoll(p) : null;
          inj = inj || { type: 'Undisclosed', severity: 'minor', weeks: 1 };
          injuries.push({
            id: p.id,
            teamId: team.id,
            name: p.name,
            pos: p.positions[0],
            type: inj.type,
            severity: inj.severity,
            weeks: inj.weeks,
          });
          var line = nm(p) + ' is hurt on the play (' + inj.type.toLowerCase() + ') and is out for the game.';
          if (LOG && LOG.length) {
            var last = LOG[LOG.length - 1];
            last.text += ' ' + line;
            /* the screen pops up a notice when it shows this play */
            (last.hurt = last.hurt || []).push({
              id: p.id,
              name: p.name,
              pos: p.positions[0],
              side: k,
              type: inj.type,
            });
          }
          if (opts.view) {
            opts.view.injured = opts.view.injured || [];
            opts.view.injured.push({ id: p.id, name: p.name, pos: p.positions[0], side: k, type: inj.type });
          }
        });
      });
      if (any) rebuild();
    }

    /* The team the user coaches while he is in charge: the game makes no
       subs for it (no breathers, no blowout backups). Watching or simming,
       the game subs for him as it does for everyone. */
    function userSide() {
      var manual = opts.manual && opts.manual.on; /* the user is coaching: he makes every sub himself */
      return manual && (control === 0 || control === 1) ? control : -1;
    }
    /* Auto subs: a tired starter sits a snap or more for a fresher backup */
    function freshSubs(s, defense) {
      var v = null;
      function swap(g, i, j) {
        var list = s[g] || [];
        var a = list[i],
          b = list[j];
        if (!a || !b || en(a) >= FATIGUE.autoSub || en(b) < en(a) + 0.08) return;
        if (!v) {
          v = {};
          Object.keys(s).forEach(function (k) {
            v[k] = s[k];
          });
        }
        if (v[g] === list) v[g] = list.slice();
        v[g][i] = b;
        v[g][j] = a;
      }
      /* starters 0..n-1 trade places with the backups behind them */
      function group(g, n) {
        var spare = n;
        for (var i = 0; i < n; i++) {
          var before = v && v[g];
          swap(g, i, spare);
          if (v && v[g] !== before) spare++;
        }
      }
      if (defense) {
        group('EDGE', 2);
        group('DT', 2);
        group('LB', 3);
        group('CB', 3);
        group('FS', 1);
        group('SS', 1);
      } else {
        group('RB', 1);
        group('TE', 1);
        group('WR', 3);
      }
      return v || s;
    }
    /* Who is out there for this snap's offense */
    function onField(s) {
      return s.QB.slice(0, 1).concat(s.RB.slice(0, 1), s.WR.slice(0, 3), s.TE.slice(0, 1));
    }
    function setLineups() {
      var garbage = st.q === 4 && !st.ot && Math.abs(score[0] - score[1]) >= BLOWOUT_MARGIN;
      var mine = userSide();
      var lineup = base,
        m = baseMu;
      if (garbage) {
        if (!blow) {
          blow = [blowoutSide(base[0]), blowoutSide(base[1])];
          blowMu = [matchup(blow[0], blow[1]), matchup(blow[1], blow[0])];
        }
        lineup = blow;
        m = blowMu;
        if (mine >= 0) {
          /* his team keeps his depth chart; the other team rests its starters */
          lineup = blow.slice();
          lineup[mine] = base[mine];
          m = [matchup(lineup[0], lineup[1]), matchup(lineup[1], lineup[0])];
        }
        [0, 1].forEach(function (k) {
          var v = lineup[k];
          v.QB.slice(0, 1)
            .concat(
              v.RB.slice(0, 2),
              v.WR.slice(0, 3),
              v.TE.slice(0, 1),
              v.T.slice(0, 2),
              v.G.slice(0, 2),
              v.C.slice(0, 1),
            )
            .concat(
              v.EDGE.slice(0, 2),
              v.DT.slice(0, 2),
              v.LB.slice(0, 3),
              v.CB.slice(0, 3),
              v.FS.slice(0, 1),
              v.SS.slice(0, 1),
            )
            .forEach(function (p) {
              played[p.id] = true;
            });
        });
      }
      var o = st.poss;
      sides[o] = mine === o ? lineup[o] : freshSubs(lineup[o]);
      sides[1 - o] = mine === 1 - o ? lineup[1 - o] : freshSubs(lineup[1 - o], true);
      mu[0] = m[0];
      mu[1] = m[1];
      /* Rest: the offense's backups catch their breath on the sideline,
         and the other team's offense rests while its defense is out there */
      var out = {};
      onField(sides[o]).forEach(function (p) {
        out[p.id] = true;
      });
      ['QB', 'RB', 'WR', 'TE'].forEach(function (g) {
        lineup[o][g].forEach(function (p) {
          if (!out[p.id]) rest(p, FATIGUE.restBench);
        });
        lineup[1 - o][g].forEach(function (p) {
          rest(p, FATIGUE.restDefense);
        });
      });
      /* and the same for defenders: the offense's defense rests, and the
         defense's backups rest on the sideline */
      var dOut = {};
      snapCrew(sides[1 - o], false).forEach(function (p) {
        dOut[p.id] = true;
      });
      ['EDGE', 'DT', 'LB', 'CB', 'FS', 'SS'].forEach(function (g) {
        lineup[o][g].forEach(function (p) {
          rest(p, FATIGUE.restDefense);
        });
        lineup[1 - o][g].forEach(function (p) {
          if (!dOut[p.id]) rest(p, FATIGUE.restBench);
        });
      });
      /* The user's tired players, for a breather alert on his screen */
      if (opts.view && (control === 0 || control === 1)) {
        var who = base[control];
        var seen = {};
        var offIds = {};
        onField(who)
          .concat(who.RB.slice(1, 2), who.WR.slice(3, 4))
          .forEach(function (p) {
            if (p) offIds[p.id] = true;
          });
        opts.view.tired = onField(who)
          .concat(who.RB.slice(1, 2), who.WR.slice(3, 4), snapCrew(who, false))
          .filter(function (p) {
            if (!p || seen[p.id]) return false;
            seen[p.id] = true;
            return en(p) < FATIGUE.tired;
          })
          .map(function (p) {
            return {
              id: p.id,
              name: p.name,
              pos: p.positions[0],
              energy: Math.round(en(p) * 100),
              unit: offIds[p.id] ? 'off' : 'def',
            };
          });
        /* everyone of his on the field, freshest last, for the energy line */
        opts.view.lineup = {
          off: onField(who),
          def: snapCrew(who, false),
        };
        Object.keys(opts.view.lineup).forEach(function (u) {
          opts.view.lineup[u] = opts.view.lineup[u]
            .filter(Boolean)
            .map(function (p) {
              return { name: p.name, pos: p.positions[0], energy: Math.round(en(p) * 100) };
            })
            .sort(function (a, b) {
              return a.energy - b.energy;
            });
        });
        opts.view.energy = function (id) {
          return energy[id] != null ? Math.round(energy[id] * 100) : 100;
        };
      }
    }

    function* playPeriod() {
      while (st.clock > 0 && !st.over) {
        stamp();
        setLineups();
        var o = st.poss;
        var userOff = control === o,
          userDef = control === 1 - o;
        var answer = null,
          asked = false;
        if (st.down === 4) {
          var callFourth = null;
          if (userOff) {
            answer = yield ask('offense');
            asked = true;
            callFourth = answer ? answer.fourth || (answer.play ? 'go' : null) : null;
          }
          if (!callFourth) callFourth = decideFourth(o);
          if (callFourth === 'fg') {
            fieldGoal(o);
            continue;
          }
          if (callFourth === 'punt') {
            punt(o);
            continue;
          }
        } else if (endOfHalfKick(o)) {
          fieldGoal(o);
          continue;
        } else if (st.q === 4 && diffFor(o) > 0 && st.clock <= 40 * (4 - st.down) && st.clock < 130) {
          /* Victory formation */
          tot[o].plays++;
          tot[o].rushAtt++;
          add(sides[o].QB[0], 'rushAttempts');
          add(sides[o].QB[0], 'rushingYards', -1);
          tot[o].rushYds -= 1;
          preSnap(o);
          spend(42);
          note(o, 'play', nm(sides[o].QB[0]) + ' takes a knee', null, { type: 'kneel' });
          st.down++;
          continue;
        }
        var call = null;
        if (userOff) {
          if (!asked) answer = yield ask('offense');
          if (answer && answer.play && OFF_CALLS[answer.play]) {
            call = { off: answer.play, def: cpuDefCall(o), live: !!opts.interactive };
            remember(userOffCalls, answer.play);
          }
        } else if (userDef) {
          answer = yield ask('defense');
          if (answer && answer.play && DEF_CALLS[answer.play]) {
            call = { off: cpuOffCall(o), def: answer.play };
            remember(userDefCalls, answer.play);
          }
        }
        touched = {};
        yield* snap(call);
        tireDefense(o);
        injuryCheck(o);
      }
    }

    if (opts.view) {
      opts.view.st = st;
      opts.view.score = score;
      opts.view.quarters = quarters;
      opts.view.totals = tot;
      opts.view.stats = ps;
    }

    /* ── Regulation ── */
    kickoff(1 - openingReceiver);
    for (st.q = 1; st.q <= 4 && !st.over; st.q++) {
      st.clock = 900;
      if (st.q === 3) {
        /* Second-half kickoff goes to the other team */
        kickoff(openingReceiver);
      }
      yield* playPeriod();
      if (LOG && st.q < 4) note(st.poss, 'period', st.q === 2 ? 'Halftime' : 'End of quarter ' + st.q);
    }
    st.q = 4;

    /* ── Overtime ── */
    var overtime = false;
    while (score[0] === score[1]) {
      if (!opts.isPlayoff && st.otPeriods >= 1) break;
      overtime = true;
      st.ot = true;
      st.over = false;
      st.otPeriods++;
      st.clock = opts.isPlayoff ? 900 : 600;
      if (st.otPeriods === 1) {
        if (LOG) note(st.poss, 'period', 'Overtime');
        st.otPoss = [0, 0];
        kickoff(rnd() < 0.5 ? 0 : 1);
      }
      yield* playPeriod();
    }
    stamp();
    if (opts.view) opts.view.final = true;

    /* ── Wrap up totals in the shape the rest of the game reads ── */
    [0, 1].forEach(function (o) {
      var t = tot[o],
        opp = tot[1 - o];
      t.teamSacks = t.sacksTaken; /* the opponent's defense reads these */
      t.defInts = t.intThrown;
      t.turnoversCommitted = t.intThrown + t.fumbles;
      t.totalYds = t.passYds + t.rushYds;
      t.netPassYds = t.passYds - t.sackYds;
      t.points = score[o];
      t.oppPoints = score[1 - o];
      t.quarters = quarters[o].slice();
      t.offFit = Math.round(base[o].offFit);
      t.defFit = Math.round(base[o].defFit);
      void opp;
    });

    return {
      homeScore: score[0],
      awayScore: score[1],
      homeTotals: tot[0],
      awayTotals: tot[1],
      overtime: overtime,
      playerStats: ps,
      played: played,
      injuries: injuries,
      units: [base[0].u, base[1].u],
      matchups: baseMu,
      edges: [base[0].edge, base[1].edge],
      blowout: !!blow,
    };
  }

  /* Sim a whole game. A game the user just coached is handed over
     as it finished instead of being played again. */
  window.simulateGameEngine = function (home, away, homeStrat, awayStrat, opts) {
    var done = window._coachedGame;
    if (done && done.homeId === home.id && done.awayId === away.id && done.result) {
      window._coachedGame = null;
      return done.result;
    }
    var g = playGame(home, away, homeStrat, awayStrat, opts || {});
    var step = g.next();
    while (!step.done) step = g.next(null);
    return step.value;
  };

  /* Coach mode: a game that pauses before each of the user's snaps.
     next(answer) plays on until the next decision and returns
     { done, ask } or { done: true, result }. */
  window.createLiveGame = function (home, away, homeStrat, awayStrat, opts) {
    opts = opts || {};
    var log = [];
    var view = {};
    var hooks = {};
    var manual = { on: false };
    var g = playGame(home, away, homeStrat, awayStrat, {
      manual: manual,
      isPlayoff: !!opts.isPlayoff,
      control: opts.control,
      log: log,
      view: view,
      hooks: hooks,
      interactive: !!opts.interactive,
    });
    var result = null;
    function step(answer) {
      if (result) return { done: true, result: result };
      var s = g.next(answer);
      if (s.done) {
        result = s.value;
        return { done: true, result: result };
      }
      return { done: false, ask: s.value };
    }
    return {
      log: log,
      view: view,
      next: step,
      offCalls: OFF_CALLS,
      defCalls: DEF_CALLS,
      /* the user takes charge (true) or lets the game run his team (false) */
      setManual: function (on) {
        manual.on = !!on;
      },
      /* after a depth chart change: the new lineup plays from the next snap */
      relineup: function () {
        if (hooks.relineup && !result) hooks.relineup();
      },
    };
  };
})();
