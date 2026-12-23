/* ============================================================
   END-OF-SEASON DEVELOPMENT
   Dev-trait upgrades from season stats, aging and age decline,
   and Potential re-rolls for upgraded players. Runs once per
   season from beginAwardsPhase. Also: season-start OVR snapshots
   and the roster screen with OVR deltas.
   ============================================================ */
(function () {
  /* ── Dev trait upgrade check ────────────────────────────── */
  /* opts.scale projects a partial season to 17 games (the week 9 check),
     opts.honored (first-team All-Pro or a conference MVP) raises his odds
     by half when his stats qualify, opts.guaranteed (league MVP) always upgrades.
     Nobody upgrades past 30. */
  function checkDevUpgrade(player, team, opts) {
    opts = opts || {};
    var scale = opts.scale || 1;
    var raw = player.stats || {};
    var s = {};
    Object.keys(raw).forEach(function (k) {
      s[k] = typeof raw[k] === 'number' ? raw[k] * scale : raw[k];
    });
    var pos = player.positions[0];
    var DEV = ['Normal', 'Star', 'Superstar', 'X-Factor'];
    var cur = DEV.indexOf(player.devTrait || 'Normal');
    if (cur >= DEV.length - 1) return false; /* already max */

    var qualified = false;
    switch (pos) {
      case 'QB':
        qualified = (s.passingYards || 0) >= 3800 || (s.passingTD || 0) >= 27;
        break;
      case 'RB':
        qualified = (s.rushingYards || 0) >= 1200 || (s.rushingTD || 0) >= 10;
        break;
      case 'WR':
        qualified = (s.receivingYards || 0) >= 1000 || (s.receivingTD || 0) >= 8;
        break;
      case 'TE':
        qualified = (s.receivingYards || 0) >= 800 || (s.receivingTD || 0) >= 7;
        break;
      case 'EDGE':
        qualified = (s.sacks || 0) >= 10;
        break;
      case 'DT':
        qualified = (s.sacks || 0) >= 7;
        break;
      case 'LB':
        qualified = (s.tackles || 0) >= 110;
        break;
      case 'CB':
      case 'FS':
      case 'SS':
        qualified = (s.interceptions || 0) >= 4;
        break;
      case 'T':
      case 'G':
      case 'C':
        /* Linemen have no counting stats: an 80+ OVR full-season starter on a winning team */
        qualified = (s.gamesPlayed || 0) >= 15 && player.attributes.overall >= 80 && !!team && team.wins > team.losses;
        break;
      case 'K':
        qualified = (s.fieldGoalsMade || 0) >= 28;
        break;
    }

    if (opts.guaranteed) qualified = true;
    if (!qualified || (player.age || 0) > DEV_UPGRADE_MAX_AGE) return false;
    var next = DEV[cur + 1];
    var chance = opts.guaranteed ? 1 : DEV_UPGRADE_CHANCE[next] * (opts.honored ? 1.5 : 1);
    if (Math.random() >= chance) return 'rolled';
    player.devTrait = next;
    return 'up';
  }

  /* Used by the week 9 breakout check (players/weekly-progression.js):
     'up' when he upgraded, 'rolled' when he qualified but missed, false otherwise */
  window.tryDevUpgrade = function (player, team, scale) {
    return checkDevUpgrade(player, team, { scale: scale });
  };

  /* Who earned an award this season: league MVP, conference MVPs and the All-Pro team */
  function seasonHonors() {
    var out = { mvp: {}, honored: {} };
    if (typeof calculateAllAwards !== 'function') return out;
    var a;
    try {
      a = calculateAllAwards();
    } catch (e) {
      return out;
    }
    if (a.leagueMVP && a.leagueMVP.player) out.mvp[a.leagueMVP.player.id] = true;
    [a.conferenceMVPs || {}, a.allPro || {}].forEach(function (group) {
      Object.keys(group).forEach(function (k) {
        var e = group[k];
        if (e && e.player) out.honored[e.player.id] = true;
      });
    });
    return out;
  }

  /* A poor season as a regular costs a trait tier half the time.
     Linemen and punters are left out: their stats can't show it. */
  function checkDevDowngrade(player) {
    var DEV = ['Normal', 'Star', 'Superstar', 'X-Factor'];
    var cur = DEV.indexOf(player.devTrait || 'Normal');
    if (cur <= 0) return false;
    var pos = player.positions[0];
    if (pos === 'T' || pos === 'G' || pos === 'C' || pos === 'P') return false;
    if (((player.stats || {}).gamesPlayed || 0) < 10) return false;
    if (typeof window.weeklyPerfScore !== 'function' || window.weeklyPerfScore(player) >= 0.3) return false;
    if (Math.random() >= 0.5) return false;
    player.devTrait = DEV[cur - 1];
    return true;
  }

  /* Ensure coach baselines are set before development runs */
  function ensureCoachBaselines() {
    if (typeof league === 'undefined' || !league) return;
    listAllTeams(league).forEach(function (team) {
      var hc = team.coach || {};
      var oc = team.oc || {};
      var dc = team.dc || {};
      if (!hc.seasonBaseOff || isNaN(hc.seasonBaseOff)) hc.seasonBaseOff = hc.offenseRating || 65;
      if (!hc.seasonBaseDef || isNaN(hc.seasonBaseDef)) hc.seasonBaseDef = hc.defenseRating || 65;
      if (!hc.seasonBaseLead || isNaN(hc.seasonBaseLead)) hc.seasonBaseLead = hc.leadership || 65;
      if (!oc.seasonBaseOff || isNaN(oc.seasonBaseOff)) oc.seasonBaseOff = oc.offenseRating || 65;
      if (!dc.seasonBaseDef || isNaN(dc.seasonBaseDef)) dc.seasonBaseDef = dc.defenseRating || 65;
    });
  }

  window.runEndOfSeasonDevelopment = function () {
    if (typeof league === 'undefined' || !league) return;
    ensureCoachBaselines();
    /* Recalculate cap for all teams — catches any drift from trades/signings */
    if (typeof recalcAllTeamCap === 'function') recalcAllTeamCap();
    /* Awards are picked from the same season stats, before anyone ages */
    var honors = seasonHonors();
    var year = window.simYear || 1;
    listAllTeams(league).forEach(function (team) {
      team.roster.forEach(function (p) {
        ensurePotential(p);
        var mvp = !!honors.mvp[p.id];
        /* All-Pro and conference MVP help a player who still has growing left to do */
        var honored = !mvp && !!honors.honored[p.id] && (p.age || 0) <= DEV_UPGRADE_MAX_AGE;
        /* A player who already had his stats roll at week 9 needs an award for another */
        var upgraded =
          (p._midRollYear === year && !mvp && !honored
            ? false
            : checkDevUpgrade(p, team, { guaranteed: mvp, honored: honored })) === 'up';
        p.age++;
        applyAgeDecline(p);
        /* A new dev trait re-rolls Potential from the new trait, overall and age */
        if (upgraded) rerollPotentialForUpgrade(p);
        else if (checkDevDowngrade(p)) rerollPotentialForTraitChange(p, false);
        /* An award raises his ceiling: MVP +2, All-Pro or conference MVP +1 */
        if (mvp || honored) p.potential = Math.min(99, Math.max(p.potential, p.attributes.overall) + (mvp ? 2 : 1));
        /* Partial growth carries into next season instead of being thrown away */
      });
    });
  };

  window.runEndOfSeasonProgression = function () {
    window.runEndOfSeasonDevelopment();
  };

  /* ── seasonStartOVR — captured once per season ───────────── */
  function initSeasonOVR() {
    if (typeof league === 'undefined' || !league) return;
    var yr = window.simYear || 1;
    listAllTeams(league).forEach(function (team) {
      team.roster.forEach(function (p) {
        if (p.seasonStartOVR === undefined || p._ovrYear !== yr) {
          p.seasonStartOVR = p.attributes.overall;
          p._ovrYear = yr;
        }
        /* Snapshot granular attrs for per-attr delta display, once a season */
        window.snapSeasonGranular(p, yr);
        /* Older saves never took the ROOKIE tag off: a player with games in
           past seasons is not a rookie */
        if (p.isRookie && p.careerStats && (p.careerStats.gamesPlayed || 0) > 0) p.isRookie = false;
      });
    });
  }
  window.initSeasonOVR = initSeasonOVR;

  /* Each attribute at the start of the season, so the player page can show
     which ones grew. Taken once a season; a player who joins later gets his
     from the day he first appears. */
  window.snapSeasonGranular = function (p, yr) {
    yr = yr || window.simYear || 1;
    if (!p || p._granYear === yr) return;
    var g = p.granularAttrs || (typeof window.initGranularAttrs === 'function' ? window.initGranularAttrs(p) : null);
    if (!g) return;
    p.seasonStartGranular = Object.assign({}, g);
    p._granYear = yr;
  };

  var _prevInit = window.initPhase4Core;
  window.initPhase4Core = function () {
    if (typeof _prevInit === 'function') _prevInit();
    setTimeout(initSeasonOVR, 1200);
  };

  var _prevNS = window.beginNewSeason;
  window.beginNewSeason = function () {
    if (typeof _prevNS === 'function') _prevNS();
    setTimeout(initSeasonOVR, 600);
  };

  window.addEventListener('DOMContentLoaded', function () {
    setTimeout(initSeasonOVR, 1500);
  });

  /* ── renderRoster with OVR delta ────────────────────────── */
  function getActiveTeamId() {
    var sel = document.getElementById('teamSelect');
    return sel && sel.value ? sel.value : window._activeTeamId || null;
  }

  window.renderRoster = function (viewTid) {
    if (typeof window.initSeasonOVR === 'function') window.initSeasonOVR();
    /* a team id opens that team's roster; anything else (a click event) opens the user's */
    var myTid = getActiveTeamId();
    var tid = typeof viewTid === 'string' && viewTid ? viewTid : myTid;
    var mine = String(tid) === String(myTid);
    if (!tid) return;
    var team = getTeamById(tid);
    if (!team) return;
    var space = team.salaryCap - team.capUsed;
    var rosterMax = typeof ROSTER_MAX === 'number' ? ROSTER_MAX : 55;

    var rows = team.roster
      .slice()
      .sort(function (a, b) {
        return b.attributes.overall - a.attributes.overall;
      })
      .map(function (p, i) {
        var ovr = p.attributes.overall;
        var hit = p.contract ? p.contract.capHitPerYear : 0;
        var yrs = p.contract ? p.contract.years : 0;

        /* delta vs season start */
        var delta = p.seasonStartOVR !== undefined ? ovr - p.seasonStartOVR : null;
        var dHtml = '';
        if (delta !== null && delta > 0)
          dHtml = '<span style="font-size:12px;color:#4ade80;margin-left:3px">(+' + delta + ')</span>';
        else if (delta !== null && delta < 0)
          dHtml = '<span style="font-size:12px;color:#f87171;margin-left:3px">(' + delta + ')</span>';

        /* a flex player's rating at each position he lists; the position tabs show the one for that tab */
        var byPos =
          p.positions.length > 1 && typeof ovrAtPos === 'function'
            ? ' data-ovr-by="' +
              p.positions
                .map(function (pos) {
                  return pos + ':' + ovrAtPos(p, pos);
                })
                .join(' ') +
              '"'
            : '';

        /* dev trait badge */
        var dev =
          p.devTrait && p.devTrait !== 'Normal'
            ? ' <span style="font-size:11px;color:' +
              (p.devTrait === 'X-Factor' ? '#c084fc' : p.devTrait === 'Superstar' ? '#60a5fa' : '#facc15') +
              '">' +
              p.devTrait +
              '</span>'
            : '';

        /* an injured player: a bandage before his name, and his name in red;
           a suspended one: chains (there is no handcuffs emoji), in purple */
        var hurt = p.injury && p.injury.weeksRemaining > 0;
        var susp = !hurt && p.suspension && p.suspension.weeksRemaining > 0;
        var outFor = hurt ? p.injury.weeksRemaining : susp ? p.suspension.weeksRemaining : 0;
        var outMark = hurt
          ? '<span title="' +
            p.injury.type +
            ', ' +
            outFor +
            (outFor === 1 ? ' week' : ' weeks') +
            ' left" aria-label="Injured">🩹</span> '
          : susp
            ? '<span title="Suspended, ' +
              outFor +
              (outFor === 1 ? ' week' : ' weeks') +
              ' left" aria-label="Suspended">⛓️</span> '
            : '';
        return (
          '<tr style="cursor:pointer" onclick="renderPlayerDetail(\'' +
          p.id +
          '\')">' +
          '<td>' +
          (i + 1) +
          '</td>' +
          '<td>' +
          outMark +
          '<span style="color:' +
          (hurt ? '#f87171' : susp ? '#c084fc' : 'var(--text)') +
          ';font-weight:600">' +
          p.name +
          '</span>' +
          dev +
          fitBadge(p, team) +
          '</td>' +
          '<td>' +
          p.positions.join('/') +
          '</td>' +
          '<td>' +
          p.age +
          '</td>' +
          '<td' +
          byPos +
          ' style="color:' +
          ovrColor(ovr) +
          ';font-weight:600"><span class="ovr-num">' +
          ovr +
          '</span>' +
          dHtml +
          '</td>' +
          '<td style="color:' +
          ovrColor(ensurePotential(p)) +
          '">' +
          p.potential +
          '</td>' +
          '<td>' +
          yrs +
          'yr</td>' +
          '<td>$' +
          (hit ? hit.toLocaleString() : '—') +
          '</td>' +
          '</tr>'
        );
      })
      .join('');

    setMainContent(
      (mine
        ? ''
        : "<button onclick=\"window.capGo?capGo('league','standings'):renderStandings()\" " +
          'style="width:auto;padding:5px 14px;margin-bottom:14px;font-size:14px">← Standings</button>') +
        '<h2>' +
        team.city +
        ' ' +
        team.nickname +
        ' Roster</h2>' +
        '<p class="small">' +
        'Coach: ' +
        team.coach.name +
        ' &nbsp;|&nbsp; Power: ' +
        team.powerRating +
        ' &nbsp;|&nbsp; Record: ' +
        team.wins +
        '-' +
        team.losses +
        (team.ties ? '-' + team.ties : '') +
        ' &nbsp;|&nbsp; Players: <strong style="color:' +
        (team.roster.length > rosterMax ? '#f87171' : 'var(--text)') +
        '">' +
        team.roster.length +
        '/' +
        rosterMax +
        '</strong>' +
        ' &nbsp;|&nbsp; Cap: <strong style="color:' +
        (space < 0 ? '#f87171' : '#4ade80') +
        '">$' +
        space.toLocaleString() +
        '</strong>' +
        '</p>' +
        '<p class="small" style="margin-top:-6px;color:var(--muted)">' +
        'Scheme: <span style="color:var(--gold)">' +
        (team.oc ? team.oc.scheme : '—') +
        '</span> off' +
        ' / <span style="color:var(--gold)">' +
        (team.dc ? team.dc.scheme : '—') +
        '</span> def' +
        ' &nbsp;·&nbsp; <span style="color:#4ade80">(+n)</span>/<span style="color:#f87171">(-n)</span> OVR change' +
        '</p>' +
        '<table><thead><tr>' +
        '<th>#</th><th>Name</th><th>Pos</th><th>Age</th><th>OVR</th><th title="Potential: highest overall he can reach">POT</th><th>Yrs</th><th>Cap Hit</th>' +
        '</tr></thead><tbody>' +
        rows +
        '</tbody></table>',
    );
  };
})();
