/* ============================================================================
 * auth-status.js — site-wide auth-status pill + sign-in recorder
 *
 * [2026-07-25] THIS FILE NOW OWNS THE `logins` COLLECTION.
 * ------------------------------------------------------------------------
 * The admin panel's Login History tab reads logins/{autoId} = {email, page,
 * timestamp}. Nothing had written that collection since 2026-03-09 — the write
 * lived in whatever ran before the ct-tracker/auth-status split, and when the
 * engagement pipeline replaced it the sign-in half was never carried across.
 * ct-tracker.js measures ENGAGEMENT (page views, active time, sessions) and
 * deliberately sends no identity — only an ID token the function exchanges
 * server-side — so it is the wrong place for an email-keyed audit trail.
 *
 * This file is the right place: it already runs on every gated page, already
 * subscribes to onAuthStateChanged, and already knows the email. See
 * recordLogin() for the dedupe rule — onAuthStateChanged fires on EVERY page
 * load for a persisted session, so an unguarded write would log a "sign-in"
 * per page view and the collection would be page views wearing the wrong name.
 *
 * REQUIRES a Firestore rule allowing authenticated create on /logins. Without
 * it every write fails permission-denied — caught and logged, never fatal.
 *
 * It ALSO stamps users/{uid}.lastLoginAt on the same event, which needs
 * 'lastLoginAt' in the owner-update allowlist on users/{uid}. That write is
 * strictly best-effort: see touchLastLogin() for why it's a separate concern
 * from the audit row and why it can't use setDoc({merge:true}).
 * ------------------------------------------------------------------------
 *
 * A small fixed top-right "email · Sign out" / "Sign in" control, mirroring
 * bts.html's user-pill, so login state is visible and switchable from any page
 * it's included on. Extracted from feature-flags.js (2026-06-02) to keep the
 * access-control core free of presentation code — this is pure UI.
 *
 * INCLUSION CONTROLS PLACEMENT. The widget renders on whatever page loads this
 * script. The 7-G deploy-tool injection stamps it onto the gated surface; add
 * a plain <script src="/auth-status.js"></script> to any exception page (e.g.
 * index.html) that should also show it.
 *
 * Self-contained:
 *   - Reuses window.CTFeatureFlags.firebaseReady when present (gated pages);
 *     otherwise inits its own Firebase app (getApps-guarded, same project) so
 *     it works standalone on pages that don't load feature-flags.js.
 *   - Injects its own scoped styles; hardcodes the typewriter palette so it
 *     never depends on the host page's CSS variables.
 *   - Skips if the page already has its own #userPill (bts) — no double pill.
 *   - Opt out on any page with `window.CT_NO_AUTH_WIDGET = true`.
 * ========================================================================== */
(function () {
  'use strict';

  // [2026-07-25] Re-entry guard only. The three checks that used to live here
  // as bare `return`s (CT_NO_AUTH_WIDGET, an existing #userPill, an already-
  // mounted #ct-auth-status) all decide whether to draw the PILL — and they
  // now gate rendering alone, in shouldRenderPill(). They must not gate the
  // sign-in recorder: bts.html has its own #userPill, so under the old
  // structure this script bailed out entirely there and every bts sign-in
  // would have gone unrecorded. Suppressing a UI widget is not a request to
  // stop keeping the audit trail.
  //
  // A second benefit of moving them: they now run after the body exists.
  // getElementById('userPill') at script-eval time returns null for a
  // <head>-loaded script no matter what the page contains, so the "page has
  // its own pill" check only ever worked by accident of load position.
  if (window.__ctAuthStatusLoaded) return;
  window.__ctAuthStatusLoaded = true;

  function shouldRenderPill() {
    if (window.CT_NO_AUTH_WIDGET) return false;
    if (document.getElementById('userPill')) return false;  // page has its own (bts)
    return true;
  }

  var SDK = 'https://www.gstatic.com/firebasejs/13.0.0/';
  var FIREBASE_CONFIG = {
    apiKey: 'AIzaSyBnfn9hK0y-p6nvIZ_AwoJnWD7DfDuIQd4',
    authDomain: 'hitwicket-cba02.firebaseapp.com',
    projectId: 'hitwicket-cba02',
    storageBucket: 'hitwicket-cba02.firebasestorage.app',
    messagingSenderId: '196915483829',
    appId: '1:196915483829:web:071c47af79914aec88dafc'
  };

  // Resolve the Firebase app: reuse feature-flags.js's if it's on the page,
  // else init our own (getApps-guarded, so it coexists with any other init).
  async function resolveApp() {
    if (window.CTFeatureFlags && window.CTFeatureFlags.firebaseReady) {
      return window.CTFeatureFlags.firebaseReady;
    }
    var m = await import(SDK + 'firebase-app.js');
    return m.getApps().length ? m.getApp() : m.initializeApp(FIREBASE_CONFIG);
  }

  function injectStyles() {
    if (document.getElementById('ct-auth-status-style')) return;
    var st = document.createElement('style');
    st.id = 'ct-auth-status-style';
    st.textContent =
      '#ct-auth-status{position:fixed;top:14px;right:18px;z-index:9999;' +
      "font-family:'Special Elite','Courier New',monospace;font-size:16px;color:#1a1612;" +
      'display:flex;gap:10px;align-items:center;background:rgba(250,245,233,0.92);' +
      'padding:6px 10px;border-radius:3px}' +
      '#ct-auth-status a,#ct-auth-status button{font-family:inherit;font-size:13px;' +
      'letter-spacing:0.15em;text-transform:uppercase;padding:5px 12px;border-radius:2px;' +
      'border:1px solid #c9bda5;color:#1a1612;background:none;cursor:pointer;text-decoration:none}' +
      '#ct-auth-status a:hover,#ct-auth-status button:hover{background:#1a1612;color:#faf5e9;border-color:#1a1612}' +
      // [2026-12-08] The label switches between email and Grass Bank name.
      '#ct-auth-status .ct-name-toggle{cursor:pointer;border-bottom:1px dotted #c9bda5}' +
      // [2026-12-12, IJ] "My account" on its own line under the pill: a
      // plain text link, so it doesn't read as a second button.
      '#ct-auth-status{flex-wrap:wrap;justify-content:flex-end}' +
      '#ct-auth-status a.ct-mysub{flex-basis:100%;text-align:right;border:0;padding:0 2px;font-size:11px;' +
      'letter-spacing:0.12em;text-decoration:underline;text-underline-offset:3px}' +
      '#ct-auth-status a.ct-mysub:hover{background:none;color:#8b1a1a}' +
      // [2026-11-26, IJ] On phones the fixed pill sat over the content as the
      // reader scrolled (over table rows on the stats pages). Below 760px it
      // becomes a small line at the very top of the page that scrolls away
      // with everything else, and a long email is shortened to fit.
      // [2026-11-26] Also on any touchscreen (pointer: coarse), whatever its
      // width: a phone held sideways, a large phone or a foldable can be
      // wider than 760px and still had the fixed box over the content.
      '@media (max-width:760px), (pointer:coarse){' +
        '#ct-auth-status{position:static;width:100%;box-sizing:border-box;justify-content:flex-end;' +
        'align-self:stretch;background:transparent;padding:6px 10px 2px;gap:8px;font-size:12px;border-radius:0}' +
        '#ct-auth-status span{max-width:55vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '#ct-auth-status a,#ct-auth-status button{font-size:10px;letter-spacing:0.1em;padding:3px 8px}' +
        '#ct-auth-status a.ct-mysub{font-size:10px;padding:0 2px}' +
      '}';
    document.head.appendChild(st);
  }

  function mount() {
    var el = document.getElementById('ct-auth-status');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ct-auth-status';
      // First in the page, so on phones (where it is not fixed) it sits at
      // the top rather than under the footer. Fixed on wider screens, where
      // its place in the page makes no difference.
      document.body.insertBefore(el, document.body.firstChild);
    }
    return el;
  }

  /* ----------------------------------------------------------------------
   * EMAIL / GRASS BANK NAME SWITCH  (2026-12-08, IJ, after a support request)
   *
   * Tapping the pill's label switches it between the reader's email and their
   * Grass Bank name (users/{uid}.displayName, owner-read). The email stays the
   * default. Only the CHOICE is remembered, per browser, in localStorage
   * ('ct_pill_label' = 'name'); the name itself is never stored, so a rename
   * shows on the next page and a different account on the same browser never
   * sees the last one's name. No name (older account) = no switch.
   * Set with textContent only, like the email; never innerHTML.
   * -------------------------------------------------------------------- */
  var PILL_PREF_KEY = 'ct_pill_label';
  function pillPrefIsName() {
    try { return localStorage.getItem(PILL_PREF_KEY) === 'name'; } catch (e) { return false; }
  }
  function setPillPref(isName) {
    try {
      if (isName) localStorage.setItem(PILL_PREF_KEY, 'name');
      else localStorage.removeItem(PILL_PREF_KEY);
    } catch (e) { /* private mode etc.: the switch still works on this page */ }
  }
  function wireNameToggle(span, user) {
    var email = user.email || '(signed in)';
    resolveApp().then(function (app) {
      return loadFirestore().then(function (fs) {
        return fs.getDoc(fs.doc(fs.getFirestore(app), 'users', user.uid));
      });
    }).then(function (snap) {
      var name = snap && snap.exists() ? String(snap.data().displayName || '') : '';
      if (!name || !span.isConnected) return;
      var showName = pillPrefIsName();
      function paint() {
        span.textContent = showName ? name : email;
        span.title = showName ? 'Your Grass Bank name. Tap to show your email.'
                              : 'Tap to show your Grass Bank name.';
      }
      span.className = 'ct-name-toggle';
      span.setAttribute('role', 'button');
      span.tabIndex = 0;
      function flip() { showName = !showName; setPillPref(showName); paint(); }
      span.addEventListener('click', flip);
      span.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
      });
      paint();
    }).catch(function (e) {
      console.debug('[auth-status] name switch unavailable:', (e && e.code) || e);
    });
  }

  function render(user, auth, signOut) {
    var el = mount();
    el.textContent = '';                                  // clear; never innerHTML w/ user data
    if (user) {
      var span = document.createElement('span');
      span.textContent = user.email || '(signed in)';
      wireNameToggle(span, user);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Sign out';
      btn.addEventListener('click', function () {
        // [2026-06-04] Sign-out lands on the homepage ('/'), not a reload of
        // the current page. Rationale: reloading a PAID page post-sign-out
        // bounced the user to the login screen (correct gating, hostile UX —
        // it reads like an error). '/' is deliberately not '/stories.html':
        // the root always means "the homepage, whatever that is today," so
        // this survives stories.html becoming the index at launch with zero
        // rework. location.replace so Back doesn't return to a gated page
        // as a ghost.
        // [2026-07-25] Clear the sign-in marker synchronously, here, as well as
        // in the onAuthStateChanged(null) branch. The navigation below can win
        // the race against that callback, and a marker that survives a sign-out
        // would suppress the NEXT sign-in's log entry for up to 30 minutes.
        markerClear();
        signOut(auth).then(function () { location.replace('/'); })
                     .catch(function () { location.replace('/'); });
      });
      el.appendChild(span);
      el.appendChild(btn);
      // [2026-12-12, IJ] A direct way to My account (subscribed.html), under
      // the pill, except on that page itself. "My account" rather than "My
      // subscription": most signed-in readers have a free account.
      if (!/^\/subscribed(\.html)?$/.test(location.pathname)) {
        var mine = document.createElement('a');
        mine.className = 'ct-mysub';
        mine.href = '/subscribed.html';
        mine.textContent = 'My account';
        el.appendChild(mine);
      }
    } else {
      var a = document.createElement('a');
      a.textContent = 'Sign in';
      a.href = '/login.html?returnUrl=' + encodeURIComponent(location.pathname + location.search + location.hash);
      el.appendChild(a);
    }
  }

  /* ══════════════════════════════════════════════════════════════════════
   * SIGN-IN RECORDER — writes logins/{autoId} = {email, page, timestamp}
   * ══════════════════════════════════════════════════════════════════════
   * THE DEDUPE RULE IS THE WHOLE DESIGN. onAuthStateChanged does not mean
   * "this user just signed in" — it fires on every page load for an already-
   * persisted session, and again on token refresh. Writing on each emission
   * would produce one doc per page view, i.e. a page-view log mislabelled as a
   * login log, which is a worse failure than the empty collection we started
   * with because it looks plausible.
   *
   * What counts as a new sign-in, then, is decided against a localStorage
   * marker holding {uid, ts}:
   *
   *   uid differs from the marker  → a different person, or a real sign-in
   *                                  after a sign-out cleared it. RECORD.
   *   marker older than RELOGIN_WINDOW_MS → the previous visit ended and a new
   *                                  one began. RECORD. The window matches
   *                                  ct-tracker.js's 30-minute SESSION_TIMEOUT
   *                                  on purpose, so "sessions" in the analytics
   *                                  tab and "sign-ins" here divide time the
   *                                  same way and the two tabs stay comparable.
   *   otherwise                    → same person, same visit. SKIP.
   *
   * localStorage, not sessionStorage: sessionStorage is per-TAB, so opening
   * three articles in three tabs would log three sign-ins for one person on one
   * visit. The marker must be shared across tabs of the same browser profile.
   *
   * Sign-out clears the marker, so signing out and back in always records —
   * that IS a new sign-in however fast it happens.
   *
   * The marker is refreshed on every emission within the window (a rolling
   * touch, same as the tracker's touchSession) so a long reading session never
   * accumulates a spurious second entry at the 30-minute mark.
   *
   * Failure is always silent-but-logged. A missing Firestore rule, an offline
   * device, a blocked SDK — none of it may break the page or the pill.
   */
  var LOGIN_MARKER_KEY   = 'ct_login_marker';
  var RELOGIN_WINDOW_MS  = 30 * 60 * 1000;   // matches ct-tracker.js SESSION_TIMEOUT

  function markerGet() {
    try {
      var raw = localStorage.getItem(LOGIN_MARKER_KEY);
      if (!raw) return null;
      var m = JSON.parse(raw);
      return (m && m.uid) ? m : null;
    } catch (e) { return null; }   // corrupt or storage-denied → treat as absent
  }
  function markerSet(uid) {
    try { localStorage.setItem(LOGIN_MARKER_KEY, JSON.stringify({ uid: uid, ts: Date.now() })); }
    catch (e) {}
  }
  function markerClear() {
    try { localStorage.removeItem(LOGIN_MARKER_KEY); } catch (e) {}
  }

  // Decide, and refresh the marker as a side effect. Returns true exactly once
  // per sign-in as defined above.
  function isNewSignIn(uid) {
    var m = markerGet();
    var fresh = !m || m.uid !== uid || (Date.now() - (m.ts || 0)) > RELOGIN_WINDOW_MS;
    markerSet(uid);        // rolling touch on every emission, new or not
    return fresh;
  }

  // Firestore is imported lazily and ONLY when there is something to write, so
  // a signed-out visitor — or a signed-in one mid-visit — never pays for the
  // module. Cached because the marker can go stale mid-page on a long visit.
  var fsModPromise = null;
  function loadFirestore() {
    if (!fsModPromise) fsModPromise = import(SDK + 'firebase-firestore.js');
    return fsModPromise;
  }

  /* ----------------------------------------------------------------------
   * touchLastLogin — stamps users/{uid}.lastLoginAt on the same sign-in.
   *
   * WHY BOTH THIS AND THE logins ROW. They answer different questions and
   * scale differently:
   *   logins/{autoId}  — append-only audit trail. One doc per sign-in,
   *                      grows forever. Answers "when, and from what page",
   *                      for one account under investigation.
   *   users/{uid}.lastLoginAt — current state. One value per user,
   *                      overwritten. Answers "which accounts have gone
   *                      dormant" across the whole base without reading the
   *                      trail at all. At 10k subscribers a dormancy report
   *                      off the trail would mean scanning every row ever
   *                      written; off this field it's one doc per user.
   * Written now, while the base is small, so that reporting built later has
   * real history instead of starting from the day it ships.
   *
   * updateDoc, NOT setDoc({merge:true}). A merge-write against a missing doc
   * is a CREATE as far as rules are concerned, and the create rule on
   * users/{uid} requires hasOnly(['email','emailKey','displayName',
   * 'createdAt']) — a merge carrying only lastLoginAt is denied. Worse, if
   * that rule were ever loosened, a merge would conjure a users doc with no
   * email, and other rules join against that doc. So: update only, and if
   * there's no doc, there's no doc.
   *
   * That not-found case is REAL, not theoretical: accounts created before
   * the users collection existed (2026-05-15) have an Auth record and no
   * profile doc. They will never get a lastLoginAt from this path. Any
   * dormancy report must therefore treat a MISSING lastLoginAt as "unknown",
   * not as "never signed in" — the two look identical here and are not the
   * same thing. A backfill would need a Cloud Function, which is out of
   * scope for a client-side stamp.
   *
   * Failure is logged at debug level and otherwise ignored. This is a
   * nice-to-have riding along with the audit write; it must never be able to
   * clear the marker (that would re-record the login row on the next
   * emission and duplicate the trail) and must never surface to the reader.
   * -------------------------------------------------------------------- */
  function touchLastLogin(fs, app, user) {
    try {
      return fs.updateDoc(
        fs.doc(fs.getFirestore(app), 'users', user.uid),
        { lastLoginAt: fs.serverTimestamp() }   // rule pins this to request.time;
                                                // any client-chosen value is denied
      ).catch(function (e) {
        var code = (e && e.code) || '';
        if (code === 'not-found') return;       // pre-2026-05-15 account, no profile doc
        console.debug('[auth-status] lastLoginAt not stamped:', code || e);
      });
    } catch (e) { /* SDK shape changed; the audit row still went in */ }
  }

  function recordLogin(app, user) {
    if (!user || !user.email) return;              // anonymous or emailless: nothing to key on
    if (!isNewSignIn(user.uid)) return;
    loadFirestore().then(function (fs) {
      // Field names and shape are fixed by the existing 71 documents and by
      // admin.html's reader — {email, page, timestamp}. Do not "improve" them
      // without migrating the historical docs; the table would go half-blank.
      // `page` is pathname only: no query string, so a returnUrl or a UTM tag
      // can never smuggle another user's address into the audit trail.
      return fs.addDoc(fs.collection(fs.getFirestore(app), 'logins'), {
        email: String(user.email).toLowerCase(),
        page: location.pathname,
        timestamp: fs.serverTimestamp()           // server clock: a device with a
                                                  // wrong date can't reorder the log
      }).then(function (ref) {
        // Deliberately AFTER the audit write and deliberately not awaited into
        // the outer catch: the trail is the thing that matters, and a failure
        // to stamp the profile must not be reported as "sign-in not recorded"
        // when the sign-in was, in fact, recorded.
        touchLastLogin(fs, app, user);
        return ref;
      });
    }).catch(function (e) {
      // Most likely cause by far is a missing/narrow Firestore rule on /logins.
      // Say so explicitly — a bare permission-denied here sent the last
      // investigation looking at the tracker for four months.
      console.warn('[auth-status] sign-in not recorded (check the Firestore rule on /logins):',
                   (e && (e.code || e.message)) || e);
      markerClear();   // let the next emission retry rather than silently skipping
                       // for 30 minutes on a transient failure
    });
  }

  (async function init() {
    var app;
    try { app = await resolveApp(); } catch (e) { return; }
    var authMod = await import(SDK + 'firebase-auth.js');
    var auth = authMod.getAuth(app);

    var wantPill = shouldRenderPill();
    if (wantPill) injectStyles();
    function start() {
      authMod.onAuthStateChanged(auth, function (user) {
        // Record first: rendering touches the DOM and could in principle throw
        // on a hostile page, and losing the pill is cheaper than losing the log.
        if (user) recordLogin(app, user);
        else markerClear();      // signed out — re-arm so the next sign-in records
        if (wantPill) render(user, auth, authMod.signOut);
      });
    }
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });
  })();
})();
