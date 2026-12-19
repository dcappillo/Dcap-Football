/**
 * Long-run balance test.
 *
 * Plays ten full seasons and checks that player ratings stay in a healthy
 * range: the league average stays at 83 or below, and the elite tier
 * (90+ overall) settles around 90-100 players.
 * Before Potential existed, the average climbed from 72 to 86
 * and a third of the league was rated 90+ within six seasons.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startGame, playFullYear } = require('./helpers');

const SEASONS = 10;

const LEAGUE_SNAPSHOT = `JSON.stringify((function () {
  var ovr = [];
  listAllTeams(league).forEach(function (t) { t.roster.forEach(function (p) { ovr.push(p.attributes.overall); }); });
  return {
    average: ovr.reduce(function (s, x) { return s + x; }, 0) / ovr.length,
    elite: ovr.filter(function (x) { return x >= 90; }).length,
  };
})())`;

test(`ratings stay balanced over ${SEASONS} seasons`, { timeout: 180000 }, async () => {
  const game = await startGame({ seed: 4242 });
  const start = JSON.parse(game.run(LEAGUE_SNAPSHOT));

  for (let season = 1; season <= SEASONS; season++) {
    playFullYear(game);
    const now = JSON.parse(game.run(LEAGUE_SNAPSHOT));
    const drift = now.average - start.average;

    assert.ok(now.average <= 83, `season ${season}: league average ${now.average.toFixed(1)} is above 83`);
    assert.ok(drift >= -2.5, `season ${season}: league average fell ${drift.toFixed(1)}`);
    // The league climbs from the opening class to about 90-100 elite players;
    // allow some slack for a single seed
    if (season >= 6) {
      assert.ok(now.elite >= 70 && now.elite <= 120, `season ${season}: ${now.elite} players rated 90+`);
    }
  }
  assert.deepEqual(game.errors, []);
});
