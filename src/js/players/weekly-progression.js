/* ============================================================
   WEEKLY PLAYER GROWTH

   After every simulated week, each player under his Potential
   grows a little. How much depends on:
     • age          — young players grow fastest (seasonGrowthForAge)
     • dev trait    — Star 1.3×, Superstar 1.6×, X-Factor 2×
     • room to grow — growth slows over the last 5 points below
                      Potential and stops at it
     • elite zone   — growth slows from 86 overall: 75%, 50% from 88,
                      30% from 90
     • playing time — players who didn't play this week grow at half speed
     • performance  — strong weekly production adds a bonus
     • hot streak   — from his 6th game on, a player in the top 5% at
                      his position this season grows up to twice as fast
                      (less from 84 up, none from 87) and, under 85, can
                      push his Potential up by 1 when he reaches it (twice
                      a season at most, through age 30)
     • breakout     — at his 8th game, a player on pace to clear his
                      position's upgrade line by 20% gets the dev trait check
                      early (players/development-system.js)

   Players never decline during the season; aging is applied once
   at the end of the season (see players/potential.js).
   ============================================================ */
(function () {
  /* ── Dev trait multiplier ─────────────────────────────── */
  function devMult(p) {
    var t = p.devTrait || 'Normal';
    return t === 'X-Factor' ? 2.0 : t === 'Superstar' ? 1.6 : t === 'Star' ? 1.3 : 1.0;
  }
  /* Expose globally so other script blocks can call it */
  window.devMult = devMult;

  /* ── Position-aware performance score (per-game average) ─
     All scores calibrated so:
       "elite" starter = ~1.2+   (good perf bonus)
       "good"  starter = ~0.60+  (modest perf bonus)
       "poor"  / bench = < 0.30  (no perf bonus)           */
  function weeklyPerfScore(p) {
    var s = p.stats || {};
    var gp = Math.max(1, s.gamesPlayed || 1);
    var pos = p.positions[0];

    switch (pos) {
      case 'QB':
        /* Elite: 280+ yards/gm AND 2+ TDs/gm, clean */
        return (
          (s.passingYards || 0) / gp / 200 +
          ((s.passingTD || 0) / gp) * 0.65 -
          ((s.interceptionsThrown || 0) / gp) * 0.45 +
          (s.rushingYards || 0) / gp / 500
        );

      case 'RB':
        /* Elite: 90+ yards/gm OR 1+ TD/gm               */
        /* 100 yds/gm = 1.43, 1 TD/gm = 0.85 → combined = 2.28 */
        return (s.rushingYards || 0) / gp / 70 + ((s.rushingTD || 0) / gp) * 0.85 + (s.receivingYards || 0) / gp / 200;

      case 'WR':
        /* Elite: 80+ yds/gm or 1 TD/gm                  */
        return (s.receivingYards || 0) / gp / 65 + ((s.receivingTD || 0) / gp) * 0.8;

      case 'TE':
        /* Elite: 60+ yds/gm or 1 TD/gm                  */
        return (s.receivingYards || 0) / gp / 60 + ((s.receivingTD || 0) / gp) * 0.75;

      case 'T':
      case 'G':
      case 'C':
        /* OL: rewarded for consistent starts, capped at 1.4 */
        return Math.min(1.4, ((s.gamesPlayed || 0) / 17) * 1.6);

      case 'EDGE':
        /* Elite: 1 sack/gm OR strong tackle total        */
        return ((s.sacks || 0) / gp) * 1.2 + (s.tackles || 0) / gp / 10;

      case 'DT':
        /* Elite: 0.7 sacks/gm or strong tackle numbers  */
        return ((s.sacks || 0) / gp) * 0.9 + (s.tackles || 0) / gp / 10;

      case 'LB':
        /* Elite: 10 tackles/gm or sacks + INTs           */
        return (s.tackles || 0) / gp / 8 + ((s.sacks || 0) / gp) * 0.7 + ((s.interceptions || 0) / gp) * 1.2;

      case 'CB':
        /* DBs score well for tackles AND interceptions.
           Previously almost never hit elite since INTs are rare.
           Now: 7 tackles/gm = 0.88 (good), 1 INT/gm = 1.5 (elite) */
        return ((s.interceptions || 0) / gp) * 1.5 + (s.tackles || 0) / gp / 8;

      case 'FS':
        /* Free safety: range, coverage, turnovers */
        return ((s.interceptions || 0) / gp) * 1.4 + (s.tackles || 0) / gp / 9;

      case 'SS':
        /* Strong safety: tackling, run support, blitz */
        return ((s.interceptions || 0) / gp) * 1.0 + (s.tackles || 0) / gp / 7;

      case 'K':
        return (
          ((s.fieldGoalsMade || 0) / gp) * 0.45 -
          ((s.fieldGoalsMissed || 0) / gp) * 0.3 +
          ((s.xpMade || 0) / gp) * 0.1 -
          ((s.xpMissed || 0) / gp) * 0.15
        );

      default:
        return (s.gamesPlayed || 0) > 0 ? 0.15 : 0;
    }
  }

  window.weeklyPerfScore = weeklyPerfScore;

  var WEEKS_PER_SEASON = 17;
  /* Partial growth now carries from season to season instead of being
     thrown away, so the base rate is 15% lower to keep the league average level */
  var GROWTH_SCALE = 1.05;

  /* Growth accumulates in p.devAccum; each full 1.0 becomes +1 overall. */
  /* Positions whose stats can't single anyone out (every starting lineman scores the same) */
  var NO_HOT = { T: 1, G: 1, C: 1, P: 1 };
  var HOT_MIN_GAMES = 6;
  var HOT_MAX_BUMPS = 2;
  var HOT_SHARE = 0.05;
  /* At week 9 he has to be on pace to clear his position's line by 20% */
  var BREAKOUT_PACE = 1.2;
  /* Past these, a hot streak helps less: the climb to elite stays hard */
  var HOT_BUMP_MAX_OVR = 85;
  function hotMult(ovr) {
    return ovr < 84 ? 2 : ovr < 87 ? 1.3 : 1;
  }

  /* The season-to-date score a player needs to be in the top 5% at his position */
  function hotCutoffs() {
    var by = {};
    listAllTeams(league).forEach(function (team) {
      team.roster.forEach(function (p) {
        var pos = p.positions[0];
        if (NO_HOT[pos] || ((p.stats || {}).gamesPlayed || 0) < HOT_MIN_GAMES) return;
        (by[pos] = by[pos] || []).push(weeklyPerfScore(p));
      });
    });
    var cut = {};
    Object.keys(by).forEach(function (pos) {
      var a = by[pos].sort(function (x, y) {
        return y - x;
      });
      if (a.length >= 5) cut[pos] = Math.max(0.3, a[Math.max(0, Math.ceil(a.length * HOT_SHARE) - 1)]);
    });
    return cut;
  }

  function isHot(p, cut) {
    var pos = p.positions[0];
    return (
      !!cut &&
      cut[pos] !== undefined &&
      ((p.stats || {}).gamesPlayed || 0) >= HOT_MIN_GAMES &&
      weeklyPerfScore(p) >= cut[pos]
    );
  }

  function progressPlayerWeek(p, cut) {
    ensurePotential(p);
    var s = p.stats || {};
    var year = window.simYear || 1;

    /* Did he play this week? (gamesPlayed is season-to-date and resets each season) */
    if ((s.gamesPlayed || 0) < (p._gpSeen || 0)) p._gpSeen = 0;
    var played = (s.gamesPlayed || 0) > (p._gpSeen || 0);
    p._gpSeen = s.gamesPlayed || 0;

    var hot = played && isHot(p, cut);
    p.hotStreak = hot;
    if (!p._hotBumps || p._hotBumps.year !== year) p._hotBumps = { year: year, n: 0 };
    /* A hot player who reaches his Potential pushes it up a point */
    if (
      hot &&
      (p.age || 0) <= 30 &&
      p.attributes.overall < HOT_BUMP_MAX_OVR &&
      p.potential <= p.attributes.overall &&
      p._hotBumps.n < HOT_MAX_BUMPS &&
      p.potential < 99
    ) {
      p.potential = Math.max(p.potential, p.attributes.overall) + 1;
      p._hotBumps.n++;
    }

    var room = p.potential - p.attributes.overall;
    if (room <= 0) {
      p.devAccum = 0;
      return;
    }

    /* A hot player doesn't crawl over his last few points */
    var roomFactor = hot && p.attributes.overall < 84 ? Math.max(0.6, Math.min(1, room / 5)) : Math.min(1, room / 5);
    /* The last steps to elite are the hardest */
    var o = p.attributes.overall;
    var eliteFactor = o >= 90 ? 0.65 : o >= 88 ? 0.85 : o >= 86 ? 0.95 : 1;
    var dm = devMult(p);
    var gain = ((seasonGrowthForAge(p.age) * GROWTH_SCALE) / WEEKS_PER_SEASON) * (played ? 1 : 0.5);

    if (played) {
      var perf = weeklyPerfScore(p);
      if (perf >= 1.2) gain += 0.1;
      else if (perf >= 0.6) gain += 0.05;
      else if (perf >= 0.3) gain += 0.02;
    }

    p.devAccum = (p.devAccum || 0) + gain * dm * roomFactor * eliteFactor * (hot ? hotMult(p.attributes.overall) : 1);

    var delta = 0;
    while (p.devAccum >= 1 && delta < room) {
      delta++;
      p.devAccum -= 1;
    }
    shiftOverall(p, delta);
  }

  var _origSW = window.simulateWeek;
  window.simulateWeek = function (week, teamMap, userStrategy, userTeamId) {
    if (typeof _origSW === 'function') _origSW(week, teamMap, userStrategy, userTeamId);
    var cut = hotCutoffs();
    var year = window.simYear || 1;
    listAllTeams(league).forEach(function (team) {
      team.roster.forEach(function (p) {
        progressPlayerWeek(p, cut);
        /* Week 9 breakout: on pace for his position's upgrade line after 8 games */
        var gp = (p.stats || {}).gamesPlayed || 0;
        if (gp >= 8 && p._midCheckYear !== year && typeof window.tryDevUpgrade === 'function') {
          p._midCheckYear = year;
          var result = window.tryDevUpgrade(p, team, 17 / gp / BREAKOUT_PACE);
          /* He gets one roll a season from his stats: here if he's on pace, otherwise at season's end */
          if (result) p._midRollYear = year;
          if (result === 'up') rerollPotentialForUpgrade(p);
        }
      });
    });
  };
})();
