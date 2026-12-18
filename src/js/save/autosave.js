/* ============================================================
   AUTOSAVE: keep the current franchise in the browser
   The page used to survive only while the browser kept the tab
   open; when a phone closed the tab, the game reopened on the
   home screen. This keeps a copy of the running game in the
   browser's own storage (IndexedDB, which holds far more than
   localStorage; a late-season save is about 19 MB) and picks it
   back up when the page opens again.

   It saves when the page is hidden or closed, a few seconds after
   the last tap, and after each simmed week. Save files still work
   exactly as before.
   ============================================================ */
(function () {
  'use strict';
  if (!window.indexedDB) return;

  var DB_NAME = 'capfootball';
  var STORE = 'autosave';
  var KEY = 'current';
  var IDLE_MS = 5000;

  var dbPromise = null;
  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise(function (resolve, reject) {
        var req;
        try {
          req = window.indexedDB.open(DB_NAME, 1);
        } catch (e) {
          reject(e);
          return;
        }
        req.onupgradeneeded = function () {
          req.result.createObjectStore(STORE);
        };
        req.onsuccess = function () {
          resolve(req.result);
        };
        req.onerror = function () {
          dbPromise = null;
          reject(req.error);
        };
      });
    }
    return dbPromise;
  }

  function readSaved() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  /* No saving until startup has decided whether to resume, so a fresh
     page never writes over the game it is about to pick back up. */
  var ready = false;
  /* Building a new franchise wipes the league before the new one is
     finished; keep the old autosave until the new team is set up. */
  var settingUp = false;

  function canSave() {
    return (
      ready &&
      !settingUp &&
      !!window._gameStarted &&
      typeof league !== 'undefined' &&
      !!league &&
      typeof window.saveGameToString === 'function'
    );
  }

  function saveNow() {
    clearTimeout(idleTimer);
    if (!canSave()) return;
    var data;
    try {
      data = window.saveGameToString();
    } catch (e) {
      return;
    }
    var record = {
      data: data,
      savedAt: Date.now(),
      simYear: window.simYear || 1,
      week: typeof currentWeekIndex !== 'undefined' ? currentWeekIndex : 0,
    };
    openDb()
      .then(function (db) {
        db.transaction(STORE, 'readwrite').objectStore(STORE).put(record, KEY);
      })
      .catch(function () {
        /* storage full or blocked: the game keeps running, save files still work */
      });
  }

  /* Later saves wait for the player to stop tapping and for the browser to be idle */
  var idleTimer = null;
  function saveSoon(ms) {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(saveNow, { timeout: 4000 });
      else saveNow();
    }, ms);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') saveNow();
  });
  window.addEventListener('pagehide', saveNow);
  document.addEventListener(
    'click',
    function () {
      saveSoon(IDLE_MS);
    },
    true,
  );

  var origWeekResults = window.renderWeekResults;
  window.renderWeekResults = function () {
    var out = typeof origWeekResults === 'function' ? origWeekResults.apply(this, arguments) : undefined;
    saveSoon(1500);
    return out;
  };

  var origStartNew = window._doStartNewGame;
  if (typeof origStartNew === 'function') {
    window._doStartNewGame = function () {
      settingUp = true;
      return origStartNew.apply(this, arguments);
    };
  }
  var origSaveCoach = window.saveNewCoach;
  if (typeof origSaveCoach === 'function') {
    window.saveNewCoach = function () {
      var out = origSaveCoach.apply(this, arguments);
      if (window._gameStarted) {
        settingUp = false;
        saveSoon(1000);
      }
      return out;
    };
  }

  function stillOnHomeScreen() {
    var panel = document.getElementById('homeDashboard');
    return !window._gameStarted && !!panel && String(panel.innerHTML).indexOf('home-splash') !== -1;
  }

  /* On open: go straight back into the saved franchise */
  window.addEventListener('DOMContentLoaded', function () {
    /* the home screen draws at 500 ms; resume once it is up */
    setTimeout(function () {
      readSaved()
        .then(function (rec) {
          if (!rec || !rec.data || !stillOnHomeScreen()) return;
          try {
            if (window.loadGameFromString(rec.data) && typeof window.showToast === 'function') {
              window.showToast('Picked up where you left off', true);
            }
          } catch (e) {
            /* A copy this version can't read may have half-replaced the game before
               failing. Set it aside (kept, not deleted) and reopen on a clean home screen. */
            return setAside(rec).then(function () {
              location.replace(location.pathname + location.hash);
            });
          }
        })
        .catch(function () {})
        .then(function () {
          ready = true;
        });
    }, 600);
  });

  /* Move a copy that failed to load out of the way so the next open starts clean */
  function setAside(rec) {
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          var tx = db.transaction(STORE, 'readwrite');
          var store = tx.objectStore(STORE);
          store.put(rec, 'unreadable');
          store.delete(KEY);
          tx.oncomplete =
            tx.onerror =
            tx.onabort =
              function () {
                resolve();
              };
        });
      })
      .catch(function () {});
  }

  /* For the save screen or tests: drop the browser copy */
  window.clearAutosave = function () {
    return openDb().then(function (db) {
      db.transaction(STORE, 'readwrite').objectStore(STORE).delete(KEY);
    });
  };
})();
