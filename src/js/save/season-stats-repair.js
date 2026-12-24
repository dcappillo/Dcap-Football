/* Season stats that carried over from an earlier year.
 *
 * Until this fix, a free agent kept last season's numbers when a CPU team signed him at
 * the start of the new season, so a veteran could show two seasons of passing yards in
 * one. Every game this season keeps each player's line in its box score, so when a save
 * opens, any player who shows more games than those box scores hold gets his season
 * rebuilt from them, and the extra (last year's numbers, never added to his career) goes
 * into his career totals. A save whose box scores are missing any game is left alone. */
(function () {
  var KEYS = [
    'gamesPlayed',
    'passingYards',
    'passingTD',
    'interceptionsThrown',
    'rushingYards',
    'rushingTD',
    'receivingYards',
    'receivingTD',
    'tackles',
    'sacks',
    'interceptions',
    'fieldGoalsMade',
    'fieldGoalsMissed',
    'xpMade',
    'xpMissed',
    'passAttempts',
    'passCompletions',
    'rushAttempts',
    'receptions',
    'targets',
    'sacksTaken',
    'bigPlays',
    'longTD',
    'fieldGoalsLong',
  ];
  var CAREER = KEYS.slice(0, 15);

  function playedGames() {
    var out = [],
      seen = new Set();
    function add(g) {
      if (g && g.played && !seen.has(g)) {
        seen.add(g);
        out.push(g);
      }
    }
    (typeof schedule !== 'undefined' && schedule ? schedule : []).forEach(function (w) {
      (w.games || []).forEach(add);
    });
    var ps = window.playoffs;
    if (ps) {
      (ps.results || []).forEach(function (r) {
        (r.games || []).forEach(add);
      });
      if (ps.currentWeek) (ps.currentWeek.games || []).forEach(add);
    }
    return out;
  }

  window.capRepairSeasonStats = function () {
    if (typeof league === 'undefined' || !league) return 0;
    var games = playedGames();
    if (!games.length) return 0;
    var sums = {},
      complete = true;
    games.forEach(function (g) {
      if (!g.homePlayerStats || !g.awayPlayerStats) {
        complete = false;
        return;
      }
      [g.homePlayerStats, g.awayPlayerStats].forEach(function (box) {
        Object.keys(box).forEach(function (id) {
          var line = (box[id] && box[id].stats) || {},
            s = sums[id] || (sums[id] = {});
          KEYS.forEach(function (k) {
            if (line[k]) s[k] = (s[k] || 0) + line[k];
          });
        });
      });
    });
    if (!complete) return 0;

    var players = [];
    listAllTeams(league).forEach(function (t) {
      t.roster.forEach(function (p) {
        players.push(p);
      });
    });
    if (typeof freeAgents !== 'undefined' && freeAgents) players = players.concat(freeAgents);

    var fixed = 0;
    players.forEach(function (p) {
      var st = p.stats || {},
        rec = sums[p.id] || {};
      if ((st.gamesPlayed || 0) <= (rec.gamesPlayed || 0)) return;
      if (!p.careerStats) p.careerStats = {};
      CAREER.forEach(function (k) {
        var extra = (st[k] || 0) - (rec[k] || 0);
        if (extra > 0) p.careerStats[k] = (p.careerStats[k] || 0) + extra;
      });
      var fresh = {};
      KEYS.forEach(function (k) {
        fresh[k] = rec[k] || 0;
      });
      p.stats = fresh;
      fixed++;
    });
    return fixed;
  };

  var prevLoad = window.loadGameFromString;
  if (typeof prevLoad === 'function') {
    window.loadGameFromString = function () {
      var ok = prevLoad.apply(this, arguments);
      if (ok) {
        try {
          window.capRepairSeasonStats();
        } catch (e) {
          /* a save this can't read is left as it was */
        }
      }
      return ok;
    };
  }
})();
