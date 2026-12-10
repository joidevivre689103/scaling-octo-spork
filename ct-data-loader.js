/* ============================================================================
 * ct-data-loader.js  —  The Grass Bank shared derived-data loader (Phase 3, §3)
 * ----------------------------------------------------------------------------
 * Replaces the public, unauthenticated data path
 *     fetch('data.json.gz')  +  manual DecompressionStream      (countries.html)
 *     <script src="data.js">                                    (other stats pages)
 * with an authenticated call to the serveDerivedData Cloud Function, so the
 * proprietary dataset is no longer wholesale-downloadable.
 *
 * Public API (window.CTData):
 *     await CTData.load('data')      -> full dataset D    (derived/data.json.gz)
 *     await CTData.load('ratings')   -> sim ratings       (derived/sim_ratings.json.gz)
 *     await CTData.load('model')     -> sim model SETTINGS only (derived/sim_model.json.gz;
 *                                       the win/draw coefficients are withheld server-side)
 *     await CTData.simulate({...})   -> run the match model on the server (simulateMatch)
 *     CTData.clearCache(['data'])    -> drop cached copy/copies (default: all)
 *
 * Progress bar (2026-11-01; made more prominent 2026-11-16): every load() shows
 * a 5px bar across the top of the window, unless it finishes inside
 * SHOW_DELAY_MS (a warm cache usually does, so nothing flashes); a load still
 * running at CARD_DELAY_MS also gets a centred "Loading the stats · 42%" card,
 * with a "Nearly there" line after SLOW_MS. The download
 * share is real when serveDerivedData sends X-CT-Raw-Length; without it the
 * bar eases forward on its own. Opt out with CTData.load(f, { progress: false }).
 *
 * App Check retry (2026-11-23): if serveDerivedData or simulateMatch refuses a
 * request with 403 'app-check', the loader waits for the App Check token and
 * tries ONCE more. Found from two alerts for a reader on a slow connection:
 * the first request of a session went out before the Turnstile token was ready
 * and was refused, and the token arrived seconds later. With no token on the
 * second try there is no second request, so a script is still refused.
 *
 * Requires (already provided by feature-flags.js / prelaunch-guard.js on every
 * gated page): an initialised Firebase compat app + auth, AND a signed-in user
 * holding the `derivedData` entitlement (paid / beta / admin). On a public or
 * anonymous page the endpoint 401s by design -- gate the page first.
 *
 * Contract source: functions/serveDerivedData.js (confirmed 2026-06-11).
 * PARITY: the server runs requireAccessServer (a port of client requireAccess)
 * for feature `derivedData`. This file does NOT make access decisions -- it only
 * carries the token. Keep "who gets the data" in featureGates, mirrored server-side.
 * ========================================================================== */
(function () {
  'use strict';

  var ENDPOINT = 'https://us-west1-hitwicket-cba02.cloudfunctions.net/serveDerivedData';

  // Client-side mirror of the server's ?file= allowlist -- fail fast before a
  // round-trip, and a reminder to keep the two lists in lockstep (PARITY).
  var ALLOWED = { data: 1, ratings: 1, model: 1, h2h: 1, h2h_tests: 1, pressure: 1, wtc: 1, ratings_asof: 1 };   // pressure: every over since 2001, for compare.html's Maidens and wickets (2026-12-10)   // h2h_tests: the same pairs Test by Test, for the 1 Against X years filter (2026-12-05)   // ratings_asof: simulations.html What-If Replay, players as they stood before the Test (2026-11-03)   // h2h: compare.html 1 Against X; wtc: wtc.html paid sections (both 2026-10-27)

  // Pages run the MODULAR Firebase SDK (13.0.0) -- there is no compat `firebase`
  // global. feature-flags.js owns init and exposes window.CTFeatureFlags.firebaseReady
  // (-> the FirebaseApp). We reach auth via getAuth(app), which is idempotent per app,
  // so we share the exact same instance (and persisted session) the bootstrap uses.
  // Must stay pinned to the SAME version as feature-flags.js (cross-version SDK objects
  // fail type-checks).
  var FB_AUTH_URL = 'https://www.gstatic.com/firebasejs/13.0.0/firebase-auth.js';

  var AUTH_WAIT_MS       = 8000;   // wait this long for auth state to resolve
  var REQUEST_TIMEOUT_MS = 30000;  // generous: first call may hit a cold start (minInstances:0)

  var mem = {};            // in-page cache: file -> parsed object (lives for one page load)

  function CTDataError(code, message, extra) {
    var e = new Error(message || code);
    e.name = 'CTDataError';
    e.code = code;
    if (extra) { e.status = extra.status; e.reason = extra.reason; e.retryAfter = extra.retryAfter; }
    return e;
  }

  /* --- auth ----------------------------------------------------------------
   * Modular SDK: get the app from feature-flags.js's firebaseReady, then
   * getAuth(app) (idempotent -> same instance the bootstrap uses). Page IIFEs
   * (e.g. countries.html's initH2HFromPipeline) can fire before the bootstrap
   * has settled auth, so we wait for the first non-null onAuthStateChanged
   * emission rather than reading currentUser once (it's synchronously null
   * before a persisted session rehydrates). A genuinely anonymous page times
   * out with a clear 'no-user' error. */
  var _authReady = null;
  function getAuthCtx() {
    if (_authReady) return _authReady;
    _authReady = (function () {
      var ff = window.CTFeatureFlags;
      if (!ff || !ff.firebaseReady) {
        return Promise.reject(CTDataError('no-firebase',
          'window.CTFeatureFlags.firebaseReady not found -- load feature-flags.js before ct-data-loader.js.'));
      }
      return Promise.all([ff.firebaseReady, import(FB_AUTH_URL)]).then(function (r) {
        var app = r[0], mod = r[1];
        return { auth: mod.getAuth(app), onAuthStateChanged: mod.onAuthStateChanged };
      });
    })();
    // don't cache a rejection (e.g. transient import failure) -- let it retry
    _authReady.catch(function () { _authReady = null; });
    return _authReady;
  }

  function waitForUser() {
    return getAuthCtx().then(function (ctx) {
      return new Promise(function (resolve, reject) {
        if (ctx.auth.currentUser) return resolve(ctx.auth.currentUser);
        var done = false;
        var unsub = ctx.onAuthStateChanged(ctx.auth, function (u) {
          if (done || !u) return;          // ignore the initial null fire; wait for a user or timeout
          done = true; unsub(); resolve(u);
        });
        setTimeout(function () {
          if (done) return;
          done = true; try { unsub(); } catch (_) {}
          reject(CTDataError('no-user',
            'No signed-in user -- this page must be gated (requireAccess) before loading derived data.'));
        }, AUTH_WAIT_MS);
      });
    });
  }

  function getToken(force) {
    return waitForUser().then(function (u) { return u.getIdToken(!!force); });
  }

  /* --- cross-page cache (sessionStorage; the function sends Cache-Control:
   * no-store, so without this every stats-page navigation re-runs the full
   * auth + function round-trip). The plain `data` object (~6.7 MB as JSON)
   * overflows the ~5 MB quota, so where the browser supports Compression
   * Streams we cache a gzip+base64 copy (~1.7 MB) under a separate `ctdz:` key
   * -- small enough to persist across navigations within the session.
   * ratings/model are tiny and cache the same way. Without Compression Streams
   * (or if even the compressed copy overflows) we fall back to plain JSON,
   * which overflows for `data` and is silently skipped -- i.e. exactly the old
   * behaviour, so there is no regression. Reads and writes are async because
   * (de)compression streams.
   *
   * Exposure: the cached copy is origin-scoped, readable only by same-origin JS
   * (which already holds the parsed object in memory), is never sent anywhere,
   * and dies when the tab closes -- the same trust boundary as the live `D`
   * object, NOT persistent on-disk storage. See td-derived-data-loader.
   * Freshness: every cross-page load REVALIDATES the cached copy with a
   * conditional GET (If-None-Match against the server's ETag), so a mid-session
   * pipeline publish is picked up on the next load automatically -- no
   * clearCache and no stale data. A 304 means "unchanged, reuse cache" and
   * carries no body, so the full ~1.4 MB download happens only when the data
   * actually changed. */
  var SS_KEY    = 'ctd:';    // plain-JSON entries (fallback / older browsers)
  var SS_GZ_KEY = 'ctdz:';   // gzip+base64 entries (the default when supported)
  var SS_VER_KEY = 'ctver:'; // ETag (version token) of the cached body, per file
  var HAS_CS = (typeof CompressionStream === 'function' &&
                typeof DecompressionStream === 'function' &&
                typeof Response === 'function' &&
                typeof TextEncoder === 'function');

  function ssKey(file)   { return SS_KEY + file; }
  function ssGzKey(file) { return SS_GZ_KEY + file; }
  function ssVerKey(file) { return SS_VER_KEY + file; }

  // The ETag the server returned for the currently-cached body. Sent back as
  // If-None-Match so the server can answer 304 when nothing has changed.
  function ssGetVer(file) {
    try { return sessionStorage.getItem(ssVerKey(file)) || null; } catch (_) { return null; }
  }
  function ssSetVer(file, etag) {
    try { sessionStorage.setItem(ssVerKey(file), etag); } catch (_) {}
  }
  function ssClearVer(file) {
    try { sessionStorage.removeItem(ssVerKey(file)); } catch (_) {}
  }

  // Uint8Array <-> base64, chunked to dodge call-stack / arg-length limits.
  function bytesToB64(bytes) {
    var CH = 0x8000, bin = '';
    for (var i = 0; i < bytes.length; i += CH) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    }
    return btoa(bin);
  }
  function b64ToBytes(b64) {
    var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // string -> gzipped bytes (Promise<Uint8Array>)
  function gzipString(str) {
    var cs = new CompressionStream('gzip');
    var w  = cs.writable.getWriter();
    w.write(new TextEncoder().encode(str)); w.close();
    return new Response(cs.readable).arrayBuffer().then(function (buf) {
      return new Uint8Array(buf);
    });
  }
  // gzipped bytes -> string (Promise<string>)
  function gunzipBytes(bytes) {
    var ds = new DecompressionStream('gzip');
    var w  = ds.writable.getWriter();
    w.write(bytes); w.close();
    return new Response(ds.readable).text();
  }

  /* Read the cross-page cache. ALWAYS returns a Promise<object|null>. Tries the
   * compressed entry first, then a plain entry; a corrupt / un-parseable entry
   * resolves to null (treated as a clean miss -> a fresh fetch). */
  function ssGet(file) {
    if (HAS_CS) {
      var gz = null;
      try { gz = sessionStorage.getItem(ssGzKey(file)); } catch (_) {}
      if (gz) {
        return gunzipBytes(b64ToBytes(gz))
          .then(function (txt) { return JSON.parse(txt); })
          .catch(function () { return null; });
      }
    }
    var raw = null;
    try { raw = sessionStorage.getItem(ssKey(file)); } catch (_) {}
    try { return Promise.resolve(raw ? JSON.parse(raw) : null); }
    catch (_) { return Promise.resolve(null); }
  }

  /* Write the cross-page cache. Fire-and-forget: never blocks load() and never
   * throws to the caller. Compresses when supported (so the big `data` file
   * fits); otherwise stores plain JSON (which overflows for `data` and is
   * skipped). Writes ONE representation and clears the other, so a stale plain
   * copy can't shadow a fresh compressed one (or vice-versa). */
  function ssSet(file, obj) {
    var json;
    try { json = JSON.stringify(obj); } catch (_) { return; }
    if (HAS_CS) {
      gzipString(json).then(function (bytes) {
        try {
          sessionStorage.setItem(ssGzKey(file), bytesToB64(bytes));
          try { sessionStorage.removeItem(ssKey(file)); } catch (_) {}
        } catch (_) { /* quota / private mode -> skip cross-page cache */ }
      }).catch(function () { /* compression failed at runtime -> skip */ });
      return;
    }
    try {
      sessionStorage.setItem(ssKey(file), json);
      try { sessionStorage.removeItem(ssGzKey(file)); } catch (_) {}
    } catch (_) { /* quota or private mode -> skip */ }
  }

  /* --- network -------------------------------------------------------------- */

  /* App Check (item 1a): resolve to a token or null. ct-appcheck.js is optional —
   * if it is not on the page, or it could not mint, we send the request without
   * the header. In monitoring mode that is the correct trade: the request is
   * logged as unattested, the reader still gets their page. NEVER let this
   * reject; a token problem must not become a data-loading problem. */
  function appCheckToken() {
    try {
      if (!window.CTAppCheck || typeof window.CTAppCheck.token !== 'function') {
        return Promise.resolve(null);
      }
      return window.CTAppCheck.token().catch(function () { return null; });
    } catch (_) { return Promise.resolve(null); }
  }

  function doFetch(file, token, etag) {
    return appCheckToken().then(function (acToken) {
      return doFetchWithTokens(file, token, etag, acToken);
    });
  }

  function doFetchWithTokens(file, token, etag, acToken) {
    var ctrl  = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, REQUEST_TIMEOUT_MS) : null;

    var headers = { 'Authorization': 'Bearer ' + token, 'Accept': 'application/json' };
    // Conditional GET: if we hold a version token for a cached copy, ask the
    // server to confirm it. Server replies 304 (unchanged) or 200 (fresh body).
    if (etag) headers['If-None-Match'] = etag;
    // App Check attestation. NB: adding a header to a cross-origin request adds
    // it to the preflight's Access-Control-Request-Headers, so serveDerivedData
    // MUST list x-firebase-appcheck in Access-Control-Allow-Headers or every
    // request fails at the preflight. Server change ships first.
    if (acToken) headers['X-Firebase-AppCheck'] = acToken;

    return fetch(ENDPOINT + '?file=' + encodeURIComponent(file), {
      method: 'GET',
      headers: headers,
      cache: 'no-store',  // we run our own validation; don't let the HTTP cache turn a 304 into a silent 200
      signal: ctrl ? ctrl.signal : undefined
      // No credentials: the token rides in the header. Sending Authorization
      // (and If-None-Match) triggers a CORS preflight, which serveDerivedData answers (204).
    }).then(
      function (resp) { if (timer) clearTimeout(timer); return resp; },
      function (err)  {
        if (timer) clearTimeout(timer);
        if (err && err.name === 'AbortError') {
          throw CTDataError('timeout', 'serveDerivedData timed out (possible cold start).');
        }
        // A failed fetch with no status is almost always a CORS origin mismatch:
        // the function echoes Access-Control-Allow-Origin only for the hosts in
        // ALLOWED_ORIGINS in serveDerivedData.js (thegrassbank.com, its www.,
        // and the cricketimes.com hosts kept while that domain forwards). A page
        // served from *.web.app / a preview host passes auth then dies here.
        // Serve every migrated page from https://thegrassbank.com, or widen
        // ALLOWED_ORIGINS in the function.
        throw CTDataError('network',
          'serveDerivedData unreachable -- likely a CORS origin mismatch (this page must be served from https://thegrassbank.com).');
      }
    );
  }

  /* --- response handling + retry branches ----------------------------------- */
  /* Read a 200 body as JSON, reporting bytes to the progress bar as they
   * arrive. The browser has already inflated the gzip, so the bytes counted
   * here are the uncompressed JSON; X-CT-Raw-Length is the size of that same
   * uncompressed body (read by the server from the gzip trailer), which is what
   * makes the percentage honest. Falls back to resp.json() where streams are
   * missing. A connection that drops mid-body is reported as 'network', not
   * 'parse', so the panel says "try again" rather than blaming the data. */
  function readJson(resp, track) {
    var total = 0;
    try { total = parseInt(resp.headers.get('X-CT-Raw-Length'), 10) || 0; } catch (_) {}
    var canStream = track && resp.body && typeof resp.body.getReader === 'function' &&
                    typeof TextDecoder === 'function' && typeof Uint8Array === 'function';
    if (!canStream) {
      if (track) track.downloading(0);
      return resp.json().then(function (d) { if (track) track.preparing(); return d; }, function () {
        throw CTDataError('parse', 'serveDerivedData returned a body that was not valid JSON.');
      });
    }
    track.downloading(total);
    var reader = resp.body.getReader(), chunks = [], got = 0;
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) return;
        chunks.push(r.value); got += r.value.length;
        track.bytes(got);
        return pump();
      });
    }
    return pump().then(function () {
      track.preparing();
      var all = new Uint8Array(got), off = 0;
      for (var i = 0; i < chunks.length; i++) { all.set(chunks[i], off); off += chunks[i].length; }
      chunks = null;
      // Yield one frame so "Preparing" paints before the parse holds the thread.
      return new Promise(function (r) { setTimeout(r, 0); }).then(function () {
        try { return JSON.parse(new TextDecoder('utf-8').decode(all)); }
        catch (_) { throw CTDataError('parse', 'serveDerivedData returned a body that was not valid JSON.'); }
      });
    }, function (err) {
      if (err && err.name === 'CTDataError') throw err;
      if (err && err.name === 'AbortError') throw CTDataError('timeout', 'serveDerivedData timed out mid-download.');
      throw CTDataError('network', 'The connection dropped while the data was downloading.');
    });
  }

  function appCheckRefusal() {
    return CTDataError('forbidden', 'App Check could not verify this browser.',
      { status: 403, reason: 'app-check' });
  }

  function handle(file, resp, isRetry, track) {
    var s = resp.status;

    if (s === 304) {
      // Only reachable when we sent If-None-Match: our cached body is current.
      return Promise.resolve({ notModified: true });
    }
    if (s === 200) {
      // The function sets Content-Encoding: gzip, so the browser has already
      // inflated the body -- no DecompressionStream needed.
      // ETag is the version token for THIS body (exposed via CORS) -- store it
      // with the cache so the next load can revalidate cheaply.
      var newEtag = null;
      try { newEtag = resp.headers.get('ETag'); } catch (_) {}
      return readJson(resp, track).then(function (data) {
        return { data: data, etag: newEtag };
      });
    }
    if (s === 401 && !isRetry) {                 // stale/expired token -> force-refresh once, fetch unconditionally
      return getToken(true)
        .then(function (t) { return doFetch(file, t, null); })
        .then(function (r) { return handle(file, r, true, track); });
    }
    if (s === 502 && !isRetry) {                 // transient upstream -> one retry (unconditional)
      return getToken(false)
        .then(function (t) { return doFetch(file, t, null); })
        .then(function (r) { return handle(file, r, true, track); });
    }
    if (s === 403) {
      return resp.json().catch(function () { return {}; }).then(function (body) {
        // App Check refused this request (2026-11-23). In practice that means
        // the token was not ready yet, on the first page load of a session on a
        // slow connection, and the request went out with no header. The token
        // usually arrives a few seconds later, so retry ONCE when we have one.
        // If we still have no token, stop: a second unattested request would
        // just be refused again.
        if (body && body.reason === 'app-check' && !isRetry) {
          return appCheckToken().then(function (ac) {
            if (!ac) throw appCheckRefusal();
            return getToken(false)
              .then(function (t) { return doFetchWithTokens(file, t, null, ac); })
              .then(function (r) { return handle(file, r, true, track); });
          });
        }
        throw CTDataError('forbidden',
          'Access to derived data was denied (your plan does not include it).',
          { status: 403, reason: (body && body.reason) || 'paywall' });
      });
    }
    if (s === 429) {
      // Rate limited. UNREACHABLE TODAY -- nothing in serveDerivedData limits
      // requests (maxInstances:10 sheds load, it does not 429). Built now so
      // (1a) App Check and any future limiter have a branch to land on rather
      // than falling through to the generic 'http' code. Deliberately NO auto-
      // retry: sleeping for an unknown Retry-After inside load() would look
      // identical to a hang. The panel counts down and lets the reader retry.
      var ra = null;
      try { ra = resp.headers.get('Retry-After'); } catch (_) {}
      var secs = (ra && /^\d+$/.test(ra.trim())) ? parseInt(ra, 10) : null;   // HTTP-date form ignored on purpose
      throw CTDataError('rate-limited',
        'serveDerivedData is rate limiting this client.', { status: 429, retryAfter: secs });
    }
    if (s === 401) throw CTDataError('unauthorized', 'Authentication failed for serveDerivedData.', { status: 401 });
    if (s === 400) throw CTDataError('bad-file',    'serveDerivedData rejected the file parameter.', { status: 400 });
    if (s === 405) throw CTDataError('method',      'serveDerivedData requires GET.',                { status: 405 });
    if (s === 500) throw CTDataError('server',      'serveDerivedData failed (fail-closed).',        { status: 500 });
    if (s === 502) throw CTDataError('transient',   'serveDerivedData is temporarily unavailable -- please retry.', { status: 502 });
    throw CTDataError('http', 'serveDerivedData returned HTTP ' + s + '.', { status: s });
  }

  /* --- progress bar (2026-11-01) -------------------------------------------
   * One bar per page, shared by every load() in flight (simulations.html loads
   * three files at once): the bar shows their average. Each load moves through
   *   connecting -> requesting -> downloading -> preparing -> done
   * and each stage owns a slice of the bar. Inside a slice the bar either
   * tracks real bytes (downloading, when the server sent X-CT-Raw-Length) or
   * eases toward the top of the slice without reaching it, so a slow cold
   * start still shows movement and never claims to be finished early.
   * Fixed to the top of the window above everything (simulations' overlay is
   * z-index 9999), so it needs no mount point on any page. */
  /* 2026-11-16 (IJ: readers say pages load slowly -- were they seeing the bar?):
   * They weren't: the injected body{visibility:hidden} (ct-7g-hide) keeps the
   * page hidden until the access check passes, and the bar, a child of body,
   * was hidden with it -- a blank page for the whole check. Both elements now
   * set visibility:visible, which shows through a hidden body. Also:
   * the 3px bar and the small pill at the bottom were easy to miss, and on a
   * phone the pill sat behind the browser's toolbar. Now the top bar is 5px,
   * and a load still running after CARD_DELAY_MS shows a card in the middle of
   * the screen ("Loading the stats", its own bar, the %), with a "nearly there"
   * line once it has run SLOW_MS. Quick loads still show only the top bar. */
  var SHOW_DELAY_MS = 250, CARD_DELAY_MS = 700, SLOW_MS = 8000;
  var BAR_ID = 'ctd-progress', NOTE_ID = 'ctd-progress-note', BAR_STYLE_ID = 'ctd-progress-style';
  var BAR_CSS = [
    '#ctd-progress{position:fixed;top:0;left:0;right:0;height:5px;z-index:10001;pointer-events:none;visibility:visible;',
      'background:var(--accent-dim,rgba(139,37,0,.15));opacity:0;transition:opacity .25s}',
    '#ctd-progress.on{opacity:1}',
    '#ctd-progress>i{display:block;height:100%;width:100%;background:var(--accent,#8B2500);',
      'transform-origin:0 50%;transform:scaleX(0);transition:transform .2s linear}',
    '#ctd-progress-note{position:fixed;left:50%;top:42%;transform:translate(-50%,-50%);z-index:10001;',
      'pointer-events:none;visibility:visible;box-sizing:border-box;width:min(300px,calc(100vw - 48px));padding:18px 22px 16px;',
      'border-radius:14px;background:var(--surface,#fffdf8);border:1px solid var(--border,#e0dcd5);',
      'box-shadow:0 10px 40px rgba(0,0,0,.16);text-align:center;',
      'font-family:var(--font-body,Georgia,serif);color:var(--text,#222);opacity:0;transition:opacity .25s}',
    '#ctd-progress-note.on{opacity:1}',
    '#ctd-progress-note .t{display:block;font-size:17px;font-weight:600;margin-bottom:12px}',
    '#ctd-progress-note .m{display:block;height:8px;border-radius:999px;overflow:hidden;',
      'background:var(--accent-dim,rgba(139,37,0,.15))}',
    '#ctd-progress-note .m>i{display:block;height:100%;width:100%;border-radius:999px;',
      'background:var(--accent,#8B2500);transform-origin:0 50%;transform:scaleX(0);transition:transform .2s linear}',
    '#ctd-progress-note .p{display:block;margin-top:9px;font-size:14px;color:var(--text2,#555);',
      'font-variant-numeric:tabular-nums}',
    '#ctd-progress-note .s{display:none;margin-top:6px;font-size:13px;color:var(--text2,#555)}',
    '#ctd-progress-note.slow .s{display:block}',
    '@media (prefers-reduced-motion:reduce){#ctd-progress>i,#ctd-progress,#ctd-progress-note,',
      '#ctd-progress-note .m>i{transition:none}}'
  ].join('');

  // Stage -> [floor, ceiling] of the bar, as fractions.
  var STAGES = {
    connecting:  [0.02, 0.10],
    requesting:  [0.10, 0.22],
    downloading: [0.22, 0.90],
    preparing:   [0.90, 0.98]
  };

  var bar = { jobs: [], shown: false, showTimer: null, cardTimer: null, slowTimer: null, tick: null, hideTimer: null,
              el: null, fill: null, note: null, noteTitle: null, noteFill: null, notePct: null };

  function barEnsure() {
    if (bar.el && document.body && document.body.contains(bar.el)) return true;
    if (typeof document === 'undefined' || !document.body) return false;
    if (!document.getElementById(BAR_STYLE_ID)) {
      var st = document.createElement('style');
      st.id = BAR_STYLE_ID; st.textContent = BAR_CSS;
      (document.head || document.documentElement).appendChild(st);
    }
    bar.el = document.createElement('div');
    bar.el.id = BAR_ID;
    bar.el.setAttribute('role', 'progressbar');
    bar.el.setAttribute('aria-label', 'Loading data');
    bar.el.setAttribute('aria-valuemin', '0');
    bar.el.setAttribute('aria-valuemax', '100');
    bar.fill = document.createElement('i');
    bar.el.appendChild(bar.fill);
    bar.note = document.createElement('div');
    bar.note.id = NOTE_ID;
    bar.note.setAttribute('aria-hidden', 'true');   // the bar itself carries the value for screen readers
    bar.noteTitle = document.createElement('span'); bar.noteTitle.className = 't';
    var meter = document.createElement('span'); meter.className = 'm';
    bar.noteFill = document.createElement('i'); meter.appendChild(bar.noteFill);
    bar.notePct = document.createElement('span'); bar.notePct.className = 'p';
    var slow = document.createElement('span'); slow.className = 's';
    slow.textContent = 'Nearly there — the first load takes longest.';
    bar.note.appendChild(bar.noteTitle); bar.note.appendChild(meter);
    bar.note.appendChild(bar.notePct); bar.note.appendChild(slow);
    document.body.appendChild(bar.el);
    document.body.appendChild(bar.note);
    return true;
  }

  function barValue() {
    if (!bar.jobs.length) return 0;
    var sum = 0;
    for (var i = 0; i < bar.jobs.length; i++) sum += bar.jobs[i].v;
    return sum / bar.jobs.length;
  }

  function barPaint() {
    if (!bar.shown || !barEnsure()) return;
    var v = Math.max(0, Math.min(1, barValue()));
    var pct = Math.round(v * 100);
    bar.fill.style.transform = 'scaleX(' + v.toFixed(4) + ')';
    bar.noteFill.style.transform = 'scaleX(' + v.toFixed(4) + ')';
    bar.el.setAttribute('aria-valuenow', String(pct));
    var preparing = bar.jobs.length && bar.jobs.every(function (j) { return j.stage === 'preparing' || j.stage === 'done'; });
    bar.noteTitle.textContent = preparing ? 'Preparing the stats' : 'Loading the stats';
    bar.notePct.textContent = pct + '%';
  }

  function cardShow() { bar.cardTimer = null; if (bar.shown && bar.note) bar.note.classList.add('on'); }
  function cardSlow() { bar.slowTimer = null; if (bar.shown && bar.note) bar.note.classList.add('slow'); }
  function cardHide() {
    clearTimeout(bar.cardTimer); bar.cardTimer = null;
    clearTimeout(bar.slowTimer); bar.slowTimer = null;
    if (bar.note) bar.note.classList.remove('on', 'slow');
  }

  // Ease every unfinished job toward the ceiling of its stage (never past it).
  function barStep() {
    for (var i = 0; i < bar.jobs.length; i++) {
      var j = bar.jobs[i];
      if (j.stage === 'done' || j.exact) continue;
      var ceil = STAGES[j.stage][1];
      if (j.v < ceil) j.v += (ceil - j.v) * 0.035;
    }
    barPaint();
  }

  function barShow() {
    bar.showTimer = null;
    if (!bar.jobs.length || bar.shown) return;
    if (!barEnsure()) return;
    bar.shown = true;
    clearTimeout(bar.hideTimer);
    bar.fill.style.transition = 'none';               // start from the current value, not from a slide-in
    barPaint();
    void bar.fill.offsetWidth;
    bar.fill.style.transition = '';
    bar.el.classList.add('on');
    // The top bar shows at SHOW_DELAY_MS; the centre card only if the load is
    // still running at CARD_DELAY_MS (both counted from the load's start).
    bar.cardTimer = setTimeout(cardShow, Math.max(0, CARD_DELAY_MS - SHOW_DELAY_MS));
    bar.slowTimer = setTimeout(cardSlow, Math.max(0, SLOW_MS - SHOW_DELAY_MS));
    bar.tick = setInterval(barStep, 120);
  }

  // failed: a load ended in an error -- fade out where it stands rather than
  // filling to 100%, since the error panel is about to say it didn't load.
  function barFinish(failed) {
    clearTimeout(bar.showTimer); bar.showTimer = null;
    clearInterval(bar.tick); bar.tick = null;
    var wasShown = bar.shown;
    bar.jobs = []; bar.shown = false;
    if (!wasShown || !bar.el) return;
    if (failed) {
      bar.el.classList.remove('on'); cardHide();
      return;
    }
    clearTimeout(bar.cardTimer); bar.cardTimer = null;   // finished: don't open the card now
    clearTimeout(bar.slowTimer); bar.slowTimer = null;
    bar.fill.style.transform = 'scaleX(1)';
    bar.noteFill.style.transform = 'scaleX(1)';
    bar.el.setAttribute('aria-valuenow', '100');
    bar.notePct.textContent = '100%';
    bar.hideTimer = setTimeout(function () {
      if (bar.shown) return;                          // a new load started meanwhile
      bar.el.classList.remove('on'); cardHide();
      setTimeout(function () {
        if (bar.shown || !bar.fill) return;
        [bar.fill, bar.noteFill].forEach(function (f) {
          f.style.transition = 'none'; f.style.transform = 'scaleX(0)'; void f.offsetWidth; f.style.transition = '';
        });
      }, 300);
    }, 250);
  }

  function progressStart() {
    var job = { v: STAGES.connecting[0], stage: 'connecting', exact: false, total: 0 };
    bar.jobs.push(job);
    if (!bar.shown && !bar.showTimer) bar.showTimer = setTimeout(barShow, SHOW_DELAY_MS);
    function to(stage) {
      if (job.stage === 'done') return;
      job.stage = stage; job.exact = false;
      job.v = Math.max(job.v, STAGES[stage][0]);
      barPaint();
    }
    return {
      requesting:  function () { to('requesting'); },
      downloading: function (total) { to('downloading'); job.total = total > 0 ? total : 0; },
      bytes: function (got) {
        if (!job.total || job.stage !== 'downloading') return;   // unknown size: keep easing instead
        var r = STAGES.downloading;
        job.exact = true;
        job.v = Math.max(job.v, r[0] + (r[1] - r[0]) * Math.min(1, got / job.total));
        barPaint();
      },
      preparing: function () { to('preparing'); },
      done: function (failed) {
        if (job.stage === 'done') return;
        job.stage = 'done'; job.v = 1; job.failed = !!failed;
        if (bar.jobs.every(function (j) { return j.stage === 'done'; })) {
          barFinish(bar.jobs.some(function (j) { return j.failed; }));
        } else barPaint();
      }
    };
  }

  /* --- public load (with in-memory + sessionStorage cache + single-flight) --- */
  function load(file, opts) {
    opts = opts || {};
    if (!ALLOWED[file]) {
      return Promise.reject(CTDataError('bad-file',
        'Unknown derived-data file "' + file + '" (allowed: data, ratings, model, h2h).'));
    }
    if (mem[file]) return Promise.resolve(mem[file]);          // one page load: serve in-memory, no revalidation

    if (!load._inflight) load._inflight = {};
    if (load._inflight[file]) return load._inflight[file];     // share an in-progress load

    // Cross-page / reload path. UNLIKE the old loader, a cached copy is no longer
    // served blindly -- we ALWAYS revalidate with a conditional GET, so a mid-
    // session publish is picked up on the next load automatically (no clearCache,
    // no stale data):
    //   - have cache -> send If-None-Match(etag): 304 => reuse cache (no body),
    //                   200 => take the fresh body + its new etag.
    //   - no cache   -> a normal full fetch.
    // Cheap: the Firebase token is usually already cached and a 304 carries no
    // body, so the ~1.4 MB download happens only when the data actually changed.
    var track = (opts.progress === false) ? null : progressStart();
    // [2026-11-24] Start the sign-in token and the App Check token NOW, in
    // parallel with the cache read, instead of one after another. On the first
    // load of a session the App Check step (Turnstile + mintAppCheckToken) can
    // take seconds, and it used to start only after sign-in had settled. Safe
    // for the 2026-08-12 gate race: load() is called by page code after the
    // bootstrap, never at parse time. appCheckToken() never rejects.
    var tokenP = getToken(false);
    tokenP.catch(function () { /* handled below, where it is awaited */ });
    var acP = appCheckToken();
    var p = ssGet(file).then(function (cached) {
      var cachedEtag = cached ? ssGetVer(file) : null;
      return tokenP
        .then(function (token) {
          if (track) track.requesting();
          return acP.then(function (ac) { return doFetchWithTokens(file, token, cachedEtag, ac); });
        })
        .then(function (resp)  { return handle(file, resp, false, track); })
        .then(function (result) {
          if (result && result.notModified) {                 // server confirms cache is current
            if (cached) { mem[file] = cached; return cached; }
            // 304 with no body to fall back on (shouldn't happen) -> force a clean refetch
            return getToken(false)
              .then(function (t) { return doFetch(file, t, null); })
              .then(function (r) { return handle(file, r, true, track); })
              .then(function (res2) {
                mem[file] = res2.data; ssSet(file, res2.data);
                if (res2.etag) ssSetVer(file, res2.etag); else ssClearVer(file);
                return res2.data;
              });
          }
          // fresh 200 body
          mem[file] = result.data; ssSet(file, result.data);
          if (result.etag) ssSetVer(file, result.etag); else ssClearVer(file);
          return result.data;
        })
        .catch(function (err) {
          // A genuine entitlement denial must surface (paywall UX) even if a stale
          // local copy exists. For transient failures (network / timeout / cold
          // start / 5xx) fall back to the cached copy so a blip never blanks the page.
          if (err && err.code === 'forbidden') throw err;
          if (cached) { mem[file] = cached; return cached; }
          throw err;
        });
    });

    // clear the in-flight slot on either outcome
    // (1c): draw the panel HERE, on the final rejection, then rethrow unchanged.
    // Rendering in the loader rather than in each page means a new gated page
    // inherits it for free, and the nine existing catch blocks keep working
    // exactly as they do today -- by the time `catch (e)` runs, the reader is
    // already looking at a message instead of an empty table.
    // Opt out with CTData.load('data', { renderError: false }) for admin tools
    // that want their own handling.
    var cleaned = p.then(
      function (v) { delete load._inflight[file]; if (track) track.done(); return v; },
      function (e) {
        delete load._inflight[file];
        if (track) track.done(true);
        if (opts.renderError !== false) {
          try { renderError(e, opts); } catch (_) { /* never let the panel mask the error */ }
        }
        throw e;
      }
    );
    load._inflight[file] = cleaned;
    return cleaned;
  }

  function clearCache(files) {
    (files || Object.keys(ALLOWED)).forEach(function (f) {
      delete mem[f];
      try { sessionStorage.removeItem(ssKey(f)); } catch (_) {}
      try { sessionStorage.removeItem(ssGzKey(f)); } catch (_) {}
      try { sessionStorage.removeItem(ssVerKey(f)); } catch (_) {}
    });
  }

  /* --- error presentation ----------------------------------------------------
   * (1c). The loader has always produced well-typed rejections; nothing ever
   * showed them to a reader. Every stats page ends its init with
   *   catch (e) { console.error(...); return; }
   * which leaves a fully-rendered page wrapped around an empty <tbody>.
   *
   * This renders IN THE LOADER, by default, on any rejection out of load() --
   * so a NEW gated page inherits the behaviour by including this script and
   * writing no error code at all. The rejection still propagates, so existing
   * page-level catch blocks keep working unchanged.
   *
   * WHO ACTUALLY SEES THIS: mostly entitled subscribers. The bootstrap in
   * feature-flags.js fails OPEN on a stalled gate (signed-in + timeout ->
   * reveal), while serveDerivedData fails CLOSED -- and separately, cold
   * starts, dropped connections and 5xx all land here on readers whose access
   * is perfectly fine. Hence the deliberately soft access copy: a confident
   * "your subscription has lapsed" would be wrong for most of them.
   * ------------------------------------------------------------------------ */

  // First match wins. Add data-ct-data-region to a new page to steer it.
  var TARGETS      = ['[data-ct-data-region]', '.tbl-wrap', 'main', '.wrap', 'body'];
  // Chrome that is meaningless without data: tabs that switch nothing,
  // pagination over nothing. Pages can opt in more via data-ct-hide-on-error.
  var HIDE_ON_ERROR = '[data-ct-hide-on-error], #tabBar, #pag';
  var STYLE_ID      = 'ctd-error-style';
  var PANEL_CLASS   = 'ctd-error';

  /* Scoped to .ctd-error, so it cannot collide with page CSS. Every colour and
   * face reads the page's own custom properties with a hard fallback, so the
   * panel is correct on the nine stats pages and still legible anywhere else. */
  var PANEL_CSS = [
    '.ctd-error{max-width:560px;margin:48px auto;padding:26px 28px;',
      'background:var(--surface,#fff);border:1px solid var(--border,#e0dcd5);',
      'border-left:3px solid var(--accent,#8B2500);border-radius:var(--radius,6px);',
      'font-family:var(--font-body,Georgia,serif);color:var(--text,#1a1e26)}',
    '.ctd-error-title{font-family:var(--font-display,Georgia,serif);font-size:1.25rem;',
      'font-weight:700;letter-spacing:-0.3px;margin:0 0 10px}',
    '.ctd-error-body{font-size:14.5px;line-height:1.6;color:var(--text2,#555);margin:0}',
    '.ctd-error-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}',
    '.ctd-error-btn{padding:8px 16px;font-family:var(--font-body,Georgia,serif);font-size:13px;',
      'border-radius:4px;border:1px solid var(--border,#e0dcd5);background:var(--surface,#fff);',
      'color:var(--text,#1a1e26);text-decoration:none;cursor:pointer;display:inline-block;',
      'transition:background .15s,color .15s,border-color .15s}',
    '.ctd-error-btn:hover:not([disabled]){background:var(--accent-dim,rgba(139,37,0,.08));',
      'color:var(--accent,#8B2500);border-color:var(--accent,#8B2500)}',
    '.ctd-error-btn:focus-visible{outline:2px solid var(--accent,#8B2500);outline-offset:2px}',
    '.ctd-error-btn[disabled]{opacity:.5;cursor:default}',
    '.ctd-error-primary{background:var(--accent,#8B2500);border-color:var(--accent,#8B2500);color:#fff;font-weight:600}',
    '.ctd-error-primary:hover:not([disabled]){background:var(--accent,#8B2500);color:#fff;opacity:.9}',
    '.ctd-error-ref{margin:16px 0 0;font-family:var(--font-mono,monospace);font-size:10.5px;',
      'letter-spacing:.4px;color:var(--text3,#888)}',
    '@media(max-width:520px){.ctd-error{margin:28px 12px;padding:20px}}'
  ].join('');

  function injectCss() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = PANEL_CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function returnUrl() {
    return encodeURIComponent(location.pathname + location.search);
  }

  /* err.code / err.reason -> what the reader is told and what they can do.
   *
   * The default for an UNRECOGNISED 403 reason is 'temporary', never the access
   * copy. This is the safety valve for (1a): App Check denials arrive as 403s
   * with reasons this code has never seen, so a misconfigured enforcement
   * rollout must not tell every paying subscriber their access has failed. */
  function classify(err) {
    var code   = (err && err.code) || 'unknown';
    var reason = (err && err.reason) || '';

    if (code === 'forbidden') {
      if (reason === 'not-signed-in') return 'signin';
      if (reason === 'not-allowed')   return 'access';
      return 'temporary';
    }
    if (code === 'no-user' || code === 'no-firebase' || code === 'unauthorized') return 'signin';
    if (code === 'rate-limited') return 'busy';
    return 'temporary';
  }

  function copyFor(kind, err, opts) {
    if (kind === 'signin') {
      return {
        title: 'Sign in to see this data',
        body:  'Your session has ended. Sign in again to pick up where you left off.',
        link:  { href: (opts.loginUrl || '/login.html') + '?returnUrl=' + returnUrl(), label: 'Sign in', primary: true },
        retry: false
      };
    }
    if (kind === 'access') {
      return {
        title: 'We couldn\u2019t confirm your access',
        body:  'This data is part of a Grass Bank™ subscription. Try again \u2014 if it keeps happening, check that your subscription is active.',
        link:  { href: opts.subscribeUrl || '/subscribe.html', label: 'Check my subscription', primary: false },
        retry: true
      };
    }
    if (kind === 'busy') {
      var s = err && err.retryAfter;
      return {
        title: 'Too many requests',
        body:  s ? ('The data service is limiting requests. Try again in ' + s + ' seconds.')
                 : 'The data service is limiting requests. Try again in a moment.',
        link:  null,
        retry: true,
        wait:  s || 0
      };
    }
    return {
      title: 'The data didn\u2019t load',
      body:  'This is usually temporary \u2014 the connection dropped or the data service was slow to wake. Try again.',
      link:  null,
      retry: true
    };
  }

  function renderError(err, opts) {
    opts = opts || {};
    if (typeof document === 'undefined') return null;

    // One panel per page: a page loading data + ratings + model must not stack three.
    var existing = document.querySelector('.' + PANEL_CLASS);
    if (existing) return existing;

    var host = null, matched = null, i;
    var list = opts.into ? [opts.into].concat(TARGETS) : TARGETS;
    for (i = 0; i < list.length; i++) {
      try { host = document.querySelector(list[i]); } catch (_) { host = null; }
      if (host) { matched = list[i]; break; }
    }
    if (!host) return null;

    // Only ever EMPTY a host we know holds the data and nothing else: an
    // explicit opts.into, a page-declared [data-ct-data-region], or .tbl-wrap.
    // 'main' / '.wrap' / 'body' are last-resort fallbacks for a page that
    // declared no target -- clearing one of those would blank the masthead,
    // nav and everything else on the page, which is far worse than the empty
    // table this whole item exists to fix. Append there instead.
    var PRECISE = { '[data-ct-data-region]': 1, '.tbl-wrap': 1 };
    var mayClear = (matched === opts.into) || !!PRECISE[matched];

    injectCss();

    // Hide chrome that does nothing without data (tabs, pagination).
    var hide = (opts.hide === undefined) ? HIDE_ON_ERROR : opts.hide;
    if (hide) {
      try {
        var dead = document.querySelectorAll(hide);
        for (i = 0; i < dead.length; i++) dead[i].style.display = 'none';
      } catch (_) {}
    }

    var kind = classify(err);
    var c    = copyFor(kind, err, opts);

    var panel = document.createElement('div');
    panel.className = PANEL_CLASS;
    panel.setAttribute('role', 'alert');

    var h = document.createElement('p');
    h.className = 'ctd-error-title';
    h.textContent = c.title;
    panel.appendChild(h);

    var p = document.createElement('p');
    p.className = 'ctd-error-body';
    p.textContent = c.body;
    panel.appendChild(p);

    var actions = document.createElement('div');
    actions.className = 'ctd-error-actions';

    var btn = null;
    if (c.retry) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctd-error-btn ctd-error-primary';
      btn.textContent = 'Try again';
      btn.addEventListener('click', function () {
        if (typeof opts.onRetry === 'function') { opts.onRetry(); return; }
        location.reload();   // drops the in-memory cache and re-runs the page's init
      });
      actions.appendChild(btn);
    }
    if (c.link) {
      var a = document.createElement('a');
      a.className = 'ctd-error-btn' + (c.link.primary ? ' ctd-error-primary' : '');
      a.href = c.link.href;
      a.textContent = c.link.label;
      actions.appendChild(a);
    }
    if (actions.childNodes.length) panel.appendChild(actions);

    // Support handle: turns "it's broken" into one identifiable branch.
    var ref = document.createElement('p');
    ref.className = 'ctd-error-ref';
    ref.textContent = 'Reference: ' + ((err && err.code) || 'unknown')
      + ((err && err.status) ? ' \u00b7 ' + err.status : '')
      + ((err && err.reason) ? ' \u00b7 ' + err.reason : '');
    panel.appendChild(ref);

    // Empty the host of the thing that was going to hold data (the table), then
    // mount. Skipped for coarse fallback hosts -- see the mayClear note above.
    if (opts.replace !== false && mayClear) host.innerHTML = '';
    host.appendChild(panel);

    // 429 only: hold the retry until the server's window has passed.
    if (btn && c.wait > 0) {
      var left = c.wait;
      btn.disabled = true;
      btn.textContent = 'Try again in ' + left + 's';
      var t = setInterval(function () {
        left -= 1;
        if (left <= 0) {
          clearInterval(t);
          btn.disabled = false;
          btn.textContent = 'Try again';
        } else {
          btn.textContent = 'Try again in ' + left + 's';
        }
      }, 1000);
    }

    return panel;
  }

  /* --- simulate (2026-10-29) ------------------------------------------------
   * Runs the match model on the server (functions/simulateMatch.js). The model's
   * win/draw coefficients are no longer sent to the browser -- ?file=model now
   * carries only the settings the strength numbers need -- so simulations.html
   * posts the two XIs here and gets back either the percentages or, when both
   * sides are current, strength numbers only. Same token, App Check header and
   * error codes as load(), so renderError() and the page's toasts work as-is. */
  var SIM_ENDPOINT = 'https://us-west1-hitwicket-cba02.cloudfunctions.net/simulateMatch';

  function postSimulate(payload, token, acToken) {
    var ctrl  = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, REQUEST_TIMEOUT_MS) : null;
    var headers = { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json', 'Accept': 'application/json' };
    if (acToken) headers['X-Firebase-AppCheck'] = acToken;
    return fetch(SIM_ENDPOINT, {
      method: 'POST', headers: headers, body: JSON.stringify(payload), cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(
      function (resp) { if (timer) clearTimeout(timer); return resp; },
      function (err)  {
        if (timer) clearTimeout(timer);
        if (err && err.name === 'AbortError') throw CTDataError('timeout', 'simulateMatch timed out (possible cold start).');
        throw CTDataError('network', 'simulateMatch unreachable -- likely a CORS origin mismatch (this page must be served from https://thegrassbank.com).');
      }
    );
  }

  function simulate(payload) {
    function attempt(force) {
      return getToken(force).then(function (t) {
        return appCheckToken().then(function (ac) { return postSimulate(payload, t, ac); });
      });
    }
    return attempt(false).then(function (resp) {
      return resp.status === 401 ? attempt(true) : resp;   // stale token -> refresh once
    }).then(function (resp) {
      // App Check refused (token not ready yet): retry ONCE if a token has
      // arrived since. Same rule as handle() in load(). (2026-11-23)
      if (resp.status !== 403) return resp;
      return resp.clone().json().catch(function () { return {}; }).then(function (body) {
        if (!body || body.reason !== 'app-check') return resp;
        return appCheckToken().then(function (ac) {
          if (!ac) return resp;
          return getToken(false).then(function (t) { return postSimulate(payload, t, ac); });
        });
      });
    }).then(function (resp) {
      var s = resp.status;
      if (s === 200) {
        return resp.json().catch(function () {
          throw CTDataError('parse', 'simulateMatch returned a body that was not valid JSON.');
        });
      }
      return resp.json().catch(function () { return {}; }).then(function (body) {
        var reason = (body && (body.reason || body.error)) || null;
        if (s === 403) throw CTDataError('forbidden', 'Simulation access was denied.', { status: 403, reason: reason || 'paywall' });
        if (s === 401) throw CTDataError('unauthorized', 'Authentication failed for simulateMatch.', { status: 401 });
        if (s === 400) throw CTDataError('bad-request', 'simulateMatch rejected the request (' + reason + ').', { status: 400, reason: reason });
        if (s === 429) {
          // Run limit (functions/runLimit.js). The body says which limit and when it resets.
          var lim = (body && body.limits) || null;
          var e = CTDataError('rate-limited', 'Simulation run limit reached.',
            { status: 429, reason: 'run-limit', retryAfter: lim && lim.resetsInSeconds });
          e.limits = lim;
          throw e;
        }
        throw CTDataError('transient', 'simulateMatch is temporarily unavailable -- please retry.', { status: s, reason: reason });
      });
    });
  }

  window.CTData = { load: load, simulate: simulate, clearCache: clearCache, renderError: renderError, _endpoint: ENDPOINT };
})();
