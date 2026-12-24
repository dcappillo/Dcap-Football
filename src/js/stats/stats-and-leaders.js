/* NFL passer rating from completions, attempts, yards, TDs and interceptions.
   Each of the four parts is held between 0 and 2.375; a perfect game is 158.3. */
window.passerRating = function (s) {
  var att = (s && s.passAttempts) || 0;
  if (!att) return null;
  function part(v) {
    return Math.max(0, Math.min(2.375, v));
  }
  var a = part(((s.passCompletions || 0) / att - 0.3) * 5);
  var b = part(((s.passingYards || 0) / att - 3) * 0.25);
  var c = part(((s.passingTD || 0) / att) * 20);
  var d = part(2.375 - ((s.interceptionsThrown || 0) / att) * 25);
  return (Math.round(((a + b + c + d) / 6) * 1000) / 10).toFixed(1);
};
/* Yards per carry to one decimal, or null with no carries */
window.yardsPerCarry = function (s) {
  var att = (s && s.rushAttempts) || 0;
  return att ? (Math.round(((s.rushingYards || 0) / att) * 10) / 10).toFixed(1) : null;
};

/* ============================================================
   STATS + LEADERS (from Phase 3)
   ============================================================ */

/* ------------------ Standings (merged with League Overview) -------------- */

function renderLeagueOverview() {
  renderStandings();
} /* alias — redirects */

function renderStandings() {
  let html = `<h2>Standings</h2>`;
  html += `<p class="small">Sorted by record within each division. PD = point differential.</p>`;

  league.conferences.forEach((conf) => {
    html += `<h3>${conf.name}</h3>`;
    conf.divisions.forEach((div) => {
      const sorted = div.teams.slice().sort((a, b) => {
        if (b.wins !== a.wins) return b.wins - a.wins;
        return b.pointsFor - b.pointsAgainst - (a.pointsFor - a.pointsAgainst);
      });

      html += `<h4>${div.name}</h4>`;
      html += `<table>
        <thead><tr>
          <th>Team</th>
          <th>Coach</th>
          <th>PWR</th>
          <th>W</th><th>L</th><th>T</th>
          <th>PF</th><th>PA</th><th>PD</th>
        </tr></thead>
        <tbody>`;

      sorted.forEach((team, idx) => {
        const pd = team.pointsFor - team.pointsAgainst;
        const pdTxt = pd > 0 ? `+${pd}` : `${pd}`;
        const bold =
          team === getTeamById(document.getElementById('teamSelect') && document.getElementById('teamSelect').value)
            ? 'background:rgba(255,90,54,0.08);'
            : '';

        html += `<tr class="team-link" style="${bold}" onclick="renderRoster('${team.id}')">
          <td>${team.city} ${team.nickname}</td>
          <td style="color:var(--muted2);font-size:13px">${team.coach.name}</td>
          <td style="color:${team.powerRating >= 85 ? '#60a5fa' : team.powerRating >= 75 ? '#4ade80' : '#94a3b8'}">${team.powerRating}</td>
          <td style="color:#4ade80;font-weight:600">${team.wins}</td>
          <td style="color:#f87171">${team.losses}</td>
          <td>${team.ties}</td>
          <td>${team.pointsFor}</td>
          <td>${team.pointsAgainst}</td>
          <td style="color:${pd > 0 ? '#4ade80' : pd < 0 ? '#f87171' : '#94a3b8'}">${pdTxt}</td>
        </tr>`;
      });

      html += `</tbody></table>`;
    });
  });

  setMainContent(html);
}

/* ------------------ Week Results ------------------ */

function renderWeekResults(week) {
  var tid = (document.getElementById('teamSelect') || {}).value || userTeamId;

  /* Sort: user's game first */
  var games = (week.games || []).slice().sort(function (a, b) {
    var userInA = a.homeTeamId === tid || a.awayTeamId === tid ? -1 : 0;
    var userInB = b.homeTeamId === tid || b.awayTeamId === tid ? -1 : 0;
    return userInA - userInB;
  });

  function boxScore(g) {
    var home = getTeamById(g.homeTeamId);
    var away = getTeamById(g.awayTeamId);
    var isUser = g.homeTeamId === tid || g.awayTeamId === tid;

    var ht = g.homeTotals || {};
    var at = g.awayTotals || {};

    /* Winner highlight */
    var homeWon = g.homeScore > g.awayScore;
    var awayWon = g.awayScore > g.homeScore;

    var badge =
      window.capTeamBadge ||
      function () {
        return '';
      };
    var cardId = 'gc-' + g.homeTeamId + '_' + g.awayTeamId + '_W' + week.weekNumber;
    function side(t, won, lost, cls) {
      return (
        '<div class="game-team ' +
        cls +
        (won ? ' won' : lost ? ' lost' : '') +
        '">' +
        (cls === 'away' ? badge(t) : '') +
        '<span class="nm">' +
        t.nickname +
        '</span>' +
        (cls === 'home' ? badge(t) : '') +
        '</div>'
      );
    }

    /* Top score bar: away on the left, home on the right. Other games
       open and close by tapping the score. */
    var scoreBar =
      '<div class="game-score"' +
      (isUser
        ? ''
        : ' role="button" tabindex="0" aria-expanded="false" onclick="var c=document.getElementById(\'' +
          cardId +
          "');c.classList.toggle('open');this.setAttribute('aria-expanded',c.classList.contains('open'))\"") +
      ' aria-label="' +
      away.city +
      ' ' +
      away.nickname +
      ' ' +
      g.awayScore +
      ', ' +
      home.city +
      ' ' +
      home.nickname +
      ' ' +
      g.homeScore +
      '">' +
      side(away, awayWon, homeWon, 'away') +
      '<div class="game-pts"><span class="' +
      (awayWon ? 'won' : homeWon ? 'lost' : '') +
      '">' +
      g.awayScore +
      '</span><span class="sep">at</span><span class="' +
      (homeWon ? 'won' : awayWon ? 'lost' : '') +
      '">' +
      g.homeScore +
      '</span></div>' +
      side(home, homeWon, awayWon, 'home') +
      '</div>' +
      (isUser ? '' : '<span class="game-toggle">Tap for team stats</span>');

    /* Stat rows — only if totals were stored (post-migration games) */
    var statRows = '';
    if (ht.passYds !== undefined || at.passYds !== undefined) {
      function statRow(label, awayVal, homeVal, higherIsBetter) {
        higherIsBetter = higherIsBetter !== false;
        var awayBetter = higherIsBetter ? awayVal > homeVal : awayVal < homeVal;
        var homeBetter = higherIsBetter ? homeVal > awayVal : homeVal < awayVal;
        return (
          '<div class="stat-line"><span class="a' +
          (awayBetter ? ' better' : '') +
          '">' +
          awayVal +
          '</span><span class="k">' +
          label +
          '</span><span class="h' +
          (homeBetter ? ' better' : '') +
          '">' +
          homeVal +
          '</span></div>'
        );
      }

      var aPass = at.passYds || 0,
        hPass = ht.passYds || 0;
      var aRush = at.rushYds || 0,
        hRush = ht.rushYds || 0;
      var aTD = (at.passTDs || 0) + (at.rushTDs || 0),
        hTD = (ht.passTDs || 0) + (ht.rushTDs || 0);
      var aTO = at.turnoversCommitted || 0,
        hTO = ht.turnoversCommitted || 0;
      var aFG = (at.fgMade || 0) + '/' + (at.fgAtt || 0),
        hFG = (ht.fgMade || 0) + '/' + (ht.fgAtt || 0);
      var aXP = (at.xpMade || 0) + '/' + (at.xpAtt || 0),
        hXP = (ht.xpMade || 0) + '/' + (ht.xpAtt || 0);
      var aSack = at.teamSacks || 0,
        hSack = ht.teamSacks || 0;

      statRows =
        '<div class="game-stats">' +
        statRow('Pass Yds', aPass, hPass) +
        statRow('Rush Yds', aRush, hRush) +
        statRow('Total Yds', aPass + aRush, hPass + hRush) +
        statRow('Touchdowns', aTD, hTD) +
        statRow('Field Goals', aFG, hFG) +
        statRow('Extra Points', aXP, hXP) +
        statRow('Turnovers', aTO, hTO, false) /* lower is better */ +
        statRow('Sacks', aSack, hSack) +
        '</div>';
    }

    /* Expand/collapse toggle for full player box score */
    var gameId = g.homeTeamId + '_' + g.awayTeamId + (week.isPlayoff ? '_P' : '_W') + week.weekNumber;
    /* Keep this exact game, so its player stats are the ones shown. A playoff
       rematch has the same home and away teams as a regular-season game. */
    window._boxGames = window._boxGames || {};
    window._boxGames[gameId] = g;
    var playerBtn = isUser
      ? '<button onclick="togglePlayerBoxScore(\'' +
        gameId +
        "','" +
        g.homeTeamId +
        "','" +
        g.awayTeamId +
        '\')" ' +
        'class="btn-ghost" style="margin:0;border-radius:0;border-top:1px solid var(--border);font-size:15px" ' +
        'id="pbtn-' +
        gameId +
        '">' +
        'Show player stats' +
        '</button>' +
        '<div id="pbs-' +
        gameId +
        '" style="display:none"></div>'
      : '';

    return (
      '<div class="game-card' +
      (isUser ? ' mine open' : '') +
      '" id="' +
      cardId +
      '">' +
      scoreBar +
      '<div class="game-more">' +
      statRows +
      playerBtn +
      '</div>' +
      '</div>'
    );
  }

  var weekTitle = week.isPlayoff && week.label ? week.label + ' Results' : 'Week ' + week.weekNumber + ' Results';
  var html = '<h2>' + weekTitle + '</h2>';
  var mineIdx = games.findIndex(function (g) {
    return g.homeTeamId === tid || g.awayTeamId === tid;
  });
  if (mineIdx !== -1) {
    html += '<div class="results-label">Your game</div>' + boxScore(games[mineIdx]);
  }
  var others = games.filter(function (g, i) {
    return i !== mineIdx;
  });
  if (others.length) {
    html += '<div class="results-label">Around the league</div>' + others.map(boxScore).join('');
  }

  setMainContent(html);
}

/* ── Player box score for user's game ───────────────────── */
window.togglePlayerBoxScore = function (gameId, homeId, awayId) {
  var panel = document.getElementById('pbs-' + gameId);
  var btn = document.getElementById('pbtn-' + gameId);
  if (!panel) return;

  if (panel.style.display !== 'none') {
    panel.style.display = 'none';
    if (btn) btn.textContent = 'Show player stats';
    return;
  }

  var tid = (document.getElementById('teamSelect') || {}).value || userTeamId;
  var home = getTeamById(homeId);
  var away = getTeamById(awayId);
  var isHomeUser = homeId === tid;
  var myTeam = isHomeUser ? home : away;
  var oppTeam = isHomeUser ? away : home;

  /* ── Look up stored per-game player stats from the game object ── */
  var gameObj = (window._boxGames && window._boxGames[gameId]) || null;

  /* Search regular season schedule */
  if (!gameObj && typeof schedule !== 'undefined' && schedule) {
    for (var _wi = 0; _wi < schedule.length; _wi++) {
      var _wk = schedule[_wi];
      if (!_wk.games) continue;
      for (var _gi = 0; _gi < _wk.games.length; _gi++) {
        var _g = _wk.games[_gi];
        if (_g.homeTeamId === homeId && _g.awayTeamId === awayId && _g.played) {
          gameObj = _g;
        }
      }
    }
  }

  /* Also search playoff results (games live outside schedule[]) */
  if (!gameObj && window.playoffs && window.playoffs.results) {
    window.playoffs.results.forEach(function (r) {
      (r.games || []).forEach(function (g) {
        if (g.homeTeamId === homeId && g.awayTeamId === awayId && g.played) {
          gameObj = g;
        }
      });
    });
  }
  /* Also check the current in-progress playoff week */
  if (!gameObj && window.playoffs && window.playoffs.currentWeek) {
    (window.playoffs.currentWeek.games || []).forEach(function (g) {
      if (g.homeTeamId === homeId && g.awayTeamId === awayId && g.played) {
        gameObj = g;
      }
    });
  }
  var homePerGame = gameObj && gameObj.homePlayerStats;
  var awayPerGame = gameObj && gameObj.awayPlayerStats;

  /* Build a player table from a per-game stats map { playerId: {name,pos,ovr,stats} }
     or fall back to team.roster p.stats when no per-game data exists (old saves). */
  function playerTable(team, title, perGameMap) {
    /* Convert per-game map to flat array, or fall back to roster */
    var players;
    if (perGameMap && Object.keys(perGameMap).length > 0) {
      players = Object.keys(perGameMap).map(function (id) {
        var entry = perGameMap[id];
        return {
          id: id,
          name: entry.name,
          positions: [entry.pos],
          attributes: { overall: entry.ovr },
          stats: entry.stats,
        };
      });
    } else {
      /* Fallback: use cumulative roster stats */
      players = team.roster.filter(function (p) {
        var s = p.stats || {};
        return (s.gamesPlayed || 0) > 0;
      });
    }

    if (!players.length) return '';

    function gs(p) {
      return p.stats || {};
    }

    /* Offense */
    var qbs = players.filter(function (p) {
      var s = gs(p);
      return (
        p.positions[0] === 'QB' && ((s.passAttempts || 0) > 0 || (s.passingYards || 0) > 0 || (s.passingTD || 0) > 0)
      );
    });
    var rushers = players
      .filter(function (p) {
        var s = gs(p);
        return (s.rushAttempts || 0) > 0 || (s.rushingYards || 0) > 0 || (s.rushingTD || 0) > 0;
      })
      .sort(function (a, b) {
        return (gs(b).rushingYards || 0) - (gs(a).rushingYards || 0);
      })
      .slice(0, 5);
    var receivers = players
      .filter(function (p) {
        var s = gs(p);
        return (s.receptions || 0) > 0 || (s.receivingYards || 0) > 0 || (s.receivingTD || 0) > 0;
      })
      .sort(function (a, b) {
        return (gs(b).receivingYards || 0) - (gs(a).receivingYards || 0);
      })
      .slice(0, 6);

    /* Defense */
    var tacklers = players
      .filter(function (p) {
        return (gs(p).tackles || 0) > 0;
      })
      .sort(function (a, b) {
        return (gs(b).tackles || 0) - (gs(a).tackles || 0);
      })
      .slice(0, 6);
    var passRush = players
      .filter(function (p) {
        return (gs(p).sacks || 0) > 0 || (gs(p).interceptions || 0) > 0;
      })
      .sort(function (a, b) {
        return (
          (gs(b).sacks || 0) * 2 +
          (gs(b).interceptions || 0) * 3 -
          ((gs(a).sacks || 0) * 2 + (gs(a).interceptions || 0) * 3)
        );
      })
      .slice(0, 4);

    function pRow(p, cols, wrap) {
      var s = gs(p);
      var ovr = p.attributes ? p.attributes.overall : 70;
      return (
        '<tr>' +
        '<td' +
        (wrap ? '' : ' style="white-space:nowrap"') +
        '><span style="font-size:13px;font-weight:600;' +
        'color:' +
        ovrColor(ovr) +
        '">' +
        p.positions[0] +
        '</span>' +
        ' <span style="font-size:14px">' +
        p.name +
        '</span></td>' +
        cols
          .map(function (c) {
            /* a column can work its number out (rating, yards per carry) */
            var v = c.calc ? c.calc(s) : s[c.key] || 0;
            return (
              '<td style="text-align:right;font-size:14px;white-space:nowrap;padding-left:6px">' +
              (v == null ? '—' : v) +
              '</td>'
            );
          })
          .join('') +
        '</tr>'
      );
    }

    /* wrap: a long name may take two lines, so a wide table still fits a phone */
    function sect(label, players, cols, wrap) {
      if (!players.length) return '';
      return (
        '<div style="margin-bottom:12px">' +
        '<div style="font-size:12px;font-weight:700;letter-spacing:.8px;text-transform:uppercase;' +
        'color:var(--accent2);margin-bottom:4px">' +
        label +
        '</div>' +
        '<table style="width:100%;font-size:13px"><thead><tr>' +
        '<th style="text-align:left;color:var(--muted);font-weight:600;font-size:12px">Player</th>' +
        cols
          .map(function (c) {
            return (
              '<th style="text-align:right;color:var(--muted);font-weight:600;font-size:12px">' + c.label + '</th>'
            );
          })
          .join('') +
        '</tr></thead><tbody>' +
        players
          .map(function (p) {
            return pRow(p, cols, wrap);
          })
          .join('') +
        '</tbody></table>' +
        '</div>'
      );
    }

    var inner =
      sect(
        'Passing',
        qbs,
        [
          {
            label: 'C/A',
            calc: function (s) {
              return (s.passCompletions || 0) + '/' + (s.passAttempts || 0);
            },
          },
          { key: 'passingYards', label: 'YDS' },
          { key: 'passingTD', label: 'TD' },
          { key: 'interceptionsThrown', label: 'INT' },
          { label: 'RTG', calc: window.passerRating },
        ],
        true,
      ) +
      sect('Rushing', rushers, [
        { key: 'rushAttempts', label: 'ATT' },
        { key: 'rushingYards', label: 'YDS' },
        { label: 'YPC', calc: window.yardsPerCarry },
        { key: 'rushingTD', label: 'TD' },
      ]) +
      sect('Receiving', receivers, [
        { key: 'receptions', label: 'REC' },
        { key: 'receivingYards', label: 'YDS' },
        { key: 'receivingTD', label: 'TD' },
      ]) +
      sect('Tackles', tacklers, [
        { key: 'tackles', label: 'TKL' },
        { key: 'sacks', label: 'SCK' },
      ]) +
      sect('Pass Rush / Turnover', passRush, [
        { key: 'sacks', label: 'SCK' },
        { key: 'interceptions', label: 'INT' },
      ]);

    if (!inner) return '';
    return (
      '<div style="margin-bottom:16px">' +
      '<div style="font-size:14px;font-weight:700;color:var(--muted2);' +
      'text-transform:uppercase;letter-spacing:.8px;margin-bottom:8px">' +
      title +
      '</div>' +
      inner +
      '</div>'
    );
  }

  var myPerGame = isHomeUser ? homePerGame : awayPerGame;
  var oppPerGame = isHomeUser ? awayPerGame : homePerGame;

  panel.innerHTML =
    '<div style="padding:12px 14px;border-top:1px solid var(--border);background:var(--bg)">' +
    playerTable(myTeam, myTeam.city + ' ' + myTeam.nickname, myPerGame) +
    playerTable(oppTeam, oppTeam.city + ' ' + oppTeam.nickname, oppPerGame) +
    '</div>';

  panel.style.display = 'block';
  if (btn) btn.textContent = 'Hide player stats';
};

/* ------------------ Team Stats ------------------ */

function renderTeamStats() {
  let html = `<h2>Team Stats</h2>`;
  html += `<p class="small">Offense/defense yards and turnovers.</p>`;

  const allTeams = listAllTeams(league)
    .slice()
    .sort((a, b) => {
      return b.teamStats.totalOffenseYards - a.teamStats.totalOffenseYards;
    });

  html += `<table class="freeze-col">
    <thead>
      <tr>
        <th>Team</th>
        <th>Record</th>
        <th>Off Yds</th>
        <th>Def Yds</th>
        <th>TO Forced</th>
        <th>TO Committed</th>
      </tr>
    </thead>
    <tbody>
  `;

  allTeams.forEach((team) => {
    const ts = team.teamStats;
    html += `
      <tr>
        <td>${team.city} ${team.nickname}</td>
        <td>${team.wins}-${team.losses}-${team.ties}</td>
        <td>${ts.totalOffenseYards}</td>
        <td>${ts.totalDefenseYards}</td>
        <td>${ts.turnoversForced}</td>
        <td>${ts.turnoversCommitted}</td>
      </tr>
    `;
  });

  html += `</tbody></table>`;
  setMainContent(html);
}

/* ------------------ League Leaders ------------------ */

function renderLeagueLeaders() {
  const allTeams = listAllTeams(league);
  const allPlayers = [];
  allTeams.forEach((t) => t.roster.forEach((p) => allPlayers.push({ team: t, player: p })));

  function topN(selector, n = 10) {
    return allPlayers
      .slice()
      .sort((a, b) => selector(b.player) - selector(a.player))
      .slice(0, n)
      .filter((entry) => selector(entry.player) > 0);
  }

  const passYds = topN((p) => p.stats.passingYards);
  const rushYds = topN((p) => p.stats.rushingYards);
  const recYds = topN((p) => p.stats.receivingYards);
  const sacks = topN((p) => p.stats.sacks);
  const tackles = topN((p) => p.stats.tackles);
  const ints = topN((p) => p.stats.interceptions);

  let html = `<h2>League Leaders</h2>`;
  html += `<p class="small">Top 10 in key categories.</p>`;

  /* Three narrow columns so it fits a phone: rank, the player with his team under
     his name, and the number. A row opens the player's page. */
  function renderLeaderTable(title, list, selector, statLabel) {
    const badge = (t) => (typeof window.capTeamBadge === 'function' ? window.capTeamBadge(t) + ' ' : '');
    let h = `<h3>${title}</h3>`;
    h += `<table class="leaders-table" style="width:100%;table-layout:fixed">
      <colgroup><col style="width:2.2em"><col><col style="width:4.5em"></colgroup>
      <thead>
        <tr>
          <th>#</th>
          <th>Player</th>
          <th style="text-align:right">${statLabel}</th>
        </tr>
      </thead>
      <tbody>
    `;
    list.forEach((entry, idx) => {
      const p = entry.player;
      h += `
        <tr style="cursor:pointer" onclick="renderPlayerDetail('${p.id}')">
          <td>${idx + 1}</td>
          <td style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            <strong>${p.name}</strong> <span class="small">${(p.positions && p.positions[0]) || ''}</span>
            <div class="small" style="overflow:hidden;text-overflow:ellipsis">${badge(entry.team)}${entry.team.nickname}</div>
          </td>
          <td style="text-align:right">${selector(p)}</td>
        </tr>
      `;
    });
    h += `</tbody></table>`;
    return h;
  }

  html += renderLeaderTable('Passing Yards', passYds, (p) => p.stats.passingYards, 'Yards');
  html += renderLeaderTable('Rushing Yards', rushYds, (p) => p.stats.rushingYards, 'Yards');
  html += renderLeaderTable('Receiving Yards', recYds, (p) => p.stats.receivingYards, 'Yards');
  html += renderLeaderTable('Tackles', tackles, (p) => p.stats.tackles, 'Tackles');
  html += renderLeaderTable('Sacks', sacks, (p) => p.stats.sacks, 'Sacks');
  html += renderLeaderTable('Interceptions', ints, (p) => p.stats.interceptions, 'INT');

  setMainContent(html);
}
