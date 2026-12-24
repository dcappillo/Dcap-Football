/**
 * Coach mode: call every play of the user's first game, then check that the
 * finished game is the one the week sim records, and that simmed games still
 * play without pausing.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startGame, FILL_USER_ROSTER } = require('./helpers');

test('a coached game plays to the end and counts like a simmed one', async () => {
  const { window, run, errors } = await startGame({ seed: 4242, teamIndex: 3 });
  run(FILL_USER_ROSTER);
  run('renderHome(); coachModeAddButton();');
  assert.ok(window.document.querySelector('.cm-start'), 'the home screen offers Coach the game');

  run('startCoachMode()');
  const offense = Object.keys(window.COACH_CALLS.offense);
  const defense = Object.keys(window.COACH_CALLS.defense);
  let calls = 0;
  for (let i = 0; i < 600; i++) {
    const panel = window.document.querySelector('#coachMode .cm-calls');
    if (!panel) break;
    const onOffense = /Call the play|4th down/.test(panel.textContent);
    if (onOffense && /4th down/.test(panel.textContent) && i % 2 === 0) run("coachFourth('punt')");
    else run(`coachCall('${onOffense ? offense[i % offense.length] : defense[i % defense.length]}')`);
    calls++;
  }
  assert.ok(calls > 40, `called ${calls} plays`);
  assert.ok(window.document.querySelectorAll('#coachMode .cm-play').length > 0, 'the play feed shows plays');
  const final = window.document.querySelector('#coachMode .cm-final');
  assert.ok(final, 'the game reaches the final screen');
  const [, mine, theirs] = final.textContent.match(/(\d+) to (\d+)/).map(Number);

  run('coachFinish()');
  const recorded = JSON.parse(
    window.eval(`JSON.stringify((function () {
      var g = schedule[0].games.find(function (x) { return x.homeTeamId === userTeamId || x.awayTeamId === userTeamId; });
      var home = g.homeTeamId === userTeamId;
      return {
        played: schedule[0].games.every(function (x) { return x.played; }),
        mine: home ? g.homeScore : g.awayScore,
        theirs: home ? g.awayScore : g.homeScore,
        week: currentWeekIndex,
        pending: !!window._coachedGame
      };
    })())`),
  );
  assert.equal(recorded.played, true, 'the rest of the week was simmed');
  assert.equal(recorded.mine, mine);
  assert.equal(recorded.theirs, theirs);
  assert.equal(recorded.week, 1, 'the season moved on to week 2');
  assert.equal(recorded.pending, false);
  assert.equal(window.document.getElementById('coachMode').style.display, 'none', 'coach mode closed');
  assert.deepEqual(errors, []);
});

test('simmed games never pause for a call', async () => {
  const { window } = await startGame({ seed: 99, teamIndex: 0 });
  const result = JSON.parse(
    window.eval(`JSON.stringify((function () {
      var ids = Object.keys(teamMap);
      var r = simulateGameEngine(teamMap[ids[0]], teamMap[ids[1]], {}, {}, {});
      return { home: r.homeScore, away: r.awayScore, plays: r.homeTotals.plays + r.awayTotals.plays };
    })())`),
  );
  assert.ok(result.plays > 80, `played ${result.plays} snaps`);
});

test('watching a game plays it to the end without any calls', async () => {
  const { window, run, errors } = await startGame({ seed: 777, teamIndex: 9 });
  run(FILL_USER_ROSTER);
  run('renderHome(); coachModeAddButton();');
  assert.ok(window.document.querySelector('.cm-watch-start'), 'the home screen offers Watch the game');

  run('startWatchMode()');
  /* an injury to one of your players pauses the game on a notice; OK carries on */
  const finalUp = () => window.document.querySelector('#coachMode .cm-final');
  for (let i = 0; i < 30 && !finalUp() && window.document.querySelector('.cm-hurt'); i++) run('coachHurtOk()');
  const final = finalUp();
  assert.ok(final, 'the game plays itself to the final screen');
  assert.match(window.document.querySelector('#coachMode .cm-title').textContent, /Watching/);
  assert.ok(window.document.querySelectorAll('#coachMode .cm-play').length > 0, 'the play feed shows plays');
  const [, mine, theirs] = final.textContent.match(/(\d+) to (\d+)/).map(Number);

  run('coachFinish()');
  const recorded = JSON.parse(
    window.eval(`JSON.stringify((function () {
      var g = schedule[0].games.find(function (x) { return x.homeTeamId === userTeamId || x.awayTeamId === userTeamId; });
      var home = g.homeTeamId === userTeamId;
      return { mine: home ? g.homeScore : g.awayScore, theirs: home ? g.awayScore : g.homeScore };
    })())`),
  );
  assert.equal(recorded.mine, mine);
  assert.equal(recorded.theirs, theirs);
  assert.deepEqual(errors, []);
});

test('every logged play carries what the 2D field needs to draw it', async () => {
  const { window } = await startGame({ seed: 31, teamIndex: 2 });
  const report = JSON.parse(
    window.eval(`JSON.stringify((function () {
      var ids = Object.keys(teamMap);
      var g = createLiveGame(teamMap[ids[0]], teamMap[ids[1]], {}, {}, { control: 0 });
      var s;
      do { s = g.next(null); } while (!s.done);
      var missing = 0, planned = 0, scrimmage = 0;
      g.log.forEach(function (e) {
        if (!e.after) missing++;
        if (e.before && e.anim) {
          scrimmage++;
          if (CapPlayViewer.plan(e)) planned++;
        }
      });
      return { plays: g.log.length, missing: missing, scrimmage: scrimmage, planned: planned };
    })())`),
  );
  assert.ok(report.plays > 80, `${report.plays} plays logged`);
  assert.equal(report.missing, 0, 'every play records where things stood after it');
  assert.ok(report.scrimmage > 60);
  assert.equal(report.planned, report.scrimmage, 'every snap can be acted out');
});
