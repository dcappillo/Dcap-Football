/* ============================================================
   DEPTH CHART v3 + OL SUB-POSITIONS + SS/FS SPLIT
   ─────────────────────────────────────────────────────────────
   1. Adds LT / LG / C / RG / RT to POS_OVR with distinct weights
   2. Updates Edit Position screen to show OL sub-position tiles
   3. Rebuilds renderDepthChart:
        • OL pool = any of OL/LT/LG/C/RG/RT, 5 starter slots
        • Safety split: SS group (1 starter) + FS group (1 starter)
        • DL pool  = DT + DL tagged players
   ============================================================ */
(function () {
  /* ── 1. OL sub-position POS_OVR formulas ─────────────────── */

  function extendOLPos() {
    var p = window.POS_OVR;
    if (!p) return;

    /* LT — blind-side pass protector; agility & footwork critical */
    if (!p.LT)
      p.LT = {
        passBlock: 22,
        passBlockFootwork: 22,
        passBlockStrength: 18,
        agility: 15,
        strength: 13,
        awareness: 10,
      };

    /* RT — right tackle; balanced pass/run but more physical */
    if (!p.RT)
      p.RT = {
        passBlock: 18,
        runBlock: 18,
        passBlockStrength: 16,
        runBlockStrength: 16,
        strength: 14,
        awareness: 10,
        agility: 8,
      };

    /* LG — left guard; run-block dominant, still passes too */
    if (!p.LG)
      p.LG = {
        runBlock: 20,
        passBlock: 18,
        strength: 18,
        runBlockStrength: 16,
        passBlockStrength: 14,
        runBlockFinesse: 8,
        awareness: 6,
      };

    /* RG — right guard; same profile as LG */
    if (!p.RG)
      p.RG = {
        runBlock: 20,
        passBlock: 18,
        strength: 18,
        runBlockStrength: 16,
        passBlockStrength: 14,
        runBlockFinesse: 8,
        awareness: 6,
      };

    /* C — center; awareness above all (ID blitzes, snap counts) */
    if (!p.C)
      p.C = {
        awareness: 28,
        passBlock: 18,
        passBlockStrength: 14,
        runBlock: 14,
        strength: 14,
        runBlockStrength: 12,
      };

    /* Ensure SS / FS / DL exist (also added by Edit Position script) */
    if (!p.SS)
      p.SS = {
        tackle: 25,
        hitPower: 15,
        strength: 15,
        manCoverage: 15,
        playRecognition: 15,
        speed: 10,
        awareness: 5,
      };
    if (!p.FS)
      p.FS = {
        zoneCoverage: 25,
        playRecognition: 20,
        speed: 15,
        awareness: 15,
        manCoverage: 10,
        tackle: 10,
        agility: 5,
      };
    if (!p.DL)
      p.DL = {
        blockShedding: 20,
        powerMoves: 20,
        strength: 20,
        tackle: 15,
        pursuit: 10,
        awareness: 10,
        stamina: 5,
      };
  }

  /* ── 2. Updated Edit Position screen (OL → 5 sub-positions) ─ */

  var POSITIONS_DEF_v3 = [
    /* OL sub-positions */
    { pos: 'LT', label: 'Left Tackle', unit: 'offense' },
    { pos: 'LG', label: 'Left Guard', unit: 'offense' },
    { pos: 'C', label: 'Center', unit: 'offense' },
    { pos: 'RG', label: 'Right Guard', unit: 'offense' },
    { pos: 'RT', label: 'Right Tackle', unit: 'offense' },
    /* Other offense */
    { pos: 'QB', label: 'Quarterback', unit: 'offense' },
    { pos: 'RB', label: 'Running Back', unit: 'offense' },
    { pos: 'WR', label: 'Wide Receiver', unit: 'offense' },
    { pos: 'TE', label: 'Tight End', unit: 'offense' },
    /* Defense */
    { pos: 'DT', label: 'Def. Tackle', unit: 'defense' },
    { pos: 'EDGE', label: 'Edge Rusher', unit: 'defense' },
    { pos: 'LB', label: 'Linebacker', unit: 'defense' },
    { pos: 'CB', label: 'Cornerback', unit: 'defense' },
    { pos: 'SS', label: 'Strong Safety', unit: 'defense' },
    { pos: 'FS', label: 'Free Safety', unit: 'defense' },
    /* Special Teams */
    { pos: 'K', label: 'Kicker', unit: 'special' },
    { pos: 'P', label: 'Punter', unit: 'special' },
  ];

  var UNIT_CLR = {
    offense: { bg: 'rgba(255,90,54,.12)', border: '#16a34a', text: '#4ade80' },
    defense: { bg: 'rgba(59,130,246,.12)', border: '#3b82f6', text: '#60a5fa' },
    special: { bg: 'rgba(245,158,11,.12)', border: '#f59e0b', text: '#fbbf24' },
  };

  function findPlayer(playerId) {
    var p = null;
    listAllTeams(league).forEach(function (t) {
      t.roster.forEach(function (x) {
        if (String(x.id) === String(playerId)) p = x;
      });
    });
    if (!p && typeof freeAgents !== 'undefined') {
      freeAgents.forEach(function (x) {
        if (String(x.id) === String(playerId)) p = x;
      });
    }
    return p;
  }

  window.renderEditPositionScreen = function (playerId) {
    extendOLPos();

    var p = findPlayer(playerId);
    if (!p) return;

    var g = window.initGranularAttrs(p);
    var curPos = p.positions[0];

    function tileRow(defs) {
      return defs
        .map(function (def) {
          var isCurrent = def.pos === curPos;
          /* Current position tile always shows the real OVR — no recalculation */
          var projOVR = isCurrent
            ? p.attributes.overall
            : window.calcPosOVR
              ? window.calcPosOVR(g, def.pos)
              : p.attributes.overall;
          var projLabel = isCurrent ? 'current OVR' : 'proj OVR';
          var clr = UNIT_CLR[def.unit];
          return (
            '<button onclick="window.applyPositionChange(\'' +
            playerId +
            "','" +
            def.pos +
            '\')"' +
            ' style="display:flex;flex-direction:column;align-items:center;justify-content:center;' +
            'gap:3px;padding:12px 6px;border-radius:10px;cursor:pointer;' +
            'background:' +
            (isCurrent ? clr.bg : 'var(--surface2)') +
            ';' +
            'border:2px solid ' +
            (isCurrent ? clr.border : 'var(--border)') +
            ';width:100%">' +
            "<div style=\"font-family:'Barlow Condensed',sans-serif;font-size:20px;font-weight:700;color:" +
            clr.text +
            ';line-height:1">' +
            def.pos +
            '</div>' +
            '<div style="font-size:11px;color:var(--muted2);text-align:center;line-height:1.2">' +
            def.label +
            '</div>' +
            '<div style="font-size:16px;font-weight:700;color:' +
            ovrColor(projOVR) +
            ';margin-top:3px">' +
            projOVR +
            '</div>' +
            '<div style="font-size:11px;color:var(--muted)">' +
            projLabel +
            '</div>' +
            (isCurrent
              ? '<div style="font-size:11px;font-weight:700;color:' + clr.text + ';letter-spacing:.5px">CURRENT</div>'
              : '') +
            '</button>'
          );
        })
        .join('');
    }

    function sect(icon, label, color, borderColor, defs, cols) {
      return (
        "<div style=\"font-family:'Barlow Condensed',sans-serif;font-size:12px;font-weight:600;" +
        'letter-spacing:1.5px;text-transform:uppercase;color:' +
        color +
        ';margin-bottom:8px;' +
        'padding-bottom:4px;border-bottom:1px solid ' +
        borderColor +
        '">' +
        icon +
        ' ' +
        label +
        '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(' +
        cols +
        ',1fr);gap:8px;margin-bottom:16px">' +
        tileRow(defs) +
        '</div>'
      );
    }

    /* OL shown as T / G / C — LT/RT/LG/RG are depth chart labels, not
       distinct positions. Converting to LT just makes you a Tackle (T). */
    var olDefs = [
      { pos: 'T', label: 'Tackle (LT/RT)', unit: 'offense' },
      { pos: 'G', label: 'Guard (LG/RG)', unit: 'offense' },
      { pos: 'C', label: 'Center', unit: 'offense' },
    ];
    var offOther = POSITIONS_DEF_v3.filter(function (d) {
      return ['QB', 'RB', 'WR', 'TE'].indexOf(d.pos) !== -1;
    });
    var defDefs = POSITIONS_DEF_v3.filter(function (d) {
      return d.unit === 'defense';
    });
    var stDefs = POSITIONS_DEF_v3.filter(function (d) {
      return d.unit === 'special';
    });

    setMainContent(
      '<button onclick="renderPlayerDetail(\'' +
        playerId +
        '\')" style="width:auto;padding:5px 14px;margin-bottom:14px;font-size:14px">← Player Profile</button>' +
        '<div style="font-family:\'Barlow Condensed\',sans-serif;font-size:22px;font-weight:700;color:var(--accent2);margin-bottom:2px">Edit Position — ' +
        p.name +
        '</div>' +
        '<div style="font-size:14px;color:var(--muted2);margin-bottom:4px">Current: <strong style="color:var(--text)">' +
        curPos +
        '</strong> · Age ' +
        p.age +
        ' · OVR <strong>' +
        p.attributes.overall +
        '</strong></div>' +
        '<p style="font-size:14px;color:var(--muted);margin-bottom:18px">Each tile shows this player\'s projected OVR using only the attributes that matter at that position.</p>' +
        sect('⚔', 'Offensive Line', '#4ade80', 'rgba(255,90,54,.3)', olDefs, 5) +
        sect('⚔', 'Other Offense', '#4ade80', 'rgba(255,90,54,.3)', offOther, 4) +
        sect('🛡', 'Defense', '#60a5fa', 'rgba(59,130,246,.3)', defDefs, 6) +
        sect('⭐', 'Special Teams', '#fbbf24', 'rgba(245,158,11,.3)', stDefs, 2),
    );
  };

  /* ── 3. Depth Chart v3 ───────────────────────────────────── */

  var LB_LBLS = ['WILL', 'MIKE', 'SAM'];
  var EDGE_LBLS = ['LE', 'RE'];
  var CB_LBLS = ['LC', 'RC', 'SlotC'];
  var WR_LBLS = ['X', 'Y', 'Slot'];

  /* Positions that belong to Safety pools */
  var S_POS_SET = { S: 1 };

  function _tbadge(p) {
    var t = p.devTrait;
    if (!t || t === 'Normal') return '';
    var c =
      t === 'Star' ? 'dc-badge-star' : t === 'Superstar' ? 'dc-badge-ss' : t === 'X-Factor' ? 'dc-badge-xfactor' : '';
    return c ? '<span class="dc-badge ' + c + '">' + t + '</span>' : '';
  }

  function _dcRow(p, label, isStarter, pos, startsAt) {
    var ovr = ovrAtPos(p, pos);
    var isFlex = p.positions[0] !== pos;
    var isSel =
      window._dcSelectedId &&
      String(window._dcSelectedId) === String(p.id) &&
      (window._dcSelectedPos || p.positions[0]) === pos;
    var hasSel = !!window._dcSelectedId && !isSel;
    var rc =
      isStarter && label && label !== '●'
        ? '<span style="color:var(--accent2);font-size:11px;font-weight:700">' + label + '</span>'
        : isStarter
          ? '<span style="color:var(--accent2)">●</span>'
          : '<span style="color:var(--muted);font-size:13px">' + label + '</span>';
    var selStyle = isSel
      ? 'background:var(--accent-dim);border-left:3px solid var(--accent);cursor:pointer'
      : 'cursor:pointer' + (hasSel ? ';opacity:.80' : '');
    return (
      '<div class="dc-row' +
      (isStarter ? ' dc-starter' : '') +
      '" ' +
      'onclick="window.dcSelectPlayer(\'' +
      p.id +
      "','" +
      pos +
      '\')" style="' +
      selStyle +
      '">' +
      '<div class="dc-rank">' +
      rc +
      '</div>' +
      '<div class="dc-info">' +
      '<span class="dc-name">' +
      p.name +
      '</span>' +
      (isSel
        ? '<span class="dc-meta" style="color:var(--accent2);font-size:12px">✎ tap another to swap</span>'
        : '<span class="dc-meta" style="color:' +
          ovrColor(ovr) +
          '">OVR ' +
          ovr +
          (isFlex ? ' <span style="color:var(--gold)">· FLEX from ' + p.positions[0] + '</span>' : '') +
          (startsAt ? ' <span style="color:var(--gold)">· starts at ' + startsAt + '</span>' : '') +
          '</span>') +
      '</div>' +
      _tbadge(p) +
      (isSel ? '<span style="color:var(--accent2);font-size:15px;padding:0 8px">✎</span>' : '') +
      '</div>'
    );
  }

  /* players: the whole chart in depth order, flex players included.
     startsAt: player id -> the position they start at instead, for a flex
     player ranked as a starter on two charts. */
  function _dcGrp(headerText, players, numStarters, labelArr, pos, startsAt, outList) {
    if ((!players || !players.length) && (!outList || !outList.length)) return '';
    var rows = (players || [])
      .map(function (p, i) {
        var s = i < numStarters;
        var lbl = s && labelArr && labelArr[i] ? labelArr[i] : s ? '●' : String(i + 1);
        return _dcRow(p, lbl, s, pos, s ? startsAt[p.id] : null);
      })
      .join('');
    return (
      '<div class="dc-group"><div class="dc-pos-header">' +
      headerText +
      '</div>' +
      rows +
      _dcOutRows(outList) +
      '</div>'
    );
  }

  function _isOut(p) {
    return (p.injury && p.injury.weeksRemaining > 0) || (p.suspension && p.suspension.weeksRemaining > 0);
  }

  /* Injured and suspended players sit off the chart, under it, until they're
     back. They keep their spot, so they return to it on their own. */
  function _dcOutRows(list) {
    if (!list || !list.length) return '';
    return list
      .map(function (p) {
        var inj = p.injury && p.injury.weeksRemaining > 0;
        var wks = inj ? p.injury.weeksRemaining : p.suspension.weeksRemaining;
        var why = inj ? '🤕 ' + (p.injury.type || 'Injured') : '🚫 Suspended';
        return (
          '<div class="dc-row dc-out" onclick="renderPlayerDetail(\'' +
          p.id +
          '\')" style="cursor:pointer;opacity:.6">' +
          '<div class="dc-rank"><span style="color:#f87171;font-size:11px;font-weight:700">OUT</span></div>' +
          '<div class="dc-info"><span class="dc-name">' +
          p.name +
          '</span><span class="dc-meta" style="color:#f87171">' +
          why +
          ' · ' +
          wks +
          ' wk' +
          (wks !== 1 ? 's' : '') +
          '</span></div></div>'
        );
      })
      .join('');
  }

  function _dcSect(lbl, h) {
    return h ? '<div class="dc-section-label">' + lbl + '</div><div class="dc-grid">' + h + '</div>' : '';
  }

  window.renderDepthChart = function () {
    extendOLPos();

    var tid = document.getElementById('teamSelect') && document.getElementById('teamSelect').value;
    if (!tid) return;
    var team = getTeamById(tid);
    if (!team) return;
    if (typeof ensureDepthChart === 'function') ensureDepthChart(team);

    /* ── Charts: each position's primary and flex players, in depth order ── */
    var DC_SLOTS = {
      QB: 1,
      RB: 1,
      WR: 3,
      TE: 1,
      T: 2,
      G: 2,
      C: 1,
      EDGE: 2,
      DT: 2,
      LB: 3,
      CB: 3,
      SS: 1,
      FS: 1,
      K: 1,
      P: 1,
    };
    var pools = {};
    var outPools = {};
    Object.keys(DC_SLOTS).forEach(function (pos) {
      var all = depthOrderAt(team, pos);
      pools[pos] = all.filter(function (p) {
        return !_isOut(p);
      });
      outPools[pos] = all.filter(_isOut);
    });

    /* Older saves can hold plain S players: split them between SS and FS */
    team.roster
      .filter(function (p) {
        return S_POS_SET[p.positions[0]];
      })
      .forEach(function (p, i) {
        var pos = i % 2 === 0 ? 'SS' : 'FS';
        (_isOut(p) ? outPools[pos] : pools[pos]).push(p);
      });

    /* A flex player ranked as a starter on two charts starts at the first
       one the game fills; the other chart shows where they went. */
    var lineup = startingLineup(team, DC_SLOTS, _isOut);
    var startedAt = {};
    Object.keys(lineup).forEach(function (pos) {
      lineup[pos].forEach(function (p) {
        startedAt[p.id] = pos;
      });
    });
    function startsAtFor(pos) {
      var m = {};
      pools[pos].slice(0, DC_SLOTS[pos]).forEach(function (p) {
        if (startedAt[p.id] && startedAt[p.id] !== pos) m[p.id] = startedAt[p.id];
      });
      return m;
    }
    function grp(header, pos, labels) {
      return _dcGrp(header, pools[pos], DC_SLOTS[pos], labels, pos, startsAtFor(pos), outPools[pos]);
    }

    /* ── OL: three separate tiles — T, G, C ─────────────────────── */
    var olHtml = grp('T — LT / RT', 'T', ['LT', 'RT']) + grp('G — LG / RG', 'G', ['LG', 'RG']) + grp('C', 'C', []);

    var sn = team.dc && team.dc.scheme ? ' · Scheme: ' + team.dc.scheme : '';

    var offHtml =
      grp('QB', 'QB', []) +
      olHtml +
      grp('RB', 'RB', []) +
      grp('WR — X / Y / Slot', 'WR', WR_LBLS) +
      grp('TE', 'TE', []);

    var defHtml =
      grp('EDGE — LE / RE', 'EDGE', EDGE_LBLS) +
      grp('DT — Defensive Tackle', 'DT', []) +
      grp('LB — WILL / MIKE / SAM', 'LB', LB_LBLS) +
      grp('CB — LC / RC / SlotC', 'CB', CB_LBLS) +
      grp('SS — Strong Safety', 'SS', ['SS']) +
      grp('FS — Free Safety', 'FS', ['FS']);

    var stHtml = grp('K', 'K', []) + grp('P', 'P', []);

    setMainContent(
      '<h2>' +
        team.city +
        ' ' +
        team.nickname +
        ' — Depth Chart</h2>' +
        '<p class="small" style="margin-bottom:14px">' +
        '● = starter &nbsp;|&nbsp; tap two players on a chart to swap them &nbsp;|&nbsp; ' +
        '<span style="color:var(--gold)">FLEX</span> = secondary position &nbsp;|&nbsp; ' +
        '<span style="color:#f87171">OUT</span> = injured or suspended, back in his spot when he returns' +
        sn +
        '</p>' +
        _dcSect('Offense', offHtml) +
        _dcSect('Defense', defHtml) +
        _dcSect('Special Teams', stHtml),
    );
  };
})();
