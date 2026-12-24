/* ── Home dashboard: team select + division standings + last game ───── */
(function () {
  /* Populate homeTeamSelect from the same source as teamSelect */
  function populateHomeSelect() {
    var sel = document.getElementById('homeTeamSelect');
    var src = document.getElementById('teamSelect');
    if (!sel || !src) return;
    sel.innerHTML = src.innerHTML;
    sel.value = src.value;
  }

  /* Sync both dropdowns whenever either changes */
  function syncSelects(value) {
    var src = document.getElementById('teamSelect');
    var home = document.getElementById('homeTeamSelect');
    if (src && src.value !== value) src.value = value;
    if (home && home.value !== value) home.value = value;
    /* fire the existing change handler on the sidebar select */
    if (src) src.dispatchEvent(new Event('change'));
  }

  window.onHomeTeamChange = function (value) {
    syncSelects(value);
    renderHomeDashboard(value);
  };

  /* ── Render the home screen ─────────────────────────────
     Splash when no franchise is running; otherwise a hero card
     (team, record, next game, one Play button) and short shelves. */
  function _esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function _badge(t, size) {
    return typeof window.capTeamBadge === 'function' ? window.capTeamBadge(t, size) : '';
  }
  function _logo(cls) {
    return '<svg class="cap-logo' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-logo"/></svg>';
  }

  function splashHTML() {
    return (
      '<div class="home-splash" data-cap-home>' +
      _logo() +
      '<span class="wordmark"><span class="wm-cap">CAP</span> <span class="wm-name">FOOTBALL</span></span>' +
      '<p>Pick a team, hire your coaching staff and run the franchise one season at a time.</p>' +
      (typeof window.capResumeButtonHTML === 'function' ? window.capResumeButtonHTML() : '') +
      '<button class="' +
      (window._capAutosaveMeta ? '' : 'btn-primary') +
      '" onclick="startNewGame()">Start a franchise</button>' +
      "<button onclick=\"window.capGo?capGo('office','saveload'):renderSaveLoad()\">Load a save</button>" +
      '<canvas class="title-loop" data-title-loop aria-hidden="true"></canvas>' +
      '</div>'
    );
  }

  function unitRating(t, positions) {
    if (!t || !t.roster) return 70;
    var slots = {};
    positions.forEach(function (spec) {
      slots[spec[0]] = spec[1];
    });
    var byPos = startingLineup(t, slots);
    var ovrs = [];
    positions.forEach(function (spec) {
      var grp = byPos[spec[0]] || [];
      for (var i = 0; i < spec[1]; i++) if (grp[i]) ovrs.push(grp[i].attributes.overall);
    });
    if (!ovrs.length) return 70;
    return Math.round(
      ovrs.reduce(function (s, v) {
        return s + v;
      }, 0) / ovrs.length,
    );
  }
  function coachRating(t) {
    if (!t) return 70;
    var hc = (t.coach && t.coach.leadership) || 70;
    var oc = (t.oc && t.oc.offenseRating) || 70;
    var dc = (t.dc && t.dc.defenseRating) || 70;
    return Math.round((hc + oc + dc) / 3);
  }
  var OFF_POS = [
    ['QB', 1],
    ['RB', 1],
    ['WR', 3],
    ['TE', 1],
    ['T', 2],
    ['G', 2],
    ['C', 1],
  ];
  var DEF_POS = [
    ['EDGE', 2],
    ['DT', 2],
    ['LB', 3],
    ['CB', 3],
    ['FS', 1],
    ['SS', 1],
  ];
  var ST_POS = [
    ['K', 1],
    ['P', 1],
  ];

  function cmpRow(label, me, op) {
    var total = me + op || 1;
    var mePct = Math.round((me / total) * 100);
    return (
      '<div class="cmp">' +
      '<span class="lbl">' +
      label +
      '</span>' +
      '<span class="v me ' +
      (me >= op ? 'lead' : 'trail') +
      '">' +
      me +
      '</span>' +
      '<span class="bar"><i class="me" style="width:' +
      mePct +
      '%"></i><i class="op" style="width:' +
      (100 - mePct) +
      '%"></i></span>' +
      '<span class="v ' +
      (op >= me ? 'lead' : 'trail') +
      '">' +
      op +
      '</span>' +
      '</div>'
    );
  }

  function findDivision(tid) {
    var out = null;
    (league.conferences || []).forEach(function (conf) {
      (conf.divisions || []).forEach(function (div) {
        if (
          (div.teams || []).some(function (t) {
            return t.id === tid;
          })
        )
          out = div;
      });
    });
    return out;
  }

  window.renderHomeDashboard = function (tid) {
    var panel = document.getElementById('homeDashboard');
    if (!panel) return;

    var hasGame = !!window._gameStarted;
    var team =
      hasGame && tid && typeof league !== 'undefined' && league && typeof getTeamById === 'function'
        ? getTeamById(tid)
        : null;
    if (!team) {
      panel.innerHTML = splashHTML();
      if (window.capTitleLoopStart) window.capTitleLoopStart(panel);
      return;
    }

    var nSched = typeof schedule !== 'undefined' && schedule ? schedule.length : 0;
    var wkIdx = typeof currentWeekIndex !== 'undefined' ? currentWeekIndex : 0;
    var phase = window.gmPhase || 'season';
    var record = team.wins + '-' + team.losses + (team.ties ? '-' + team.ties : '');
    var eyebrow =
      'Season ' +
      (window.simYear || 1) +
      ' · ' +
      (phase === 'offseason'
        ? 'Offseason'
        : phase === 'postseason'
          ? 'Postseason'
          : wkIdx < nSched
            ? 'Week ' + (wkIdx + 1)
            : 'Regular season over');

    /* ── Next game ── */
    var matchup = '';
    if (phase === 'season' && nSched && wkIdx < nSched) {
      var thisWeek = schedule[wkIdx];
      var game =
        thisWeek &&
        (thisWeek.games || []).find(function (g) {
          return g.homeTeamId === tid || g.awayTeamId === tid;
        });
      if (game) {
        var isHome = game.homeTeamId === tid;
        var opp = getTeamById(isHome ? game.awayTeamId : game.homeTeamId) || { city: '', nickname: '' };
        var myOVR = Math.round(computeTeamPowerRating(team));
        var opOVR = Math.round(computeTeamPowerRating(opp));
        var diff = myOVR - opOVR;
        var odds =
          diff > 0
            ? '<div class="odds fav">Favored by ' + diff + '</div>'
            : diff < 0
              ? '<div class="odds">Underdog by ' + -diff + '</div>'
              : '<div class="odds">Even matchup</div>';
        matchup =
          '<div class="matchup">' +
          '<div class="matchup-head"><span>Next game</span><span>' +
          (isHome ? 'Home' : 'Away') +
          '</span></div>' +
          '<div class="matchup-teams">' +
          '<div class="matchup-side">' +
          _badge(team, 'md') +
          '<span class="nm">' +
          _esc(team.nickname) +
          '</span><span class="ovr">' +
          myOVR +
          '</span></div>' +
          '<div class="matchup-vs">' +
          (isHome ? 'VS' : '@') +
          '</div>' +
          '<div class="matchup-side">' +
          _badge(opp, 'md') +
          '<span class="nm">' +
          _esc(opp.nickname) +
          '</span><span class="ovr">' +
          opOVR +
          '</span></div>' +
          '</div>' +
          cmpRow('Offense', unitRating(team, OFF_POS), unitRating(opp, OFF_POS)) +
          cmpRow('Defense', unitRating(team, DEF_POS), unitRating(opp, DEF_POS)) +
          cmpRow('Special teams', unitRating(team, ST_POS), unitRating(opp, ST_POS)) +
          cmpRow('Coaching', coachRating(team), coachRating(opp)) +
          odds +
          '</div>';
      } else {
        matchup =
          '<div class="matchup"><div class="matchup-head"><span>Week ' +
          (wkIdx + 1) +
          '</span></div><p class="small" style="margin:0">Bye week. Your team rests while the league plays.</p></div>';
      }
    }

    /* ── Main action ── */
    var action = typeof window.capPrimaryAction === 'function' ? window.capPrimaryAction() : { label: 'Simulate week' };
    var actions =
      '<div class="hero-actions"><button class="btn-primary" onclick="capRunPrimary()">' +
      _esc(action.label) +
      '</button>';
    /* Coach mode: call the plays yourself, or watch the game play out */
    if (typeof window.coachModeAvailable === 'function' && window.coachModeAvailable()) {
      actions +=
        '<button class="cm-start" onclick="startCoachMode()">Play Game</button>' +
        '<button class="cm-start cm-watch-start" onclick="startWatchMode()">Watch the game</button>';
    }
    if (phase === 'season' && nSched && wkIdx < nSched - 1 && typeof window.simEntireSeason === 'function') {
      actions += '<button onclick="simEntireSeason()">Sim to end of season</button>';
    }
    actions += '</div>';
    if (action.note) actions += '<div class="hero-note">' + _esc(action.note) + '</div>';

    var hero =
      '<section class="hero" data-cap-home style="' +
      (typeof window.capTeamStyle === 'function' ? window.capTeamStyle(team) : '') +
      '">' +
      '<div class="hero-top">' +
      _badge(team, 'lg') +
      '<div class="hero-team"><div class="hero-eyebrow">' +
      eyebrow +
      '</div><div class="hero-name">' +
      _esc(team.city + ' ' + team.nickname) +
      '</div></div>' +
      '<div class="hero-record"><b>' +
      record +
      '</b><span>Record</span></div>' +
      '</div>' +
      matchup +
      actions +
      '</section>';

    /* ── Last result ── */
    var lastHTML = '';
    if (nSched && wkIdx > 0) {
      for (var w = Math.min(wkIdx, nSched) - 1; w >= 0; w--) {
        var wk = schedule[w];
        var g =
          wk &&
          (wk.games || []).find(function (x) {
            return x.played && (x.homeTeamId === tid || x.awayTeamId === tid);
          });
        if (!g) continue;
        var home = g.homeTeamId === tid;
        var o = getTeamById(home ? g.awayTeamId : g.homeTeamId) || { city: '', nickname: '' };
        var my = home ? g.homeScore : g.awayScore;
        var their = home ? g.awayScore : g.homeScore;
        var res = my > their ? 'w' : my < their ? 'l' : 't';
        lastHTML =
          '<div class="shelf"><div class="shelf-head"><h3>Last game</h3>' +
          '<button class="see-all" onclick="window.capGo&&capGo(\'league\',\'results\')">All scores</button></div>' +
          '<div class="list-card"><div class="list-row">' +
          '<span class="result-pill ' +
          res +
          '">' +
          res.toUpperCase() +
          '</span>' +
          '<span class="nm">Week ' +
          wk.weekNumber +
          ' ' +
          (home ? 'vs ' : 'at ') +
          _badge(o) +
          _esc(o.city + ' ' + o.nickname) +
          '</span>' +
          '<span class="num strong">' +
          my +
          '-' +
          their +
          '</span></div></div></div>';
        break;
      }
    }

    /* ── Things that need you ── */
    var tiles = [];
    var capSpace = (team.salaryCap || 0) - (team.capUsed || 0);
    tiles.push(
      '<button class="tile' +
        (capSpace < 0 ? ' alert' : '') +
        '" onclick="window.capGo&&capGo(\'office\',\'cap\')"><span class="tile-k">Cap space</span><span class="tile-v">' +
        (capSpace < 0 ? '-' : '') +
        '$' +
        (Math.abs(capSpace) / 1e6).toFixed(1) +
        'M</span><span class="tile-s">' +
        (capSpace < 0 ? 'Over the cap' : 'Available') +
        '</span></button>',
    );
    var roster = team.roster || [];
    var hurt = roster.filter(function (p) {
      return p.injury && (p.injury.weeksRemaining > 0 || p.injury.weeks > 0);
    }).length;
    tiles.push(
      '<button class="tile' +
        (hurt ? ' alert' : '') +
        '" onclick="window.capGo&&capGo(\'team\',\'injuries\')"><span class="tile-k">Injuries</span><span class="tile-v">' +
        hurt +
        '</span><span class="tile-s">' +
        (hurt === 1 ? 'Player out' : 'Players out') +
        '</span></button>',
    );
    var expiring = roster.filter(function (p) {
      var c = p.contract || {};
      var yrs = c.yearsRemaining != null ? c.yearsRemaining : c.years;
      return yrs != null && yrs <= 1;
    }).length;
    tiles.push(
      '<button class="tile" onclick="window.capGo&&capGo(\'team\',\'roster\')"><span class="tile-k">Contracts</span><span class="tile-v">' +
        expiring +
        '</span><span class="tile-s">Ending this year</span></button>',
    );
    tiles.push(
      '<button class="tile" onclick="window.capGo&&capGo(\'team\',\'gameplan\')"><span class="tile-k">Gameplan</span><span class="tile-v" style="font-size:18px">' +
        _esc((document.getElementById('offPlaybook') || {}).value || 'Set it') +
        '</span><span class="tile-s">Offense</span></button>',
    );
    var tilesHTML =
      '<div class="shelf"><div class="shelf-head"><h3>Your team</h3></div><div class="shelf-row">' +
      tiles.join('') +
      '</div></div>';

    /* ── Division ── */
    var divHTML = '';
    var div = findDivision(tid);
    if (div) {
      var dteams = div.teams.slice().sort(function (a, b) {
        if (b.wins !== a.wins) return b.wins - a.wins;
        return b.pointsFor - b.pointsAgainst - (a.pointsFor - a.pointsAgainst);
      });
      divHTML =
        '<div class="shelf"><div class="shelf-head"><h3>' +
        _esc(div.name || 'Division') +
        '</h3><button class="see-all" onclick="window.capGo&&capGo(\'league\',\'standings\')">Standings</button></div><div class="list-card">' +
        '<div class="list-row list-head"><span class="nm">Team</span><span class="num">W-L</span>' +
        '<span class="num" title="Point differential: points scored minus points allowed">PD</span></div>' +
        dteams
          .map(function (t) {
            var pd = t.pointsFor - t.pointsAgainst;
            return (
              '<div class="list-row team-link' +
              (t.id === tid ? ' me' : '') +
              '" onclick="renderRoster(\'' +
              _esc(t.id) +
              '\')">' +
              _badge(t) +
              '<span class="nm">' +
              _esc(t.city + ' ' + t.nickname) +
              '</span><span class="num strong">' +
              t.wins +
              '-' +
              t.losses +
              (t.ties ? '-' + t.ties : '') +
              '</span><span class="num" style="color:' +
              (pd > 0 ? 'var(--good)' : pd < 0 ? 'var(--bad)' : 'var(--muted2)') +
              '">' +
              (pd > 0 ? '+' : '') +
              pd +
              '</span></div>'
            );
          })
          .join('') +
        '</div></div>';
    }

    panel.innerHTML = hero + lastHTML + tilesHTML + divHTML;
  };

  /* ── Wire up on DOM ready + after league init ──────────── */
  window.addEventListener('DOMContentLoaded', function () {
    setTimeout(function () {
      populateHomeSelect();
      var tid = (document.getElementById('homeTeamSelect') || {}).value;
      renderHomeDashboard(tid);
      /* tell the start-up guard in index.html that the game is on screen */
      if (typeof window.__capStarted === 'function') window.__capStarted();
    }, 500);
  });

  /* Re-render dashboard when week is simulated */
  var _origRWR = window.renderWeekResults;
  window.renderWeekResults = function (week) {
    if (typeof _origRWR === 'function') _origRWR(week);
    /* Refresh home dashboard data silently (it reads from live state) */
  };

  document.addEventListener('teamChanged', function (e) {
    if (e.detail && e.detail.id) renderHomeDashboard(e.detail.id);
  });

  /* Patch renderHome to repopulate the select and refresh dashboard */
  var _origRH = window.renderHome;
  window.renderHome = function () {
    if (typeof _origRH === 'function') _origRH();
    setTimeout(function () {
      populateHomeSelect();
      var tid =
        (typeof userTeamId !== 'undefined' && userTeamId) ||
        (document.getElementById('homeTeamSelect') || {}).value ||
        (document.getElementById('teamSelect') || {}).value;
      renderHomeDashboard(tid);
    }, 80);
  };

  /* Also refresh after sim week completes */
  var _prevSMC = window.setMainContent;
  var _smcGuard = false;
  window.setMainContent = function (html) {
    if (typeof _prevSMC === 'function') _prevSMC(html);
    /* If home dashboard is visible, keep it current — guard against recursion */
    if (_smcGuard) return;
    var panel = document.getElementById('homeDashboard');
    if (panel && panel.innerHTML && document.getElementById('homeTeamSelect')) {
      var tid = (document.getElementById('homeTeamSelect') || {}).value;
      if (tid && typeof renderHomeDashboard === 'function') {
        _smcGuard = true;
        try {
          renderHomeDashboard(tid);
        } finally {
          _smcGuard = false;
        }
      }
    }
  };
})();
