/* ============================================================
   CAP SHELL
   The Cap family app frame: tab bar / side rail navigation,
   section chips, team badges, the one main action, the gameplan
   screen, and a tidy pass that brings older screens in line
   (no emoji, one button style, keyboard access, position filters).

   Loads last, so its wrappers sit on the outside of the chain.
   No Math.random here: the test harness checks that a seeded
   season plays out the same way every time.
   ============================================================ */
(function () {
  /* ── Team identity: abbreviation + color for all 32 teams ── */
  var TEAMS = {
    'Boston Harpoons': ['BOS', '#1F4E79'],
    'New York Empire': ['NY', '#5B2C83'],
    'Buffalo Blizzard': ['BUF', '#4FA3D9'],
    'Toronto Guardians': ['TOR', '#C8102E'],
    'Miami Cyclones': ['MIA', '#00A3A1'],
    'Atlanta Phoenix': ['ATL', '#E2492F'],
    'Charlotte Flight': ['CHA', '#2E86C1'],
    'Orlando Storm': ['ORL', '#4338CA'],
    'Philadelphia Liberty': ['PHI', '#2E8B57'],
    'Baltimore Claws': ['BAL', '#6D28D9'],
    'Washington Sentinels': ['WAS', '#8B1E2D'],
    'Pittsburgh Forge': ['PIT', '#F2A31E'],
    'Cleveland Lakes': ['CLE', '#2F6DB5'],
    'Cincinnati Queensmen': ['CIN', '#F26B1D'],
    'Detroit Motors': ['DET', '#64748B'],
    'Chicago Wind': ['CHI', '#23395B'],
    'Seattle Sounders': ['SEA', '#65A30D'],
    'Portland Timberwolves': ['POR', '#1E5631'],
    'Vancouver Mounties': ['VAN', '#B91C1C'],
    'San Francisco Gold': ['SF', '#C9A227'],
    'Los Angeles Stars': ['LA', '#1D4ED8'],
    'San Diego Surge': ['SD', '#06B6D4'],
    'Phoenix Heatwave': ['PHX', '#F97316'],
    'Las Vegas Mirage': ['LV', '#D946EF'],
    'Denver Altitude': ['DEN', '#38BDF8'],
    'Kansas City Kings': ['KC', '#991B1B'],
    'Houston Comets': ['HOU', '#1E3A8A'],
    'Dallas Outlaws': ['DAL', '#475569'],
    'Minneapolis Northern Lights': ['MIN', '#10B981'],
    'Green Bay Glaciers': ['GB', '#7DD3FC'],
    'St. Louis Archers': ['STL', '#0F766E'],
    'Nashville Rhythm': ['NSH', '#E11D48'],
  };

  function hashHue(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h % 360;
  }
  function textOn(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '#fff';
    var n = parseInt(m[1], 16);
    var r = (n >> 16) & 255,
      g = (n >> 8) & 255,
      b = n & 255;
    return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#121212' : '#fff';
  }
  function teamName(t) {
    if (!t) return '';
    if (typeof t === 'string') {
      if (TEAMS[t]) return t;
      var byId = typeof getTeamById === 'function' ? getTeamById(t) : null;
      if (byId) return byId.city + ' ' + byId.nickname;
      return t.replace(/_/g, ' ');
    }
    return (t.city || '') + ' ' + (t.nickname || '');
  }
  function teamInfo(t) {
    var name = teamName(t).trim();
    var hit = TEAMS[name];
    if (hit) return { name: name, abbr: hit[0], color: hit[1], text: textOn(hit[1]) };
    var words = name.split(/\s+/).filter(Boolean);
    var abbr = words.length ? words[0].slice(0, 3).toUpperCase() : '?';
    var color = 'hsl(' + hashHue(name) + ',55%,42%)';
    return { name: name, abbr: abbr, color: color, text: '#fff' };
  }
  window.capTeamInfo = teamInfo;
  window.capTeamBadge = function (t, size) {
    var i = teamInfo(t);
    return (
      '<span class="tbadge' +
      (size ? ' ' + size : '') +
      '" style="--tc:' +
      i.color +
      ';--tct:' +
      i.text +
      '" aria-hidden="true">' +
      i.abbr +
      '</span>'
    );
  };
  window.capTeamStyle = function (t) {
    return '--tc:' + teamInfo(t).color;
  };

  /* ── Helpers ── */
  var EMOJI = /(?:\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|\uD83E[\uDC00-\uDFFF]|[←-⇿⌀-⏿■-◿☀-➿⬀-⯿⤴⤵〰〽])[️‍]?/g;
  var LEAD_EMOJI =
    /^(\s*)(?:(?:\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|\uD83E[\uDC00-\uDFFF]|[←-⇿⌀-⏿■-◿☀-➿⬀-⯿])[️‍]?\s*)+/;
  function stripEmoji(s) {
    return s
      .replace(EMOJI, '')
      .replace(/[️‍]/g, '')
      .replace(/\s{2,}/g, ' ');
  }
  function hasGame() {
    return !!window._gameStarted;
  }
  function el(id) {
    return document.getElementById(id);
  }
  function shown(id) {
    var e = el(id);
    return !!e && e.style.display !== 'none';
  }
  function press(id) {
    var b = el(id);
    if (b) b.click();
    return !!b;
  }
  function toast(msg, ok) {
    if (typeof window.showToast === 'function') window.showToast(msg, ok);
  }

  /* ── Sections in each tab ── */
  function lastWeek() {
    if (typeof schedule === 'undefined' || !schedule) return null;
    for (var w = Math.min(currentWeekIndex, schedule.length) - 1; w >= 0; w--) {
      var wk = schedule[w];
      if (
        wk &&
        (wk.games || []).some(function (g) {
          return g.played;
        })
      )
        return wk;
    }
    return null;
  }

  var SECTIONS = {
    team: [
      {
        id: 'roster',
        label: 'Roster',
        run: function () {
          press('btnViewRoster');
        },
      },
      {
        id: 'depth',
        label: 'Depth chart',
        run: function () {
          if (typeof renderDepthChart === 'function') renderDepthChart();
        },
      },
      {
        id: 'gameplan',
        label: 'Gameplan',
        run: function () {
          renderGameplan();
        },
      },
      {
        id: 'coaches',
        label: 'Coaches',
        run: function () {
          if (typeof renderCoachingHub === 'function') renderCoachingHub();
        },
      },
      {
        id: 'injuries',
        label: 'Injuries',
        run: function () {
          if (typeof window.renderInjuryReport === 'function') window.renderInjuryReport();
        },
      },
      {
        id: 'teamstats',
        label: 'Team stats',
        run: function () {
          press('btnTeamStats');
        },
      },
    ],
    league: [
      {
        id: 'standings',
        label: 'Standings',
        run: function () {
          press('btnViewStandings');
        },
      },
      {
        id: 'results',
        label: 'Scores',
        show: function () {
          return !!lastWeek();
        },
        run: function () {
          var wk = lastWeek();
          if (wk && typeof window.renderWeekResults === 'function') window.renderWeekResults(wk);
        },
      },
      {
        id: 'leaders',
        label: 'Leaders',
        run: function () {
          press('btnLeagueLeaders');
        },
      },
      {
        id: 'players',
        label: 'Player stats',
        run: function () {
          press('btnPlayerStats');
        },
      },
      {
        id: 'awards',
        label: 'Awards',
        run: function () {
          if (!(shown('btnAwards') && press('btnAwards'))) press('btnAwardCriteria');
        },
      },
      {
        id: 'transactions',
        label: 'Transactions',
        run: function () {
          if (typeof renderTransactionLog === 'function') renderTransactionLog();
        },
      },
    ],
    office: [
      {
        id: 'trades',
        label: 'Trades',
        game: true,
        run: function () {
          press('btnTradeCenter');
        },
      },
      {
        id: 'requests',
        label: 'Trade requests',
        game: true,
        run: function () {
          press('btnCheckTradeReqs');
        },
      },
      {
        id: 'freeagency',
        label: 'Free agency',
        game: true,
        run: function () {
          if (!press('btnFreeAgency') && typeof renderFreeAgencyScreen === 'function') renderFreeAgencyScreen();
        },
      },
      {
        id: 'cap',
        label: 'Salary cap',
        game: true,
        run: function () {
          press('btnCapChart');
        },
      },
      {
        id: 'simfa',
        label: 'Sim free agency',
        game: true,
        show: function () {
          return shown('section-free-agency');
        },
        run: function () {
          press('btnSimFA');
        },
      },
      {
        id: 'draftorder',
        label: 'Draft order',
        game: true,
        show: function () {
          return shown('section-draft');
        },
        run: function () {
          press('btnViewDraftOrder');
        },
      },
      {
        id: 'draft',
        label: 'Start draft',
        game: true,
        show: function () {
          return shown('section-draft');
        },
        run: function () {
          press('btnStartDraft');
        },
      },
      {
        id: 'saveload',
        label: 'Save and load',
        run: function () {
          if (typeof renderSaveLoad === 'function') renderSaveLoad();
        },
      },
      {
        id: 'sound',
        label: 'Sound',
        run: function () {
          if (typeof window.capRenderSoundSettings === 'function') window.capRenderSoundSettings();
        },
      },
      {
        id: 'newgame',
        label: 'New game',
        run: function () {
          if (typeof window.startNewGame === 'function') window.startNewGame();
        },
      },
    ],
  };

  var state = { tab: 'home', section: null };
  window.capNavState = state;

  function visible(tab) {
    return (SECTIONS[tab] || []).filter(function (s) {
      if (s.game && !hasGame()) return false;
      return !s.show || s.show();
    });
  }
  function defaultSection(tab) {
    if (tab === 'office') {
      if (!hasGame()) return 'saveload';
      if (window.gmPhase === 'offseason')
        return league && league.offseasonStep === 'draft' ? 'draftorder' : 'freeagency';
      return 'trades';
    }
    var v = visible(tab);
    return v.length ? v[0].id : null;
  }

  function updateNav() {
    var tabs = document.querySelectorAll('#capNav .tab');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-tab') === state.tab;
      tabs[i].classList.toggle('active', on);
      if (on) tabs[i].setAttribute('aria-current', 'page');
      else tabs[i].removeAttribute('aria-current');
    }
  }
  window.capUpdateNav = updateNav;

  window.capGo = function (tab, section) {
    if (tab === 'home') {
      if (typeof renderHome === 'function') renderHome();
      return;
    }
    if ((tab === 'team' || tab === 'league') && !hasGame()) {
      toast('Start or load a franchise first', false);
      return;
    }
    var list = SECTIONS[tab];
    if (!list) return;
    var id = section || defaultSection(tab);
    var sec = list.filter(function (s) {
      return s.id === id;
    })[0];
    if (!sec) return;
    state.tab = tab;
    state.section = sec.id;
    updateNav();
    sec.run();
    updateNav();
  };

  window.capSubnavHTML = function () {
    if (!state.tab || state.tab === 'home') return '';
    var list = visible(state.tab);
    if (!list.length) return '';
    return (
      '<nav class="cap-subnav" aria-label="Sections">' +
      list
        .map(function (s) {
          var on = s.id === state.section;
          return (
            '<button class="chip' +
            (on ? ' active' : '') +
            '"' +
            (on ? ' aria-current="page"' : '') +
            ' onclick="capGo(\'' +
            state.tab +
            "','" +
            s.id +
            '\')">' +
            s.label +
            '</button>'
          );
        })
        .join('') +
      '</nav>'
    );
  };

  /* ── The one main action (Sim week, playoffs, offseason steps) ── */
  window.capPrimaryAction = function () {
    if (window.gmPhase === 'offseason' && typeof league !== 'undefined' && league) {
      if (league.offseasonStep === 'draft') return { kind: 'draft', label: 'Start the draft' };
      return {
        kind: 'fa',
        label: 'Go to free agency',
        note: 'Sign players, then sim the free agency period from Front Office.',
      };
    }
    /* bring the label up to date first: a playoff round may have just ended */
    if (typeof window.syncSimButton === 'function') window.syncSimButton();
    var btn = el('btnSimWeek');
    var raw = btn ? stripEmoji(btn.textContent).replace(/[→←»]/g, '').trim() : '';
    if (/simulate week/i.test(raw) || !raw) {
      var wk = typeof currentWeekIndex !== 'undefined' ? currentWeekIndex + 1 : 1;
      return { kind: 'week', label: 'Sim week ' + wk };
    }
    if (/begin playoffs/i.test(raw)) return { kind: 'playoffs', label: 'Begin Playoffs' };
    if (/begin offseason/i.test(raw)) return { kind: 'offseason', label: 'Begin the offseason' };
    /* a playoff round: "Sim Wild Card" and so on, since Play Game is how you play it */
    return { kind: 'round', label: raw.replace(/^sim\b/i, 'Sim') };
  };

  window.capRunPrimary = function () {
    var a = window.capPrimaryAction();
    if (a.kind === 'fa') return window.capGo('office', 'freeagency');
    if (a.kind === 'draft') return window.capGo('office', 'draft');
    state.tab = a.kind === 'offseason' ? 'office' : 'league';
    state.section = a.kind === 'week' ? 'results' : null;
    updateNav();
    press('btnSimWeek');
    updateNav();
  };

  /* ── Gameplan: the four weekly strategy picks, out of the old drawer ── */
  var GP_FIELDS = [
    ['offPlaybook', 'Playbook', 'off'],
    ['offStyle', 'Play calling', 'off'],
    ['defPlaybook', 'Playbook', 'def'],
    ['defStyle', 'Focus', 'def'],
  ];
  function gpSelect(f) {
    var src = el(f[0]);
    if (!src) return '';
    var opts = '';
    for (var i = 0; i < src.options.length; i++) {
      var o = src.options[i];
      opts +=
        '<option value="' +
        o.value +
        '"' +
        (o.value === src.value ? ' selected' : '') +
        '>' +
        o.textContent +
        '</option>';
    }
    return '<label for="gp_' + f[0] + '">' + f[1] + '</label><select id="gp_' + f[0] + '">' + opts + '</select>';
  }
  function renderGameplan() {
    var team = typeof getTeamById === 'function' && typeof userTeamId !== 'undefined' ? getTeamById(userTeamId) : null;
    var oc = team && team.oc && team.oc.scheme ? 'Your offensive coordinator runs ' + team.oc.scheme + '.' : '';
    var dc = team && team.dc && team.dc.scheme ? 'Your defensive coordinator runs ' + team.dc.scheme + '.' : '';
    var card = function (side, title, note) {
      return (
        '<div class="cap-card gp-card"><h3>' +
        title +
        '</h3>' +
        GP_FIELDS.filter(function (f) {
          return f[2] === side;
        })
          .map(gpSelect)
          .join('') +
        (note ? '<p class="small" style="margin:0">' + note + '</p>' : '') +
        '</div>'
      );
    };
    setMainContent(
      '<h2>Gameplan</h2><p class="small">Your strategy for every game until you change it. A playbook that matches your coordinator plays best.</p>' +
        '<div class="gp-grid">' +
        card('off', 'Offense', oc) +
        card('def', 'Defense', dc) +
        '</div>' +
        '<button class="btn-primary" onclick="capSaveGameplan()" style="max-width:320px">Save gameplan</button>',
    );
  }
  window.renderGameplanScreen = function () {
    state.tab = 'team';
    state.section = 'gameplan';
    updateNav();
    renderGameplan();
  };
  window.capSaveGameplan = function () {
    var parts = [];
    GP_FIELDS.forEach(function (f) {
      var mine = el('gp_' + f[0]);
      var src = el(f[0]);
      if (!mine || !src) return;
      if (src.value !== mine.value) {
        src.value = mine.value;
        src.dispatchEvent(new Event('change'));
      }
      parts.push(mine.value);
    });
    var team = typeof getTeamById === 'function' && typeof userTeamId !== 'undefined' ? getTeamById(userTeamId) : null;
    if (team) {
      var style = (el('offStyle') || {}).value;
      if (typeof GAMEPLANS !== 'undefined' && GAMEPLANS.indexOf(style) !== -1) team.gameplan = style;
      if (typeof logTransaction === 'function')
        logTransaction(
          'Gameplan',
          team.city + ' ' + team.nickname + ' set gameplan to ' + parts.join(', '),
          team.id,
          null,
        );
    }
    toast('Gameplan saved', true);
  };

  /* ── Home: wrap renderHome so the tab bar follows along ── */
  var _prevHome = window.renderHome;
  window.renderHome = function () {
    state.tab = 'home';
    state.section = null;
    if (typeof _prevHome === 'function') _prevHome.apply(this, arguments);
    if (typeof window.renderHomeDashboard === 'function') {
      window.renderHomeDashboard(typeof userTeamId !== 'undefined' ? userTeamId : null);
    }
    updateNav();
  };

  /* ── Tidy pass for older screens ──────────────────────────
     Runs after #main changes. Idempotent, so running twice is harmless. */
  var POS_GROUPS = {
    QB: ['QB'],
    RB: ['RB', 'HB', 'FB'],
    WR: ['WR'],
    TE: ['TE'],
    OL: ['T', 'G', 'C', 'OT', 'OG', 'OL', 'LT', 'RT', 'LG', 'RG'],
    DL: ['EDGE', 'DT', 'DE', 'DL', 'NT'],
    LB: ['LB', 'MLB', 'OLB', 'ILB'],
    DB: ['CB', 'FS', 'SS', 'S', 'DB'],
    ST: ['K', 'P', 'LS'],
  };
  var STRIP_ALL = { BUTTON: 1, H1: 1, H2: 1, H3: 1, H4: 1, TH: 1, LABEL: 1, OPTION: 1 };
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, SELECT: 1 };
  var RED = /ef4444|f87171|dc2626|b91c1c|239\s*,\s*68\s*,\s*68|248\s*,\s*113\s*,\s*113/i;
  var SOLID = /background(?:-color)?\s*:\s*(?:var\(--(?:accent|gold)\)|#16a34a|#22c55e|#ff5a36|#ffd23f)/i;
  var TRANSPARENT = /background(?:-color)?\s*:\s*(?:none|transparent)/i;

  function inCell(node, root) {
    for (var p = node; p && p !== root; p = p.parentNode) {
      if (p.nodeName === 'TD' || (p.classList && p.classList.contains('inj-badge'))) return true;
    }
    return false;
  }
  function stripAllAncestor(node, root) {
    for (var p = node; p && p !== root; p = p.parentNode) if (STRIP_ALL[p.nodeName]) return p;
    return null;
  }

  function tidyText(root) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    var n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function (t) {
      var parent = t.parentNode;
      if (!parent || SKIP[parent.nodeName]) return;
      var txt = t.nodeValue;
      if (!txt || !txt.trim()) return;

      /* Team badge before a bare team name */
      var trimmed = txt.trim();
      if (
        TEAMS[trimmed] &&
        parent.childNodes.length === 1 &&
        parent !== root &&
        parent.nodeName !== 'OPTION' &&
        !parent.closest('#homeDashboard,.game-card,.team-tile,.chip,.tbadge') &&
        !(parent.previousElementSibling && parent.previousElementSibling.classList.contains('tbadge'))
      ) {
        parent.insertAdjacentHTML('afterbegin', window.capTeamBadge(trimmed));
        return;
      }

      EMOJI.lastIndex = 0;
      if (!EMOJI.test(txt)) return;
      EMOJI.lastIndex = 0;
      var strong = stripAllAncestor(parent, root);
      var out;
      if (strong) out = stripEmoji(txt);
      else if (inCell(parent, root)) return;
      else out = txt.replace(LEAD_EMOJI, '$1').replace(/^[️‍]+/, '');
      out = out.replace(/[\uD800-\uDFFF]/g, '');
      if (out === txt) return;
      if (!out.trim()) {
        var owner = strong || parent;
        if ((owner.textContent || '').trim() === trimmed) {
          /* Emoji was all there was: keep it on controls, hide it elsewhere */
          if (owner.nodeName === 'BUTTON' || owner.getAttribute('onclick')) return;
          if (owner !== root && !owner.querySelector('*')) owner.hidden = true;
          return;
        }
      }
      t.nodeValue = strong && parent.firstChild === t ? out.replace(/^\s+/, '') : out;
    });
  }

  function tidyButtons(root) {
    var btns = root.querySelectorAll('button:not([data-cap])');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      b.setAttribute('data-cap', '1');
      var cls = b.className || '';
      if (/\b(chip|tab|tile|team-tile|see-all|btn-primary|btn-danger|btn-ghost|header-action)\b/.test(cls)) continue;
      var st = b.getAttribute('style') || '';
      if (!st || TRANSPARENT.test(st)) continue;
      if (RED.test(st)) b.classList.add('btn-danger');
      else if (SOLID.test(st)) b.classList.add('btn-primary');
      ['background', 'background-color', 'border', 'border-color', 'color', 'box-shadow'].forEach(function (p) {
        b.style.removeProperty(p);
      });
      if (b.classList.contains('btn-danger')) {
        var row = b.parentNode;
        if (
          row &&
          row !== root &&
          /display\s*:\s*flex/.test(row.getAttribute('style') || '') &&
          row.lastElementChild !== b
        ) {
          row.appendChild(b);
        }
      }
    }
  }

  function tidyA11y(root) {
    var els = root.querySelectorAll('[onclick]:not([data-cap-a11y])');
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      e.setAttribute('data-cap-a11y', '1');
      var tag = e.nodeName;
      if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || tag === 'OPTION') continue;
      if (!e.hasAttribute('tabindex')) e.setAttribute('tabindex', '0');
      if (tag !== 'TR' && !e.hasAttribute('role')) e.setAttribute('role', 'button');
    }
  }

  function groupOf(pos) {
    pos = (pos || '').trim().toUpperCase();
    for (var g in POS_GROUPS) if (POS_GROUPS[g].indexOf(pos) !== -1) return g;
    return null;
  }

  /* A cell can list more than one position ("T/G", "EDGE / LB").
     The row belongs to every group those positions cover, primary first. */
  function groupsOf(cellText) {
    var out = [];
    (cellText || '').split(/[/,]/).forEach(function (part) {
      var g = groupOf(part);
      if (g && out.indexOf(g) === -1) out.push(g);
    });
    return out;
  }

  /* A flex player's OVR cell carries his rating at each position he lists
     (data-ovr-by="WR:87 RB:71"). Under a position tab it shows the rating
     for that tab; under All it shows his own position's. */
  function ovrTint(v) {
    return v >= 90
      ? '#c084fc'
      : v >= 85
        ? '#60a5fa'
        : v >= 80
          ? '#4ade80'
          : v >= 75
            ? '#facc15'
            : v >= 70
              ? '#94a3b8'
              : '#f87171';
  }
  function showOvrFor(tr, group) {
    var td = tr.querySelector ? tr.querySelector('td[data-ovr-by]') : null;
    var num = td && td.querySelector('.ovr-num');
    if (!num) return;
    var pairs = (td.getAttribute('data-ovr-by') || '').split(' ');
    var pick = pairs[0];
    if (group) {
      for (var i = 0; i < pairs.length; i++) {
        if (groupOf(pairs[i].split(':')[0]) === group) {
          pick = pairs[i];
          break;
        }
      }
    }
    var v = +(pick || '').split(':')[1];
    if (!isFinite(v) || !pick) return;
    num.textContent = String(v);
    td.style.color = ovrTint(v);
    /* the (+n) change since the season started is for his own position only */
    var own = pick === pairs[0];
    for (var c = 0; c < td.children.length; c++) if (td.children[c] !== num) td.children[c].hidden = !own;
  }

  function tidyTables(root) {
    var tables = root.querySelectorAll('table:not([data-cap-filter])');
    for (var i = 0; i < tables.length; i++) {
      var table = tables[i];
      table.setAttribute('data-cap-filter', '1');
      var ths = table.querySelectorAll('thead th, tr:first-child th');
      var posIdx = -1,
        ovrIdx = -1;
      for (var j = 0; j < ths.length; j++) {
        var h = (ths[j].textContent || '').trim().toUpperCase();
        if (h === 'POS' || h === 'POSITION') posIdx = j;
        if (h === 'OVR') ovrIdx = j;
      }
      if (posIdx === -1) continue;
      var rows = [];
      var trs = table.querySelectorAll('tbody tr');
      for (var r = 0; r < trs.length; r++) if (trs[r].cells.length > posIdx) rows.push(trs[r]);
      if (rows.length < 12) continue;
      var counts = {};
      rows.forEach(function (tr) {
        var gs = groupsOf(tr.cells[posIdx].textContent);
        tr.setAttribute('data-pg', gs.join(' '));
        gs.forEach(function (g) {
          counts[g] = (counts[g] || 0) + 1;
        });
      });
      var groups = Object.keys(POS_GROUPS).filter(function (g) {
        return counts[g];
      });
      if (groups.length < 2) continue;
      var bar = document.createElement('div');
      bar.className = 'cap-filter';
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', 'Filter by position');
      bar.innerHTML =
        '<button class="chip active" data-cap="1" data-pg="">All</button>' +
        groups
          .map(function (g) {
            return (
              '<button class="chip" data-cap="1" data-pg="' +
              g +
              '">' +
              g +
              ' <span class="count">' +
              counts[g] +
              '</span></button>'
            );
          })
          .join('');
      bar.addEventListener('click', function (ev) {
        var chip = ev.target.closest ? ev.target.closest('.chip') : null;
        if (!chip) return;
        var want = chip.getAttribute('data-pg');
        var tbl = this._table;
        var all = tbl.querySelectorAll('tbody tr');
        for (var k = 0; k < all.length; k++) {
          all[k].hidden = !!want && (all[k].getAttribute('data-pg') || '').split(' ').indexOf(want) === -1;
          showOvrFor(all[k], want);
        }
        var chips = this.querySelectorAll('.chip');
        for (var c = 0; c < chips.length; c++) chips[c].classList.toggle('active', chips[c] === chip);
      });
      bar._table = table;
      var anchor =
        table.parentNode && table.parentNode.classList && table.parentNode.classList.contains('table-wrap')
          ? table.parentNode
          : table;
      anchor.parentNode.insertBefore(bar, anchor);
      if (ovrIdx !== -1) {
        var legend = document.createElement('div');
        legend.className = 'ovr-legend';
        legend.innerHTML =
          '<span style="--dot:#c084fc">90+ elite</span><span style="--dot:#60a5fa">85+</span><span style="--dot:#4ade80">80+</span>' +
          '<span style="--dot:#facc15">75+</span><span style="--dot:#94a3b8">70+</span><span style="--dot:#f87171">under 70</span>';
        anchor.parentNode.insertBefore(legend, anchor);
      }
      /* Key for the scheme fit diamonds shown beside player names */
      if (table.querySelector('[title^="Scheme fit"],[title^="Neutral fit"],[title^="Poor fit"]')) {
        var fitKey = document.createElement('div');
        fitKey.className = 'ovr-legend fit-legend';
        fitKey.innerHTML =
          '<b>Scheme fit</b><span style="--dot:#4ade80">good</span>' +
          '<span style="--dot:#64748b">neutral</span><span style="--dot:#f87171">poor</span>';
        anchor.parentNode.insertBefore(fitKey, anchor);
      }
    }
  }

  var _tidying = false;
  var _queued = false;
  var _observer = null;
  function tidy() {
    _queued = false;
    /* The page may have been torn down before this microtask ran */
    if (typeof document === 'undefined' || !document || !document.getElementById) return;
    var main = el('main');
    if (!main || _tidying) return;
    _tidying = true;
    if (_observer) _observer.disconnect();
    try {
      tidyText(main);
      tidyButtons(main);
      tidyA11y(main);
      tidyTables(main);
    } catch (e) {
      /* Never let cosmetic cleanup break a screen */
      if (typeof console !== 'undefined') console.warn('capTidy', e);
    }
    _tidying = false;
    if (_observer) _observer.observe(main, { childList: true, subtree: true });
    updateNav();
  }
  window.capTidy = tidy;
  function queueTidy() {
    if (_queued || _tidying) return;
    _queued = true;
    Promise.resolve().then(tidy);
  }

  /* Enter and Space work on anything clickable that isn't a real button */
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var t = e.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute('role') === 'button' || (t.nodeName === 'TR' && t.hasAttribute('onclick'))) {
      if (t.nodeName === 'BUTTON' || t.nodeName === 'A') return;
      e.preventDefault();
      t.click();
    }
  });

  /* Popups (injury news, trade offers) are added straight to <body> */
  function tidyPopup(node) {
    if (typeof document === 'undefined' || !document || !node.isConnected) return;
    if (node.id === '_ctx_ov' || node.classList.contains('cap-toast')) return;
    try {
      tidyText(node);
      tidyButtons(node);
      tidyA11y(node);
    } catch (e) {}
  }

  function boot() {
    var main = el('main');
    if (main && typeof MutationObserver !== 'undefined') {
      _observer = new MutationObserver(queueTidy);
      _observer.observe(main, { childList: true, subtree: true });
      new MutationObserver(function (records) {
        records.forEach(function (r) {
          for (var i = 0; i < r.addedNodes.length; i++) {
            var n = r.addedNodes[i];
            if (n.nodeType === 1) {
              Promise.resolve().then(tidyPopup.bind(null, n));
            }
          }
        });
      }).observe(document.body, { childList: true });
    }
    queueTidy();
    updateNav();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
