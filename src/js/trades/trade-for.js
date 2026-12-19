/* ── Trade for another team's player ───────────────────────────
   The Trade button on another team's player page builds several
   packages from the user's roster and picks that the other team
   would accept for that player.

   The other team accepts the same way the Trade Center decides:
   the two sides must be within 10% of each other in trade value,
   with at most 4 players and 3 picks on a side, and the best
   player on a side worth at least 45% of that side's total.
   ───────────────────────────────────────────────────────────── */
(function () {
  var ACCEPT_GAP = 0.1;
  var MAX_PLAYERS = 4;
  var MAX_PICKS = 3;
  var ANCHOR_MIN = 0.45;
  var MAX_OFFERS = 5;

  function myTeamId() {
    if (typeof activeTeamId === 'function') return activeTeamId();
    var sel = document.getElementById('teamSelect');
    if (sel && sel.value) return sel.value;
    return typeof userTeamId !== 'undefined' ? userTeamId : null;
  }

  function findPlayer(playerId) {
    var out = null;
    listAllTeams(league).forEach(function (t) {
      t.roster.forEach(function (p) {
        if (String(p.id) === String(playerId)) out = { player: p, team: t };
      });
    });
    return out;
  }

  function pickVal(id) {
    return typeof window.pickValueById === 'function' ? window.pickValueById(id) : 200;
  }

  function pickLabel(id) {
    var m = String(id).match(/_R(\d+)_Y(\d+)/);
    return m ? 'Yr ' + m[2] + ' Rd ' + m[1] + ' pick' : String(id);
  }

  function picksOwnedBy(team) {
    var out = [];
    Object.keys(window.pickRegistry || {}).forEach(function (k) {
      (window.pickRegistry[k] || []).forEach(function (pk) {
        if (pk.curOwner === team.id) out.push(pk.pickId);
      });
    });
    return out;
  }

  function capHit(p) {
    return p.contract ? p.contract.capHitPerYear : 0;
  }

  /* Every package of the user's assets the other team would accept */
  function buildOffers(target, cpu, mine) {
    var tv = window.tradeValueOf;
    var want = tv(target);
    if (!want) return [];
    var lo = want * (1 - ACCEPT_GAP);
    var hi = want / (1 - ACCEPT_GAP);
    var rosterMax = typeof ROSTER_MAX === 'number' ? ROSTER_MAX : 55;

    var players = mine.roster
      .map(function (p) {
        return { p: p, v: tv(p) };
      })
      .filter(function (x) {
        /* no throw-ins: each player sent has to carry real value */
        return x.v >= want * 0.1 && x.v <= hi;
      })
      .sort(function (a, b) {
        return b.v - a.v;
      });
    var picks = picksOwnedBy(mine)
      .map(function (id) {
        return { id: id, v: pickVal(id) };
      })
      .filter(function (x) {
        return x.v > 0 && x.v <= hi;
      });

    var found = [];
    function consider(pl, pk) {
      if (pl.length > MAX_PLAYERS || pk.length > MAX_PICKS) return;
      if (!pl.length && !pk.length) return;
      var total = 0;
      var best = 0;
      pl.forEach(function (x) {
        total += x.v;
        if (x.v > best) best = x.v;
      });
      pk.forEach(function (x) {
        total += x.v;
      });
      if (total < lo || total > hi) return;
      if (pl.length > 1 && best / total < ANCHOR_MIN) return;
      /* the other team has to have room for the players it gets */
      if (cpu.roster.length - 1 + pl.length > rosterMax) return;
      var outCap = 0;
      pl.forEach(function (x) {
        outCap += capHit(x.p);
      });
      var cpuSpace = cpu.salaryCap - cpu.capUsed + capHit(target) - outCap;
      if (cpuSpace < 0 && cpuSpace < cpu.salaryCap - cpu.capUsed) return;
      var mySpace = mine.salaryCap - mine.capUsed + outCap - capHit(target);
      if (mySpace < 0 && mySpace < mine.salaryCap - mine.capUsed) return;
      found.push({ players: pl, picks: pk, total: total });
    }

    var i, j, k, a;
    /* players alone: one, two or three */
    for (i = 0; i < players.length; i++) {
      consider([players[i]], []);
      for (j = i + 1; j < players.length; j++) {
        if (players[i].v + players[j].v > hi) continue;
        consider([players[i], players[j]], []);
        for (k = j + 1; k < players.length; k++) {
          if (players[i].v + players[j].v + players[k].v > hi) continue;
          consider([players[i], players[j], players[k]], []);
        }
      }
    }
    /* picks alone, and one or two players with picks */
    var pickSets = [];
    for (i = 0; i < picks.length; i++) {
      pickSets.push([picks[i]]);
      for (j = i + 1; j < picks.length; j++) {
        pickSets.push([picks[i], picks[j]]);
        for (k = j + 1; k < picks.length; k++) pickSets.push([picks[i], picks[j], picks[k]]);
      }
    }
    pickSets.forEach(function (ps) {
      var pv = ps.reduce(function (s, x) {
        return s + x.v;
      }, 0);
      if (pv > hi) return;
      consider([], ps);
      for (a = 0; a < players.length; a++) {
        if (players[a].v + pv > hi) continue;
        consider([players[a]], ps);
        for (j = a + 1; j < players.length; j++) {
          if (players[a].v + players[j].v + pv > hi) continue;
          consider([players[a], players[j]], ps);
        }
      }
    });

    /* Keep a varied handful: the cheapest offer of each kind first,
       then the cheapest of the rest, never repeating the main piece. */
    found.sort(function (x, y) {
      return x.total - y.total;
    });
    function kind(o) {
      if (!o.players.length) return 'picks';
      if (!o.picks.length) return 'players' + o.players.length;
      return 'mix' + o.players.length;
    }
    function mainPiece(o) {
      if (o.players.length) return 'p' + o.players[0].p.id;
      return 'k' + o.picks[0].id;
    }
    var out = [];
    var usedKind = {};
    var usedMain = {};
    function take(o) {
      if (out.length >= MAX_OFFERS || usedMain[mainPiece(o)]) return;
      if (kind(o) === 'picks' && usedKind.picks) return; /* one picks-only offer is enough */
      out.push(o);
      usedMain[mainPiece(o)] = true;
      usedKind[kind(o)] = true;
    }
    found.forEach(function (o) {
      if (!usedKind[kind(o)]) take(o);
    });
    found.forEach(take);
    return out.sort(function (x, y) {
      return x.total - y.total;
    });
  }

  /* Another team's player gets no Re-sign, Cut or Edit Pos buttons */
  var _prevRPD = window.renderPlayerDetail;
  window.renderPlayerDetail = function (playerId) {
    if (typeof _prevRPD === 'function') _prevRPD(playerId);
    setTimeout(function () {
      var main = document.getElementById('main');
      var row = main && main.querySelector('.pd-actions[data-mine="0"]');
      if (!row) return;
      main.querySelectorAll('.resign-btn, .editpos-btn').forEach(function (b) {
        b.remove();
      });
      row.querySelectorAll('button').forEach(function (b) {
        if (/\bCut\b/.test(b.textContent)) b.remove();
      });
    }, 0);
  };

  var _offers = [];
  var _ctx = null;

  window.renderTradeFor = function (playerId) {
    var hit = findPlayer(playerId);
    var mine = getTeamById(myTeamId());
    if (!hit || !mine || hit.team.id === mine.id) return;
    var target = hit.player;
    var cpu = hit.team;
    var want = window.tradeValueOf(target);
    _offers = buildOffers(target, cpu, mine);
    _ctx = { target: target, cpu: cpu, mine: mine };
    var rosterMax = typeof ROSTER_MAX === 'number' ? ROSTER_MAX : 55;

    function playerLine(x) {
      var p = x.p;
      return (
        '<div class="tf-line"><span>' +
        p.name +
        ' <span class="tf-sub">' +
        p.positions[0] +
        ' · ' +
        p.attributes.overall +
        ' OVR · Age ' +
        p.age +
        '</span></span><span class="tf-pts">' +
        x.v.toLocaleString() +
        '</span></div>'
      );
    }
    function pickLine(x) {
      return (
        '<div class="tf-line"><span>' +
        pickLabel(x.id) +
        '</span><span class="tf-pts">' +
        x.v.toLocaleString() +
        '</span></div>'
      );
    }

    var cards = _offers
      .map(function (o, idx) {
        var after = mine.roster.length + 1 - o.players.length;
        var note =
          after > rosterMax
            ? '<div class="tf-note">This puts you at ' +
              after +
              '/' +
              rosterMax +
              ' players, so you would need to cut one.</div>'
            : '';
        return (
          '<div class="tf-card">' +
          '<div class="tf-head">Offer ' +
          (idx + 1) +
          '</div>' +
          o.players.map(playerLine).join('') +
          o.picks.map(pickLine).join('') +
          '<div class="tf-line tf-total"><span>You give</span><span>' +
          o.total.toLocaleString() +
          ' pts</span></div>' +
          note +
          '<button class="tf-go" onclick="window._makeTradeFor(' +
          idx +
          ')">Make this trade</button>' +
          '</div>'
        );
      })
      .join('');

    var empty =
      '<div class="tf-card"><p style="margin:0">No package from your roster and picks comes within 10% of his value of ' +
      want.toLocaleString() +
      ' pts, so the ' +
      cpu.nickname +
      " wouldn't accept a deal right now.</p></div>";

    setMainContent(
      '<button onclick="renderPlayerDetail(\'' +
        target.id +
        '\')" style="width:auto;padding:5px 14px;margin-bottom:14px;font-size:14px">← ' +
        target.name +
        '</button>' +
        '<h2>Trade for ' +
        target.name +
        '</h2>' +
        '<p class="small">' +
        target.positions[0] +
        ' · ' +
        target.attributes.overall +
        ' OVR · Age ' +
        target.age +
        ' · ' +
        cpu.city +
        ' ' +
        cpu.nickname +
        ' · Trade value <strong>' +
        want.toLocaleString() +
        ' pts</strong></p>' +
        (_offers.length
          ? '<p class="small" style="margin-top:-6px;color:var(--muted)">The ' +
            cpu.nickname +
            ' would accept any of these offers.</p>' +
            cards
          : empty),
    );
  };

  window._makeTradeFor = function (idx) {
    var o = _offers[idx];
    if (!o || !_ctx) return;
    var target = _ctx.target;
    var cpu = _ctx.cpu;
    var mine = _ctx.mine;
    /* the player must still be on that team */
    if (
      !cpu.roster.some(function (x) {
        return String(x.id) === String(target.id);
      })
    )
      return;
    var gave = o.players.map(function (x) {
      return x.p;
    });
    var gavePicks = o.picks.map(function (x) {
      return x.id;
    });

    cpu.roster = cpu.roster.filter(function (x) {
      return String(x.id) !== String(target.id);
    });
    cpu.capUsed -= capHit(target);
    mine.roster.push(target);
    mine.capUsed += capHit(target);
    gave.forEach(function (p) {
      mine.roster = mine.roster.filter(function (x) {
        return String(x.id) !== String(p.id);
      });
      mine.capUsed -= capHit(p);
      cpu.roster.push(p);
      cpu.capUsed += capHit(p);
    });
    gavePicks.forEach(function (id) {
      if (typeof window.transferPick === 'function') window.transferPick(id, mine.id, cpu.id);
    });
    if (typeof logTradeTransaction === 'function') logTradeTransaction(mine, gave, gavePicks, cpu, [target], []);
    _offers = [];

    var sent = gave
      .map(function (p) {
        return p.name + ' (' + p.positions[0] + ')';
      })
      .concat(gavePicks.map(pickLabel));
    setMainContent(
      '<div class="tf-card" style="text-align:center">' +
        '<div style="font-size:20px;font-weight:700;color:#4ade80;margin-bottom:8px">Trade complete</div>' +
        '<div style="margin-bottom:8px"><strong>' +
        target.name +
        '</strong> joins your team from the ' +
        cpu.nickname +
        '.</div>' +
        '<div class="small">You sent: ' +
        sent.join(', ') +
        '</div>' +
        '</div>' +
        '<div style="display:flex;gap:8px">' +
        '<button onclick="renderPlayerDetail(\'' +
        target.id +
        '\')" style="flex:1">See ' +
        target.name +
        '</button>' +
        '<button onclick="renderRoster()" style="flex:1">Your roster</button>' +
        '</div>',
    );
    setTimeout(function () {
      if (typeof window._ctxAnimate === 'function') window._ctxAnimate('trade');
    }, 120);
  };
})();
