/* ============================================================
   POTENTIAL + AGE CURVE

   Every player has a Potential: the highest overall he can reach.
   Growth slows as he nears it and stops at it. The only way past it
   is a development-trait upgrade, which re-rolls Potential from the
   new trait, his current overall and his age.

   Growth happens during the season (players/weekly-progression.js).
   Aging happens once, at the end of the season
   (players/development-system.js): everyone 30+ declines, faster
   each year, and their Potential comes down with them.

   Tuned so the league average stays at 83 or below and the league
   settles at roughly 90–100 players rated 90+ (see tests/balance.test.js).
   ============================================================ */

var DEV_TRAITS = ['Normal', 'Star', 'Superstar', 'X-Factor'];

/**
 * Room above current overall for a new player: [min, max] by age and
 * development trait. Young players with a better trait have far more
 * room to grow; by 29 almost everyone is what he is going to be.
 */
var HEADROOM_BY_AGE = [
  /* max age, Normal, Star, Superstar, X-Factor */
  [22, [3, 9], [6, 13], [10, 17], [14, 22]],
  [24, [2, 7], [4, 10], [7, 13], [10, 17]],
  [25, [1, 5], [3, 8], [5, 11], [8, 14]],
  [26, [0, 3], [1, 5], [3, 7], [5, 10]],
  [28, [0, 2], [0, 3], [1, 5], [2, 7]],
  [99, [0, 0], [0, 1], [0, 2], [0, 3]],
];

/** Room every young player keeps, whatever his overall: by age, plus his trait tier. */
function minHeadroom(age, trait) {
  var base = age <= 22 ? 2 : age <= 25 ? 1 : 0;
  if (!base) return 0;
  return base + Math.max(0, DEV_TRAITS.indexOf(trait || 'Normal'));
}

function potentialHeadroomRange(age, trait) {
  var col = Math.max(0, DEV_TRAITS.indexOf(trait || 'Normal')) + 1;
  for (var i = 0; i < HEADROOM_BY_AGE.length; i++) {
    if ((age || 25) <= HEADROOM_BY_AGE[i][0]) return HEADROOM_BY_AGE[i][col];
  }
  return [0, 0];
}

/**
 * Development trait for a player who doesn't have one yet. Young players
 * are mostly Normal with a real chance at more; for veterans the trait
 * follows how good they already are.
 */
var YOUNG_TRAIT_ODDS = [70, 20, 8, 2];
var VETERAN_TRAIT_ODDS = [
  /* min overall, Normal, Star, Superstar, X-Factor */
  [88, [20, 40, 28, 12]],
  [82, [45, 35, 15, 5]],
  [75, [72, 22, 6, 0]],
  [0, [92, 8, 0, 0]],
];

function rollDevTrait(player) {
  var odds = YOUNG_TRAIT_ODDS;
  if ((player.age || 25) > 25) {
    var ovr = (player.attributes && player.attributes.overall) || 60;
    for (var i = 0; i < VETERAN_TRAIT_ODDS.length; i++) {
      if (ovr >= VETERAN_TRAIT_ODDS[i][0]) {
        odds = VETERAN_TRAIT_ODDS[i][1];
        break;
      }
    }
  }
  var r = Math.random() * 100;
  for (var j = 0; j < odds.length; j++) {
    r -= odds[j];
    if (r < 0) return DEV_TRAITS[j];
  }
  return 'Normal';
}

/**
 * Meeting a dev-trait stat threshold earns the next tier only with this
 * probability (keyed by the tier being earned), and only through age 30.
 * Without it most productive starters climbed to X-Factor within 3 seasons.
 */
var DEV_UPGRADE_CHANCE = { Star: 0.4, Superstar: 0.2, 'X-Factor': 0.1 };
var DEV_UPGRADE_MAX_AGE = 30;

/** Expected overall gained over a full season by a starter with room to grow (Normal trait). */
function seasonGrowthForAge(age) {
  if (age <= 22) return 5;
  if (age <= 23) return 4.2;
  if (age <= 24) return 3.4;
  if (age <= 25) return 2.6;
  if (age <= 26) return 1.8;
  if (age <= 27) return 1.1;
  if (age <= 28) return 0.6;
  return 0.4; // only matters for veterans an upgrade gave room to grow
}

/** Average overall lost when a player turns this age. */
function ageDeclineForAge(age) {
  if (age <= 29) return 0;
  if (age === 30) return 1;
  if (age === 31) return 1.5;
  if (age === 32) return 2;
  if (age === 33) return 2.5;
  if (age === 34) return 3.5;
  if (age === 35) return 4.5;
  return 5.5;
}

/**
 * The opening league's players are generated fully formed (ratings don't depend
 * on age), so they get a fraction of the usual headroom. Without this, the
 * league's young starters all grew into a wave of 90+ players in years 3–7.
 */
var ESTABLISHED_HEADROOM_FACTOR = 0.4;
var YOUNG_ESTABLISHED_FACTOR = 0.65;

/** Potential range for a young Superstar or X-Factor, through this age. */
var TRAIT_FLOOR = { Superstar: [88, 94], 'X-Factor': [92, 99] };
var TRAIT_FLOOR_MAX_AGE = 25;

function rollPotential(player, headroomFactor) {
  if (!player.devTrait) player.devTrait = rollDevTrait(player);
  var age = player.age || 25;
  var range = potentialHeadroomRange(age, player.devTrait);
  var headroom = range[1] > 0 ? range[0] + Math.floor(Math.random() * (range[1] - range[0] + 1)) : 0;
  /* A player who is already very good has less left to gain */
  var ovr = player.attributes.overall;
  var damp = Math.max(0.25, Math.min(1, (97 - ovr) / 22));
  /* The opening league's players are treated as established. Players
     25 and under keep most of their room to grow; draft picks and
     other new players keep all of it. */
  var factor = headroomFactor ? (age <= 25 ? YOUNG_ESTABLISHED_FACTOR : headroomFactor) : 1;
  headroom = Math.round(headroom * damp * factor);
  /* Nobody 25 or under is finished growing, and a better trait means
     more guaranteed room. */
  headroom = Math.max(headroom, minHeadroom(age, player.devTrait));
  var pot = ovr + headroom;
  /* A young Superstar or X-Factor is a future star: the trait sets a
     floor on how high he can climb, and an X-Factor can reach 99. */
  var floor = age <= TRAIT_FLOOR_MAX_AGE ? TRAIT_FLOOR[player.devTrait] : null;
  if (floor) pot = Math.max(pot, floor[0] + Math.floor(Math.random() * (floor[1] - floor[0] + 1)));
  return Math.min(99, pot);
}

/**
 * After a development trait changes, re-roll Potential from the new
 * trait, current overall and age. An upgrade never lowers Potential;
 * a downgrade can, but never below current overall.
 */
function rerollPotentialForTraitChange(player, upgraded) {
  var rolled = rollPotential(player);
  var cur = typeof player.potential === 'number' ? player.potential : rolled;
  player.potential = upgraded ? Math.max(cur, rolled) : Math.max(player.attributes.overall, Math.min(cur, rolled));
}

/** Give a player a Potential if he doesn't have one (new players, old saves). */
function ensurePotential(player) {
  if (typeof player.potential !== 'number' || isNaN(player.potential)) {
    player.potential = rollPotential(player);
  }
  if (player.potential < player.attributes.overall) player.potential = player.attributes.overall;
  return player.potential;
}

/** Potential for the opening league (new game). */
function initializeLeaguePotential() {
  if (typeof window.linkAllPlayersAttributes === 'function') window.linkAllPlayersAttributes();
  listAllTeams(league).forEach(function (team) {
    team.roster.forEach(function (p) {
      if (typeof p.potential !== 'number') p.potential = rollPotential(p, ESTABLISHED_HEADROOM_FACTOR);
      ensurePotential(p);
    });
  });
  if (typeof freeAgents !== 'undefined' && Array.isArray(freeAgents)) freeAgents.forEach(ensurePotential);
}

function ensureLeaguePotential() {
  if (typeof league === 'undefined' || !league) return;
  if (typeof window.linkAllPlayersAttributes === 'function') window.linkAllPlayersAttributes();
  /* Saves from before Potential existed: treat rostered veterans as established */
  listAllTeams(league).forEach(function (team) {
    team.roster.forEach(function (p) {
      if (typeof p.potential !== 'number' && !p.isRookie) p.potential = rollPotential(p, ESTABLISHED_HEADROOM_FACTOR);
      ensurePotential(p);
    });
  });
  if (typeof freeAgents !== 'undefined' && Array.isArray(freeAgents)) freeAgents.forEach(ensurePotential);
  if (typeof draftClass !== 'undefined' && Array.isArray(draftClass)) draftClass.forEach(ensurePotential);
}

/** Called after a dev-trait upgrade (kept for older callers). */
function rerollPotentialForUpgrade(player) {
  rerollPotentialForTraitChange(player, true);
}

/**
 * Recalculate athleticism / intelligence / toughness / discipline from the
 * granular attributes. Scheme fit, injury risk and trade value read these,
 * so they must follow every attribute change.
 */
function refreshComposites(player) {
  if (!player.granularAttrs || typeof window.deriveComposites !== 'function') return;
  var comp = window.deriveComposites(player.granularAttrs);
  player.attributes.athleticism = comp.athleticism;
  player.attributes.intelligence = comp.intelligence;
  player.attributes.toughness = comp.toughness;
  player.attributes.discipline = comp.discipline;
}

/** Refresh composites for every player in the game (old saves carry stale values). */
function refreshAllComposites() {
  if (typeof league === 'undefined' || !league) return;
  listAllTeams(league).forEach(function (team) {
    team.roster.forEach(refreshComposites);
  });
  if (typeof freeAgents !== 'undefined' && Array.isArray(freeAgents)) freeAgents.forEach(refreshComposites);
}

/**
 * Move a player's overall by delta. Overall always comes from the
 * detailed attributes, so this raises or lowers the attributes that fit
 * how he played and how old he is (players/attribute-growth.js), and
 * overall follows.
 */
function shiftOverall(player, delta) {
  if (!delta) return;
  if (typeof window.moveOverallByAttributes === 'function') {
    window.moveOverallByAttributes(player, delta);
    return;
  }
  player.attributes.overall = Math.max(40, Math.min(99, player.attributes.overall + delta));
}

/**
 * End-of-season aging for a player who has just turned a year older.
 * A strong season softens the decline. Potential comes down with him.
 */
function applyAgeDecline(player) {
  var base = ageDeclineForAge(player.age);
  if (!base) return;
  var strongSeason =
    typeof window.weeklyPerfScore === 'function' && (player.stats || {}).gamesPlayed >= 10
      ? window.weeklyPerfScore(player) >= 1.2
      : false;
  var amount = Math.round(base * (0.6 + Math.random() * 0.8) * (strongSeason ? 0.6 : 1));
  if (amount <= 0) return;
  shiftOverall(player, -amount);
  player.potential = Math.max(player.attributes.overall, (player.potential || 0) - amount);
}
