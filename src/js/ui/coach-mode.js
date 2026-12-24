/* ============================================================
   COACH MODE: CALL THE PLAYS IN YOUR OWN GAME

   "Play Game" on the home screen plays your next game one
   snap at a time (sim/game-engine.js createLiveGame). Before each
   of your snaps you pick a play on offense or a call on defense;
   the engine resolves it from the players' ratings, your call and
   the CPU's counter-call. You can hand any play to your
   coordinator or sim the rest of a drive or the game.

   "Watch the game" plays the same game without asking you
   anything, one play at a time, so you can follow it live, and
   you can take over the play calling at any snap. Plays are acted
   out on the 2D field (ui/play-viewer.js) when the browser can
   draw it, and on a simple field strip otherwise.

   When the game ends, the finished result is handed to the normal
   week sim, so standings, stats, injuries, morale and the results
   screen all work exactly as they do for a simmed game.
   ============================================================ */
(function () {
  var live = null; /* the game in progress */
  var meta = null; /* teams, sides, game */
  var ask = null; /* what the engine is waiting for */
  var shown = 0; /* log entries already shown */
  var banner = '';
  var gameOverHeard = false; /* the game-over call is made once per game */
  var mode = 'coach'; /* 'coach' or 'watch' */
  var paused = false;
  var speed = 1;
  var timer = 0;
  var parts = null; /* the screen's sections */
  var viewer = null; /* the 2D field (ui/play-viewer.js), when the browser can draw it */
  var useField = true;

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
  /* mode 'coach': you call your plays. mode 'watch': the game plays itself
     and you watch, with the option to take over at any snap. */
  window.startCoachMode = function (startMode) {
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
      { isPlayoff: !!g.isPlayoff, control: userHome ? 0 : 1, interactive: true },
    );
    meta = { game: g, home: home, away: away, user: userHome ? 0 : 1 };
    mode = startMode === 'watch' ? 'watch' : 'coach';
    hurtQueue = [];
    /* coaching: you make every sub, for the whole game, simmed drives too;
       a game you only watch: the game subs for you */
    live.setManual(mode === 'coach');
    paused = false;
    banner = '';
    shown = 0;
    open();
    /* The opening kickoff shows right away */
    step(undefined);
    shown = live.log.length;
    if (viewer) viewer.setState(current());
    render();
    if (mode === 'watch') pump();
  };
  window.startWatchMode = function () {
    window.startCoachMode('watch');
  };

  /* ── What the screen shows ──
     The engine can run ahead of the screen: plays are revealed one at a
     time (and acted out on the 2D field). current() is the game as of the
     last play shown. */
  function current() {
    var log = live.log;
    if (shown >= log.length || shown === 0 || !log[shown - 1].after) {
      var st = live.view.st;
      return {
        poss: st.poss,
        yard: st.yard,
        down: st.down,
        togo: st.togo,
        clock: st.clock,
        q: st.ot ? 5 : st.q,
        score: live.view.score,
        final: !!live.view.final && shown >= log.length,
      };
    }
    var a = log[shown - 1].after;
    return {
      poss: a.poss,
      yard: a.yard,
      down: a.down,
      togo: a.togo,
      clock: a.clock,
      q: a.q,
      score: a.score,
      final: false,
    };
  }
  function busy() {
    return !!live && shown < live.log.length;
  }

  /* ── Engine steps ── */
  function step(answer) {
    var s = live.next(answer);
    ask = s.done ? null : s.ask;
  }
  function advance(answer) {
    step(answer);
    pump();
  }
  function later(ms, fn) {
    clearTimeout(timer);
    timer = setTimeout(fn, Math.round(ms / speed));
  }

  /* Show the next play that hasn't been shown yet, then keep going */
  function pump() {
    clearTimeout(timer);
    if (!live) return;
    if (busy()) {
      /* Coach mode without the 2D field: show everything at once */
      if (!viewer && mode === 'coach') {
        reveal(live.log.length);
        render();
        return;
      }
      if (paused) {
        render();
        return;
      }
      var e = live.log[shown];
      renderPanel();
      /* a play the user just ran live is already on the field */
      /* after a pick the ball is thrown from that picture, not from a new snap */
      if (viewer && e.anim && (e.anim.slot || e.anim.away) && viewer.throwPick(e, speed, playDone)) return;
      if (viewer && e.anim && !e.anim.live && viewer.play(e, speed, playDone)) return;
      later(mode === 'watch' && !viewer ? 1100 : 250, function () {
        reveal(shown + 1);
        render();
        later(150, pump);
      });
      return;
    }
    render();
    if (ask && mode === 'watch' && !paused) {
      later(viewer ? 350 : 600, function () {
        advance(null);
      });
      return;
    }
    if (ask && ask.need === 'target') startTarget();
    if (ask && ask.need === 'carry') startCarry();
  }

  /* ── Live plays: pick the receiver, then run with the ball ── */
  function startTarget() {
    if (viewer) viewer.showTargets(current(), ask.targets);
  }
  window.coachTarget = function (i) {
    if (!live || !ask || ask.need !== 'target') return;
    if (viewer) viewer.targets = null;
    advance(i != null && i >= 0 ? { target: i } : null);
  };
  window.coachThrowAway = function () {
    if (!live || !ask || ask.need !== 'target') return;
    if (viewer) viewer.targets = null;
    advance({ away: true });
  };
  window.coachScramble = function () {
    if (!live || !ask || ask.need !== 'target') return;
    if (viewer) viewer.targets = null;
    advance({ run: true });
  };
  var carrying = false;
  function startCarry() {
    if (!viewer || mode !== 'coach') {
      advance(null); /* no field to run on: the play resolves on its own */
      return;
    }
    if (carrying) return;
    carrying = true;
    var info = ask;
    viewer.live(info, current(), function (r) {
      if (!carrying || !live || ask !== info) return;
      carrying = false;
      advance({ yards: r.yards, tackler: r.tackler, oob: r.oob });
    });
  }
  window.coachCarryAuto = function () {
    if (!live || !ask || ask.need !== 'carry') return;
    carrying = false;
    if (viewer) viewer.endLive();
    advance(null);
  };
  function playDone() {
    reveal(shown + 1);
    render();
    later(650, pump);
  }
  /* One of your players got hurt: a short notice; the depth chart already
     has the next man in, and you can change it from here */
  var hurtQueue = [];
  var hurtBox = null;
  var hurtWasPaused = false;
  function showHurt() {
    if (hurtBox || !hurtQueue.length) return;
    var h = hurtQueue.shift();
    hurtWasPaused = paused;
    if (mode === 'watch' && !paused) window.coachTogglePause();
    hurtBox = part('cm-hurt');
    hurtBox.setAttribute('role', 'alertdialog');
    hurtBox.innerHTML =
      '<div class="cm-hurt-card"><p><b>' +
      esc(h.name) +
      '</b> has been injured: ' +
      esc(String(h.type).toLowerCase()) +
      '. Depth chart updated.</p>' +
      '<div class="cm-hurt-btns"><button class="btn-primary" onclick="coachHurtOk()">OK</button>' +
      '<button onclick="coachHurtOk(true)">Change depth chart</button></div></div>';
    root().appendChild(hurtBox);
  }
  /* Drop the hurt player to the bottom of the depth chart for the rest of
     the game (put back as it was when the game ends, like your own changes) */
  function benchHurt(id) {
    var team = typeof getTeamById === 'function' ? getTeamById(userTeamId) : null;
    var p =
      team &&
      team.roster.find(function (x) {
        return String(x.id) === String(id);
      });
    if (!p) return;
    dcSnapshot();
    /* rank everyone at his spot in their current order, with him last */
    var pos = p.positions[0];
    var order = typeof depthOrderAt === 'function' ? depthOrderAt(team, pos) : [];
    order
      .filter(function (x) {
        return x !== p;
      })
      .concat([p])
      .forEach(function (x, i) {
        if (typeof setDepthRankAt === 'function') setDepthRankAt(x, pos, i);
        else if (x.positions[0] === pos) x.depthChartRank = i;
      });
    if (p.flexRanks) delete p.flexRanks;
  }
  window.coachHurtOk = function (toDepth) {
    if (hurtBox && hurtBox.parentNode) hurtBox.parentNode.removeChild(hurtBox);
    hurtBox = null;
    if (hurtQueue.length) return showHurt();
    if (toDepth) {
      /* the depth chart pauses the game itself, and picks up again after */
      if (live && mode === 'watch' && paused && !hurtWasPaused) window.coachTogglePause();
      return window.coachDepthChart();
    }
    if (live && mode === 'watch' && paused && !hurtWasPaused) window.coachTogglePause();
  };
  function reveal(upTo) {
    for (var i = shown; i < upTo && i < live.log.length; i++) {
      var e = live.log[i];
      /* halftime: the announcer, and the crowd rests until play picks up */
      if (window.CapSfx) {
        if (e.kind === 'period' && /Halftime/.test(e.text)) window.CapSfx.halftime();
        else if (e.before) window.CapSfx.crowdStart();
      }
      if (e.kind === 'td') banner = 'Touchdown';
      else if (e.kind === 'turnover') banner = 'Turnover';
      else if (e.before && e.kind !== 'score') banner = '';
      (e.hurt || []).forEach(function (h) {
        if (h.side !== meta.user) return;
        benchHurt(h.id);
        hurtQueue.push(h);
      });
    }
    if (hurtQueue.length) showHurt();
    shown = Math.min(upTo, live.log.length);
    var D = current();
    if (D.final && !gameOverHeard && window.CapSfx) {
      gameOverHeard = true;
      window.CapSfx.gameOver();
    }
    if (viewer) viewer.setState(D.final ? null : D, { final: D.final });
  }
  /* Skip whatever is still playing out */
  function flush() {
    clearTimeout(timer);
    carrying = false;
    if (viewer) {
      /* a fresh field: the old one is finished with and won't run a live play */
      viewer.destroy();
      viewer = null;
      buildField();
    }
    reveal(live.log.length);
  }
  function simUntil(stop) {
    flush();
    var guard = 0;
    do {
      step(null);
      guard++;
    } while (ask && !stop() && guard < 400);
    flush();
    banner = '';
    render();
  }

  /* Button handlers (inline onclick, so they live on window) */
  window.coachCall = function (key) {
    if (!ask || busy()) return;
    advance({ play: key });
  };
  window.coachFourth = function (choice) {
    if (!ask || busy()) return;
    advance({ fourth: choice });
  };
  window.coachAuto = function () {
    if (!ask || busy()) return;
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
    if (!live || (!ask && !busy())) return;
    if (mode === 'coach' && !confirm('Sim the rest of the game?')) return;
    mode = 'coach';
    simUntil(function () {
      return false;
    });
  };
  /* Tap the field (or Skip play) to jump to the end of the play */
  window.coachSkipPlay = function () {
    if (!live) return;
    if (viewer && viewer.anim) viewer.skip();
    else if (mode === 'coach') {
      flush();
      render();
    }
  };
  /* Watch mode controls */
  window.coachWatch = function () {
    if (!live) return;
    mode = 'watch';
    /* once you have taken charge of this game, your lineup stays yours */
    paused = false;
    render();
    pump();
  };
  window.coachTakeOver = function () {
    if (!live) return;
    mode = 'coach';
    live.setManual(true);
    paused = false;
    clearTimeout(timer);
    render();
    if (busy() && !(viewer && viewer.anim)) pump();
  };
  window.coachTogglePause = function () {
    if (!live) return;
    paused = !paused;
    if (paused) {
      if (viewer && viewer.anim) viewer.skip();
      clearTimeout(timer);
      render();
    } else pump();
  };
  /* ── Depth chart during the game ──
     Opens the normal depth chart page in a sheet over the game. While
     it is open the page draws into the sheet instead of the main
     screen. Closing it rebuilds both lineups, starting with the next
     snap. */
  var dcSheet = null;
  var dcPrevMain = null;
  var dcWasPaused = false;
  /* The depth chart as saved before the game. Changes made during the
     game are for this game only: the saved chart comes back when it ends. */
  var dcSaved = null;
  function dcSnapshot() {
    if (dcSaved || typeof getTeamById !== 'function') return;
    var team = getTeamById(userTeamId);
    if (!team) return;
    dcSaved = {
      teamId: team.id,
      ranks: team.roster.map(function (p) {
        return {
          id: p.id,
          rank: p.depthChartRank,
          flex: p.flexRanks ? JSON.parse(JSON.stringify(p.flexRanks)) : null,
        };
      }),
    };
  }
  function dcRestore() {
    if (!dcSaved) return;
    var team = getTeamById(dcSaved.teamId);
    if (team) {
      dcSaved.ranks.forEach(function (r) {
        var p = team.roster.find(function (x) {
          return String(x.id) === String(r.id);
        });
        if (!p) return;
        p.depthChartRank = r.rank;
        if (r.flex) p.flexRanks = r.flex;
        else delete p.flexRanks;
      });
    }
    dcSaved = null;
  }
  window.coachDepthChart = function () {
    if (!live || dcSheet || typeof window.renderDepthChart !== 'function') return;
    dcWasPaused = paused;
    if (mode === 'watch' && !paused) window.coachTogglePause();
    dcSnapshot();
    var el = root();
    dcSheet = part('cm-dc-sheet');
    dcSheet.setAttribute('role', 'dialog');
    dcSheet.setAttribute('aria-label', 'Depth chart');
    var bar = part('cm-dc-bar');
    bar.innerHTML =
      '<button class="btn-primary" onclick="coachCloseDepthChart()">Back to the game</button>' +
      '<span>Changes start on the next snap and last for this game only.</span>';
    var body = part('cm-dc-body');
    dcSheet.appendChild(bar);
    dcSheet.appendChild(body);
    el.appendChild(dcSheet);
    dcPrevMain = window.setMainContent;
    window.setMainContent = function (html) {
      var top = body.scrollTop;
      body.innerHTML = html;
      body.scrollTop = top;
    };
    window._dcSelectedId = null;
    window._dcSelectedPos = null;
    try {
      window.renderDepthChart();
    } catch (e) {
      window.coachCloseDepthChart();
    }
  };
  function dcTeardown() {
    if (dcPrevMain) window.setMainContent = dcPrevMain;
    dcPrevMain = null;
    if (dcSheet && dcSheet.parentNode) dcSheet.parentNode.removeChild(dcSheet);
    dcSheet = null;
    window._dcSelectedId = null;
    window._dcSelectedPos = null;
  }
  window.coachCloseDepthChart = function () {
    if (!dcSheet) return;
    dcTeardown();
    if (!live) return;
    if (typeof live.relineup === 'function') live.relineup();
    banner = 'Lineup updated';
    render();
    if (mode === 'watch' && paused && !dcWasPaused) window.coachTogglePause();
  };

  /* ── Player stats for this game so far ── */
  var gsSheet = null;
  var gsWasPaused = false;
  function gsTables(team) {
    var stats = (live.view && live.view.stats) || {};
    var rows = team.roster
      .filter(function (p) {
        return stats[p.id];
      })
      .map(function (p) {
        return { p: p, s: stats[p.id] };
      });
    function n(v) {
      return v || 0;
    }
    function nameCell(p) {
      return (
        '<td class="freeze-col">' + esc(p.name) + ' <span class="cm-gs-pos">' + esc(p.positions[0]) + '</span></td>'
      );
    }
    function table(title, head, list, cells) {
      if (!list.length) return '';
      return (
        '<div class="cm-gs-title">' +
        title +
        '</div><div class="table-wrap"><table class="cm-gs-table"><thead><tr><th class="freeze-col">Player</th>' +
        head
          .map(function (h) {
            return '<th>' + h + '</th>';
          })
          .join('') +
        '</tr></thead><tbody>' +
        list
          .map(function (r) {
            return (
              '<tr>' +
              nameCell(r.p) +
              cells(r.s)
                .map(function (c) {
                  return '<td>' + c + '</td>';
                })
                .join('') +
              '</tr>'
            );
          })
          .join('') +
        '</tbody></table></div>'
      );
    }
    function by(key) {
      return function (a, b) {
        return n(b.s[key]) - n(a.s[key]);
      };
    }
    var passing = rows.filter(function (r) {
      return n(r.s.passAttempts) > 0;
    });
    var rushing = rows
      .filter(function (r) {
        return n(r.s.rushAttempts) > 0;
      })
      .sort(by('rushingYards'));
    var receiving = rows
      .filter(function (r) {
        return n(r.s.receptions) > 0 || n(r.s.targets) > 0;
      })
      .sort(by('receivingYards'));
    var defense = rows
      .filter(function (r) {
        return n(r.s.tackles) + n(r.s.sacks) + n(r.s.interceptions) > 0;
      })
      .sort(function (a, b) {
        return n(b.s.tackles) + 2 * n(b.s.sacks) - (n(a.s.tackles) + 2 * n(a.s.sacks));
      });
    var kicking = rows.filter(function (r) {
      return n(r.s.fieldGoalsMade) + n(r.s.fieldGoalsMissed) + n(r.s.xpMade) + n(r.s.xpMissed) > 0;
    });
    var html =
      table('Passing', ['C', 'A', 'YDS', 'TD', 'INT', 'RTG'], passing, function (s) {
        var rtg = typeof window.passerRating === 'function' ? window.passerRating(s) || '' : '';
        return [
          n(s.passCompletions),
          n(s.passAttempts),
          n(s.passingYards),
          n(s.passingTD),
          n(s.interceptionsThrown),
          rtg,
        ];
      }) +
      table('Rushing', ['ATT', 'YDS', 'YPC', 'TD'], rushing, function (s) {
        var att = n(s.rushAttempts);
        return [att, n(s.rushingYards), att ? (n(s.rushingYards) / att).toFixed(1) : '0.0', n(s.rushingTD)];
      }) +
      table('Receiving', ['REC', 'TGT', 'YDS', 'TD'], receiving, function (s) {
        return [n(s.receptions), n(s.targets), n(s.receivingYards), n(s.receivingTD)];
      }) +
      table('Defense', ['TKL', 'SACK', 'INT'], defense, function (s) {
        return [n(s.tackles), n(s.sacks), n(s.interceptions)];
      }) +
      table('Kicking', ['FG', 'FGA', 'XP'], kicking, function (s) {
        return [
          n(s.fieldGoalsMade),
          n(s.fieldGoalsMade) + n(s.fieldGoalsMissed),
          n(s.xpMade) + '/' + (n(s.xpMade) + n(s.xpMissed)),
        ];
      });
    return html || '<p class="small">No stats yet.</p>';
  }
  window.coachGameStats = function () {
    if (!live || gsSheet) return;
    gsWasPaused = paused;
    if (mode === 'watch' && !paused) window.coachTogglePause();
    /* show any play still being acted out, so the stats match the screen */
    if (busy()) {
      flush();
      buildField();
      render();
    }
    var mine = meta.user === 0 ? meta.home : meta.away;
    var theirs = meta.user === 0 ? meta.away : meta.home;
    gsSheet = part('cm-dc-sheet');
    gsSheet.setAttribute('role', 'dialog');
    gsSheet.setAttribute('aria-label', 'Game stats');
    var bar = part('cm-dc-bar');
    bar.innerHTML =
      '<button class="btn-primary" onclick="coachCloseGameStats()">Back to the game</button>' +
      '<span>' +
      esc(quarterLabel(current())) +
      ' · ' +
      esc(info(meta.away).abbr) +
      ' ' +
      live.view.score[1] +
      ', ' +
      esc(info(meta.home).abbr) +
      ' ' +
      live.view.score[0] +
      '</span>';
    var body = part('cm-dc-body');
    body.innerHTML =
      '<h2 class="cm-gs-team">' +
      esc(mine.city + ' ' + mine.nickname) +
      '</h2>' +
      gsTables(mine) +
      '<h2 class="cm-gs-team">' +
      esc(theirs.city + ' ' + theirs.nickname) +
      '</h2>' +
      gsTables(theirs);
    gsSheet.appendChild(bar);
    gsSheet.appendChild(body);
    root().appendChild(gsSheet);
  };
  window.coachCloseGameStats = function () {
    if (!gsSheet) return;
    if (gsSheet.parentNode) gsSheet.parentNode.removeChild(gsSheet);
    gsSheet = null;
    if (live && mode === 'watch' && paused && !gsWasPaused) window.coachTogglePause();
  };

  window.coachSpeed = function () {
    speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
    if (viewer && viewer.anim) viewer.anim.speed = speed;
    renderPanel();
  };
  window.coachToggleField = function () {
    if (!live) return;
    useField = !useField;
    try {
      localStorage.setItem('capCoachField', useField ? '2d' : 'strip');
    } catch (e) {}
    flush();
    buildField();
    pump();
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
  function part(cls) {
    var d = document.createElement('div');
    d.className = cls;
    return d;
  }
  function open() {
    var el = root();
    el.innerHTML = '';
    var wrap = part('cm-wrap');
    parts = {
      top: part('cm-top'),
      board: part('cm-board-box'),
      sit: part('cm-sit-box'),
      field: part('cm-field-box'),
      banner: part('cm-banner-box'),
      feed: part('cm-feed-box'),
      panel: part('cm-panel'),
    };
    ['top', 'board', 'sit', 'field', 'banner', 'panel', 'feed'].forEach(function (k) {
      wrap.appendChild(parts[k]);
    });
    el.appendChild(wrap);
    el.style.display = 'block';
    document.body.classList.add('coach-open');
    /* the crowd plays while the game is on screen */
    gameOverHeard = false;
    if (window.CapSfx) window.CapSfx.crowdStart();
    try {
      useField = localStorage.getItem('capCoachField') !== 'strip';
    } catch (e) {
      useField = true;
    }
    buildField();
  }
  /* The 2D field when the browser can draw it, otherwise the strip */
  function buildField() {
    if (viewer) viewer.destroy();
    viewer = null;
    if (!parts) return;
    parts.field.innerHTML = '';
    if (useField && window.CapPlayViewer && window.CapPlayViewer.supported()) {
      var canvas = document.createElement('canvas');
      canvas.className = 'cm-canvas';
      canvas.setAttribute('aria-label', 'Field showing each play. Tap to skip a play, pinch to zoom.');
      canvas.addEventListener('click', function (e) {
        if (viewer && viewer.recentZoom && viewer.recentZoom()) return;
        if (ask && ask.need === 'carry') return; /* taps are jukes */
        if (ask && ask.need === 'target' && viewer && !busy()) {
          var n = viewer.pickAt(e.clientX, e.clientY);
          if (n != null) window.coachTarget(n);
          return;
        }
        window.coachSkipPlay();
      });
      parts.field.appendChild(canvas);
      viewer = window.CapPlayViewer.create(canvas, [info(meta.home), info(meta.away)]);
      if (!viewer) parts.field.innerHTML = '';
      else if (live && live.view.st) viewer.setState(current());
    }
  }
  function close() {
    carrying = false;
    dcTeardown();
    dcRestore();
    if (gsSheet && gsSheet.parentNode) gsSheet.parentNode.removeChild(gsSheet);
    gsSheet = null;
    clearTimeout(timer);
    if (viewer) viewer.destroy();
    viewer = null;
    parts = null;
    var el = document.getElementById('coachMode');
    if (el) {
      el.style.display = 'none';
      el.innerHTML = '';
    }
    document.body.classList.remove('coach-open');
    if (window.CapSfx) window.CapSfx.crowdStop();
    if (window.CapSfx && window.CapSfx.gameScreen) window.CapSfx.gameScreen(false);
  }
  window.addEventListener('resize', function () {
    if (viewer) viewer.resize();
  });

  function clock(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60),
      s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function quarterLabel(D) {
    if (D.final) return 'Final';
    if (D.q >= 5) return 'OT';
    return 'Q' + D.q;
  }
  function ordinal(n) {
    return ['', '1st', '2nd', '3rd', '4th'][n] || '';
  }

  /* Field position across the strip: away team drives left to right */
  function absYard(poss, yard) {
    return poss === 1 ? yard : 100 - yard;
  }

  function scoreboard(D) {
    var sc = D.score;
    var a = info(meta.away),
      h = info(meta.home);
    function side(i, idx) {
      var has = !D.final && D.poss === idx;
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
      side(a, 1) +
      '<div class="cm-clock"><b>' +
      quarterLabel(D) +
      '</b><span>' +
      (D.final ? '' : clock(D.clock)) +
      '</span></div>' +
      side(h, 0) +
      '</div>'
    );
  }

  function strip(D) {
    var a = info(meta.away),
      h = info(meta.home);
    var ball = absYard(D.poss, D.yard);
    var goal = Math.min(100, D.yard + D.togo);
    var first = absYard(D.poss, goal);
    var lines = '';
    for (var y = 10; y < 100; y += 10) {
      lines += '<span class="cm-yl" style="left:' + (10 + y * 0.8) + '%"><i>' + (y <= 50 ? y : 100 - y) + '</i></span>';
    }
    var showLines = !D.final;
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

  function situation(D) {
    if (D.final) return '';
    var mine = D.poss === meta.user;
    var togo = D.yard + D.togo >= 100 ? 'Goal' : D.togo;
    var at = D.yard === 50 ? 'midfield' : (D.yard < 50 ? 'own ' : 'opp ') + (D.yard < 50 ? D.yard : 100 - D.yard);
    return (
      '<div class="cm-sit"><b>' +
      ordinal(D.down) +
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
    var items = live.log.slice(0, shown).slice(-6).reverse();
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

  /* Your tired players: the game makes no subs while you coach, so it tells you */
  /* The three most tired of your players on the field, so you can see it coming */
  function energyLine(unit) {
    var l = ((live && live.view && live.view.lineup) || {})[unit] || [];
    if (!l.length) return '';
    return (
      '<div class="cm-energy">Energy: ' +
      l
        .slice(0, 3)
        .map(function (p) {
          return esc(p.pos + ' ' + p.name) + ' <b>' + p.energy + '%</b>';
        })
        .join(' · ') +
      '</div>'
    );
  }
  function breather(unit) {
    var t = ((live && live.view && live.view.tired) || []).filter(function (p) {
      return p.unit === unit;
    });
    var hurtNow = {};
    ((live && live.view && live.view.injured) || []).forEach(function (p) {
      hurtNow[p.id] = true;
    });
    t = t.filter(function (p) {
      return !hurtNow[p.id];
    });
    if (!t.length) return '';
    return (
      '<button class="cm-breather" onclick="coachDepthChart()">' +
      '<b>' +
      (t.length === 1 ? 'Needs a breather' : 'Need a breather') +
      '</b> ' +
      t
        .map(function (p) {
          return esc(p.pos + ' ' + p.name) + ' <span>' + p.energy + '%</span>';
        })
        .join(', ') +
      '<em>Tap to open the depth chart</em>' +
      '</button>'
    );
  }

  function callPanel() {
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
      breather(off ? 'off' : 'def') +
      energyLine(off ? 'off' : 'def') +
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
      '<button onclick="coachDepthChart()">Depth chart</button>' +
      '<button onclick="coachGameStats()">Game stats</button>' +
      '<button onclick="coachSimDrive()">Sim this drive</button>' +
      '<button onclick="coachWatch()">Watch from here</button>' +
      '<button onclick="coachSimRest()">Sim to the end</button>' +
      '</div>' +
      '</div>'
    );
  }

  function targetPanel() {
    function look(open) {
      return open >= 0.6 ? ['open', 'Open'] : open >= 0.35 ? ['tight', 'Tight'] : ['covered', 'Covered'];
    }
    return (
      '<div class="cm-calls">' +
      '<div class="cm-head">Pick your receiver</div>' +
      '<div class="cm-grid">' +
      (ask.targets || [])
        .map(function (t, i) {
          var l = look(t.open);
          var depth = t.air >= 18 ? 'Deep' : t.air >= 9 ? 'Medium' : t.air > 0 ? 'Short' : 'Behind the line';
          return (
            '<button class="cm-card cm-target ' +
            l[0] +
            '" onclick="coachTarget(' +
            i +
            ')"><b>' +
            (i + 1) +
            '. ' +
            esc(t.name) +
            ' <small>' +
            esc(t.pos) +
            '</small></b><span><i class="cm-dot"></i>' +
            l[1] +
            ' · ' +
            depth +
            (t.air > 0 ? ', ' + t.air + ' yds' : '') +
            '</span></button>'
          );
        })
        .join('') +
      '</div>' +
      '<div class="cm-actions">' +
      '<button onclick="coachTarget(-1)">Let the QB pick</button>' +
      '<button onclick="coachThrowAway()">Throw it away</button>' +
      '<button onclick="coachScramble()">Take off running</button>' +
      '</div>' +
      '</div>'
    );
  }
  function carryPanel() {
    /* nothing to answer: the play is live on the field */
    return (
      '<div class="cm-calls cm-live">' +
      '<p class="cm-hint">' +
      (viewer ? 'Drag on the field to run him there. Tap to juke.' : 'The play is running.') +
      '</p>' +
      '</div>'
    );
  }

  /* While plays are being shown, and the whole time in watch mode */
  function watchBar() {
    var watching = mode === 'watch';
    return (
      '<div class="cm-watchbar">' +
      (watching
        ? '<button class="cm-wb-main" onclick="coachTogglePause()">' + (paused ? 'Play' : 'Pause') + '</button>'
        : '') +
      '<button onclick="coachSpeed()">Speed ' +
      speed +
      'x</button>' +
      (viewer ? '<button onclick="coachSkipPlay()">Skip play</button>' : '') +
      (watching ? '<button onclick="coachDepthChart()">Depth chart</button>' : '') +
      '<button onclick="coachGameStats()">Game stats</button>' +
      (watching
        ? '<button onclick="coachTakeOver()">Call the plays</button>' +
          '<button onclick="coachSimRest()">Skip to the end</button>'
        : '') +
      '</div>'
    );
  }

  function finalPanel() {
    var r = live.next(null).result;
    var me = meta.user;
    var my = me === 0 ? r.homeScore : r.awayScore,
      their = me === 0 ? r.awayScore : r.homeScore;
    var mt = me === 0 ? r.homeTotals : r.awayTotals,
      tt = me === 0 ? r.awayTotals : r.homeTotals;
    var head = my > their ? 'You win' : my < their ? 'You lose' : 'Tie game';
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

  function renderPanel() {
    if (!live || !parts) return;
    var html;
    if (busy() || (mode === 'watch' && ask)) html = watchBar();
    else if (ask && ask.need === 'target') html = targetPanel();
    else if (ask && ask.need === 'carry') html = carryPanel();
    else if (ask) html = callPanel();
    else html = finalPanel();
    parts.panel.innerHTML = html;
  }

  function render() {
    if (!live || !parts) return;
    var D = current();
    var canDraw = window.CapPlayViewer && window.CapPlayViewer.supported();
    parts.top.innerHTML =
      '<span class="cm-title">' +
      (mode === 'watch' ? 'Watching' : 'Coach mode') +
      '</span>' +
      (meta.game.isPlayoff ? '<span class="cm-tagline">Playoffs</span>' : '') +
      '<button class="cm-soundbtn" onclick="window.CapSfx&&CapSfx.openSoundPanel()" aria-label="Sound options">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#i-sound"/></svg></button>' +
      (canDraw
        ? '<button class="cm-fieldtoggle" onclick="coachToggleField()">' +
          (viewer ? 'Simple field' : '2D field') +
          '</button>'
        : '');
    parts.board.innerHTML = scoreboard(D);
    parts.sit.innerHTML = situation(D);
    if (!viewer) parts.field.innerHTML = strip(D);
    parts.banner.innerHTML = banner
      ? '<div class="cm-banner ' + (banner === 'Turnover' ? 'bad' : '') + '">' + banner + '</div>'
      : '';
    parts.feed.innerHTML = feed();
    renderPanel();
  }

  /* ── Entry point on the home screen ── */
  function addHomeButton() {
    var box = document.querySelector('[data-cap-home] .hero-actions');
    if (!box || box.querySelector('.cm-start') || !window.coachModeAvailable()) return;
    var b = document.createElement('button');
    b.className = 'cm-start';
    b.textContent = 'Play Game';
    b.setAttribute('onclick', 'startCoachMode()');
    var w = document.createElement('button');
    w.className = 'cm-start cm-watch-start';
    w.textContent = 'Watch the game';
    w.setAttribute('onclick', 'startWatchMode()');
    var primary = box.querySelector('.btn-primary');
    if (primary && primary.nextSibling) {
      box.insertBefore(w, primary.nextSibling);
      box.insertBefore(b, w);
    } else {
      box.appendChild(b);
      box.appendChild(w);
    }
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
