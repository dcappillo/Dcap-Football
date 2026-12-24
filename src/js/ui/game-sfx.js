/* Game sounds from the Cap Football Retro Audio Pack (src/audio, copied to
 * assets/audio by the build). The pack's manifest sets each cue's starting volume
 * and its group (gameplay, voice, stadium); the loops are mono 22 kHz WAV so they
 * repeat with no gap, the rest are the pack's mp3s.
 *
 * Where each one plays, per the pack's readme:
 *   snap        QB hike call, then the linemen blocking (a loop) until the ball is dead
 *   throw       short, medium or long by how far the ball goes, sped up or slowed
 *               so it lasts exactly as long as the ball is in the air
 *   catch       on a reception; an interception gets its own sting
 *   incomplete  when the pass hits the turf
 *   hit         a random tackle, or the sack hit on a sack; fumble sting on a fumble
 *   whistle     when the ball is dead; first down cue on a first down
 *   kick/punt   on the boot; field goal good or missed when it reaches the posts
 *   running     cleat footsteps while the ball carrier runs
 *   juke        when you juke on a live carry
 *   crowd       the stadium loop while a game is on screen, ducked under the announcer
 *   touchdown   the crowd erupts and the announcer calls it
 *   groan       the crowd groans on a turnover or a missed field goal
 *   halftime    announcer, loops stop until play resumes; game over the same
 * Browsers keep sound off until a tap or a key, so sounds wake on the first one.
 *   menus       menu_move on navigation (tabs, section chips, dropdowns, sliders) and
 *               menu_confirm on everything else the player taps on purpose
 * localStorage capSfxMuted = '1' mutes; capSfxVol_<group> (0 to 1) sets a group
 * (gameplay, voice, stadium, ui). */
(function () {
  var BASE = 'assets/audio/';
  /* name: [file, volume from the manifest, group] */
  var CUES = {
    throw_short: ['throw_short.wav', 0.44, 'gameplay'],
    throw_medium: ['throw_medium.wav', 0.46, 'gameplay'],
    throw_long: ['throw_long.wav', 0.48, 'gameplay'],
    blocking_lineman_bed_loop: ['blocking_lineman_bed_loop.wav', 0.9, 'gameplay'],
    catch: ['catch.mp3', 0.8, 'gameplay'],
    tackle_01: ['tackle_01.mp3', 0.88, 'gameplay'],
    tackle_02: ['tackle_02.mp3', 0.88, 'gameplay'],
    tackle_03: ['tackle_03.mp3', 0.88, 'gameplay'],
    juke: ['juke.mp3', 0.72, 'gameplay'],
    ref_whistle: ['ref_whistle.mp3', 0.68, 'gameplay'],
    fumble: ['fumble.mp3', 0.88, 'gameplay'],
    interception: ['interception.mp3', 0.9, 'gameplay'],
    kick: ['kick.mp3', 0.78, 'gameplay'],
    punt: ['punt.mp3', 0.78, 'gameplay'],
    incomplete_pass: ['incomplete_pass.mp3', 0.68, 'gameplay'],
    first_down: ['first_down.mp3', 0.8, 'gameplay'],
    sack: ['sack.mp3', 0.94, 'gameplay'],
    field_goal_good: ['field_goal_good.mp3', 0.85, 'gameplay'],
    field_goal_missed: ['field_goal_missed.mp3', 0.75, 'gameplay'],
    cleat_footsteps_loop: ['cleat_footsteps_loop.wav', 0.33, 'gameplay'],
    announcer_halftime: ['announcer_halftime.mp3', 0.84, 'voice'],
    announcer_game_over: ['announcer_game_over.mp3', 0.84, 'voice'],
    announcer_touchdown: ['announcer_touchdown.mp3', 0.84, 'voice'],
    qb_hike: ['qb_hike.mp3', 0.83, 'voice'],
    crowd_ambient_loop: ['crowd_ambient_loop.wav', 0.48, 'stadium'],
    crowd_touchdown: ['crowd_touchdown.mp3', 0.78, 'stadium'],
    crowd_groan: ['crowd_groan.mp3', 0.68, 'stadium'],
    menu_move: ['menu_move.wav', 0.4, 'ui'],
    menu_confirm: ['menu_confirm.wav', 0.55, 'ui'],
    blitz_protocol_loop: ['blitz_protocol_loop.wav', 1, 'music'],
  };
  /* the menu and loading soundtrack: Derek's 16-second loop, played as is */
  var MUSIC = 'blitz_protocol_loop';
  var MUSIC_FADE = 0.75;
  /* during a game the music keeps playing, turned well down under the crowd, the
     announcer and every play sound */
  var MUSIC_IN_GAME = 0.4;
  /* the menu sounds are fetched as soon as the page loads; the rest when a game opens */
  var MENU = ['menu_move', 'menu_confirm', MUSIC];
  /* the menu sounds sit this much under their own volumes, so they stay well below
     the gameplay sounds */
  var UI_TRIM = 0.3;
  var LOOPS = { crowd_ambient_loop: 1, cleat_footsteps_loop: 1, blocking_lineman_bed_loop: 1, blitz_protocol_loop: 1 };

  var ctx = null,
    out = null,
    groups = {},
    bufs = {},
    started = false,
    raw = {},
    pendingMenu = null,
    lastMove = 0,
    lastConfirm = 0,
    moving = [],
    crowdWanted = false,
    crowd = null,
    cleats = null,
    line = null,
    music = null,
    inGame = false,
    flying = null,
    duckUntil = 0,
    last = {};

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }
  function muted() {
    try {
      return window.localStorage.getItem('capSfxMuted') === '1';
    } catch (e) {
      return false;
    }
  }
  function groupVolume(g) {
    try {
      var v = window.localStorage.getItem('capSfxVol_' + g);
      return v == null ? 1 : clamp(parseFloat(v) || 0, 0, 1);
    } catch (e) {
      return 1;
    }
  }
  /* an mp3 starts with a little padding: start one-shots at the first real sound */
  function lead(buf) {
    var d = buf.getChannelData(0),
      i = 0;
    while (i < d.length && Math.abs(d[i]) < 0.002) i++;
    return Math.min(i / buf.sampleRate, 0.05);
  }
  function fetchBytes(name) {
    if (raw[name] || !window.fetch) return raw[name];
    raw[name] = window
      .fetch(BASE + CUES[name][0])
      .then(function (r) {
        return r.ok ? r.arrayBuffer() : null;
      })
      .catch(function () {
        return null; /* offline or missing: that cue stays silent */
      });
    return raw[name];
  }
  function load(name) {
    var got = fetchBytes(name);
    if (!got || bufs[name] || bufs[name] === false) return;
    bufs[name] = false; /* on its way */
    got.then(function (ab) {
      if (!ab) return;
      var done = function (buf) {
        bufs[name] = { buf: buf, skip: LOOPS[name] ? 0 : lead(buf) };
        if (name === 'crowd_ambient_loop' && crowdWanted) crowdStart();
        if (name === MUSIC) musicUpdate();
        if (pendingMenu && pendingMenu.name === name) {
          var late = performance.now() - pendingMenu.at;
          pendingMenu = null;
          if (late < 250) play(name);
        }
      };
      var pr = ctx.decodeAudioData(ab, done, function () {});
      if (pr && pr.catch) pr.catch(function () {});
    });
  }
  /* the gameplay, voice and stadium sounds: fetched when a game first opens */
  function loadGame() {
    if (started || !ctx) return;
    started = true;
    Object.keys(CUES).forEach(function (n) {
      if (MENU.indexOf(n) < 0) load(n);
    });
  }
  MENU.forEach(fetchBytes);
  function wake() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        ctx = new AC();
      } catch (e) {
        return;
      }
      out = ctx.createGain();
      out.connect(ctx.destination);
      ['gameplay', 'voice', 'stadium', 'ui'].forEach(function (g) {
        groups[g] = ctx.createGain();
        groups[g].gain.value = groupVolume(g) * (g === 'ui' ? UI_TRIM : 1);
        groups[g].connect(out);
      });
      groups.music = ctx.createGain();
      groups.music.gain.value = musicVolume();
      groups.music.connect(out);
      MENU.forEach(load);
    }
    if (crowdWanted) loadGame();
    if (ctx.state === 'suspended' && ctx.resume) {
      var pr = ctx.resume();
      if (pr && pr.then)
        pr.then(
          function () {
            if (crowdWanted) crowdStart();
            musicUpdate();
          },
          function () {},
        );
      musicUpdate();
    } else {
      if (crowdWanted) crowdStart();
      musicUpdate();
    }
  }
  /* Phones only allow sound from the end of a tap (touchend, pointerup, click), not
     its start, so all of them wake the sound: the first finished tap starts it */
  ['pointerdown', 'touchstart', 'keydown', 'pointerup', 'touchend', 'mousedown', 'click'].forEach(function (ev) {
    window.addEventListener(ev, wake, { passive: true, capture: true });
  });
  /* quiet while the game is in the background */
  document.addEventListener('visibilitychange', function () {
    if (!ctx) return;
    if (document.visibilityState === 'hidden') {
      if (ctx.suspend) ctx.suspend();
    } else if (ctx.resume) {
      var pr = ctx.resume();
      if (pr && pr.then)
        pr.then(
          function () {
            musicUpdate();
          },
          function () {},
        );
    }
  });
  function ready() {
    return ctx && ctx.state === 'running' && !muted();
  }
  /* play a cue now (or after a delay in seconds); returns its nodes */
  function play(name, opts) {
    opts = opts || {};
    var b = bufs[name];
    if (!ready() || !b) return null;
    var c = CUES[name],
      src = ctx.createBufferSource(),
      amp = ctx.createGain(),
      at = ctx.currentTime + (opts.delay || 0);
    src.buffer = b.buf;
    if (opts.rate) src.playbackRate.value = opts.rate;
    if (opts.loop) src.loop = true;
    amp.gain.value = c[1] * (opts.gain == null ? 1 : opts.gain);
    src.connect(amp);
    amp.connect(groups[c[2]]);
    src.start(at, b.skip + (opts.offset || 0));
    return { src: src, amp: amp, name: name };
  }
  function fadeOut(n, secs) {
    if (!n || !ctx) return;
    var now = ctx.currentTime,
      g = n.amp.gain;
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0.0001, now + secs);
      n.src.stop(now + secs + 0.02);
    } catch (e) {
      /* already stopped */
    }
  }
  /* pick one of several takes, never the same one twice in a row */
  function pick(names, key) {
    var have = names.filter(function (n) {
      return bufs[n] && (n !== last[key] || names.length < 2);
    });
    if (!have.length) return null;
    var n = have[Math.floor(Math.random() * have.length)];
    last[key] = n;
    return n;
  }

  /* ── the crowd ── */
  function crowdStart() {
    crowdWanted = true;
    if (!inGame) gameScreen(true);
    loadGame();
    if (crowd || !ready() || !bufs.crowd_ambient_loop) return;
    crowd = play('crowd_ambient_loop', {
      loop: true,
      offset: Math.random() * bufs.crowd_ambient_loop.buf.duration,
    });
    if (!crowd) return;
    var now = ctx.currentTime,
      g = crowd.amp.gain,
      v = g.value;
    g.setValueAtTime(0.0001, now);
    g.linearRampToValueAtTime(v, now + 1.5);
    crowd.level = v;
  }
  function crowdStop(keepWanted) {
    crowdWanted = !!keepWanted;
    if (crowd) fadeOut(crowd, 0.8);
    crowd = null;
    runStop();
    lineStop();
  }
  /* lower the crowd under the announcer, then bring it back */
  function duck(secs) {
    if (!crowd || !ctx) return;
    var now = ctx.currentTime,
      g = crowd.amp.gain;
    duckUntil = Math.max(duckUntil, now + secs);
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(crowd.level * 0.35, now + 0.15);
    g.setValueAtTime(crowd.level * 0.35, duckUntil);
    g.linearRampToValueAtTime(crowd.level, duckUntil + 0.6);
  }
  function announce(name, delay) {
    var n = play(name, { delay: delay || 0 });
    if (n) duck((delay || 0) + bufs[name].buf.duration + 0.2);
  }

  /* ── plays ── */
  /* sec: how long the ball is in the air; gone: how much of that has passed. The
     take is picked by how far the ball goes and stretched to fill the flight. */
  function throwStart(sec, gone) {
    throwEnd(0.03);
    gone = Math.max(0, gone || 0);
    if (!ready() || sec < 0.15 || sec - gone < 0.1) return;
    var name = sec < 0.42 ? 'throw_short' : sec < 0.7 ? 'throw_medium' : 'throw_long';
    var b = bufs[name];
    if (!b) return;
    var len = b.buf.duration - b.skip,
      rate = clamp(len / sec, 0.35, 3);
    flying = play(name, { rate: rate, offset: Math.min(len * 0.9, gone * rate) });
  }
  function throwEnd(fade) {
    if (flying) fadeOut(flying, fade || 0.06);
    flying = null;
  }
  function onCatch(byDefense) {
    throwEnd(0.04);
    if (byDefense) play('interception');
    else play('catch');
  }
  function onIncomplete() {
    throwEnd(0.04);
    play('incomplete_pass');
  }
  function onHit(kind) {
    runStop();
    if (kind === 'sack') play('sack');
    else {
      var n = pick(['tackle_01', 'tackle_02', 'tackle_03'], 'tackle');
      if (n) play(n);
    }
  }
  function onSnap(hold) {
    /* the field is up: the music is at its low game level by now */
    if (!inGame) gameScreen(true);
    play('qb_hike');
    lineStart(hold);
  }
  /* the linemen blocking: starts as the ball is snapped, a short way into the
     hike call, and fades when the play is dead (after 7 seconds at most, or longer while
     the coach picks a receiver) */
  function lineStart(hold) {
    var most = hold || 7;
    lineStop(0.05);
    var b = bufs.blocking_lineman_bed_loop;
    if (!ready() || !b) return;
    var n = play('blocking_lineman_bed_loop', { loop: true, delay: 0.35, offset: Math.random() * b.buf.duration });
    if (!n) return;
    var at = ctx.currentTime + 0.35,
      g = n.amp.gain,
      v = g.value;
    g.setValueAtTime(0.0001, at);
    g.linearRampToValueAtTime(v, at + 0.12);
    g.setValueAtTime(v, at + most - 0.3);
    g.linearRampToValueAtTime(0.0001, at + most);
    n.src.stop(at + most + 0.05);
    line = n;
  }
  function lineStop(fade) {
    if (line) fadeOut(line, fade || 0.25);
    line = null;
  }
  function runStart() {
    if (cleats || !ready() || !bufs.cleat_footsteps_loop) return;
    cleats = play('cleat_footsteps_loop', { loop: true, offset: Math.random() * 4 });
  }
  function runStop() {
    if (cleats) fadeOut(cleats, 0.15);
    cleats = null;
  }
  function onTouchdown() {
    runStop();
    lineStop();
    play('crowd_touchdown');
    announce('announcer_touchdown', 0.5);
  }
  function onGroan() {
    play('crowd_groan');
  }
  function onHalftime() {
    announce('announcer_halftime');
    if (crowd) crowdStop(true);
  }
  function onGameOver() {
    throwEnd(0.1);
    runStop();
    play('announcer_game_over');
    crowdStop(false);
  }

  /* ── menu and loading music ──
     One copy only, started on the first tap (browsers allow sound only after one),
     looping on its own sample-exact loop. Screen changes never touch it. When a
     game's field opens it turns down over 0.75 s to a low level under every game
     sound, and comes back up over 0.75 s when the player leaves. */
  function musicMuted() {
    try {
      return window.localStorage.getItem('capMusicMuted') === '1';
    } catch (e) {
      return false;
    }
  }
  function musicVolume() {
    try {
      var v = window.localStorage.getItem('capMusicVol');
      return v == null ? 0.25 : clamp(parseFloat(v) || 0, 0, 1);
    } catch (e) {
      return 0.25;
    }
  }
  function musicUpdate(fade) {
    if (!ctx) return;
    /* started even while the browser still holds sound back: it plays the instant
       sound is allowed, without waiting for the page to finish what it is doing */
    var want = !musicMuted();
    var secs = fade == null ? MUSIC_FADE : fade;
    if (!want) {
      if (music) fadeOut(music, secs);
      music = null;
      return;
    }
    if (music) {
      /* already playing: just move to the menu or game level */
      var g = music.amp.gain,
        t = ctx.currentTime;
      try {
        g.cancelScheduledValues(t);
        g.setValueAtTime(Math.max(g.value, 0.0001), t);
        g.linearRampToValueAtTime(musicLevel(), t + secs);
      } catch (e) {}
      return;
    }
    var b = bufs[MUSIC];
    if (!b) return;
    var src = ctx.createBufferSource(),
      amp = ctx.createGain(),
      now = ctx.currentTime;
    src.buffer = b.buf;
    src.loop = true;
    src.loopStart = 0;
    src.loopEnd = b.buf.duration;
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(musicLevel(), now + secs);
    src.connect(amp);
    amp.connect(groups.music);
    src.start(now);
    music = { src: src, amp: amp, name: MUSIC };
  }
  function musicLevel() {
    return inGame ? MUSIC_IN_GAME : 1;
  }
  /* the music steps back a little under a menu sound so the tap is heard */
  function musicDip() {
    if (!music || !ctx) return;
    var g = music.amp.gain,
      now = ctx.currentTime,
      lv = musicLevel();
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(lv * 0.5, now + 0.02);
      g.setValueAtTime(lv * 0.5, now + 0.2);
      g.linearRampToValueAtTime(lv, now + 0.45);
    } catch (e) {}
  }
  /* run next once the music is decoded (or after maxMs), so a heavy step right after
     a tap, like loading a franchise, doesn't hold the music back */
  function whenMusicReady(cb, maxMs) {
    var waited = 0;
    (function check() {
      if ((bufs[MUSIC] && music) || musicMuted() || waited >= (maxMs || 1500)) return setTimeout(cb, 40);
      waited += 50;
      setTimeout(check, 50);
    })();
  }
  function gameScreen(on) {
    inGame = !!on;
    musicUpdate();
  }
  /* the Sound settings page */
  /* ── Sound options: one slider each for music, game sounds, the announcer and the
     crowd, plus switches. The same controls show on Office > Sound and in a panel
     that opens from the speaker button in the header and on the game screen. ── */
  var SLIDERS = [
    ['music', 'Music'],
    ['gameplay', 'Game sounds'],
    ['voice', 'Announcer'],
    ['stadium', 'Crowd'],
  ];
  function sliderValue(key) {
    return Math.round((key === 'music' ? musicVolume() : groupVolume(key)) * 100);
  }
  function soundControlsHTML(prefix) {
    return (
      SLIDERS.map(function (sl) {
        var id = prefix + sl[0],
          v = sliderValue(sl[0]);
        return (
          '<label class="snd-row" for="' +
          id +
          '"><span>' +
          sl[1] +
          '</span><span class="snd-pct" id="' +
          id +
          'Pct">' +
          v +
          '%</span></label>' +
          '<input type="range" class="snd-range" id="' +
          id +
          '" min="0" max="100" step="5" value="' +
          v +
          '" oninput="CapSfx.setLevel(\'' +
          sl[0] +
          "',this.value/100);document.getElementById('" +
          id +
          "Pct').textContent=this.value+'%'\">"
        );
      }).join('') +
      '<label class="toggle-row"><input type="checkbox"' +
      (musicMuted() ? '' : ' checked') +
      ' onchange="CapSfx.setMusicMuted(!this.checked)"> Music on</label>' +
      '<label class="toggle-row"><input type="checkbox"' +
      (muted() ? '' : ' checked') +
      ' onchange="CapSfx.setMuted(!this.checked)"> Game and menu sounds on</label>'
    );
  }
  window.capRenderSoundSettings = function () {
    if (typeof window.setMainContent !== 'function') return;
    window.setMainContent(
      '<h2>Sound</h2><p class="small">Saved on this device. In a game the music plays lower, under everything else.</p>' +
        '<div class="cap-card snd-card">' +
        soundControlsHTML('sndPage_') +
        '</div>',
    );
  };
  function closeSoundPanel() {
    var el = document.getElementById('capSoundPanel');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }
  function openSoundPanel() {
    closeSoundPanel();
    var el = document.createElement('div');
    el.id = 'capSoundPanel';
    el.className = 'snd-overlay';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Sound options');
    el.innerHTML =
      '<div class="snd-panel cap-card"><h3>Sound</h3>' +
      soundControlsHTML('sndPanel_') +
      '<button class="btn-primary" onclick="CapSfx.closeSoundPanel()">Done</button></div>';
    /* a tap outside the panel closes it */
    el.addEventListener('click', function (e) {
      if (e.target === el) closeSoundPanel();
    });
    document.body.appendChild(el);
  }

  /* ── menus ── */
  function menu(kind) {
    if (!ready()) return;
    var name = kind === 'move' ? 'menu_move' : 'menu_confirm',
      now = performance.now();
    if (!bufs[name]) {
      pendingMenu = { name: name, at: now };
      return;
    }
    if (kind === 'move') {
      /* quick taps through tabs: no pile-up, at most two at once */
      if (now - lastMove < 60) return;
      lastMove = now;
      if (moving.length >= 2) fadeOut(moving.shift(), 0.03);
      var n = play(name);
      if (n) {
        musicDip();
        moving.push(n);
        n.src.onended = function () {
          moving = moving.filter(function (m) {
            return m !== n;
          });
        };
      }
    } else {
      if (now - lastConfirm < 50) return;
      lastConfirm = now;
      if (play(name)) musicDip();
    }
  }
  /* what a deliberate tap on this element means: moving through choices, confirming
     one, or nothing (the field, text boxes, empty space) */
  var ACTIONABLE =
    'button, a[href], [onclick], [role="button"], [role="tab"], summary, input[type="checkbox"], input[type="radio"], input[type="button"], input[type="submit"]';
  function kindOf(target) {
    if (!target || !target.closest || target.tagName === 'CANVAS') return null;
    var el = target.closest(ACTIONABLE);
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return null;
    if (el.matches('.tab, .chip, .cm-fieldtoggle, [role="tab"]') || el.closest('nav, [role="tablist"]')) return 'move';
    return 'confirm';
  }
  /* only the player's own taps and changes: never the game's own clicks or redraws */
  document.addEventListener(
    'click',
    function (e) {
      if (!e.isTrusted) return;
      var k = kindOf(e.target);
      if (k) menu(k);
    },
    true,
  );
  /* Enter or Space on a row or a role="button" (the shell clicks it for them) */
  document.addEventListener(
    'keydown',
    function (e) {
      var t = e.target;
      if (!e.isTrusted || (e.key !== 'Enter' && e.key !== ' ') || !t || !t.getAttribute) return;
      if (t.nodeName === 'BUTTON' || t.nodeName === 'A') return; /* those click for real */
      if (t.getAttribute('role') === 'button' || (t.nodeName === 'TR' && t.hasAttribute('onclick'))) menu('confirm');
    },
    true,
  );
  document.addEventListener(
    'change',
    function (e) {
      if (e.isTrusted && e.target && e.target.tagName === 'SELECT') menu('move');
    },
    true,
  );
  document.addEventListener(
    'input',
    function (e) {
      if (e.isTrusted && e.target && e.target.type === 'range') menu('move');
    },
    true,
  );

  window.CapSfx = {
    throwStart: throwStart,
    throwEnd: throwEnd,
    caught: onCatch,
    incomplete: onIncomplete,
    hit: onHit,
    snap: onSnap,
    whistle: function () {
      runStop();
      lineStop();
      play('ref_whistle');
    },
    playOver: function () {
      lineStop();
    },
    firstDown: function () {
      play('first_down', { delay: 0.35 });
    },
    fumble: function () {
      play('fumble');
    },
    kick: function (isPunt) {
      play(isPunt ? 'punt' : 'kick');
    },
    fieldGoal: function (good) {
      if (good) play('field_goal_good');
      else {
        play('field_goal_missed');
        onGroan();
      }
    },
    juke: function () {
      play('juke');
    },
    runStart: runStart,
    runStop: runStop,
    touchdown: onTouchdown,
    groan: onGroan,
    halftime: onHalftime,
    gameOver: onGameOver,
    crowdStart: crowdStart,
    crowdStop: function () {
      crowdStop(false);
    },
    setMuted: function (on) {
      try {
        window.localStorage.setItem('capSfxMuted', on ? '1' : '0');
      } catch (e) {
        /* private mode: nothing kept */
      }
      if (on) {
        throwEnd(0.05);
        lineStop(0.05);
        runStop();
        if (crowd) crowdStop(true);
      } else if (crowdWanted) crowdStart();
    },
    isMuted: muted,
    gameScreen: gameScreen,
    openSoundPanel: openSoundPanel,
    closeSoundPanel: closeSoundPanel,
    /* music, gameplay (also the menu sounds), voice or stadium, 0 to 1, saved */
    setLevel: function (key, v) {
      if (key === 'music') return window.CapSfx.setMusicVolume(v);
      window.CapSfx.setVolume(key, v);
      if (key === 'gameplay') window.CapSfx.setVolume('ui', v);
    },
    whenMusicReady: whenMusicReady,
    setMusicMuted: function (on) {
      try {
        window.localStorage.setItem('capMusicMuted', on ? '1' : '0');
      } catch (e) {}
      musicUpdate(on ? 0.2 : MUSIC_FADE);
    },
    isMusicMuted: musicMuted,
    setMusicVolume: function (v) {
      v = clamp(+v || 0, 0, 1);
      try {
        window.localStorage.setItem('capMusicVol', String(v));
      } catch (e) {}
      if (groups.music) groups.music.gain.value = v;
    },
    musicVolume: musicVolume,
    setVolume: function (group, v) {
      try {
        window.localStorage.setItem('capSfxVol_' + group, String(clamp(v, 0, 1)));
      } catch (e) {
        /* private mode: nothing kept */
      }
      if (groups[group]) groups[group].gain.value = clamp(v, 0, 1) * (group === 'ui' ? UI_TRIM : 1);
    },
  };
})();
