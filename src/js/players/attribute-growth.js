/* ============================================================
   ATTRIBUTES DRIVE OVERALL

   A player's overall is always his position formula applied to his
   detailed attributes (calcPosOVR in granular-attributes.js). Nothing
   changes overall directly any more:

   - New players: their detailed attributes are generated, then nudged
     until the formula gives the overall they were created with.
   - Growth and aging: shiftOverall (potential.js) calls
     moveOverallByAttributes, which raises or lowers individual
     attributes one point at a time until the formula reaches the new
     overall.

   Which attributes move depends on how the player played and how old
   he is. A receiver who breaks long touchdowns gains speed, a corner
   who picks off passes gains coverage and hands, a kicker who makes
   50-yarders gains leg strength. Young players grow physically,
   veterans grow mentally, and aging takes speed before it takes
   awareness.
   ============================================================ */
(function () {
  var PHYSICAL = [
    'speed',
    'acceleration',
    'agility',
    'strength',
    'stamina',
    'elusiveness',
    'jukeMoves',
    'spinMove',
    'release',
    'pursuit',
    'press',
    'throwPower',
    'kickPower',
    'hitPower',
  ];
  var MENTAL = [
    'awareness',
    'playRecognition',
    'ballCarrierVision',
    'routeRunning',
    'throwAccShort',
    'throwAccMid',
    'throwAccDeep',
    'zoneCoverage',
    'manCoverage',
    'kickAccuracy',
    'blockShedding',
    'passBlockFootwork',
    'runBlockFinesse',
  ];
  var ATTR_MIN = 25;
  var ATTR_MAX = 99;

  function canonicalPos(pos) {
    var F = window.POS_OVR || {};
    if (pos === 'LT' || pos === 'RT') pos = 'T';
    if (pos === 'LG' || pos === 'RG') pos = 'G';
    if (pos === 'DL' || pos === 'DE') pos = 'DT';
    if ((pos === 'FS' || pos === 'SS') && !F[pos]) pos = 'S';
    if (pos === 'MLB' || pos === 'ILB' || pos === 'OLB') pos = 'LB';
    if (pos === 'FB') pos = 'RB';
    if ((pos === 'T' || pos === 'G' || pos === 'C') && !F[pos]) pos = 'OL';
    return F[pos] ? pos : 'LB';
  }

  function formulaFor(player) {
    var F = window.POS_OVR || {};
    return F[canonicalPos((player.positions && player.positions[0]) || 'LB')] || {};
  }

  /* Unrounded formula value, so single-point steps can be tracked */
  function exactOVR(g, formula) {
    var total = 0,
      wsum = 0;
    Object.keys(formula).forEach(function (k) {
      total += (g[k] || 60) * formula[k];
      wsum += formula[k];
    });
    return wsum ? total / wsum : 60;
  }

  function pickWeighted(keys, weights) {
    var sum = 0,
      i;
    for (i = 0; i < keys.length; i++) sum += weights[keys[i]];
    if (sum <= 0) return null;
    var r = Math.random() * sum;
    for (i = 0; i < keys.length; i++) {
      r -= weights[keys[i]];
      if (r <= 0) return keys[i];
    }
    return keys[keys.length - 1];
  }

  function per(s, key, gp) {
    return (s[key] || 0) / Math.max(1, gp);
  }

  /**
   * How strongly each attribute should take a change, before the
   * position formula's own weights. Above 1 means "this is where his
   * game is growing", below 1 means "this barely moves".
   */
  function focusFor(player, growing) {
    var f = {};
    function boost(keys, m) {
      keys.forEach(function (k) {
        f[k] = (f[k] || 1) * m;
      });
    }
    var age = player.age || 25;

    if (growing) {
      if (age <= 24) boost(PHYSICAL, 1.3);
      if (age >= 28) {
        boost(PHYSICAL, 0.35);
        boost(MENTAL, 1.5);
      }
    } else {
      /* Aging takes the legs first; experience holds up */
      boost(PHYSICAL, 2.2);
      boost(MENTAL, 0.4);
      return f;
    }

    var s = player.stats || {};
    var gp = s.gamesPlayed || 0;
    if (gp < 1) return f;
    var pos = (player.positions && player.positions[0]) || '';

    if (pos === 'RB' || pos === 'WR' || pos === 'TE') {
      /* Long touchdowns and big plays: speed */
      var speedPush = 1 + 0.35 * Math.min(4, s.longTD || 0) + 0.8 * Math.min(1, per(s, 'bigPlays', gp));
      boost(['speed', 'acceleration'], speedPush);
      if ((s.targets || 0) >= 20) {
        var catchRate = (s.receptions || 0) / s.targets;
        if (catchRate >= 0.7) boost(['catching', 'catchInTraffic'], 1.7);
        else if (catchRate < 0.55) boost(['catching'], 0.6);
      }
      if ((s.receptions || 0) >= 20 && (s.receivingYards || 0) / s.receptions >= 13)
        boost(['routeRunning', 'release'], 1.5);
      if (pos === 'RB' && (s.rushAttempts || 0) >= 60) {
        var ypc = (s.rushingYards || 0) / s.rushAttempts;
        if (ypc >= 4.8) boost(['ballCarrierVision', 'elusiveness', 'jukeMoves'], 1.5);
        if (per(s, 'rushingTD', gp) >= 0.5 && (s.longTD || 0) <= 1) boost(['trucking', 'carrying'], 1.6);
      }
    } else if (pos === 'QB' && (s.passAttempts || 0) >= 80) {
      var comp = (s.passCompletions || 0) / s.passAttempts;
      var ypa = (s.passingYards || 0) / s.passAttempts;
      var intRate = (s.interceptionsThrown || 0) / s.passAttempts;
      if (comp >= 0.67) boost(['throwAccShort', 'throwAccMid'], 1.5);
      if (ypa >= 7.6) boost(['throwAccDeep', 'throwPower'], 1.5);
      if (intRate <= 0.018) boost(['awareness'], 1.5);
      if (per(s, 'rushingYards', gp) >= 25) boost(['speed', 'elusiveness'], 1.6);
    } else if (pos === 'EDGE' || pos === 'DT') {
      if (per(s, 'sacks', gp) >= 0.45) boost(['powerMoves', 'finesseMoves'], 1.7);
      if (per(s, 'tackles', gp) >= 4) boost(['blockShedding', 'tackle'], 1.4);
    } else if (pos === 'LB') {
      if (per(s, 'tackles', gp) >= 7) boost(['tackle', 'pursuit', 'playRecognition'], 1.5);
      if (per(s, 'sacks', gp) >= 0.35) boost(['powerMoves', 'finesseMoves'], 1.5);
      if ((s.interceptions || 0) >= 2) boost(['zoneCoverage'], 1.5);
    } else if (pos === 'CB' || pos === 'FS' || pos === 'SS' || pos === 'S') {
      if ((s.interceptions || 0) >= 3) boost(['manCoverage', 'zoneCoverage', 'catching'], 1.6);
      if (per(s, 'tackles', gp) >= 6) boost(['tackle', 'hitPower', 'pursuit'], 1.4);
    } else if (pos === 'K') {
      if ((s.fieldGoalsLong || 0) >= 2) boost(['kickPower'], 1.8);
      var fga = (s.fieldGoalsMade || 0) + (s.fieldGoalsMissed || 0);
      if (fga >= 10 && (s.fieldGoalsMade || 0) / fga >= 0.88) boost(['kickAccuracy'], 1.6);
    }
    return f;
  }

  /**
   * Step individual attributes toward the overall `target`. Each step
   * moves one attribute by one point, picked by the position formula's
   * weight times the focus multiplier. Attributes outside the formula
   * can move too (a little), so a receiver's speed still shows growth
   * when speed is already capped in his formula.
   */
  function stepToward(player, target, focus) {
    var g = player.granularAttrs;
    var formula = formulaFor(player);
    var keys = Object.keys(g);
    var weights = {};
    keys.forEach(function (k) {
      var w = formula[k] || (focus[k] > 1 ? 2 : 0);
      weights[k] = w * (focus[k] || 1);
    });
    var guard = 0;
    while (guard++ < 600) {
      var cur = Math.round(exactOVR(g, formula));
      var dir = target > cur ? 1 : target < cur ? -1 : 0;
      if (!dir) break;
      var open = keys.filter(function (k) {
        return weights[k] > 0 && (dir > 0 ? g[k] < ATTR_MAX : g[k] > ATTR_MIN);
      });
      var k = pickWeighted(open, weights);
      if (!k) break;
      g[k] += dir;
    }
  }

  function syncOverall(player) {
    var pos = (player.positions && player.positions[0]) || 'LB';
    if (typeof window.calcPosOVR === 'function' && player.granularAttrs) {
      player.attributes.overall = window.calcPosOVR(player.granularAttrs, pos);
    }
    if (typeof window.fitFlexPlayer === 'function') window.fitFlexPlayer(player);
    if (typeof refreshComposites === 'function') refreshComposites(player);
  }

  /** Make the detailed attributes produce `target` as overall. */
  function fitAttrsToOverall(player, target) {
    if (!player || !player.granularAttrs || typeof target !== 'number') return;
    stepToward(player, Math.max(40, Math.min(99, Math.round(target))), {});
    syncOverall(player);
  }

  /** Growth (delta > 0) or decline (delta < 0) through the attributes. */
  function moveOverallByAttributes(player, delta) {
    if (!delta || !player || !player.attributes) return;
    if (!player.granularAttrs && typeof window.initGranularAttrs === 'function') window.initGranularAttrs(player);
    if (!player.granularAttrs) {
      player.attributes.overall = Math.max(40, Math.min(99, player.attributes.overall + delta));
      return;
    }
    var target = Math.max(40, Math.min(99, player.attributes.overall + delta));
    stepToward(player, target, focusFor(player, delta > 0));
    syncOverall(player);
  }

  /** Every player's attributes and overall agree (new game, save load). */
  function linkAllPlayers() {
    function link(p) {
      if (!p || !p.attributes) return;
      if (!p.granularAttrs) {
        if (typeof window.initGranularAttrs === 'function') window.initGranularAttrs(p);
        return;
      }
      fitAttrsToOverall(p, p.attributes.overall);
    }
    if (typeof league !== 'undefined' && league) {
      listAllTeams(league).forEach(function (t) {
        t.roster.forEach(link);
      });
    }
    if (typeof freeAgents !== 'undefined' && Array.isArray(freeAgents)) freeAgents.forEach(link);
    if (typeof draftClass !== 'undefined' && Array.isArray(draftClass)) draftClass.forEach(link);
  }

  /* New detailed attributes are fitted to the player's overall, so the
     formula and the overall agree from the start. */
  var _prevInit = window.initGranularAttrs;
  window.initGranularAttrs = function (player) {
    if (player.granularAttrs) return player.granularAttrs;
    var target = player.attributes ? player.attributes.overall : undefined;
    var g = _prevInit(player);
    if (typeof target === 'number') fitAttrsToOverall(player, target);
    return g;
  };

  window.fitAttrsToOverall = fitAttrsToOverall;
  window.moveOverallByAttributes = moveOverallByAttributes;
  window.linkAllPlayersAttributes = linkAllPlayers;
  window.attributeGrowthFocus = focusFor;
})();
