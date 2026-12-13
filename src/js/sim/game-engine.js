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
  function talent(p, power) {
    return Math.pow(Math.max(0.3, (ovr(p) - 40) / 30), power || 1.4);
  }
  function attr(p, key, fallback) {
    var g = p && p.granularAttrs;
    if (g && typeof g[key] === 'number') return g[key];
    return fallback != null ? fallback : ovr(p);
  }

  /* Healthy players at a position, in depth-chart order. Players listed
     at the position as a secondary role fill in when the primary
     group runs short. */
  function depth(team, pos, n, used) {
    var roster = team.roster || [];
    function sortFn(a, b) {
      var ra = a.depthChartRank != null ? a.depthChartRank : 999;
      var rb = b.depthChartRank != null ? b.depthChartRank : 999;
      return ra !== rb ? ra - rb : ovr(b) - ovr(a);
    }
    var primary = roster
      .filter(function (p) {
        return p.positions && p.positions[0] === pos && !isOut(p) && !used[p.id];
      })
      .sort(sortFn);
    if (primary.length < n) {
      var extra = roster
        .filter(function (p) {
          return p.positions && p.positions[0] !== pos && p.positions.indexOf(pos) > 0 && !isOut(p) && !used[p.id];
        })
        .sort(sortFn);
      primary = primary.concat(extra);
    }
    var out = primary.slice(0, n);
    out.forEach(function (p) {
      used[p.id] = true;
    });
    return out;
  }

  /* ── Units: what each side brings to the matchup ─────────── */
  function buildSide(team) {
    var used = {};
    var s = {
      team: team,
      QB: depth(team, 'QB', 1, used),
      RB: depth(team, 'RB', 3, used),
      WR: depth(team, 'WR', 4, used),
      TE: depth(team, 'TE', 2, used),
      T: depth(team, 'T', 2, used),
      G: depth(team, 'G', 2, used),
      C: depth(team, 'C', 1, used),
      EDGE: depth(team, 'EDGE', 3, used),
      DT: depth(team, 'DT', 4, used),
      LB: depth(team, 'LB', 4, used),
      CB: depth(team, 'CB', 4, used),
      FS: depth(team, 'FS', 2, used),
      SS: depth(team, 'SS', 2, used),
      K: depth(team, 'K', 1, used),
      P: depth(team, 'P', 1, used),
    };
    function r(group, i, missing) {
      return s[group][i] ? ovr(s[group][i]) : missing || 50;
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
  window.simulateGameEngine = function (home, away, homeStrat, awayStrat, opts) {
    opts = opts || {};
    var sides = [buildSide(home), buildSide(away)];
    var strats = [homeStrat || {}, awayStrat || {}];
    sides[0].edge = coachingEdges(sides[0], sides[1], strats[0], strats[1], true);
    sides[1].edge = coachingEdges(sides[1], sides[0], strats[1], strats[0], false);
    var mu = [matchup(sides[0], sides[1]), matchup(sides[1], sides[0])];
    var tot = [newTotals(), newTotals()];
    var score = [0, 0];
    var quarters = [[], []];
    var ps = {}; /* playerId -> stat deltas */
    var played = {};

    var lastGain = {}; /* playerId -> yards on his latest carry or catch */
    function add(p, key, n) {
      if (!p) return;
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
    sides.forEach(function (s) {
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
    });

    /* Who gets the ball */
    function chooseTarget(s) {
      var list = [],
        w = [];
      var slotW = { WR: [0.9, 0.75, 0.55, 0.2], TE: [0.6, 0.15], RB: [0.38, 0.12] };
      Object.keys(slotW).forEach(function (g) {
        s[g].forEach(function (p, i) {
          if (slotW[g][i] == null) return;
          list.push(p);
          w.push(slotW[g][i] * talent(p, 1.3));
        });
      });
      return list.length ? pick(list, w) : null;
    }
    function chooseCarrier(s) {
      var list = [],
        w = [];
      var rbW = [0.62, 0.3, 0.05];
      s.RB.forEach(function (p, i) {
        list.push(p);
        w.push(rbW[i] * talent(p, 1.2));
      });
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
          w.push(weights[i] * talent(p, 0.8));
        });
      }
      if (onPass) {
        push('CB', [1.3, 1.15, 0.8, 0.2]);
        push('FS', [1.1, 0.15]);
        push('SS', [1.1, 0.15]);
        push('LB', [1.0, 0.75, 0.35, 0.1]);
        push('EDGE', [0.12, 0.12, 0.05]);
        push('DT', [0.06, 0.06, 0.03, 0.02]);
      } else {
        push('LB', [1.35, 1.2, 0.65, 0.2]);
        push('SS', [1.15, 0.15]);
        push('FS', [0.8, 0.1]);
        push('DT', [0.6, 0.55, 0.25, 0.15]);
        push('EDGE', [0.6, 0.55, 0.25]);
        push('CB', [0.5, 0.45, 0.25, 0.05]);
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
          w.push(weights[i] * talent(p, 1.0));
        });
      }
      push('EDGE', [1.3, 1.1, 0.45]);
      push('DT', [0.9, 0.75, 0.3, 0.2]);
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
          w.push(weights[i] * talent(p, 1.0));
        });
      }
      push('CB', [1.2, 1.1, 0.7, 0.15]);
      push('FS', [1.2, 0.1]);
      push('SS', [0.75, 0.1]);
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
        } else {
          st.yard = 52;
        }
      } else if (rnd() < 0.002) {
        /* Kick return touchdown */
        spend(12);
        startPossession(recv, false);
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
        }
      } else {
        var k = sides[o].kick;
        tot[o].xpAtt++;
        var pXP = clamp(T.xpBase + (k.acc - 75) * 0.0025, 0.85, 0.995);
        if (rnd() < pXP) {
          tot[o].xpMade++;
          addScore(o, 1);
          if (sides[o].K[0]) add(sides[o].K[0], 'xpMade');
        } else {
          tot[o].xpMissed++;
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
      spend(5);
      if (rnd() < p) {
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
        /* Opponent takes over at the spot of the kick, or their 20 */
        changePossession(Math.max(20, 100 - (st.yard - 7)));
      }
    }

    function punt(o) {
      var s = sides[o];
      tot[o].punts++;
      var gross = 45 + (s.punt.pow - 75) * 0.15 + (rnd() - 0.5) * 16;
      var land = st.yard + gross;
      spend(7);
      if (land >= 100 || (land >= 97 && rnd() < 0.6)) {
        changePossession(20); /* touchback */
        return;
      }
      if (rnd() < 0.003) {
        /* Punt return touchdown */
        st.poss = 1 - o;
        startPossession(1 - o);
        touchdown(1 - o, null, 'return');
        return;
      }
      var ret = land > 90 ? 0 : rnd() < 0.4 ? 0 : expo(8);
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

    function runPlay(o, carrierOverride) {
      var off = sides[o],
        def = sides[1 - o],
        m = mu[o];
      var c = carrierOverride || chooseCarrier(off);
      var edge = m.run;
      var y;
      var r = rnd();
      var stuff = clamp(0.17 - 0.004 * edge, 0.08, 0.28);
      var boom = clamp(0.035 + 0.0012 * edge, 0.015, 0.07);
      if (c && c.positions[0] === 'QB') boom += 0.02;
      if (r < stuff) y = -ri(0, 3);
      else if (r < stuff + boom) y = Math.round(11 + expo(13));
      else y = Math.round(1.5 + expo(3.75) + edge * T.runShift);
      if (st.yard >= 90) y = Math.min(y, Math.round(2 + expo(2.5))); /* compressed field */
      if (st.yard + y <= 0 && rnd() < 0.75) y = 1 - st.yard; /* backed up: the runner falls forward */
      return { carrier: c, yards: y };
    }

    /* One snap. Returns nothing; updates state. */
    function snap() {
      var o = st.poss,
        off = sides[o],
        def = sides[1 - o],
        m = mu[o];
      var t = tot[o];
      var h = hurry(o);
      t.plays++;
      if (st.down === 3) t.thirdAtt++;
      if (st.down === 4) t.fourthAtt++;
      var startDown = st.down;
      var gain = 0;
      var clockSec;
      var qb = off.QB[0];

      if (choosePass(o)) {
        /* ── Pass play ── */
        var sackP = clamp(T.sackBase * Math.exp(-T.sackSlope * m.prot), 0.025, 0.14);
        if (rnd() < sackP) {
          var loss = Math.round(4 + rnd() * 6);
          t.sacksTaken++;
          t.sackYds += loss;
          add(qb, 'sacksTaken');
          add(sacker(def), 'sacks');
          gain = -loss;
          clockSec = h ? 18 : T.secSack;
          if (rnd() < T.sackFumbleLost) {
            t.fumbles++;
            spend(clockSec);
            var recYard = st.yard - loss;
            if (recYard <= 0) {
              st.poss = 1 - o;
              touchdown(1 - o, null, 'return');
              return;
            }
            changePossession(100 - recYard);
            return;
          }
        } else if (rnd() < 0.03 + Math.max(0, off.qbMobility - 70) * 0.0015) {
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
            touchdown(o);
            return;
          }
          t.rushYds += gain;
          add(qb, 'rushingYards', gain);
          creditTackle(def, o, false);
        } else {
          t.passAtt++;
          add(qb, 'passAttempts');
          var target = chooseTarget(off);
          add(target, 'targets');
          var intP = clamp(T.intBase * Math.exp(-T.intSlope * m.pass), 0.008, 0.05);
          if (rnd() < intP) {
            t.intThrown++;
            add(qb, 'interceptionsThrown');
            var picker = interceptor(def);
            add(picker, 'interceptions');
            var air = 8 + expo(9);
            var spot = st.yard + air;
            spend(h ? 8 : 10);
            if (spot >= 100) {
              changePossession(20); /* intercepted in the end zone: touchback */
              return;
            }
            var retY = expo(9);
            if (rnd() < 0.065) {
              st.poss = 1 - o;
              touchdown(1 - o, null, 'return');
              return;
            }
            changePossession(100 - spot + retY);
            return;
          }
          var recOvr = target ? ovr(target) : 60;
          var compP = clamp(T.compBase + T.compSlope * m.pass + (recOvr - 75) * 0.002, 0.45, 0.82);
          if (rnd() < compP) {
            var rr = rnd();
            var deep = clamp(0.1 + 0.004 * m.pass + m.bigPlay + (off.qbArm - 75) * 0.002, 0.04, 0.2);
            var med = 0.33;
            var y;
            if (rr < deep) y = 20 + expo(12.5);
            else if (rr < deep + med) y = 8 + expo(5.5);
            else y = rnd() < 0.08 ? -ri(1, 3) : 1.2 + expo(4.6);
            /* On third and fourth down, receivers run their routes to the
               sticks, so many short throws land past the marker. */
            if (st.down >= 3 && st.togo >= 3 && st.togo <= 12 && y < st.togo && rnd() < 0.45) y = st.togo + ri(0, 2);
            y = Math.round(y * (1 + 0.008 * m.pass));
            if (st.yard >= 90) y = Math.min(y, 100 - st.yard);
            gain = y;
            t.passCmp++;
            add(qb, 'passCompletions');
            add(target, 'receptions');
            var outOfBounds = rnd() < (h ? 0.55 : 0.22);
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
              touchdown(o);
              return;
            }
            t.passYds += gain;
            add(qb, 'passingYards', gain);
            add(target, 'receivingYards', gain);
            if (rnd() < T.fumbleCatch) {
              t.fumbles++;
              creditTackle(def, o, true);
              spend(clockSec);
              changePossession(100 - (st.yard + gain));
              return;
            }
            creditTackle(def, o, true);
          } else {
            clockSec = T.secIncomplete;
          }
        }
      } else {
        /* ── Run play ── */
        var rp = runPlay(o);
        gain = rp.yards;
        t.rushAtt++;
        add(rp.carrier, 'rushAttempts');
        clockSec = h ? T.secHurryRun : milk(o) ? 40 : T.secRun;
        if (st.yard + gain >= 100) {
          gain = 100 - st.yard;
          t.rushYds += gain;
          t.rushTDs++;
          add(rp.carrier, 'rushingYards', gain);
          add(rp.carrier, 'rushingTD');
          spend(clockSec);
          touchdown(o);
          return;
        }
        if (st.yard + gain <= 0) {
          t.rushYds += gain;
          add(rp.carrier, 'rushingYards', gain);
          spend(clockSec);
          safety(1 - o);
          return;
        }
        t.rushYds += gain;
        add(rp.carrier, 'rushingYards', gain);
        if (rnd() < T.fumbleRun) {
          t.fumbles++;
          creditTackle(def, o, false);
          spend(clockSec);
          changePossession(100 - (st.yard + gain));
          return;
        }
        creditTackle(def, o, false);
      }

      /* Advance the ball */
      spend(clockSec);
      if (st.yard + gain <= 0) {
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

    function playPeriod() {
      while (st.clock > 0 && !st.over) {
        var o = st.poss;
        if (st.down === 4) {
          var call = decideFourth(o);
          if (call === 'fg') {
            fieldGoal(o);
            continue;
          }
          if (call === 'punt') {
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
          spend(42);
          st.down++;
          continue;
        }
        snap();
      }
    }

    /* ── Regulation ── */
    kickoff(1 - openingReceiver);
    for (st.q = 1; st.q <= 4 && !st.over; st.q++) {
      st.clock = 900;
      if (st.q === 3) {
        /* Second-half kickoff goes to the other team */
        kickoff(openingReceiver);
      }
      playPeriod();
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
        st.otPoss = [0, 0];
        kickoff(rnd() < 0.5 ? 0 : 1);
      }
      playPeriod();
    }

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
      t.offFit = Math.round(sides[o].offFit);
      t.defFit = Math.round(sides[o].defFit);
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
      units: [sides[0].u, sides[1].u],
      matchups: mu,
      edges: [sides[0].edge, sides[1].edge],
    };
  };
})();
