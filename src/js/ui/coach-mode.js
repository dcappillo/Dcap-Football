/* ============================================================
   COACH MODE: CALL THE PLAYS IN YOUR OWN GAME

   "Coach the game" on the home screen plays your next game one
   snap at a time (sim/game-engine.js createLiveGame). Before each
   of your snaps you pick a play on offense or a call on defense;
   the engine resolves it from the players' ratings, your call and
   the CPU's counter-call. You can hand any play to your
   coordinator or sim the rest of a drive or the game.

   When the game ends, the finished result is handed to the normal
   week sim, so standings, stats, injuries, morale and the results
   screen all work exactly as they do for a simmed game.
   ============================================================ */
(function () {
  var live = null; /* the game in progress */
  var meta = null; /* teams, sides, game */
  var ask = null; /* what the engine is waiting for */
  var shown = 0; /* log entries already in the feed */
  var banner = '';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function info(team) {
    if (typeof window.capTeamInfo === 'function') return window.capTeamInfo(team);
    return { abbr: (team.nickname || '?').slice(0, 3).toUpperCase(), color: '#555', text: '#fff' };
  }
  function selectValue(id, fallback) {
    var el = document.getElementById(id);
    return el && el.value ? el.value : fallback;
  }

  /* Your next unplayed game this week, regular season or playoffs */
  function findUserGame() {
    if (typeof userTeamId === 'undefined' || !userTeamId) return null;
    var week = null;
    if (window.gmPhase === 'postseason') {
      if (window.playoffs && !window.playoffs.done) week = window.playoffs.currentWeek;
    } else if (window.gmPhase === 'season' || !window.gmPhase) {
      if (typeof schedule !== 'undefined' && schedule && currentWeekIndex < schedule.length) {
        week = schedule[currentWeekIndex];
      }
    }
    if (!week || !week.games) return null;
    var game = week.games.find(function (g) {
      return !g.played && (g.homeTeamId === userTeamId || g.awayTeamId === userTeamId);
    });
    return game ? { week: week, game: game } : null;
  }
  window.coachModeAvailable = function () {
    return typeof window.createLiveGame === 'function' && !!findUserGame();
  };

  function cpuStrategy(team) {
    var pickOne = function (list) {
      return typeof randomChoice === 'function' ? randomChoice(list) : list[Math.floor(Math.random() * list.length)];
    };
    return {
      offPlaybook: team && team.oc ? team.oc.scheme : 'West Coast',
      offensiveStyle: pickOne(['Run Heavy', 'Balanced', 'Pass Heavy']),
      defPlaybook: team && team.dc ? team.dc.scheme : '4-3',
      defensiveStyle: pickOne(['Defend Run', 'Balanced', 'Defend Pass', 'Blitz Heavy']),
    };
  }

  /* ── Start ── */
  window.startCoachMode = function () {
    var found = findUserGame();
    if (!found || typeof window.createLiveGame !== 'function') return;
    if (typeof window.checkRosterBeforeSim === 'function') {
      var err = window.checkRosterBeforeSim();
      if (err) {
        alert(err);
        return;
      }
    }
    var g = found.game;
    var home = teamMap[g.homeTeamId],
      away = teamMap[g.awayTeamId];
    var userStrat = {
      offPlaybook: selectValue('offPlaybook', 'West Coast'),
      offensiveStyle: selectValue('offStyle', 'Balanced'),
      defPlaybook: selectValue('defPlaybook', '4-3'),
      defensiveStyle: selectValue('defStyle', 'Balanced'),
    };
    var userHome = home.id === userTeamId;
    if (typeof computeTeamPowerRating === 'function') {
      home.powerRating = computeTeamPowerRating(home);
      away.powerRating = computeTeamPowerRating(away);
    }
    live = window.createLiveGame(
      home,
      away,
      userHome ? userStrat : cpuStrategy(home),
      userHome ? cpuStrategy(away) : userStrat,
      { isPlayoff: !!g.isPlayoff, control: userHome ? 0 : 1 },
    );
    meta = { game: g, home: home, away: away, user: userHome ? 0 : 1 };
    shown = 0;
    banner = '';
    open();
    advance(undefined);
  };

  /* ── Engine steps ── */
  function advance(answer) {
    var before = live.log.length;
    var s = live.next(answer);
    flagBig(before);
    ask = s.done ? null : s.ask;
    render();
  }
  function flagBig(from) {
    banner = '';
    for (var i = from; i < live.log.length; i++) {
      var e = live.log[i];
      if (e.kind === 'td') banner = 'Touchdown';
      else if (e.kind === 'turnover' && !banner) banner = 'Turnover';
    }
  }
  function simUntil(stop) {
    var before = live.log.length;
    var s;
    var guard = 0;
    do {
      s = live.next(null);
      guard++;
    } while (!s.done && !stop() && guard < 400);
    flagBig(before);
    ask = s.done ? null : s.ask;
    render();
  }

  /* Button handlers (inline onclick, so they live on window) */
  window.coachCall = function (key) {
    if (!ask) return;
    advance({ play: key });
  };
  window.coachFourth = function (choice) {
    if (!ask) return;
    advance({ fourth: choice });
  };
  window.coachAuto = function () {
    if (!ask) return;
    advance(null);
  };
  window.coachSimDrive = function () {
    if (!ask) return;
    var startPoss = live.view.st.poss;
    simUntil(function () {
      return live.view.st.poss !== startPoss;
    });
  };
  window.coachSimRest = function () {
    if (!ask) return;
    if (!confirm('Sim the rest of the game?')) return;
    simUntil(function () {
      return false;
    });
  };
  window.coachFinish = function () {
    var s = live ? live.next(null) : null;
    if (!s || !s.done) return;
    window._coachedGame = { homeId: meta.home.id, awayId: meta.away.id, result: s.result };
    close();
    live = null;
    /* The normal week (or playoff round) sim picks up the finished game */
    if (typeof window.capRunPrimary === 'function') window.capRunPrimary();
    else {
      var btn = document.getElementById('btnSimWeek');
      if (btn) btn.click();
    }
  };

  /* ── Screen ── */
  function root() {
    var el = document.getElementById('coachMode');
    if (!el) {
      el = document.createElement('div');
      el.id = 'coachMode';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', 'Coach mode');
      document.body.appendChild(el);
    }
    return el;
  }
  function open() {
    root().style.display = 'block';
    document.body.classList.add('coach-open');
  }
  function close() {
    var el = document.getElementById('coachMode');
    if (el) {
      el.style.display = 'none';
      el.innerHTML = '';
    }
    document.body.classList.remove('coach-open');
  }

  function clock(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60),
      s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function quarterLabel(st) {
    if (live.view.final) return 'Final';
    if (st.ot) return 'OT';
    return 'Q' + st.q;
  }
  function ordinal(n) {
    return ['', '1st', '2nd', '3rd', '4th'][n] || '';
  }

  /* Field position across the strip: away team drives left to right */
  function absYard(poss, yard) {
    return poss === 1 ? yard : 100 - yard;
  }

  function scoreboard() {
    var st = live.view.st,
      sc = live.view.score;
    var a = info(meta.away),
      h = info(meta.home);
    function side(team, i, idx) {
      var has = !live.view.final && st.poss === idx;
      return (
        '<div class="cm-team' +
        (meta.user === idx ? ' mine' : '') +
        '">' +
        '<span class="cm-badge" style="background:' +
        i.color +
        ';color:' +
        i.text +
        '">' +
        esc(i.abbr) +
        '</span>' +
        '<span class="cm-score">' +
        sc[idx] +
        '</span>' +
        (has ? '<span class="cm-poss" aria-label="has the ball"></span>' : '') +
        '</div>'
      );
    }
    return (
      '<div class="cm-board">' +
      side(meta.away, a, 1) +
      '<div class="cm-clock"><b>' +
      quarterLabel(st) +
      '</b><span>' +
      (live.view.final ? '' : clock(st.clock)) +
      '</span></div>' +
      side(meta.home, h, 0) +
      '</div>'
    );
  }

  function field() {
    var st = live.view.st;
    var a = info(meta.away),
      h = info(meta.home);
    var ball = absYard(st.poss, st.yard);
    var goal = Math.min(100, st.yard + st.togo);
    var first = absYard(st.poss, goal);
    var lines = '';
    for (var y = 10; y < 100; y += 10) {
      lines += '<span class="cm-yl" style="left:' + (10 + y * 0.8) + '%"><i>' + (y <= 50 ? y : 100 - y) + '</i></span>';
    }
    var showLines = !live.view.final;
    return (
      '<div class="cm-field" aria-hidden="true">' +
      '<div class="cm-ez left" style="background:' +
      a.color +
      ';color:' +
      a.text +
      '">' +
      esc(a.abbr) +
      '</div>' +
      '<div class="cm-ez right" style="background:' +
      h.color +
      ';color:' +
      h.text +
      '">' +
      esc(h.abbr) +
      '</div>' +
      lines +
      (showLines && goal < 100 ? '<span class="cm-first" style="left:' + (10 + first * 0.8) + '%"></span>' : '') +
      (showLines ? '<span class="cm-los" style="left:' + (10 + ball * 0.8) + '%"></span>' : '') +
      '<span class="cm-ball" style="left:' +
      (10 + ball * 0.8) +
      '%"></span>' +
      '</div>'
    );
  }

  function situation() {
    var st = live.view.st;
    if (live.view.final) return '';
    var mine = st.poss === meta.user;
    var togo = st.yard + st.togo >= 100 ? 'Goal' : st.togo;
    var at = st.yard === 50 ? 'midfield' : (st.yard < 50 ? 'own ' : 'opp ') + (st.yard < 50 ? st.yard : 100 - st.yard);
    return (
      '<div class="cm-sit"><b>' +
      ordinal(st.down) +
      ' &amp; ' +
      togo +
      '</b> at ' +
      at +
      '<span class="cm-who ' +
      (mine ? 'off' : 'def') +
      '">' +
      (mine ? 'Your ball' : 'Their ball') +
      '</span></div>'
    );
  }

  function feed() {
    var items = live.log.slice(-6).reverse();
    shown = live.log.length;
    if (!items.length) return '<div class="cm-feed"><div class="cm-play muted">Kickoff</div></div>';
    return (
      '<div class="cm-feed" aria-live="polite">' +
      items
        .map(function (e, i) {
          var cls = 'cm-play' + (i === 0 ? ' latest' : '') + (e.kind === 'td' || e.kind === 'score' ? ' big' : '');
          if (e.kind === 'turnover') cls += ' bad';
          if (e.kind === 'period') cls += ' muted';
          var tag = e.off && e.def ? '<span class="cm-tag">' + esc(e.off) + ' vs ' + esc(e.def) + '</span>' : '';
          return (
            '<div class="' +
            cls +
            '">' +
            (e.situation ? '<span class="cm-pre">' + esc(e.situation) + '</span>' : '') +
            '<span class="cm-txt">' +
            esc(e.text) +
            '</span>' +
            tag +
            '</div>'
          );
        })
        .join('') +
      '</div>'
    );
  }

  function card(key, c, fn) {
    return (
      '<button class="cm-card" onclick="' +
      fn +
      "('" +
      key +
      '\')"><b>' +
      esc(c.label) +
      '</b><span>' +
      esc(c.blurb) +
      '</span></button>'
    );
  }

  function callPanel() {
    if (!ask) return '';
    var calls = window.COACH_CALLS || { offense: {}, defense: {} };
    var off = ask.need === 'offense';
    var group = off ? calls.offense : calls.defense;
    var head = off ? 'Call the play' : 'Call the defense';
    var fourth = '';
    if (off && ask.fourth) {
      head = '4th down: kick, punt or pick a play to go for it';
      fourth =
        '<div class="cm-fourth">' +
        (ask.fgDistance <= 64
          ? '<button class="cm-card kick" onclick="coachFourth(\'fg\')"><b>Field goal</b><span>' +
            ask.fgDistance +
            ' yards' +
            (ask.canKick ? '' : ', a long try') +
            '</span></button>'
          : '') +
        '<button class="cm-card kick" onclick="coachFourth(\'punt\')"><b>Punt</b><span>Flip the field</span></button>' +
        '</div>';
    }
    return (
      '<div class="cm-calls">' +
      '<div class="cm-head">' +
      esc(head) +
      '</div>' +
      fourth +
      '<div class="cm-grid">' +
      Object.keys(group)
        .map(function (k) {
          return card(k, group[k], 'coachCall');
        })
        .join('') +
      '</div>' +
      '<div class="cm-actions">' +
      '<button onclick="coachAuto()">Coordinator\'s call</button>' +
      '<button onclick="coachSimDrive()">Sim this drive</button>' +
      '<button onclick="coachSimRest()">Sim to the end</button>' +
      '</div>' +
      '</div>'
    );
  }

  function finalPanel() {
    var r = live.next(null).result;
    var me = meta.user,
      them = 1 - me;
    var my = me === 0 ? r.homeScore : r.awayScore,
      their = me === 0 ? r.awayScore : r.homeScore;
    var mt = me === 0 ? r.homeTotals : r.awayTotals,
      tt = me === 0 ? r.awayTotals : r.homeTotals;
    var head = my > their ? 'You win' : my < their ? 'You lose' : 'Tie game';
    void them;
    function row(label, a, b) {
      return '<tr><td>' + a + '</td><th>' + label + '</th><td>' + b + '</td></tr>';
    }
    return (
      '<div class="cm-final">' +
      '<div class="cm-head big">' +
      head +
      ', ' +
      my +
      ' to ' +
      their +
      (r.overtime ? ' in overtime' : '') +
      '</div>' +
      '<table class="cm-totals"><thead><tr><th>You</th><th></th><th>Them</th></tr></thead><tbody>' +
      row('Total yards', mt.passYds + mt.rushYds, tt.passYds + tt.rushYds) +
      row('Passing', mt.passYds, tt.passYds) +
      row('Rushing', mt.rushYds, tt.rushYds) +
      row('Turnovers', mt.turnoversCommitted, tt.turnoversCommitted) +
      row('Sacks taken', mt.sacksTaken, tt.sacksTaken) +
      '</tbody></table>' +
      '<button class="btn-primary cm-go" onclick="coachFinish()">Finish and see the week</button>' +
      '</div>'
    );
  }

  function render() {
    if (!live) return;
    var el = root();
    var st = live.view.st;
    var q = st ? quarterLabel(st) : '';
    void q;
    el.innerHTML =
      '<div class="cm-wrap">' +
      '<div class="cm-top"><span class="cm-title">Coach mode</span>' +
      (meta.game.isPlayoff ? '<span class="cm-tagline">Playoffs</span>' : '') +
      '</div>' +
      scoreboard() +
      situation() +
      field() +
      (banner ? '<div class="cm-banner ' + (banner === 'Turnover' ? 'bad' : '') + '">' + banner + '</div>' : '') +
      feed() +
      (ask ? callPanel() : finalPanel()) +
      '</div>';
    el.scrollTop = 0;
  }

  /* ── Entry point on the home screen ── */
  function addHomeButton() {
    var box = document.querySelector('[data-cap-home] .hero-actions');
    if (!box || box.querySelector('.cm-start') || !window.coachModeAvailable()) return;
    var b = document.createElement('button');
    b.className = 'cm-start';
    b.textContent = 'Coach the game';
    b.setAttribute('onclick', 'startCoachMode()');
    var primary = box.querySelector('.btn-primary');
    if (primary && primary.nextSibling) box.insertBefore(b, primary.nextSibling);
    else box.appendChild(b);
  }
  window.coachModeAddButton = addHomeButton;

  /* The home screen is redrawn from several places, so watch for it */
  window.addEventListener('DOMContentLoaded', function () {
    var main = document.getElementById('main');
    if (main && typeof MutationObserver === 'function') {
      new MutationObserver(function () {
        try {
          addHomeButton();
        } catch (e) {}
      }).observe(main, { childList: true, subtree: true });
    }
  });
})();
