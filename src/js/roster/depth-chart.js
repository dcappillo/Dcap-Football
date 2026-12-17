/* ============================================================
   DEPTH CHART SYSTEM
   Organise the user's roster by position with starter /
   backup / depth slots. Players can be reordered with ▲ / ▼.
   ============================================================ */

/* ── Ensure every player on a team has a depth-chart rank ── */
function ensureDepthChart(team) {
  /* Drop flex ranks for positions a player no longer lists */
  team.roster.forEach(function (p) {
    if (!p.flexRanks) return;
    Object.keys(p.flexRanks).forEach(function (pos) {
      if (p.positions.indexOf(pos) < 1) delete p.flexRanks[pos];
    });
  });
  /* Every position's chart holds its primary players and its flex players.
     Keep the current order (unranked players go to the bottom) and
     renumber 1, 2, 3... */
  POSITIONS.forEach(function (pos) {
    depthOrderAt(team, pos).forEach(function (p, i) {
      setDepthRankAt(p, pos, i + 1);
    });
  });
}

/* ── Move a player one slot up in their position group ─── */
/* ── Tap-to-select, tap-to-swap depth chart ──────────────────
   First tap  : select a player (highlighted).
   Second tap : swap selected player with tapped player
                (must be in the same position group).
   Same player: deselect.
──────────────────────────────────────────────────────────── */
window._dcSelectedId = null;
window._dcSelectedPos = null;

/* pos is the chart that was tapped. A flex player sits on more than one
   chart, so the swap happens on the chart both taps were on. */
window.dcSelectPlayer = function (playerId, pos) {
  var sel = window._dcSelectedId;
  var selPos = window._dcSelectedPos;

  /* Save scroll position so the page doesn't jump to top on re-render */
  function _rdcKeepScroll() {
    var m = document.getElementById('main');
    var savedTop = m ? m.scrollTop : 0;
    renderDepthChart();
    if (m) m.scrollTop = savedTop;
  }
  function select(id, p) {
    window._dcSelectedId = id;
    window._dcSelectedPos = p;
  }

  var team = getTeamById(userTeamId);
  if (!team) return;
  var pB = team.roster.find(function (p) {
    return String(p.id) === String(playerId);
  });
  if (!pB) return;
  if (!pos) pos = pB.positions[0];

  /* Tapping the already-selected player on the same chart = deselect */
  if (sel && String(sel) === String(playerId) && selPos === pos) {
    select(null, null);
    _rdcKeepScroll();
    return;
  }

  /* If nothing selected yet, just select this player */
  if (!sel) {
    select(playerId, pos);
    _rdcKeepScroll();
    return;
  }

  var pA = team.roster.find(function (p) {
    return String(p.id) === String(sel);
  });

  /* Must be on the same chart — otherwise start a fresh selection */
  if (!pA || selPos !== pos || !playsPosition(pA, pos) || !playsPosition(pB, pos)) {
    select(playerId, pos);
    _rdcKeepScroll();
    return;
  }

  /* Swap their ranks on this chart */
  ensureDepthChart(team);
  var tmp = depthRankAt(pA, pos);
  setDepthRankAt(pA, pos, depthRankAt(pB, pos));
  setDepthRankAt(pB, pos, tmp);

  select(null, null);
  _rdcKeepScroll();
};

/* ── Wire button on DOMContentLoaded ───────────────────── */
window.addEventListener('DOMContentLoaded', function () {
  var btn = document.getElementById('btnDepthChart');
  if (btn) btn.addEventListener('click', renderDepthChart);
});
