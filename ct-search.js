/*
 * ct-search.js — "Ask Banky": one search box on every stats page (IJ, 2026-12-17).
 *
 * Named for Banky, the green figure from the comics (/comics/banky.webp), who
 * sits beside the box. Questions can be typed or spoken: the microphone uses
 * the browser's own speech recognition (Chrome, Edge, Safari; not Firefox, where
 * the button doesn't show). The browser turns the voice into words (Chrome via
 * Google, Safari possibly via Apple); only the words reach us, as with typing.
 * Names misheard or mistyped ("coley" for Kohli) are matched by sound.
 *
 * Readers type a question in plain words ("Root runs in Australia since 2015",
 * "most wickets v India", "England in India", "Lyon at Adelaide") and get the
 * answer from our own data, worked out in the browser from the same dataset the
 * page already loads (CTData.load('data')). Nothing is guessed or written by an
 * AI: the question is read by phrase matching below, and every number comes from
 * D. A question it can't read gets a few examples instead. (A Claude Haiku step
 * for questions the matcher can't read may come later; it would only turn the
 * question into the same filters.)
 *
 * Who: the box is only on the stats pages (batting, bowling, keeping, captaincy,
 * countries, compare), which are already for subscribers, and it needs their
 * dataset, so it is subscribers only.
 *
 * Questions kept (IJ, 2026-12-17: never traceable to a reader): a signed-in
 * reader's question goes to the logAskBanky function, which adds it to a daily
 * tally, searchLog/<YYYY-MM-DD>: the words, what Banky made of them, and how
 * many times they were asked that day. No account, email, IP or time of day is
 * stored, and there is no row per question. Never sent: questions with an email
 * address or a phone number in them, and anything that set off the support
 * line. Each day is deleted 90 days on (TTL policy on expireAt).
 *
 * When Banky can't read a question as a stats question, the same box falls
 * back to a keyword search of the site (IJ, 2026-12-17): players (from D.P),
 * published stories (Firestore articles, status 'published'), series and
 * country pages (from /sitemap.xml) and the main pages. So a reader never hits
 * a dead end, and words like "Bazball" find the writing about them.
 *
 * The Ask Banky page (/ask-banky.html, IJ 2026-12-17, <script ... data-mode="all">)
 * is free, but searching the writing stays a subscriber tool, so the Members'
 * Archive keeps its point (IJ, 2026-12-17): everyone gets players, series and
 * country pages, the Dispatch (/dispatch/search.json), past Googlies
 * (config/googliesPast) and the main pages; stories (every story ever
 * published, as in the Members' Archive) and past Yorker questions with answers
 * (finished editions; Yorker Archives is for subscribers) are shown only to
 * subscribers. Anyone else sees how many Banky found and a Subscribe link (no
 * line at all when nothing matched). Stats answers are for subscribers too.
 *
 * Live Yorker (IJ, 2026-12-17): in every Ask Banky box, a question that looks
 * like one in this month's Yorker gets a cheeky line pointing to the Yorker
 * instead of an answer, and past Yorker questions or Googlies that look like a
 * live one are left out of the results. Live = the edition config/currentOracle
 * points to, published, from its goLive day to the end of that month (reader's
 * own date). If the edition can't be read, Banky answers as usual.
 *
 * Banky's fun answers (IJ, 2026-12-17): /banky-fun.json holds 61 approved
 * answers to everyday questions ("I'm not scoring runs", "I'm going to India,
 * any tips?") and a serious line. Every box checks a question in this order:
 * the serious line (words that suggest someone is struggling: one kind, plain
 * reply, nothing logged); the live-Yorker wink; a fun answer, only on a clear
 * match (every word of the question or one of its other phrasings, plus at most
 * a couple of filler words like "please" or "Banky"); then the normal answer.
 * The Members' Archive box gets the serious line and the wink, not the fun.
 * A daily scheduled task reads new stories against the questions and opens a
 * PR to change a story link; merging is IJ's approval.
 *
 * Data conventions are batting.html's: a player's side is his D.P country, the two
 * sides of a Test come from its players, an innings is one D.S row per (player,
 * Test, innings slot) with s[4] null = did not bat, home/away from D.L[m[6]].
 *
 * The parsing and the sums are plain functions (exported at the bottom for the
 * tests in scripts/ct-search.test.mjs); the box and the log are the browser part.
 */
(function (root) {
  'use strict';

  // ── Text helpers ─────────────────────────────────────────────────────────
  function norm(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[’']s\b/g, '').replace(/[’']/g, '')
      .replace(/[^a-z0-9\-\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  var esc = function (v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
  var slug = function (s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  };

  // Team names readers use → the names in the data.
  var TEAM_ALIASES = {
    'England': ['england', 'eng', 'english'],
    'Australia': ['australia', 'aus', 'aussies', 'aussie', 'australian', 'australians'],
    'South Africa': ['south africa', 'sa', 'proteas', 'south african', 'south africans', 'rsa'],
    'West Indies': ['west indies', 'wi', 'windies', 'west indian', 'west indians'],
    'New Zealand': ['new zealand', 'nz', 'kiwis', 'black caps', 'blackcaps', 'new zealanders'],
    'India': ['india', 'ind', 'indian', 'indians'],
    'Pakistan': ['pakistan', 'pak', 'pakistani', 'pakistanis'],
    'Sri Lanka': ['sri lanka', 'sl', 'sri lankan', 'sri lankans', 'lanka'],
    'Zimbabwe': ['zimbabwe', 'zim', 'zimbabwean', 'zimbabweans'],
    'Bangladesh': ['bangladesh', 'ban', 'bangladeshi', 'tigers'],
    'Ireland': ['ireland', 'ire', 'irish'],
    'Afghanistan': ['afghanistan', 'afg', 'afghan', 'afghans']
  };

  // Metric words → metric key. Longest phrases first when matching.
  var METRICS = [
    // Hundreds on consecutive days (IJ, 2026-12-20): 100+ on one day, unbeaten
    // at stumps, then 100+ the next day. Before "hundreds" so it wins.
    ['hundreds on consecutive days', 'dd'], ['hundred on consecutive days', 'dd'], ['centuries on consecutive days', 'dd'],
    ['100s on consecutive days', 'dd'], ['100 runs on consecutive days', 'dd'], ['100 on consecutive days', 'dd'],
    ['hundreds on successive days', 'dd'], ['hundred on successive days', 'dd'], ['100 on successive days', 'dd'],
    ['hundreds on back to back days', 'dd'], ['100 on back to back days', 'dd'], ['hundred on two days', 'dd'],
    ['hundreds on two days', 'dd'], ['100 on two days', 'dd'], ['consecutive days', 'dd'], ['successive days', 'dd'],
    // Most runs in a day (IJ, 2026-12-20): days of 200+, Tests since 2000.
    ['most runs in a day', 'd2'], ['most runs in one day', 'd2'], ['runs in a day', 'd2'], ['runs in one day', 'd2'],
    ['200 in a day', 'd2'], ['200 runs in a day', 'd2'], ['double hundred in a day', 'd2'], ['double century in a day', 'd2'],
    ['double hundreds', 'doubles'], ['double centuries', 'doubles'], ['double tons', 'doubles'], ['200s', 'doubles'],
    ['five wicket hauls', 'fives'], ['5 wicket hauls', 'fives'], ['five-wicket hauls', 'fives'], ['5-wicket hauls', 'fives'],
    ['five fors', 'fives'], ['five-fors', 'fives'], ['fivefors', 'fives'], ['5-fors', 'fives'], ['5fors', 'fives'], ['5wi', 'fives'], ['five-for', 'fives'],
    ['ten wicket matches', 'tens'], ['10 wicket matches', 'tens'], ['10wm', 'tens'],
    ['half centuries', 'fifties'], ['half-centuries', 'fifties'], ['fifties', 'fifties'], ['50s', 'fifties'],
    ['highest scores', 'hs'], ['highest score', 'hs'], ['highest individual', 'hs'], ['top scores', 'hs'], ['top score', 'hs'], ['best scores', 'hs'], ['biggest scores', 'hs'],
    ['bowling averages', 'bowlavg'], ['bowling average', 'bowlavg'],
    ['batting averages', 'avg'], ['batting average', 'avg'],
    ['best bowling figures', 'bb'], ['best bowling', 'bb'], ['best figures', 'bb'],
    ['hundreds', 'hundreds'], ['hundred', 'hundreds'], ['centuries', 'hundreds'], ['century', 'hundreds'], ['tons', 'hundreds'], ['100s', 'hundreds'],
    ['wickets', 'wkts'], ['wicket', 'wkts'], ['wkts', 'wkts'], ['scalps', 'wkts'],
    ['runs', 'runs'], ['run', 'runs'],
    ['ducks', 'ducks'], ['duck', 'ducks'],
    ['appearances', 'tests'], ['caps', 'tests'], ['matches', 'tests'], ['tests', 'tests'],
    ['averages', 'avg'], ['average', 'avg'], ['avg', 'avg']
  ];
  var METRIC_LABEL = {
    runs: 'runs', wkts: 'wickets', hundreds: 'hundreds', fifties: 'fifties', doubles: 'double hundreds',
    fives: 'five-wicket hauls', tens: 'ten-wicket matches', hs: 'highest scores', bb: 'best bowling',
    avg: 'batting average', bowlavg: 'bowling average', ducks: 'ducks', tests: 'Tests',
    dd: 'hundreds on consecutive days', d2: 'most runs in a day'
  };
  var BOWLING_METRICS = { wkts: 1, fives: 1, tens: 1, bb: 1, bowlavg: 1 };
  var LEADER_WORDS = /\b(most|highest|best|top|leading|biggest|record|records|lowest|who has|who scored|who took|which players?|list)\b/;
  var STOP = new Set(('a an the of for in at on by v vs versus against with and or to from since after before until till ' +
    'between during what who whos which how many much is are was were has have had did does do scored score took take ' +
    'taken make made get got his her their test cricket career stats statistics record records player players batsman ' +
    'batter batters batsmen bowler bowlers bowling batting overall all time ever show me list top most highest best ' +
    'leading biggest lowest year years only total totals number times when where innings inns home away abroad ' +
    'minimum min least qualifying s').split(' '));

  function aliasIndex() {
    var list = [];
    Object.keys(TEAM_ALIASES).forEach(function (t) {
      TEAM_ALIASES[t].forEach(function (a) { list.push([a, t]); });
    });
    return list.sort(function (a, b) { return b[0].length - a[0].length; });
  }
  var ALIASES = aliasIndex();

  // A rough sound key for names: c/k/q one sound, ph = f, vowels and h/w/y
  // dropped after the first letter, doubled letters once. "Kohli" and "coley"
  // both come out "kl"; "Tendulkar" and "tendulker" both "tndlkr".
  function soundKey(w) {
    w = String(w || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!w) return '';
    w = w.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/[cq]/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/dg/g, 'j');
    var first = /[aeiou]/.test(w[0]) ? 'a' : w[0];
    var rest = w.slice(1).replace(/[aeiouhwy]/g, '');
    return (first + rest).replace(/(.)\1+/g, '$1');
  }
  function editDistance(a, b) {
    if (Math.abs(a.length - b.length) > 3) return 9;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }

  // ── Index of the dataset (built once per page) ──────────────────────────
  function buildIndex(D) {
    var X = { D: D, players: [], byId: new Map(), country: new Map(), names: new Map(),
      matchTeams: new Map(), inns: [], appear: [], places: [], countries: new Set(), thisYear: 0,
      dd: new Map((D.DH || []).map(function (r) { return [r[1] + '_' + r[0] + '_' + r[2], r]; })) };
    (D.P || []).forEach(function (p) {
      var o = { id: p[0], name: p[1] || p[2] || '', full: p[2] || p[1] || '', country: p[3] || '', tests: 0 };
      X.players.push(o); X.byId.set(o.id, o); X.country.set(o.id, o.country);
      if (o.country) X.countries.add(o.country);
      var keys = new Set();
      var full = norm(o.full).split(' ').filter(Boolean), short = norm(o.name).split(' ').filter(Boolean);
      if (full.length) {
        keys.add(full.join(' '));
        for (var k = 1; k <= Math.min(3, full.length - 1); k++) keys.add(full.slice(-k).join(' '));   // surname (and "de villiers")
        if (full.length > 2) keys.add(full[0] + ' ' + full[full.length - 1]);                          // first + last
        if (full.length > 3) keys.add(full[0] + ' ' + full.slice(-2).join(' '));
      }
      if (short.length) { keys.add(short.join(' ')); if (short.length > 1) keys.add(short.slice(1).join(' ')); }
      keys.forEach(function (key) {
        if (!key || STOP.has(key) || key.length < 3) return;
        if (!X.names.has(key)) X.names.set(key, []);
        X.names.get(key).push(o);
      });
    });
    // The two sides of each Test, from its players (as batting.html does).
    var seenSides = new Map();
    (D.S || []).forEach(function (s) {
      var c = X.country.get(s[1]); if (!c) return;
      var set = seenSides.get(s[0]); if (!set) { set = new Set(); seenSides.set(s[0], set); }
      if (set.size < 2) set.add(c);
    });
    seenSides.forEach(function (set, mid) { if (set.size === 2) X.matchTeams.set(mid, Array.from(set)); });
    // Innings (deduped per player, Test and slot) and appearances.
    var seen = new Set(), played = new Set();
    (D.S || []).forEach(function (s) {
      var mid = s[0], pid = s[1], slot = s[2], m = D.M[mid];
      if (!mid || !pid || !m || !m[7]) return;
      if (m[7] > X.thisYear) X.thisYear = m[7];
      var pk = pid + '_' + mid;
      if (!played.has(pk)) { played.add(pk); X.appear.push({ pid: pid, mid: mid }); var po = X.byId.get(pid); if (po) po.tests++; }
      if (slot == null || slot < 1 || slot > 4) return;
      var key = pk + '_' + slot; if (seen.has(key)) return; seen.add(key);
      var bat = s[4] !== null && s[4] !== undefined && typeof s[3] === 'number';
      X.inns.push({ pid: pid, mid: mid, slot: slot, bat: bat, runs: bat ? s[3] : 0, out: bat && !(s[4] === 1 || s[4] === true),
        wk: Number(s[9]) || 0, conc: Number(s[8]) || 0, bowled: (Number(s[6]) || 0) > 0 || (Number(s[9]) || 0) > 0 });
    });
    // Grounds and cities, for "at Lord's" / "in Adelaide".
    // Two grounds can share a name (Lord's in London and the old Lord's in
    // Durban): the one with more Tests wins.
    var placeSet = new Map(), used = { g: {}, c: {} };
    Object.keys(D.M || {}).forEach(function (k) { var m = D.M[k]; used.c[m[0]] = (used.c[m[0]] || 0) + 1; used.g[m[1]] = (used.g[m[1]] || 0) + 1; });
    [[D.G, 'g'], [D.C, 'c']].forEach(function (pair) {
      (pair[0] || []).forEach(function (name, i) {
        var n = norm(name), key = pair[1] + n, had = placeSet.get(key);
        if (!n || n.length < 3) return;
        if (!had || (used[pair[1]][i] || 0) > (used[pair[1]][had.i] || 0)) placeSet.set(key, { kind: pair[1], i: i, name: name, n: n });
      });
    });
    // One ground under two names in the data (IJ, 2026-12-20): the Gabba is
    // "Woolloongabba, Brisbane" up to 2001 and "Brisbane Cricket Ground" since
    // 2002. Either name, or "Gabba", finds every Test there.
    SAME_GROUNDS.forEach(function (grp) {
      var is = [];
      (D.G || []).forEach(function (name, i) { if (grp.names.indexOf(name) >= 0) is.push(i); });
      if (!is.length) return;
      var main = (D.G || []).indexOf(grp.names[0]); if (main < 0) main = is[0];
      grp.names.concat(grp.also).forEach(function (a) {
        var n = norm(a); if (!n || n.length < 3) return;
        placeSet.set('g' + n, { kind: 'g', i: main, is: is, name: grp.names[0], n: n });
      });
    });
    X.places = Array.from(placeSet.values()).sort(function (a, b) { return b.n.length - a.n.length; });
    // Surnames by sound, for misheard or mistyped names (players with 5+ Tests,
    // so a stray word doesn't turn into an obscure player).
    X.sounds = new Map();
    X.players.forEach(function (o) {
      if (o.tests < 5) return;
      var sur = norm(o.full).split(' ').filter(Boolean).pop();
      if (!sur || sur.length < 4) return;
      var k = soundKey(sur);
      if (k.length < 2) return;
      if (!X.sounds.has(k)) X.sounds.set(k, []);
      X.sounds.get(k).push({ p: o, sur: sur });
    });
    return X;
  }

  var SAME_GROUNDS = [
    { names: ['Brisbane Cricket Ground', 'Woolloongabba, Brisbane'], also: ['Gabba', 'The Gabba', 'Woolloongabba'] }
  ];
  function placeHas(pl, v) { return pl.is ? pl.is.indexOf(v) >= 0 : v === pl.i; }

  function oppFor(X, pid, mid) {
    var t = X.matchTeams.get(mid), c = X.country.get(pid);
    if (!t || !c) return '';
    return t[0] === c ? t[1] : (t[1] === c ? t[0] : '');
  }
  function hostOf(X, m) { var li = m[6]; return (li == null || li < 0 || !X.D.L) ? '' : (X.D.L[li] || ''); }
  function haFor(X, pid, m) {
    var loc = hostOf(X, m), c = X.country.get(pid);
    if (!loc || !c) return 'neutral';
    if (c === loc) return 'home';
    return loc === 'UAE' ? 'neutral' : 'away';
  }

  // ── Reading the question ────────────────────────────────────────────────
  var NICKS = [['sachin', 'tendulkar'], ['jimmy', 'anderson'], ['muralis', 'muralidaran'], ['murali', 'muralidaran'],
    ['punter', 'ponting'], ['dada', 'ganguly'], ['the don', 'bradman']];

  function parse(q, X) {
    var out = { q: q, kind: null, metric: null, players: [], team: null, opp: null, host: null, place: null,
      from: null, to: null, ha: null, n: 20, minInns: null, minWkts: null, asc: false, test: null,
      notes: [], ignored: [], alts: [], heard: [], inns: null };
    var s = ' ' + norm(q) + ' ';
    // Common nicknames, so "Sachin or Lara" finds Tendulkar without Haiku.
    // Left alone when the surname follows ("Jimmy Anderson").
    NICKS.forEach(function (n) {
      s = s.replace(new RegExp(' ' + n[0] + ' (?!' + n[1] + ' )', 'g'), ' ' + n[1] + ' ');
    });
    // "The Ashes" is England v Australia, never a player's name.
    s = s.replace(/ (?:the )?ashes /g, ' england australia ');
    var thisYear = (X && X.thisYear) || new Date().getFullYear();
    function cut(re, fn) {
      s = s.replace(re, function () { fn.apply(null, arguments); return ' '; });
    }

    // Which innings of the Test (IJ, 2026-12-20): "in the fourth innings", "3rd innings".
    cut(/\b(?:in )?(?:the )?(first|second|third|fourth|1st|2nd|3rd|4th) innings\b/, function (_, w) {
      out.inns = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4 }[w];
    });
    // A Test by number or TGB ID.
    cut(/\b([a-z]{4})-[hna]-\d{3}-\d{3}-(\d{4})\b/, function (_, p, n) { out.test = parseInt(n, 10); });
    cut(/\b(?:test|match)\s*(?:no|number|#)?\s*(\d{1,4})\b(?!\s*(?:runs|wickets|tests|innings))/, function (_, n) {
      var v = parseInt(n, 10); if (v > 0 && v < 5000 && (!X || X.D.M[v])) out.test = v;
    });
    if (out.test) { out.kind = 'test'; return out; }

    // How many to show; qualifying minimums.
    cut(/\btop\s+(\d{1,3})\b/, function (_, n) { out.n = Math.max(1, Math.min(100, parseInt(n, 10))); });
    cut(/\b(?:min(?:imum)?|at least|qualifying)\s*(?:of\s*)?(\d{1,4})\s*(innings|inns|tests|matches|wickets|wkts)\b/, function (_, n, w) {
      if (/wick|wkt/.test(w)) out.minWkts = parseInt(n, 10); else out.minInns = parseInt(n, 10);
    });

    // Years.
    cut(/\bbetween\s+(\d{4})\s+and\s+(\d{4})\b/, function (_, a, b) { out.from = +a; out.to = +b; });
    cut(/\b(?:from\s+)?(\d{4})\s*(?:-|to|until|till)\s*(\d{4})\b/, function (_, a, b) { out.from = +a; out.to = +b; });
    cut(/\b(?:from\s+)?(\d{4})\s*-\s*(\d{2})\b/, function (_, a, b) { out.from = +a; out.to = Math.floor(+a / 100) * 100 + +b; if (out.to < out.from) out.to += 100; });
    cut(/\b(?:in\s+the\s+|the\s+)?(\d{3})0s\b/, function (_, d) { out.from = +d * 10; out.to = +d * 10 + 9; });
    cut(/\b(since|after|from)\s+(\d{4})\b/, function (_, w, y) { out.from = w === 'after' ? +y + 1 : +y; });
    cut(/\b(before|until|till|up to|upto|prior to)\s+(\d{4})\b/, function (_, w, y) { out.to = w === 'before' || w === 'prior to' ? +y - 1 : +y; });
    cut(/\b(?:in\s+the\s+)?last\s+(\d{1,2})\s+years?\b/, function (_, n) { out.from = thisYear - +n + 1; });
    cut(/\bthis\s+year\b/, function () { out.from = out.to = thisYear; });
    cut(/\b(?:in|during)\s+(1[89]\d{2}|20\d{2})\b/, function (_, y) { out.from = out.to = +y; });
    cut(/\b(1[89]\d{2}|20\d{2})\b/, function (_, y) { if (out.from == null && out.to == null) out.from = out.to = +y; });
    if (out.from != null && out.to != null && out.from > out.to) { var t0 = out.from; out.from = out.to; out.to = t0; }

    // Home / away.
    cut(/\b(at home|home)\b/, function () { out.ha = 'home'; });
    cut(/\b(away from home|away|abroad|overseas|on tour)\b/, function () { out.ha = 'away'; });

    // Ascending order words.
    if (/\b(lowest|best bowling average|best average for bowl|cheapest)\b/.test(s)) out.asc = true;
    var leader = LEADER_WORDS.test(s);

    // Metric (first, longest phrase wins).
    for (var i = 0; i < METRICS.length; i++) {
      var re = new RegExp('\\b' + METRICS[i][0].replace(/[-]/g, '[- ]?') + '\\b');
      if (re.test(s)) {
        if (!out.metric) out.metric = METRICS[i][1];
        s = s.replace(re, ' ');
      }
    }
    if (out.metric === 'avg' && /\b(bowl|bowler|bowlers|bowling)\b/.test(s)) out.metric = 'bowlavg';
    if (out.metric === 'bowlavg' && /\bbest\b/.test(s)) out.asc = true;
    if (out.metric === 'bowlavg' && !/\b(highest|worst)\b/.test(s)) out.asc = true;
    if (!out.metric && /\b(bowler|bowlers|bowling)\b/.test(s)) out.metric = leader ? 'wkts' : null;
    if (!out.metric && /\b(batsman|batsmen|batter|batters|run scorers?|run-scorers?)\b/.test(s)) out.metric = leader ? 'runs' : null;
    if (/\brun[- ]?scorers?\b/.test(s)) out.metric = out.metric || 'runs';
    if (/\bwicket[- ]?takers?\b/.test(s)) out.metric = out.metric || 'wkts';

    // Teams, with the word in front deciding their role.
    var teamHits = [];
    ALIASES.forEach(function (a) {
      var re = new RegExp('(\\b(?:v|vs|versus|against|in|for|by|at|from|of)\\s+)?\\b' + a[0] + '\\b', 'g');
      s = s.replace(re, function (m0, pre) {
        if (X && X.countries.size && !X.countries.has(a[1])) return m0;
        teamHits.push({ team: a[1], pre: (pre || '').trim() });
        return ' ';
      });
    });
    teamHits.forEach(function (h) {
      if (/^(v|vs|versus|against)$/.test(h.pre)) out.opp = out.opp || h.team;
      else if (h.pre === 'in' || h.pre === 'at') out.host = out.host || h.team;
      else if (h.pre === 'for' || h.pre === 'by' || h.pre === 'of' || h.pre === 'from') out.team = out.team || h.team;
      else if (!out.team) out.team = h.team;
      else if (!out.opp) out.opp = h.team;
      else if (!out.host) out.host = h.team;
    });

    // Grounds and cities after "at" or "in". Every "at"/"in" is tried, so
    // "best figures in an innings at Galle" still finds Galle.
    if (X) {
      var pre = /\b(at|in)\s+((?:[a-z0-9\-]+\s?){1,5})/g, pm, hit = null;
      while (!hit && (pm = pre.exec(s))) {
        var w = norm(pm[2]);
        // A ground named in full ("Lord's") beats a longer one that merely starts with
        // the word ("Lord's, Durban").
        var exact = X.places.filter(function (p) { return p.kind === 'g' && (w === p.n || w.indexOf(p.n + ' ') === 0); });
        var cands = exact.length ? exact : X.places;
        for (var j = 0; j < cands.length; j++) {
          var p = cands[j];
          if (w === p.n || w.indexOf(p.n + ' ') === 0 || (p.n.indexOf(w.split(' ')[0]) === 0 && w.split(' ')[0].length >= 4)) {
            hit = { start: pm.index, end: pm.index + pm[0].length, p: p,
              rest: w.indexOf(p.n) === 0 ? w.slice(p.n.length) : w.split(' ').slice(1).join(' ') };
            break;
          }
        }
        pre.lastIndex = pm.index + pm[1].length + 1;
      }
      if (hit) {
        out.place = { kind: hit.p.kind, i: hit.p.i, is: hit.p.is, name: hit.p.name };
        s = s.slice(0, hit.start) + ' ' + s.slice(hit.end) + ' ' + hit.rest;
      }
    }

    // Players: longest run of words that names one.
    if (X) {
      var words = s.split(' ').filter(function (w) { return w && !STOP.has(w) && !/^\d+$/.test(w); });
      var used = new Array(words.length).fill(false);
      for (var len = Math.min(4, words.length); len >= 1; len--) {
        for (var a = 0; a + len <= words.length; a++) {
          if (used.slice(a, a + len).some(Boolean)) continue;
          var key = words.slice(a, a + len).join(' ');
          var hits = X.names.get(key);
          if (!hits || !hits.length) continue;
          var pick = choosePlayer(hits, out, X);
          if (pick.length && out.players.length < 2 && !out.players.some(function (p) { return p.id === pick[0].id; })) {
            out.players.push(pick[0]);
            if (pick.length > 1) out.alts = out.alts.concat(pick.slice(1, 4));
            for (var u = a; u < a + len; u++) used[u] = true;
          }
        }
      }
      // Nobody found: try each leftover word by sound ("coley" → Kohli), closest
      // spelling first, then most Tests. The answer says how it read the word.
      // Only for a short question: in a long one ("traveling to England for the
      // Ashes, what do I do while I am there") ordinary words would be read as
      // players ("ashes" as Azan Awais, "while" as Willey).
      var unknown = words.filter(function (w, k) { return !used[k] && w.length >= 4; }).length;
      if (!out.players.length && unknown <= 2) {
        words.forEach(function (w, k) {
          if (used[k] || w.length < 4 || out.players.length >= 2) return;
          var c = X.sounds.get(soundKey(w));
          if (!c || !c.length) return;
          c = c.map(function (x) { return { p: x.p, sur: x.sur, d: editDistance(w, x.sur) }; })
               .filter(function (x) { return Math.abs(x.sur.length - w.length) <= 3; })
               .sort(function (a, b) { return a.d - b.d || b.p.tests - a.p.tests; });
          if (!c.length) return;
          out.players.push(c[0].p); used[k] = true;
          out.heard.push([w, c[0].p.name]);
        });
      }
      // "Joe Root": "joe" isn't in "Joseph Edward Root", but it is his first name.
      words.forEach(function (w, k) {
        if (used[k] || w.length < 2) return;
        if (out.players.some(function (p) { var fn = norm(p.full).split(' ')[0] || ''; return fn.slice(0, 2) === w.slice(0, 2); })) used[k] = true;
      });
      out.ignored = words.filter(function (w, k) { return !used[k]; });
    }

    // A ground or city named without "at"/"in" ("Adelaide 1995", "Lord's
    // 2005"; IJ, 2026-12-24): whole words only, from what nothing else used.
    if (X && !out.place && out.ignored.length) {
      var rest = ' ' + out.ignored.join(' ') + ' ';
      for (var q = 0; q < X.places.length; q++) {
        var pl = X.places[q];
        if (pl.n.length < 4 || rest.indexOf(' ' + pl.n + ' ') < 0) continue;
        out.place = { kind: pl.kind, i: pl.i, is: pl.is, name: pl.name };
        var gone = pl.n.split(' ');
        out.ignored = out.ignored.filter(function (w) { return gone.indexOf(w) < 0; });
        break;
      }
    }

    // What kind of answer.
    if (out.metric === 'tests' && !leader && !out.players.length && (out.team || out.opp)) out.metric = null;
    if (out.metric === 'tests' && !leader && !out.players.length && (out.place || out.host) && out.from != null) out.metric = null;
    if (out.players.length) out.kind = 'player';
    else if (out.metric) out.kind = 'leaders';
    else if (out.team || out.opp) {
      if (!out.team && out.opp) { out.team = out.opp; out.opp = null; }
      out.kind = 'team';
    } else if (out.host || out.place) {
      // A place and a year with nothing else asked ("Adelaide 1995"): the
      // Tests played there then (IJ, 2026-12-24). Otherwise its top scorers.
      if (out.from != null && !leader) out.kind = 'tests';
      else { out.kind = 'leaders'; out.metric = 'runs'; }
    }
    if (out.kind === 'leaders' && leader === false && !out.metric) out.metric = 'runs';
    if (out.kind === 'player' && out.team && !out.opp && out.team !== out.players[0].country) { out.opp = out.team; out.team = null; }
    return out;
  }

  // Several players share a name: the one who played in the asked-for years and
  // side first, then the one with most Tests.
  function choosePlayer(hits, f, X) {
    var list = hits.slice();
    var fits = function (p) {
      if (f.team && p.country !== f.team && f.team !== f.opp) return false;
      return true;
    };
    var good = list.filter(fits);
    if (good.length) list = good;
    if (f.from != null || f.to != null) {
      var inYears = list.filter(function (p) {
        var r = X.D.P.find(function (q) { return q[0] === p.id; });
        if (!r) return true;
        return (f.to == null || (r[4] || 0) <= f.to) && (f.from == null || (r[5] || 9999) >= f.from);
      });
      if (inYears.length) list = inYears;
    }
    return list.sort(function (a, b) { return b.tests - a.tests; });
  }

  // ── Working out the answer ──────────────────────────────────────────────
  function matchOk(X, f, pid, mid) {
    var m = X.D.M[mid]; if (!m) return false;
    var y = m[7];
    if (f.from != null && y < f.from) return false;
    if (f.to != null && y > f.to) return false;
    if (f.team && X.country.get(pid) !== f.team) return false;
    if (f.opp && oppFor(X, pid, mid) !== f.opp) return false;
    if (f.host && hostOf(X, m) !== f.host) return false;
    if (f.place && !placeHas(f.place, f.place.kind === 'g' ? m[1] : m[0])) return false;
    if (f.ha && haFor(X, pid, m) !== f.ha) return false;
    return true;
  }

  function sumPlayers(X, f, onlyIds) {
    var agg = new Map();
    function get(pid) {
      var a = agg.get(pid);
      if (!a) agg.set(pid, a = { pid: pid, tests: new Set(), inns: 0, no: 0, runs: 0, hs: -1, hsNo: false, hundreds: 0,
        fifties: 0, doubles: 0, ducks: 0, wkts: 0, conc: 0, fives: 0, bb: null, matchW: new Map(), bowled: false, list: new Map() });
      return a;
    }
    X.appear.forEach(function (r) {
      if (onlyIds && !onlyIds.has(r.pid)) return;
      if (matchOk(X, f, r.pid, r.mid)) get(r.pid).tests.add(r.mid);
    });
    X.inns.forEach(function (r) {
      if (onlyIds && !onlyIds.has(r.pid)) return;
      if (!matchOk(X, f, r.pid, r.mid)) return;
      var a = get(r.pid);
      var e = a.list.get(r.mid) || { bat: [], wk: 0, conc: 0, bowled: false };
      if (r.bat) {
        a.inns++; if (!r.out) a.no++;
        a.runs += r.runs;
        if (r.runs > a.hs || (r.runs === a.hs && !r.out)) { a.hs = r.runs; a.hsNo = !r.out; }
        if (r.runs >= 200) a.doubles++;
        if (r.runs >= 100) a.hundreds++; else if (r.runs >= 50) a.fifties++;
        if (r.runs === 0 && r.out) a.ducks++;
        e.bat.push(r.runs + (r.out ? '' : '*'));
      }
      if (r.bowled) {
        a.bowled = true; a.wkts += r.wk; a.conc += r.conc;
        if (r.wk >= 5) a.fives++;
        if (!a.bb || r.wk > a.bb[0] || (r.wk === a.bb[0] && r.conc < a.bb[1])) a.bb = [r.wk, r.conc];
        a.matchW.set(r.mid, (a.matchW.get(r.mid) || 0) + r.wk);
        e.wk += r.wk; e.conc += r.conc; e.bowled = true;
      }
      a.list.set(r.mid, e);
    });
    agg.forEach(function (a) {
      a.nTests = a.tests.size;
      a.avg = a.inns - a.no > 0 ? a.runs / (a.inns - a.no) : null;
      a.bowlavg = a.wkts > 0 ? a.conc / a.wkts : null;
      a.tens = 0; a.matchW.forEach(function (w) { if (w >= 10) a.tens++; });
    });
    return agg;
  }

  function leaders(X, f) {
    var metric = f.metric || 'runs';
    if (metric === 'd2') return dayList(X, f);
    if (metric === 'hs' || metric === 'bb' || metric === 'dd') return inningsList(X, f, metric);
    var agg = Array.from(sumPlayers(X, f).values());
    var filtered = f.team || f.opp || f.host || f.place || f.from != null || f.to != null || f.ha;
    var minInns = f.minInns != null ? f.minInns : (filtered ? 10 : 20);
    var minWkts = f.minWkts != null ? f.minWkts : (filtered ? 15 : 50);
    var val = function (a) {
      if (metric === 'tests') return a.nTests;
      if (metric === 'avg') return a.inns >= minInns ? a.avg : null;
      if (metric === 'bowlavg') return a.wkts >= minWkts ? a.bowlavg : null;
      return a[metric];
    };
    var rows = agg.filter(function (a) { var v = val(a); return v != null && v > 0; });
    rows.sort(function (a, b) { return f.asc ? val(a) - val(b) : val(b) - val(a) || b.nTests - a.nTests; });
    return { kind: 'leaders', metric: metric, rows: rows.slice(0, f.n), minInns: metric === 'avg' ? minInns : null,
      minWkts: metric === 'bowlavg' ? minWkts : null, total: rows.length };
  }

  function inningsList(X, f, metric) {
    var rows = [];
    X.inns.forEach(function (r) {
      if (!matchOk(X, f, r.pid, r.mid)) return;
      if (metric === 'hs' && r.bat) rows.push(r);
      if (metric === 'dd' && r.bat && X.dd.has(r.pid + '_' + r.mid + '_' + r.slot) && (!f.inns || r.slot === f.inns)) rows.push(r);
      if (metric === 'bb' && r.bowled && r.wk > 0) rows.push(r);
    });
    rows.sort(metric === 'hs' || metric === 'dd'
      ? function (a, b) { return b.runs - a.runs || (a.out - b.out) || a.mid - b.mid; }
      : function (a, b) { return b.wk - a.wk || a.conc - b.conc || a.mid - b.mid; });
    return { kind: 'innings', metric: metric, rows: rows.slice(0, metric === 'dd' ? Math.max(f.n, 100) : f.n), total: rows.length };
  }

  // Days of 200+ (D.D2: [test, pid, slot, day, start, end, endNotOut, runs]), biggest first.
  function dayList(X, f) {
    var ids = f.players && f.players.length ? new Set(f.players.map(function (p) { return p.id; })) : null;
    var rows = (X.D.D2 || []).filter(function (r) {
      if (ids && !ids.has(r[1])) return false;
      if (f.inns && r[2] !== f.inns) return false;
      return matchOk(X, f, r[1], r[0]);
    });
    return { kind: 'days', metric: 'd2', rows: rows.slice(0, Math.max(f.n, 50)), total: rows.length };
  }

  function playerAnswer(X, f) {
    var ids = new Set(f.players.map(function (p) { return p.id; }));
    var fp = Object.assign({}, f, { team: null });
    var agg = sumPlayers(X, fp, ids);
    return { kind: 'player', rows: f.players.map(function (p) { return { p: p, a: agg.get(p.id) || null }; }) };
  }

  function resultOf(X, mid) {
    var m = X.D.M[mid], res = (X.D.R && X.D.R[m[8]]) || '';
    var n1 = X.D.T[m[2]], n2 = X.D.T[m[3]];
    if (!res || /drawn|tied|abandoned|no result/i.test(res)) return { res: res, winner: null };
    return { res: res, winner: res.indexOf(n1) === 0 ? n1 : (res.indexOf(n2) === 0 ? n2 : null) };
  }

  function teamAnswer(X, f) {
    var team = f.team, out = { kind: 'team', team: team, opp: f.opp, p: 0, w: 0, l: 0, d: 0, tests: [] };
    Object.keys(X.D.M).forEach(function (k) {
      var m = X.D.M[k], n1 = X.D.T[m[2]], n2 = X.D.T[m[3]];
      if (n1 !== team && n2 !== team) return;
      var other = n1 === team ? n2 : n1;
      if (f.opp && other !== f.opp) return;
      if (f.from != null && m[7] < f.from) return;
      if (f.to != null && m[7] > f.to) return;
      if (f.host && hostOf(X, m) !== f.host) return;
      if (f.place && !placeHas(f.place, f.place.kind === 'g' ? m[1] : m[0])) return;
      var loc = hostOf(X, m);
      if (f.ha === 'home' && loc !== team) return;
      if (f.ha === 'away' && (loc === team || !loc)) return;
      var r = resultOf(X, k);
      out.p++;
      if (!r.winner) out.d++; else if (r.winner === team) out.w++; else out.l++;
      out.tests.push({ k: +k, m: m, other: other, res: r.res });
    });
    out.tests.sort(function (a, b) { return b.k - a.k; });
    // Leading run-scorer and wicket-taker for the side in those Tests.
    if (out.p) {
      var f2 = Object.assign({}, f, { players: [], metric: 'runs', n: 1 });
      var bats = leaders(X, Object.assign({}, f2, { metric: 'runs' })).rows[0];
      var bowl = leaders(X, Object.assign({}, f2, { metric: 'wkts' })).rows[0];
      out.topBat = bats || null; out.topBowl = bowl || null;
    }
    return out;
  }

  // Tests at a ground or in a country in the years asked; one Test goes
  // straight to it.
  function testsAnswer(X, f) {
    var rows = [];
    Object.keys(X.D.M).forEach(function (k) {
      var m = X.D.M[k];
      if (f.from != null && m[7] < f.from) return;
      if (f.to != null && m[7] > f.to) return;
      if (f.host && hostOf(X, m) !== f.host) return;
      if (f.place && !placeHas(f.place, f.place.kind === 'g' ? m[1] : m[0])) return;
      rows.push({ k: +k, m: m, res: resultOf(X, k).res });
    });
    rows.sort(function (a, b) { return a.k - b.k; });
    if (rows.length === 1) return { kind: 'test', k: rows[0].k, res: rows[0].res };
    return { kind: 'tests', rows: rows };
  }

  function answer(X, f) {
    if (f.kind === 'test') return { kind: 'test', k: f.test };
    if (f.kind === 'player') return playerAnswer(X, f);
    if (f.kind === 'leaders') return leaders(X, f);
    if (f.kind === 'team') return teamAnswer(X, f);
    if (f.kind === 'tests') return testsAnswer(X, f);
    return { kind: 'none' };
  }

  // ── Showing it ──────────────────────────────────────────────────────────
  function scorecardPath(X, k) {
    var m = X.D.M[k]; if (!m) return '#';
    return '/scorecard/' + k + '-' + slug([m[7], X.D.T[m[2]], 'v', X.D.T[m[3]], X.D.C && X.D.C[m[0]]].filter(Boolean).join(' ')) + '/';
  }
  var playerLink = function (p) { return '<a href="/player/' + encodeURIComponent(p.id) + '/">' + esc(p.name) + '</a>'; };
  var f1 = function (v) { return v == null ? '\u2014' : v.toFixed(2); };

  function describe(f) {
    var bits = [];
    if (f.players.length) bits.push(f.players.map(function (p) { return p.name; }).join(' and '));
    if (f.kind === 'leaders' || f.kind === 'innings') bits.push(f.metric === 'd2' ? METRIC_LABEL.d2 + ' (200 or more, since 2000)' : f.metric === 'dd' ? 'batters with ' + METRIC_LABEL.dd + (f.inns ? ', ' + ['', 'first', 'second', 'third', 'fourth'][f.inns] + ' innings of the Test' : '') : (f.asc && f.metric === 'bowlavg' ? 'best ' : 'most ') + (METRIC_LABEL[f.metric] || 'runs'));
    if (f.kind === 'team' && f.team) bits.push(f.team + (f.opp ? ' v ' + f.opp : '') + ' results');
    if (f.kind === 'tests') bits.push('Tests');
    if (f.kind !== 'team') { if (f.team) bits.push('for ' + f.team); if (f.opp) bits.push('v ' + f.opp); }
    if (f.host) bits.push('in ' + f.host);
    if (f.place) bits.push('at ' + f.place.name);
    if (f.ha) bits.push(f.ha);
    if (f.from != null && f.to != null) bits.push(f.from === f.to ? 'in ' + f.from : f.from + '\u2013' + f.to);
    else if (f.from != null) bits.push('since ' + f.from);
    else if (f.to != null) bits.push('up to ' + f.to);
    return bits.join(' \u00b7 ');
  }

  function render(X, f, r) {
    var h = '';
    if (r.kind === 'none') {
      return '<p class="cts-miss">Banky couldn\u2019t follow that one. Try a player, a side, a ground or a record, for example:</p>' + examples();
    }
    h += '<div class="cts-read">Showing: <b>' + esc(describe(f) || f.q) + '</b>' +
      (f.haiku ? ' <span class="cts-ign">(read with Claude Haiku)</span>' : '') +
      (f.heard.length ? ' <span class="cts-ign">(read ' + f.heard.map(function (x) { return '\u201c' + esc(x[0]) + '\u201d as ' + esc(x[1]); }).join(', ') + ')</span>' : '') +
      (f.ignored.length ? ' <span class="cts-ign">(didn\u2019t use: ' + esc(f.ignored.join(', ')) + ')</span>' : '') + '</div>';
    if (r.kind === 'test') {
      var m = X.D.M[r.k];
      if (!m) return h + '<p class="cts-miss">No Test with that number.</p>';
      return h + '<p><a href="' + scorecardPath(X, r.k) + '">Test #' + r.k + ': ' + esc(m[7] + ' ' + X.D.T[m[2]] + ' v ' + X.D.T[m[3]] + ', ' + ((X.D.G && X.D.G[m[1]]) || (X.D.C && X.D.C[m[0]]) || '')) + '</a></p>' +
        (r.res ? '<p class="cts-note">' + esc(r.res) + '</p>' : '');
    }
    if (r.kind === 'tests') {
      if (!r.rows.length) return h + '<p class="cts-miss">No Tests there in those years.</p>';
      return h + table(['Test', 'Year', 'Match', 'Ground', 'Result'], r.rows.map(function (x) {
        return ['<a href="' + scorecardPath(X, x.k) + '">#' + x.k + '</a>', x.m[7],
          esc(X.D.T[x.m[2]] + ' v ' + X.D.T[x.m[3]]), esc((X.D.G && X.D.G[x.m[1]]) || (X.D.C && X.D.C[x.m[0]]) || ''), esc(x.res || '')];
      }), true);
    }
    if (r.kind === 'player') {
      r.rows.forEach(function (x) {
        var a = x.a, p = x.p;
        h += '<div class="cts-card"><div class="cts-name">' + playerLink(p) + ' <span>' + esc(p.country) + '</span></div>';
        if (!a || !a.nTests) { h += '<p class="cts-miss">No Tests match.</p></div>'; return; }
        h += table(['Tests', 'Inns', 'NO', 'Runs', 'HS', 'Avg', '100s', '50s'],
          [[a.nTests, a.inns, a.no, a.runs, a.hs >= 0 ? a.hs + (a.hsNo ? '*' : '') : '\u2014', f1(a.avg), a.hundreds, a.fifties]]);
        if (a.bowled) h += table(['Wkts', 'Runs', 'Avg', 'Best', '5w', '10w'],
          [[a.wkts, a.conc, f1(a.bowlavg), a.bb ? a.bb[0] + '/' + a.bb[1] : '\u2014', a.fives, a.tens]]);
        if (a.list.size && a.list.size <= 30 && (f.opp || f.host || f.place || f.from != null || f.to != null || f.ha)) {
          var rows = Array.from(a.list.entries()).sort(function (u, v) { return u[0] - v[0]; }).map(function (e) {
            var mm = X.D.M[e[0]];
            return ['<a href="' + scorecardPath(X, e[0]) + '">' + mm[7] + '</a>', esc(oppFor(X, p.id, e[0]) ? 'v ' + oppFor(X, p.id, e[0]) : ''),
              esc((X.D.G && X.D.G[mm[1]]) || (X.D.C && X.D.C[mm[0]]) || ''), esc(e[1].bat.join(' & ') || '\u2014'),
              e[1].bowled ? e[1].wk + '/' + e[1].conc : ''];
          });
          h += '<details class="cts-more"><summary>Test by Test (' + rows.length + ')</summary>' +
            table(['Year', 'Against', 'Ground', 'Batting', 'Bowling'], rows, true) + '</details>';
        }
        h += '</div>';
      });
      if (f.alts.length) h += '<p class="cts-alt">Also called that: ' + f.alts.map(function (p) { return playerLink(p) + ' (' + esc(p.country) + ')'; }).join(', ') + '</p>';
      return h;
    }
    if (r.kind === 'leaders') {
      if (!r.rows.length) return h + '<p class="cts-miss">Nobody qualifies.</p>';
      var bowl = BOWLING_METRICS[r.metric];
      var head = bowl ? ['#', 'Player', 'Tests', 'Wkts', 'Avg', '5w', 'Best'] : ['#', 'Player', 'Tests', 'Inns', 'Runs', 'Avg', '100s', '50s'];
      var extra = { ducks: 'Ducks', doubles: '200s', tens: '10w' }[r.metric];
      if (extra) head.push(extra);
      var body = r.rows.map(function (a, i) {
        var p = X.byId.get(a.pid) || { id: a.pid, name: '?', country: '' };
        var row = bowl
          ? [i + 1, playerLink(p) + ' <span class="cts-c">' + esc(p.country) + '</span>', a.nTests, a.wkts, f1(a.bowlavg), a.fives, a.bb ? a.bb[0] + '/' + a.bb[1] : '\u2014']
          : [i + 1, playerLink(p) + ' <span class="cts-c">' + esc(p.country) + '</span>', a.nTests, a.inns, a.runs, f1(a.avg), a.hundreds, a.fifties];
        if (extra) row.push(a[r.metric]);
        return row;
      });
      var note = r.minInns ? 'At least ' + r.minInns + ' innings.' : r.minWkts ? 'At least ' + r.minWkts + ' wickets.' : '';
      return h + table(head, body, true) + (note ? '<p class="cts-note">' + note + ' Ask \u201cminimum 30 innings\u201d to change it.</p>' : '');
    }
    if (r.kind === 'days') {
      if (!r.rows.length) return h + '<p class="cts-miss">' + ((X.D.D2 || []).length ? 'Nothing matches.' : 'Banky is still putting this list together. Ask again soon.') + '</p>';
      return h + table(['#', 'Player', 'In the day', 'The day', 'Final', 'Against', 'Ground', 'Year'], r.rows.map(function (d, i) {
        var p = X.byId.get(d[1]) || { id: d[1], name: '?' }, mm = X.D.M[d[0]];
        var inn = X.inns.find(function (x) { return x.pid === d[1] && x.mid === d[0] && x.slot === d[2]; });
        return [i + 1, playerLink(p), d[7], esc(d[3] + ': ' + d[4] + ' \u2192 ' + d[5] + (d[6] ? '*' : '')),
          inn ? inn.runs + (inn.out ? '' : '*') : '', esc(oppFor(X, d[1], d[0])),
          esc((mm && X.D.G && X.D.G[mm[1]]) || ''), mm ? '<a href="' + scorecardPath(X, d[0]) + '">' + mm[7] + '</a>' : ''];
      }), true) + '<p class="cts-note">Days of 200 or more runs by one batter, Tests since 2000. From close-of-play scores in published match reports.</p>';
    }
    if (r.kind === 'innings' && r.metric === 'dd') {
      if (!r.rows.length) return h + '<p class="cts-miss">' + (X.dd.size ? 'Nothing matches.' : 'Banky is still putting this list together. Ask again soon.') + '</p>';
      var byInns = [0, 0, 0, 0, 0], notes = [], probable = false;
      r.rows.forEach(function (x) { byInns[x.slot]++; });
      var split = '<p class="cts-note">By innings of the Test: ' + [1, 2, 3, 4].map(function (k) {
        return ['', '1st', '2nd', '3rd', '4th'][k] + ' ' + byInns[k]; }).join(' \u00b7 ') + '</p>';
      return h + split + table(['#', 'Player', 'Score', 'Inns', 'The two days', 'Against', 'Ground', 'Year'], r.rows.map(function (x, i) {
        var p = X.byId.get(x.pid) || { id: x.pid, name: '?' }, mm = X.D.M[x.mid], d = X.dd.get(x.pid + '_' + x.mid + '_' + x.slot);
        // A probable row (IJ, 2026-12-23: Hunte and Sobers, 1958) is counted but has no day figures
        if (d[8]) probable = true; else if (d[7]) notes.push(d[7]);
        return [i + 1, playerLink(p), x.runs + (x.out ? '' : '*'), ['', '1st', '2nd', '3rd', '4th'][x.slot] || '',
          // A retired-hurt note replaces the star; a rest-day or washout note marks the second day (IJ, 2026-12-22)
          d[8] ? 'Not yet confirmed\u2021' :
          esc(d[3] + ': ' + d[4] + (d[7] && /^Retired/.test(d[7]) ? '\u2020' : '*') + ' \u00b7 ' + d[5] + (d[7] && !/^Retired/.test(d[7]) ? '\u2020' : '') + ': ' + d[6]), esc(oppFor(X, x.pid, x.mid)),
          esc((X.D.G && X.D.G[mm[1]]) || ''), '<a href="' + scorecardPath(X, x.mid) + '">' + mm[7] + '</a>'];
      }), true) + (notes.length ? '<p class="cts-note">' + notes.map(function (n) { return '\u2020 ' + esc(n); }).join('<br>') + '</p>' : '') +
        (probable ? '<p class="cts-note">\u2021 Very probably qualifies, but the day scores aren\u2019t yet confirmed by a match report. Counted; we\u2019ll update this if that changes.</p>' : '') +
        '<p class="cts-note">100 or more on one day, unbeaten at stumps, then 100 or more the next day. * not out. From close-of-play scores in match reports.</p>';
    }
    if (r.kind === 'innings') {
      if (!r.rows.length) return h + '<p class="cts-miss">Nothing matches.</p>';
      return h + table(['#', 'Player', r.metric === 'hs' ? 'Score' : 'Figures', 'Against', 'Ground', 'Year'], r.rows.map(function (x, i) {
        var p = X.byId.get(x.pid) || { id: x.pid, name: '?' }, mm = X.D.M[x.mid];
        return [i + 1, playerLink(p), r.metric === 'hs' ? x.runs + (x.out ? '' : '*') : x.wk + '/' + x.conc, esc(oppFor(X, x.pid, x.mid)),
          esc((X.D.G && X.D.G[mm[1]]) || ''), '<a href="' + scorecardPath(X, x.mid) + '">' + mm[7] + '</a>'];
      }), true);
    }
    if (r.kind === 'team') {
      if (!r.p) return h + '<p class="cts-miss">No Tests match.</p>';
      h += table(['Tests', 'Won', 'Lost', 'Drawn/tied', 'Win %'], [[r.p, r.w, r.l, r.d, (100 * r.w / r.p).toFixed(1)]]);
      if (r.topBat || r.topBowl) {
        h += '<p class="cts-note">' + (r.topBat ? 'Most runs: ' + playerLink(X.byId.get(r.topBat.pid)) + ' ' + r.topBat.runs : '') +
          (r.topBat && r.topBowl ? ' \u00b7 ' : '') + (r.topBowl ? 'Most wickets: ' + playerLink(X.byId.get(r.topBowl.pid)) + ' ' + r.topBowl.wkts : '') + '</p>';
      }
      h += '<details class="cts-more"><summary>The Tests, latest first (' + r.tests.length + ')</summary>' +
        table(['Test', 'Year', 'Against', 'Ground', 'Result'], r.tests.slice(0, 100).map(function (t) {
          return ['<a href="' + scorecardPath(X, t.k) + '">' + t.k + '</a>', t.m[7], esc(t.other), esc((X.D.G && X.D.G[t.m[1]]) || ''), esc(t.res || '\u2014')];
        }), true) + '</details>';
      return h;
    }
    return h;
  }

  function table(head, rows, left2) {
    return '<div class="cts-tw"><table class="cts-t"><thead><tr>' + head.map(function (x, i) {
      return '<th' + (left2 && i < 2 ? ' class="l"' : '') + '>' + esc(x) + '</th>';
    }).join('') + '</tr></thead><tbody>' + rows.map(function (r) {
      return '<tr>' + r.map(function (c, i) { return '<td' + (left2 && i < 2 ? ' class="l"' : '') + '>' + c + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
  }

  var EXAMPLES = ['Root runs in Australia since 2015', 'most wickets v India', 'England in India', 'Lyon at Adelaide',
    'highest scores at Lord\u2019s', 'best bowling average since 2000', 'Tendulkar v Australia', 'most hundreds for Pakistan'];
  function examples() {
    return '<div class="cts-ex">' + EXAMPLES.map(function (e) { return '<button type="button" data-cts-ex="' + esc(e) + '">' + esc(e) + '</button>'; }).join('') + '</div>';
  }

  // ── Keyword fallback ────────────────────────────────────────────────────
  var SITE_PAGES = [
    ['Batting records', '/batting.html', 'batting batters runs averages hundreds centuries bazball'],
    ['Bowling records', '/bowling.html', 'bowling bowlers wickets economy five-fors'],
    ['Wicket-keeping records', '/keeping.html', 'keeping keepers wicketkeepers dismissals catches stumpings'],
    ['Captaincy records', '/captaincy.html', 'captaincy captains captain'],
    ['Countries: head to head', '/countries.html', 'countries head to head results teams'],
    ['Compare players', '/compare.html', 'compare comparison players'],
    ['Fixtures', '/fixtures.html', 'fixtures schedule upcoming tests'],
    ['Scores', '/scores.html', 'scores live results'],
    ['World Test Championship race', '/wtc.html', 'wtc world test championship table final lords'],
    ['Match simulations', '/simulations.html', 'simulations simulator predict'],
    ['The Yorker quiz', '/yorker.html', 'yorker quiz'],
    ['Honours Board', '/honours.html', 'honours board members'],
    ['Every player', '/players.html', 'players list'],
    ['All stories', '/all-stories/', 'stories articles writing']
  ];
  var KW_ORDER = { player: 0, story: 1, yorker: 2, googly: 3, dispatch: 4, series: 5, country: 6, page: 7 };
  var KW_LABEL = { player: 'Players', story: 'Stories', yorker: 'Past Yorker questions', googly: 'Past Googlies',
    dispatch: 'The Dispatch', series: 'Series', country: 'Countries', page: 'Pages' };
  var titleCase = function (slugText) {
    return slugText.split('-').map(function (w, i) {
      return (i && /^(in|v|and|of|the)$/.test(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ').replace(/ (\d{4}) (\d{2})$/, ' $1-$2');
  };

  // items: [{ type, label, href, text, note }] built from what's at hand.
  function keywordItems(X, extra) {
    var items = [];
    (X ? X.players : []).forEach(function (p) {
      if (!p.tests) return;
      items.push({ type: 'player', label: p.name, href: '/player/' + encodeURIComponent(p.id) + '/', note: p.country,
        text: norm(p.full + ' ' + p.name + ' ' + p.country), weight: Math.min(p.tests, 150) / 150 });
    });
    ((extra && extra.stories) || []).forEach(function (a) {
      items.push({ type: 'story', label: a.headline, href: '/a/' + encodeURIComponent(a.id) + '/', note: a.note || '',
        text: norm(a.headline + ' ' + (a.summary || '') + ' ' + (a.body || '')), head: norm(a.headline) });
    });
    ((extra && extra.urls) || []).forEach(function (u) {
      var m = /^\/(series|country)\/([a-z0-9-]+)\/$/.exec(u);
      if (!m) return;
      var label = titleCase(m[2]);
      items.push({ type: m[1], label: m[1] === 'country' ? label + ': Test history' : label, href: u, text: norm(m[2].replace(/-/g, ' ')) });
    });
    ((extra && extra.yorker) || []).forEach(function (y) {
      items.push({ type: 'yorker', label: y.question, href: '/yorker/' + encodeURIComponent(y.edition) + '/', note: y.editionName,
        summary: 'Answer: ' + y.answer, question: y.question,
        text: norm(y.question + ' ' + y.options.join(' ') + ' ' + (y.explainer || '')), head: norm(y.question) });
    });
    ((extra && extra.googlies) || []).forEach(function (g) {
      items.push({ type: 'googly', label: g.question, href: '', note: g.date, summary: 'Answer: ' + g.answer, question: g.question,
        text: norm(g.question + ' ' + (g.options || []).join(' ') + ' ' + (g.note || '')), head: norm(g.question) });
    });
    ((extra && extra.dispatch) || []).forEach(function (d) {
      items.push({ type: 'dispatch', label: 'Issue ' + d.n + ': ' + d.title, href: '/dispatch/' + encodeURIComponent(d.n) + '/', note: d.date,
        text: norm(d.title + ' ' + (d.text || '')), head: norm(d.title) });
    });
    SITE_PAGES.forEach(function (pg) { items.push({ type: 'page', label: pg[0], href: pg[1], text: norm(pg[0] + ' ' + pg[2]) }); });
    items.forEach(function (it) { it.words = it.text.split(' '); });
    return items;
  }

  // Words that say how to search, not what for ("find all articles with cake"):
  // left out of the keyword search so they can't match by themselves (IJ,
  // 2026-12-19: "find" and "articles" brought up Dispatch issues with no cake).
  var ASK_WORDS = new Set(('find search look looking show give tell want see read any anything something there ' +
    'please pls can could you would like about mention mentions mentioning mentioned contain contains containing ' +
    'include includes including related regarding featuring feature features article articles story stories piece ' +
    'pieces post posts writing written wrote write site page pages everything every some that this those these').split(' '));
  function keywordSearch(items, q, perType) {
    var toks = norm(q).split(' ').filter(function (w) { return w && (w.length >= 3 || /^\d+$/.test(w)) && !STOP.has(w) && !ASK_WORDS.has(w); });
    if (!toks.length) return [];
    var need = Math.max(1, Math.ceil(toks.length / 2));
    var hits = [];
    items.forEach(function (it) {
      var score = 0, matched = 0;
      toks.forEach(function (t) {
        if (it.words.indexOf(t) >= 0) { score += 2; matched++; }
        else if (it.words.some(function (w) { return w.length > t.length && w.indexOf(t) === 0; })) { score += 1; matched++; }
      });
      if (matched < need) return;
      if (it.head && toks.some(function (t) { return it.head.indexOf(t) >= 0; })) score += 1;   // in a story's headline
      hits.push({ it: it, score: score + (it.weight || 0) });
    });
    hits.sort(function (a, b) { return b.score - a.score || KW_ORDER[a.it.type] - KW_ORDER[b.it.type]; });
    var count = {}, out = [];
    hits.forEach(function (h) {
      var t = h.it.type; count[t] = (count[t] || 0) + 1;
      if (count[t] <= (perType || 5)) out.push(h.it);
    });
    return out;
  }

  // For readers without a subscription: what Banky found but keeps for subscribers.
  // also: the stats line above already has the Subscribe link, so no second one.
  function heldLine(stories, yorkers, also) {
    if (!stories && !yorkers) return '';
    var parts = [];
    if (stories) parts.push(stories + (stories === 1 ? ' story' : ' stories'));
    if (yorkers) parts.push(yorkers + ' past Yorker question' + (yorkers === 1 ? '' : 's'));
    if (also) return '<p class="cts-sub">Banky also found ' + parts.join(' and ') + ' on that, for subscribers.</p>';
    return '<p class="cts-sub">Banky found ' + parts.join(' and ') + ' on that. <a href="/subscribe.html?from=ask-banky">Subscribe</a> to search ' +
      (stories + yorkers === 1 ? 'it' : 'them') + '.</p>';
  }
  // alsoNote: true = under a stats answer; 'found' = the Ask Banky page's own heading.
  // archiveQ: when given, the Stories list ends with a link to the same search in the Members' Archive.
  function renderKeywords(hits, alsoNote, archiveQ) {
    if (!hits.length) return '';
    var groups = {};
    hits.forEach(function (it) { (groups[it.type] = groups[it.type] || []).push(it); });
    var h = alsoNote === 'found' ? '<p class="cts-miss">Here\u2019s what Banky found on the site:</p>'
      : alsoNote ? '<p class="cts-miss">Also on the site:</p>'
      : '<p class="cts-miss">Banky couldn\u2019t turn that into a stats question, but here\u2019s what matches on the site:</p>';
    Object.keys(KW_ORDER).forEach(function (t) {
      if (!groups[t]) return;
      h += '<div class="cts-kw"><div class="cts-kw-h">' + KW_LABEL[t] + '</div><ul>' + groups[t].map(function (it) {
        return '<li>' + (it.href ? '<a href="' + esc(it.href) + '">' + esc(it.label) + '</a>' : esc(it.label)) +
          (it.note ? ' <span class="cts-c">' + esc(it.note) + '</span>' : '') +
          (it.summary ? '<div class="cts-sum">' + esc(it.summary) + '</div>' : '') + '</li>';
      }).join('') + (t === 'story' && archiveQ ? '<li><a href="/archive.html?ask=' + encodeURIComponent(archiveQ) +
        '">Search the Members\u2019 Archive for this \u2192</a></li>' : '') + '</ul></div>';
    });
    return h;
  }

  // ── Live Yorker guard ───────────────────────────────────────────────────
  var YK_GENERIC = new Set(('which whose name named called known first last one two three four five six seven ' +
    'eight nine ten following these this that there here also team side country game day days month months new old ' +
    'yorker question answer quiz').split(' '));
  function ykStem(w) { return (w.length > 4 && /s$/.test(w) && !/ss$/.test(w)) ? w.slice(0, -1) : w; }
  function contentWords(s) {
    var out = [];
    norm(s).split(' ').forEach(function (w) {
      if (!w || !(w.length >= 3 || /^\d+$/.test(w)) || STOP.has(w) || YK_GENERIC.has(w)) return;
      w = ykStem(w);
      if (out.indexOf(w) < 0) out.push(w);
    });
    return out;
  }
  // live: [{ question, options, correctIndex }]. Returns the live question the
  // reader's words look like, or null. Close enough = at least half of the
  // question's own words (two or more), or three or more making up two-thirds
  // of what the reader typed; a one- or two-word question needs all of its
  // words. Two common words alone ("wickets India") are not enough.
  function yorkerMatch(q, live) {
    var R = contentWords(q);
    if (!R.length || !live || !live.length) return null;
    for (var i = 0; i < live.length; i++) {
      var Q = contentWords(live[i] && live[i].question);
      if (!Q.length) continue;
      var shared = R.filter(function (w) { return Q.indexOf(w) >= 0; }).length;
      if ((Q.length <= 2 && shared === Q.length) ||
          (shared >= 2 && shared / Q.length >= 0.5) ||
          (shared >= 3 && shared / R.length >= 0.67)) return live[i];
      // "Did Anderson or Broad take more wickets?": two of the options named,
      // plus a word of the question. An option counts when its last word
      // (a surname, a year, a ground) is in what the reader typed.
      var named = (live[i].options || []).filter(function (o) {
        var ow = contentWords(o);
        return ow.length && R.indexOf(ow[ow.length - 1]) >= 0;
      }).length;
      if (named >= 2 && shared >= 1) return live[i];
    }
    return null;
  }
  var WINKS = [
    'Nice try \ud83d\ude09 That one\u2019s in this month\u2019s Yorker, so you\u2019ll have to face it yourself.',
    'Ha! Banky knows that one, and he\u2019s not telling \ud83d\ude09 It\u2019s a Yorker question.',
    'Straight out of this month\u2019s Yorker? Nice try \ud83d\ude09',
    'Banky\u2019s keeping a straight bat on that one \ud83d\ude09 You\u2019ll find it in the Yorker.',
    'No peeking \ud83d\ude09 That\u2019s a Yorker question. Go on, have a go.'
  ];
  function renderWink(rand) {
    var r = typeof rand === 'number' ? rand : Math.random();
    return '<p class="cts-wink">' + esc(WINKS[Math.floor(r * WINKS.length) % WINKS.length]) + '</p>' +
      '<p class="cts-note"><a href="/yorker.html">Play this month\u2019s Yorker \u2192</a></p>';
  }
  // A finished edition: published, its month before this one.
  function isPastEdition(ed, today) {
    var g = String((ed && ed.goLive) || '');
    return !!(ed && ed.published === true && /^\d{4}-\d{2}-\d{2}$/.test(g) && g.slice(0, 7) < String(today).slice(0, 7));
  }
  function isLiveEdition(ed, today) {
    var g = String((ed && ed.goLive) || '');
    return !!(ed && ed.published === true && /^\d{4}-\d{2}-\d{2}$/.test(g) && g <= today && g.slice(0, 7) === String(today).slice(0, 7));
  }
  // A stats-looking question (for readers without the stats): a metric word or a side.
  // Single words like "wicket" or "run" are left out: "who kept wicket" isn't a stats question.
  var STATS_SKIP = { wicket: 1, run: 1, hundred: 1, century: 1, duck: 1, average: 1, avg: 1, tests: 1, matches: 1, caps: 1, appearances: 1 };
  function looksLikeStats(q) {
    var n = ' ' + norm(q) + ' ';
    return METRICS.some(function (m) { return !STATS_SKIP[m[0]] && n.indexOf(' ' + m[0] + ' ') >= 0; }) ||
      ALIASES.some(function (a) { return a[0].length > 3 && n.indexOf(' ' + a[0] + ' ') >= 0; });
  }

  function capPerType(hits, n) {
    var count = {};
    return hits.filter(function (it) { count[it.type] = (count[it.type] || 0) + 1; return count[it.type] <= n; });
  }

  // ── Banky's fun answers and the serious line ─────────────────────────────
  var FUN_STOP = new Set(('i im ive id me my mine a an the to do does did should what whats how is it its any are am ' +
    'be been of for on in at and or with this that can could would will just so if there here some get got about ' +
    'all when where why which need want tip tips any').split(' '));
  var FUN_FILLER = new Set(('banky please help advice today tonight again lately recently anymore more now who ' +
    'really mate guys so much very ever pls plz hey hi hello').split(' '));
  var FUN_SPELL = { favorite: 'favourite', color: 'colour', traveling: 'travelling' };
  function funWords(s) {
    var out = [];
    norm(String(s || '').replace(/-/g, ' ')).split(' ').forEach(function (w) {
      if (!w || FUN_STOP.has(w)) return;
      w = ykStem(FUN_SPELL[w] || w);
      if (out.indexOf(w) < 0) out.push(w);
    });
    return out;
  }
  // The fun answer whose question (or one of its other phrasings) the reader
  // asked, word for word give or take a couple of filler words; else null.
  // A trip to a Test nation ("Traveling to England for the Ashes - what do I do
  // while I am there?") goes to that country's travel answer, however it's
  // worded: a travel word and a country, and no statistic asked for.
  var TRAVEL = /\b(travel+ing|travel|trip|visit|visiting|heading|holiday|vacation|going to|go to|fly(ing)? to|while i(?: a|')m there|when i(?: a|')m there|tips|advice|what (?:do|should|can) i do|what to do|things to do|where (?:do|should) i)\b/;
  var TRAVEL_PLACE = { 'west indies': 43, caribbean: 43, windies: 43, nz: 44, uk: 39, sa: 42 };
  function travelMatch(q, items) {
    var n = ' ' + norm(String(q || '').replace(/-/g, ' ')) + ' ';
    if (!TRAVEL.test(n) || !items) return null;
    if (METRICS.some(function (m) { return n.indexOf(' ' + m[0] + ' ') >= 0 && !/^(tests?|matches|caps|appearances)$/.test(m[0]); })) return null;
    var travel = items.filter(function (it) { return it.group === 'travel'; });
    var hit = null;
    Object.keys(TEAM_ALIASES).some(function (team) {
      return TEAM_ALIASES[team].some(function (a) {
        if (a.length < 4 || n.indexOf(' ' + a + ' ') < 0) return false;
        hit = travel.filter(function (it) { return norm(it.q + ' ' + (it.also || []).join(' ')).indexOf(norm(team)) >= 0; })[0] || null;
        return !!hit;
      });
    });
    if (!hit) Object.keys(TRAVEL_PLACE).some(function (k) {
      if (n.indexOf(' ' + k + ' ') < 0) return false;
      hit = travel.filter(function (it) { return it.id === TRAVEL_PLACE[k]; })[0] || null; return !!hit;
    });
    return hit;
  }
  function funMatch(q, items) {
    var R = funWords(q);
    if (!R.length || !items) return null;
    var trip = travelMatch(q, items);
    if (trip) return trip;
    for (var i = 0; i < items.length; i++) {
      var it = items[i], phr = [it.q].concat(it.also || []);
      for (var j = 0; j < phr.length; j++) {
        var P = funWords(phr[j]);
        if (!P.length || P.some(function (w) { return R.indexOf(w) < 0; })) continue;
        var extra = R.filter(function (w) { return P.indexOf(w) < 0; });
        if (extra.length <= 2 && extra.every(function (w) { return FUN_FILLER.has(w); })) return it;
      }
    }
    return null;
  }
  // Did Banky read the whole question by himself? Not if he found nothing,
  // guessed a name by sound, or left a word of substance unused. Only then is
  // Claude Haiku asked (IJ, 2026-12-18).
  function meaningfulIgnored(f) {
    return ((f && f.ignored) || []).filter(function (w) {
      return w && w.length >= 3 && /[a-z]/.test(w) && !FUN_STOP.has(w) && !FUN_FILLER.has(w) && !STOP.has(w);
    });
  }
  function cleanReading(f, r) {
    return !!(r && r.kind !== 'none' && f && !(f.heard && f.heard.length) && !meaningfulIgnored(f).length);
  }
  // Banky's reading and Haiku's reply ({ phrase, fun } or null) → what to show:
  // a ready answer, Haiku's reading, Banky's own, or "can't answer that yet".
  // Without a reply, Banky's own reading stands, as before Haiku.
  function decide(X, f0, r0, reply, items) {
    if (!reply) return r0.kind !== 'none' ? { use: 'banky', f: f0, r: r0 } : { use: 'none' };
    // Two named players read cleanly ("Sachin or Lara, who's better") is a
    // comparison: that beats a ready answer.
    if (reply.fun && r0.kind !== 'none' && f0.players && f0.players.length >= 2 && !(f0.heard && f0.heard.length)) return { use: 'banky', f: f0, r: r0 };
    if (reply.fun) {
      var it = (items || []).filter(function (x) { return x.id === reply.fun; })[0];
      if (it) return { use: 'fun', item: it };
    }
    if (reply.phrase && X) {
      var f1 = parse(reply.phrase, X), r1 = answer(X, f1);
      if (r1.kind !== 'none') { f1.q = f0.q; f1.haiku = reply.phrase; return { use: 'haiku', f: f1, r: r1 }; }
    }
    // Haiku says Banky can't answer it. Trust Banky's reading only if he
    // didn't guess a name by sound (that is where the wrong answers came from).
    if (r0.kind !== 'none' && !(f0.heard && f0.heard.length)) return { use: 'banky', f: f0, r: r0 };
    return { use: 'cant' };
  }
  // An email address, or 7+ digits in one run (a phone number): such questions are never kept.
  function hasContactDetails(q) {
    var s = String(q || '');
    if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(s)) return true;
    return (s.match(/\+?\d[\d\s().-]{5,}\d/g) || []).some(function (r) { return (r.match(/\d/g) || []).length >= 7; });
  }
  function isSerious(q, triggers) {
    var n = ' ' + norm(String(q || '').replace(/-/g, ' ')) + ' ';
    return (triggers || []).some(function (t) {
      var k = norm(String(t).replace(/-/g, ' '));
      return k && n.indexOf(' ' + k + ' ') >= 0;
    });
  }
  // When Banky finds nothing at all he tells a joke (IJ, 2026-12-17), but not
  // after words that sound sad or worried: a joke there could hurt.
  var GENTLE = /\b(die[sd]?|dying|dead|death|funeral|passed away|grie[fv]\w*|sick|ill|hospital|cancer|hurt\w*|scared|afraid|frighten\w*|alone|lonely|sad|crying|cry|depress\w*|anxi\w*|help me|lost my|divorce|bull(y|ied|ying)|abus\w*|miss (him|her|them))\b/i;
  function missJoke(q, jokes, r) {
    if (!jokes || !jokes.length || GENTLE.test(String(q || ''))) return '';
    r = r == null ? Math.random() : r;
    return '<p class="cts-wink">' + esc(jokes[Math.floor(r * jokes.length) % jokes.length]) + '</p>';
  }
  // A story is close to a live Yorker question when it shares three or more
  // of the question's words (half of them or more), or names one of its
  // options (by last word) and shares a word of the question. Stories are
  // long, so the short-question rule in yorkerMatch would hide too many.
  function storyNearYorker(text, live) {
    if (!text || !live || !live.length) return null;
    var R = contentWords(text);
    // Names in the story, by sound, so "Muralitharan" meets "M Muralidaran".
    var keys = (String(text).match(/[A-Z][a-z]{3,}/g) || []).map(soundKey);
    for (var i = 0; i < live.length; i++) {
      var Q = contentWords(live[i] && live[i].question);
      var shared = R.filter(function (w) { return Q.indexOf(w) >= 0; }).length;
      if (shared >= 3 && shared / Q.length >= 0.5) return live[i];
      var named = (live[i].options || []).some(function (o) {
        var last = String(o).trim().split(/\s+/).pop() || '';
        if (!/^[A-Z][a-z]{3,}$/.test(last) || /^(Test|Tests|Cricket|Town|City)$/.test(last)) return false;
        var k = soundKey(last);
        return keys.some(function (x) { return x === k || (k.length >= 5 && editDistance(x, k) <= 1); });
      });
      if (named && shared >= 1) return live[i];
    }
    return null;
  }
  // A true story under a fun answer: source named in plain text, never linked
  // (IJ, 2026-12-17). Hidden while it is close to a live Yorker question.
  function renderTrue(tr, live) {
    if (!tr || !tr.text) return '';
    if (storyNearYorker(tr.text, live)) return '';
    return '<p class="cts-true"><strong>True story:</strong> ' + esc(tr.text) +
      (tr.source ? ' <span class="cts-src">Source: ' + esc(tr.source) + '</span>' : '') + '</p>';
  }
  function renderFun(it, live) {
    var st = it.story, link = '';
    if (st && st.href && /^\/(?!\/)/.test(st.href)) {
      link = '<p class="cts-note"><a href="' + esc(st.href) + '">' +
        (st.href === '/' ? 'Go to the homepage' : 'Read: ' + esc(st.title || 'the story')) + ' \u2192</a></p>';
    }
    return '<p class="cts-wink">' + esc(it.answer) + '</p>' + renderTrue(it.true, live) + link;
  }
  function renderSerious(sv) {
    var t = esc(sv && sv.text || '');
    if (sv && sv.link && /^https:\/\//.test(sv.link)) {
      var host = sv.link.replace(/^https:\/\//, '').replace(/\/$/, '');
      t = t.replace(esc(host), '<a href="' + esc(sv.link) + '" rel="noopener" target="_blank">' + esc(host) + '</a>');
    }
    // The helpline line always comes first; the story sits under it, with no source and no link.
    var story = sv && sv.story && sv.story.text ? '<p class="cts-true cts-hope">True story: ' + esc(sv.story.text) + '</p>' : '';
    return '<p class="cts-serious">' + t + '</p>' + story;
  }

  // ── Banky's trip planner (IJ, 2026-12-19) ───────────────────────────────
  // A trip question that names a ground with an approved guide ("planning to
  // visit Melbourne for the cricket, can you build an itinerary?") gets a
  // day-by-day plan, for subscribers, built only from that guide's own lines
  // (/ground/guides.json, written by super-fortnight scripts/ground_pages.mjs).
  // Banky writes nothing new: he arranges IJ's approved lines under day
  // headings. Everyone else gets a pointer to the free guide.
  var TRIP = /\b(itinerary|itineraries|plan|planning|trip|visit|visiting|heading to|going to|travel+ing|travel|holiday|vacation|days? in|weekend in|week in|where (?:to|should i) stay)\b/;
  var TRIP_NUM = { one: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
  function tripMatch(q, guides) {
    var n = ' ' + norm(String(q || '').replace(/[-'’]/g, ' ')) + ' ';
    if (!guides || !guides.length || !TRIP.test(n)) return null;
    // A statistics question that names a ground ("most runs at the MCG") is not a trip.
    if (METRICS.some(function (m) { return n.indexOf(' ' + m[0] + ' ') >= 0 && !/^(tests?|matches|caps|appearances)$/.test(m[0]); })) return null;
    var best = null, bestLen = 0;
    guides.forEach(function (g) {
      (g.aliases || []).forEach(function (a) {
        var w = norm(String(a).replace(/[-'’]/g, ' '));
        if (w.length >= 3 && w.length > bestLen && n.indexOf(' ' + w + ' ') >= 0) { best = g; bestLen = w.length; }
      });
    });
    return best ? { guide: best, days: tripDays(n) } : null;
  }
  function tripDays(n) {
    var m = /\b(\d{1,2}|one|a|two|three|four|five|six|seven)\s+(days?|nights?)\b/.exec(n);
    var d = m ? (TRIP_NUM[m[1]] || parseInt(m[1], 10)) : /\bweek\b/.test(n) ? 7 : /\bweekend\b/.test(n) ? 2 : 5;
    return Math.max(1, Math.min(7, d || 5));
  }
  function tripSection(g, want) {
    var hit = (g.sections || []).filter(function (s) { return want.test(String(s.h).toLowerCase()); })[0];
    return hit ? hit.items.slice() : [];
  }
  function tripDate(iso) {
    try { return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }); } catch (e) { return iso; }
  }
  function tripNext(g) {
    var f = (g.next || [])[0];
    return f ? '<p class="cts-trip-next"><b>At the ground:</b> ' + esc(f.host) + ' v ' + esc(f.visitor) +
      (f.match ? ', ' + esc(f.match) : '') + ', from ' + esc(tripDate(f.start)) + '.</p>' : '';
  }
  var tripList = function (items) { return '<ul>' + items.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>'; };
  // The guide's lines are already HTML, written by our own build from IJ's
  // approved guide; nothing a reader typed goes into them.
  // "Where to eat" lines start with a bold label: Coffee, Breakfast, Dinner, Try.
  function tripEat(g, want) {
    return tripSection(g, /eat/).filter(function (x) { return want.test(x); });
  }
  // Named places in a guide link to a map search (2026-12-20): open in a new
  // tab, and in Apple Maps on Apple devices (same as /ct-maps.js).
  function mapLinks(root) {
    var ua = navigator.userAgent || '', apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && !/Android/.test(ua));
    var links = root.querySelectorAll('a[href^="https://www.google.com/maps/search/"]');
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      a.target = '_blank'; a.rel = 'noopener nofollow';
      if (apple) { try { var q = new URL(a.href).searchParams.get('query'); if (q) a.href = 'https://maps.apple.com/?q=' + encodeURIComponent(q); } catch (e) {} }
    }
  }
  function renderTrip(g, days) {
    var stay = tripSection(g, /stay/), there = tripSection(g, /getting there/), day = tripSection(g, /on the day/),
      extra = tripSection(g, /day of it|day out|nearby|around/),
      coffee = tripEat(g, /^<b>coffee/i), morning = tripEat(g, /^<b>breakfast/i), evening = tripEat(g, /^<b>dinner/i), tries = tripEat(g, /^<b>try/i);
    var h = '<div class="cts-trip"><p class="cts-trip-h">' + days + ' ' + (days === 1 ? 'day' : 'days') + ' in ' + esc(g.city || g.name) + '</p>' +
      '<p class="cts-sub-note">Built line by line from our guide to <a href="' + esc(g.path) + '">' + esc(g.name) + '</a>.</p>' + tripNext(g);
    if (stay.length) h += '<h4>Before you go: where to stay</h4>' + tripList(stay);
    // A Test is five days: every day up to five is at the cricket, and only
    // days beyond the Test are days away (IJ, 2026-12-19: "Day 3 away from
    // cricket while it is a 5 day test?"). Each cricket day gets a morning and
    // an evening from the guide's "Where to eat", taken in turn (its coffee
    // tip on day 1 only), and one thing
    // to try while they last (IJ: "breakfast and dinner options on days 1-5").
    // What's left of the things to do is for an early finish.
    for (var d = 1; d <= days; d++) {
      var x = d > 5 ? extra.shift() : null;
      if (x) { h += '<h4>Day ' + d + ': after the Test</h4>' + tripList([x]); continue; }
      var items = d === 1 ? coffee.slice() : [];   // the coffee tip once, on day 1
      if (morning.length) items.push(morning[(d - 1) % morning.length]);
      items = items.concat(d === 1 ? there.concat(day) : ['<b>At the cricket:</b> as on day 1.']);
      if (evening.length) items.push(evening[(d - 1) % evening.length]);
      if (tries.length) items.push(tries.shift());
      h += '<h4>Day ' + d + ': ' + (d === 1 ? 'at the cricket' : 'back at the cricket') + '</h4>' + tripList(items);
    }
    if (extra.length) h += '<h4>If the Test finishes early</h4>' + tripList(extra);
    return h + '<p class="cts-note"><a href="' + esc(g.path) + '">The full guide to ' + esc(g.name) + ' \u2192</a> ' + (g.named ? 'Places are named because our sources feature them; nobody pays to be here. ' : '') + 'Times, prices and routes change: check before you go.</p></div>';
  }
  function renderTripTeaser(g) {
    return '<div class="cts-trip">' + tripNext(g) +
      '<p>Our free guide to <a href="' + esc(g.path) + '">' + esc(g.name) + '</a> has getting there, where to stay and things to do nearby.</p>' +
      '<p class="cts-sub">Subscribers get Banky\u2019s trip planner: the guide turned into a day-by-day plan. <a href="/subscribe.html?from=ask-banky-trip">Subscribe</a></p></div>';
  }

  var core = { tripMatch: tripMatch, tripDays: tripDays, renderTrip: renderTrip, renderTripTeaser: renderTripTeaser, hasContactDetails: hasContactDetails, funMatch: funMatch, travelMatch: travelMatch, cleanReading: cleanReading, meaningfulIgnored: meaningfulIgnored, decide: decide, funWords: funWords, isSerious: isSerious, renderFun: renderFun, renderSerious: renderSerious, renderTrue: renderTrue, missJoke: missJoke, storyNearYorker: storyNearYorker, heldLine: heldLine, capPerType: capPerType, yorkerMatch: yorkerMatch, renderWink: renderWink, WINKS: WINKS, isPastEdition: isPastEdition, isLiveEdition: isLiveEdition, looksLikeStats: looksLikeStats, keywordItems: keywordItems, keywordSearch: keywordSearch, renderKeywords: renderKeywords, soundKey: soundKey, norm: norm, parse: parse, buildIndex: buildIndex, answer: answer, render: render, describe: describe, scorecardPath: scorecardPath };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  // ── The box (browser only) ──────────────────────────────────────────────
  if (root.CTSearch) return;
  root.CTSearch = { _core: core };
  var SDK = 'https://www.gstatic.com/firebasejs/13.0.0/';
  // On the Members' Archive (<script ... data-mode="stories">) the box is the
  // same as on the stats pages, under the menu, but Banky answers with archive
  // stories only, ranked by relevance, each with a line from its summary (IJ,
  // 2026-12-17). No stats answers, no other pages, nothing logged. The page's
  // old search box and Order menu are gone; its filters stay for browsing.
  // Also stories mode on any archive page, so a browser holding an older copy
  // of archive.html (which used data-attach) still gets stories, not stats.
  var STORIES = !!((document.currentScript && (document.currentScript.getAttribute('data-mode') === 'stories' ||
    document.currentScript.hasAttribute('data-attach'))) || root.CT_PAGE_ID === 'archive');
  // The Ask Banky page (<script ... data-mode="all">): free, site-wide, stats
  // for subscribers. It mounts in #askBanky on the page when there is one.
  var ALL = !!(document.currentScript && document.currentScript.getAttribute('data-mode') === 'all');
  var X = null, loading = null;

  function css() {
    var st = document.createElement('style');
    st.textContent = [
      // 16px text in the box: iPhones zoom the whole page in when a box with
      // smaller text is tapped, which pushed the page off the right edge.
      '.cts{box-sizing:border-box;width:100%;max-width:1200px;margin:14px auto 0;padding:0 20px}',
      '.cts *,.cts *::before,.cts *::after{box-sizing:border-box}',
      '.cts form{display:flex;gap:8px;align-items:center}',
      '.cts-banky{width:46px;height:48px;flex-shrink:0;object-fit:contain}',
      '.cts-mic{flex-shrink:0;width:42px;height:42px;border:1px solid var(--border,#e5ddd0);border-radius:50%;background:var(--surface,#fff);color:var(--text2,#555);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}',
      '.cts-mic svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}',
      '.cts-mic.on{background:var(--accent,#a03020);color:#fff;border-color:var(--accent,#a03020);animation:ctsPulse 1.2s infinite}',
      '@keyframes ctsPulse{0%,100%{box-shadow:0 0 0 0 rgba(160,48,32,.35)}50%{box-shadow:0 0 0 8px rgba(160,48,32,0)}}',
      '@media (max-width:480px){.cts{padding:0 14px}.cts form{gap:6px}.cts-banky{width:34px;height:36px}.cts-mic{width:40px;height:40px}.cts button[type=submit]{padding:10px 12px}}',
      '.cts input{flex:1 1 0;width:0;min-width:0;font:inherit;font-size:16px;padding:10px 12px;border:1px solid var(--border,#e5ddd0);border-radius:10px;background:var(--surface,#fff);color:var(--text,#1a1e26)}',
      '.cts input:focus{outline:2px solid var(--accent,#a03020);outline-offset:1px}',
      '.cts button[type=submit]{font:inherit;font-weight:700;padding:10px 16px;border:0;border-radius:10px;background:var(--accent,#a03020);color:#fff;cursor:pointer}',
      '.cts-out{margin-top:12px;padding:14px 16px;border:1px solid var(--border,#e5ddd0);border-radius:12px;background:var(--surface,#fff)}',
      '.cts-out[hidden]{display:none}',
      '.cts-read{font-size:13px;color:var(--text2,#555);margin-bottom:10px}.cts-ign{color:var(--text3,#888)}',
      '.cts-card{margin-bottom:12px}.cts-name{font-size:17px;font-weight:700;margin-bottom:6px}.cts-name span,.cts-c{font-weight:400;color:var(--text3,#888);font-size:13px}',
      '.cts-tw{overflow-x:auto;margin:6px 0}.cts-t{border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}',
      '.cts-t th,.cts-t td{padding:5px 10px;text-align:right;border-bottom:1px solid var(--border,#eee);white-space:nowrap}',
      '.cts-t th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--text3,#888)}.cts-t .l{text-align:left}',
      '.cts a{color:var(--accent,#a03020)}.cts-note,.cts-alt,.cts-miss{font-size:13px;color:var(--text2,#555);margin:6px 0}',
      '.cts-more summary{cursor:pointer;font-size:13px;color:var(--text2,#555);margin-top:6px}',
      '.cts-ex{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.cts-ex button{font:inherit;font-size:13px;padding:5px 10px;border:1px solid var(--border,#e5ddd0);border-radius:14px;background:var(--surface2,#f5f0ea);cursor:pointer}',
      '.cts-kw{margin-top:10px}.cts-kw-h{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--text3,#888);margin-bottom:4px}',
      '.cts-kw ul{list-style:none;margin:0;padding:0}.cts-kw li{padding:4px 0;font-size:14px;line-height:1.35}',
      '.cts-sum{font-size:13px;color:var(--text2,#555);margin-top:2px}',
      '.cts-close{float:right;border:0;background:none;font-size:18px;line-height:1;cursor:pointer;color:var(--text3,#888)}',
      '.cts-wink{font-size:17px;font-family:\'Source Serif 4\',Georgia,serif;font-style:italic;margin:4px 0 8px}',
      '.cts-serious{font-size:16px;line-height:1.5;margin:4px 0}',
      '.cts-true{font-size:14px;line-height:1.5;margin:6px 0 8px;opacity:.85}',
      '.cts-true .cts-src{font-size:12px;opacity:.75;white-space:nowrap}',
      '.cts-sub{font-size:13px;color:var(--text2,#555);margin:0 0 8px;padding:8px 10px;background:var(--surface2,#f5f0ea);border-radius:8px}',
      '.cts.cts-page{margin:0 auto;padding:0}.cts.cts-page .cts-banky{display:none}',
      '.cts-trip h4{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--text2,#555);margin:14px 0 4px}',
      '.cts-trip ul{margin:0;padding-left:18px}.cts-trip li{font-size:14px;line-height:1.45;margin:0 0 5px}',
      '.cts-trip a[href*="maps"]::after{content:"\\00a0\\1F4CD";font-size:.8em}.cts-trip-h{font-size:17px;font-weight:700;margin:0 0 2px}.cts-sub-note{font-size:13px;color:var(--text2,#555);margin:0 0 6px}',
      '.cts-trip-next{font-size:14px;margin:6px 0}',
      // Progress while Banky works (IJ, 2026-12-19): fills towards the end over
      // about eight seconds and waits there; the answer replaces it.
      '.cts-wait .cts-bar{height:4px;border-radius:2px;background:var(--surface2,#f0e9e0);overflow:hidden;margin-top:8px;max-width:320px}',
      '.cts-wait .cts-bar i{display:block;height:100%;width:6%;background:var(--accent,#a03020);border-radius:2px;animation:cts-fill 8s cubic-bezier(.2,.7,.3,1) forwards}',
      '@keyframes cts-fill{to{width:92%}}',
      '@media (prefers-reduced-motion:reduce){.cts-wait .cts-bar i{animation:none;width:50%}}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function data() {
    if (X) return Promise.resolve(X);
    if (!loading) {
      loading = (root.CTData ? root.CTData.load('data') : Promise.reject(new Error('no data loader')))
        .then(function (D) { X = buildIndex(D); return X; })
        .catch(function (e) { loading = null; throw e; });
    }
    return loading;
  }

  function todayLocal() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fsReady() {
    var FF = root.CTFeatureFlags;
    if (!FF || !FF.firebaseReady) return Promise.reject(new Error('no firebase'));
    return FF.firebaseReady.then(function (app) {
      return import(SDK + 'firebase-firestore.js').then(function (F) { return { app: app, F: F, db: F.getFirestore(app) }; });
    });
  }
  function within(p, ms, fallback) {
    return Promise.race([p, new Promise(function (res) { setTimeout(function () { res(fallback); }, ms); })]);
  }
  // Banky's fun answers and the serious line (/banky-fun.json). Never in the way: {} on failure.
  var funP = null;
  function bankyFun() {
    if (!funP) {
      funP = within(fetch('/banky-fun.json').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }), 4000, {});
      funP.then(function (f) { if (!f || !f.items) funP = null; });
    }
    return funP;
  }
  // This month's Yorker: [{ question, options, correctIndex }] while it is live, else [].
  var liveQs = null, liveId = null;
  function liveYorker() {
    if (liveQs) return liveQs;
    liveQs = within(fsReady().then(function (c) {
      return c.F.getDoc(c.F.doc(c.db, 'config', 'currentOracle')).then(function (p) {
        var id = p.exists() && p.data().editionId;
        if (!id) return [];
        return c.F.getDoc(c.F.doc(c.db, 'oracleEditions', id)).then(function (e) {
          var ed = e.exists() ? e.data() : null;
          if (!isLiveEdition(ed, todayLocal())) return [];
          liveId = id;
          return (ed.questions || []).filter(function (q) { return q && q.question; });
        });
      });
    }).catch(function () { return []; }), 5000, []);
    // Nothing live (or the check didn't answer): keep that for 10 minutes
    // rather than waiting up to 5 seconds again on every question.
    liveQs.then(function (l) { if (!l.length) setTimeout(function () { liveQs = null; }, 600000); });
    return liveQs;
  }
  function pastYorker() {
    return fsReady().then(function (c) {
      return c.F.getDocs(c.F.query(c.F.collection(c.db, 'oracleEditions'), c.F.where('published', '==', true)));
    }).then(function (snap) {
      var today = todayLocal(), out = [];
      snap.docs.forEach(function (d) {
        var ed = d.data() || {};
        if (d.id === liveId || !isPastEdition(ed, today)) return;
        (ed.questions || []).forEach(function (q) {
          if (!q || !q.question || !Array.isArray(q.options) || typeof q.correctIndex !== 'number' || !q.options[q.correctIndex]) return;
          out.push({ edition: d.id, editionName: [ed.name, ed.month].filter(Boolean).join(', '), question: q.question,
            options: q.options, answer: q.options[q.correctIndex], explainer: q.shortExplainer || '' });
        });
      });
      return out;
    }).catch(function () { return []; });
  }
  function pastGooglies() {
    return fsReady().then(function (c) { return c.F.getDoc(c.F.doc(c.db, 'config', 'googliesPast')); })
      .then(function (d) { return d.exists() && Array.isArray(d.data().items) ? d.data().items : []; })
      .catch(function () { return []; });
  }
  function dispatchIssues() {
    return fetch('/dispatch/search.json').then(function (r) { return r.ok ? r.json() : { issues: [] }; })
      .then(function (j) { return j.issues || []; }).catch(function () { return []; });
  }
  // Players for readers without the stats: the public list (playerIndex/all).
  var publicP = null;
  function publicPlayers() {
    if (publicP) return publicP;
    publicP = within(fsReady().then(function (c) { return c.F.getDoc(c.F.doc(c.db, 'playerIndex', 'all')); }).then(function (d) {
      var raw = d.exists() ? JSON.parse(d.data().json || '[]') : [];
      return { players: raw.map(function (r) { return { id: r[0], name: r[1] || '', full: r[2] || '', country: r[3] || '', tests: r[6] || 0 }; }) };
    }).catch(function () { return { players: [] }; }), 6000, { players: [] });
    publicP.then(function (P) { if (!P.players.length) publicP = null; });
    return publicP;
  }
  // Does this reader get stats answers? The same check the stats pages make.
  var userP = null;
  function authUser() {
    if (userP) return userP;
    var FF = root.CTFeatureFlags;
    userP = within((FF && FF.firebaseReady ? FF.firebaseReady : Promise.reject(new Error('no firebase'))).then(function (app) {
      return import(SDK + 'firebase-auth.js').then(function (A) {
        var auth = A.getAuth(app);
        return new Promise(function (res) { var u = A.onAuthStateChanged(auth, function (user) { u(); res(user); }); });
      });
    }).catch(function () { return null; }), 8000, null);
    // A slow sign-in check is not "signed out": ask again next time
    // (IJ, 2026-12-19: signed in as superadmin, shown the subscribe teaser).
    userP.then(function (u) { if (!u) userP = null; });
    return userP;
  }
  var entitledP = null;
  function entitled() {
    if (entitledP) return entitledP;
    var FF = root.CTFeatureFlags;
    entitledP = within(fsReady().then(function (c) {
      return authUser().then(function (user) {
        if (!user || !user.email || !FF.requireAccess) return false;
        return FF.requireAccess(c.db, { page: 'batting', email: user.email, user: user }).then(function (v) { return !!(v && v.allowed); });
      });
    }).catch(function () { return false; }), 12000, false);
    // Only a yes is kept for the visit: a no (or a check that ran out of time)
    // is asked again on the next question, so one slow start can't lock a
    // subscriber out of their answers until they reload.
    entitledP.then(function (ok) { if (!ok) entitledP = null; });
    return entitledP;
  }

  // For the keyword fallback: published stories and the series/country pages.
  // The sources are fetched once per visit, but the time limit applies per
  // question: a source that was too slow for one question is still used when
  // it arrives, for the next (IJ, 2026-12-19: "cake" missed the Christmas cake
  // story on a slow connection, then found it on a later try).
  var sources = null;
  function loadExtras() {
    if (!sources) sources = fetchSources();
    var s = sources;
    return Promise.all([within(s.urls, 5000, []), within(s.stories, 6000, []), within(s.yorker, 6000, []),
      within(s.googlies, 5000, []), within(s.dispatch, 5000, [])]).then(function (r) {
      return { urls: r[0], stories: r[1], yorker: r[2], googlies: r[3], dispatch: r[4] };
    });
  }
  function fetchSources() {
    var urls = fetch('/sitemap.xml').then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
      var out = [], re = /<loc>https:\/\/thegrassbank\.com(\/(?:series|country)\/[a-z0-9-]+\/)<\/loc>/g, m;
      while ((m = re.exec(t))) out.push(m[1]);
      return out;
    }).catch(function () { return []; });
    // Stories: the Members' Archive's set (every story ever published), with
    // the players each is tagged with, so results match the archive's own box.
    var FF = root.CTFeatureFlags;
    var stories = (FF && FF.firebaseReady ? FF.firebaseReady : Promise.reject()).then(function (app) {
      return import(SDK + 'firebase-firestore.js').then(function (F) {
        return F.getDocs(F.query(F.collection(F.getFirestore(app), 'articles'), F.where('everPublished', '==', true)));
      });
    }).then(function (snap) {
      return snap.docs.map(function (d) {
        var a = d.data() || {};
        if (a.audioOnly) return null;
        var tags = ((a.autoTags && a.autoTags.players) || []).map(function (p) { return p && (p.name || p.full || ''); }).join(' ');
        var body = String(a.content || a.body || '').replace(/<[^>]+>/g, ' ').slice(0, 20000) + ' ' + tags;
        return { id: a.id != null ? a.id : d.id, headline: a.headline || '', summary: a.summary || a.dek || '', body: body,
          note: [a.category, a.author].filter(Boolean).join(' \u00b7 ') };
      }).filter(function (a) { return a && a.headline; });
    }).catch(function () { return []; });
    // Each source has a time limit (in loadExtras): a slow one is left out of
    // that answer rather than holding it up.
    return { urls: urls, stories: stories, yorker: pastYorker(), googlies: pastGooglies(), dispatch: dispatchIssues() };
  }
  // The archive's stories: every article ever published (as archive.html lists
  // them), with headline, summary, text and the players it's tagged with.
  var archiveItems = null;
  function archiveStories() {
    if (archiveItems) return archiveItems;
    var FF = root.CTFeatureFlags;
    archiveItems = (FF && FF.firebaseReady ? FF.firebaseReady : Promise.reject(new Error('no firebase'))).then(function (app) {
      return import(SDK + 'firebase-firestore.js').then(function (F) {
        return F.getDocs(F.query(F.collection(F.getFirestore(app), 'articles'), F.where('everPublished', '==', true)));
      });
    }).then(function (snap) {
      var stories = snap.docs.map(function (d) {
        var a = d.data() || {};
        if (a.audioOnly || !a.headline) return null;
        var tags = ((a.autoTags && a.autoTags.players) || []).map(function (p) { return p && (p.name || p.full || ''); }).join(' ');
        return { id: a.id != null ? a.id : d.id, headline: a.headline, summary: a.summary || a.dek || '',
          body: String(a.content || a.body || '').replace(/<[^>]+>/g, ' ').slice(0, 30000) + ' ' + tags,
          note: [a.category, a.author].filter(Boolean).join(' \u00b7 ') };
      }).filter(Boolean);
      var items = keywordItems(null, { stories: stories }).filter(function (it) { return it.type === 'story'; });
      items.forEach(function (it, i) { it.summary = stories[i] && stories[i].summary; });
      return items;
    });
    archiveItems.catch(function () { archiveItems = null; });
    return archiveItems;
  }
  function renderStories(hits) {
    return '<div class="cts-kw"><div class="cts-kw-h">Stories that match</div><ul>' + hits.map(function (it) {
      var line = String(it.summary || '').trim();
      if (line.length > 160) line = line.slice(0, 157).replace(/\s+\S*$/, '') + '\u2026';
      return '<li><a href="' + esc(it.href) + '">' + esc(it.label) + '</a>' + (it.note ? ' <span class="cts-c">' + esc(it.note) + '</span>' : '') +
        (line ? '<div class="cts-sum">' + esc(line) + '</div>' : '') + '</li>';
    }).join('') + '</ul></div>';
  }

  var kwItems = null, kwFor = null;
  // noStories: under a stats answer (only players, series, countries, pages).
  // heading: renderKeywords' heading choice when not under a stats answer.
  // free: a reader without a subscription — stories and past Yorker questions
  // become a count and a Subscribe link. Returns { html, sub }.
  // picks: Haiku's choice of stories and Dispatch issues ([{ id, title, href,
  // note }], titles and links from our own records), or null. When given, they
  // replace the word search's stories and Dispatch issues; [] means none fit.
  function keywordFallback(X, q, noStories, heading, free, alsoHeld, picks) {
    return Promise.all([loadExtras(), liveYorker()]).then(function (r) {
      if (root.__bankyMark) root.__bankyMark('site search');
      if (!kwItems || kwFor !== X) { kwItems = keywordItems(X, r[0]); kwFor = X; }
      var live = r[1];
      var all = keywordSearch(kwItems, q, 999).filter(function (it) {
        return !((it.type === 'yorker' || it.type === 'googly') && live.length && yorkerMatch(it.question, live));
      });
      if (noStories) all = all.filter(function (it) { return it.type !== 'story' && it.type !== 'yorker' && it.type !== 'googly' && it.type !== 'dispatch'; });
      else if (Array.isArray(picks)) {
        all = pickedItems(picks).concat(all.filter(function (it) { return it.type !== 'story' && it.type !== 'dispatch'; }));
      }
      var held = '';
      if (free) {
        held = heldLine(all.filter(function (it) { return it.type === 'story'; }).length,
                        all.filter(function (it) { return it.type === 'yorker'; }).length, alsoHeld);
        all = all.filter(function (it) { return it.type !== 'story' && it.type !== 'yorker'; });
      }
      return { html: renderKeywords(capPerType(all, 5), noStories || heading, free ? null : q), sub: held };
    });
  }

  function pickedItems(picks) {
    return picks.filter(function (p) {
      return p && typeof p.title === 'string' && /^\/(a|dispatch)\/[A-Za-z0-9_%-]+\/$/.test(String(p.href || ''));
    }).map(function (p) {
      return { type: /^\/a\//.test(p.href) ? 'story' : 'dispatch', label: p.title, href: p.href, note: p.note || '' };
    });
  }

  // The daily tally (see the top of this file): words and a count, nothing about the reader.
  function logQuestion(q, f) {
    var FF = root.CTFeatureFlags;
    if (!FF || !FF.firebaseReady || hasContactDetails(q)) return;
    FF.firebaseReady.then(function (app) {
      return import(SDK + 'firebase-auth.js').then(function (A) {
        if (!A.getAuth(app).currentUser) return null;   // signed-in readers only; the account is never sent with it
        return import(SDK + 'firebase-functions.js').then(function (Fn) {
          return Fn.httpsCallable(Fn.getFunctions(app, 'us-central1'), 'logAskBanky')({
            q: String(q).slice(0, 200), kind: (f && f.kind) || 'none',
            understood: !!(f && f.kind && f.kind !== 'yorker' && f.kind !== 'fun')
          });
        });
      });
    }).catch(function () { /* logging never gets in the way */ });
  }

  // The approved ground guides, for the trip planner. [] when unavailable.
  var guidesP = null;
  function tripGuides() {
    if (!guidesP) guidesP = within(fetch('/ground/guides.json').then(function (r) { return r.ok ? r.json() : { guides: [] }; })
      .then(function (j) { return (j && j.guides) || []; }).catch(function () { return []; }), 4000, []);
    return guidesP;
  }

  // Claude Haiku (IJ, 2026-12-18): asked only when Banky's own reading isn't
  // clean, for signed-in readers only. Subscribers get Haiku's reading of a
  // stats question or one of Banky's ready answers; free accounts only the
  // ready answers. The reply is { phrase, fun, reason }, or null when Haiku
  // isn't available (not signed in, a limit, a failure, too slow). Nothing
  // about the reader is sent.
  // picks: also ask Haiku to pick the stories and Dispatch issues that fit
  // (subscribers; the function ignores it for anyone else). A bigger request,
  // so a longer wait before giving up on it.
  function haikuAsk(q, picks) {
    var FF = root.CTFeatureFlags;
    if (!FF || !FF.firebaseReady || String(q || '').trim().split(/\s+/).length < 2 || String(q).length > 300 || hasContactDetails(q)) {
      return Promise.resolve(null);
    }
    return within(authUser().then(function (user) {
      if (!user) return null;
      return FF.firebaseReady.then(function (app) {
        return import(SDK + 'firebase-functions.js').then(function (Fn) {
          return Fn.httpsCallable(Fn.getFunctions(app, 'us-central1'), 'askBankyHaiku')(picks ? { q: String(q), picks: true } : { q: String(q) });
        });
      }).then(function (res) { return (res && res.data) || null; });
    }).catch(function () { return null; }), picks ? 9000 : 6000, null);
  }

  var MIC_HTML = '<button type="button" class="cts-mic" aria-label="Ask out loud" title="Ask out loud">' +
    '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>';
  var BANKY_IMG = '<img class="cts-banky" src="/comics/banky.webp" alt="Banky" width="46" height="48">';

  function mount() {
    var Rec = root.SpeechRecognition || root.webkitSpeechRecognition;
    var box, input, outEl, placeholder;
    var nav = document.querySelector('nav[data-ct-nav="primary"]');
    box = document.createElement('section');
    box.className = 'cts'; box.setAttribute('aria-label', 'Ask Banky');
    placeholder = STORIES ? 'Ask Banky, e.g. Temba Bavuma'
      : ALL ? 'Ask Banky anything about Test cricket' : 'Ask Banky, e.g. Root runs in Australia';
    box.innerHTML = '<form role="search">' + BANKY_IMG +
      '<input type="search" name="q" maxlength="200" autocomplete="off" ' +
      'placeholder="' + placeholder + '" aria-label="' + (STORIES ? 'Ask Banky about the stories' : 'Ask Banky a stats question') + '">' +
      (Rec ? MIC_HTML : '') + '<button type="submit">Ask</button></form><div class="cts-out" hidden aria-live="polite"></div>';
    var spot = ALL && document.getElementById('askBanky');
    if (spot) { box.classList.add('cts-page'); spot.appendChild(box); }
    else if (nav && nav.parentNode) nav.parentNode.insertBefore(box, nav.nextSibling);
    else document.body.insertBefore(box, document.body.firstChild);
    input = box.querySelector('input'); outEl = box.querySelector('.cts-out');

    var close = '<button type="button" class="cts-close" aria-label="Close">\u00d7</button>';
    // Progress while Banky works: a bar, and a line that moves on as time
    // passes. steps: [[ms, text], ...], the first at 0. A new answer or another
    // wait replaces it.
    var waitTimers = [];
    function wait(steps) {
      waitTimers.forEach(clearTimeout); waitTimers = [];
      outEl.innerHTML = '<div class="cts-note cts-wait" role="status"><span>' + esc(steps[0][1]) +
        '</span><div class="cts-bar"><i></i></div></div>';
      var span = outEl.querySelector('.cts-wait span');
      steps.slice(1).forEach(function (st) {
        waitTimers.push(setTimeout(function () { if (span.isConnected) span.textContent = st[1]; }, st[0]));
      });
    }
    var JOKES = [], LIVE = [];
    function setAsk(q) {
      try { var u = new URL(location.href); u.searchParams.set('ask', q); history.replaceState(history.state, '', u.toString()); } catch (e) { /* fine */ }
      if (!STORIES) setTimeout(function () { shareRow(q); }, 0);
    }
    // Share an answer (IJ, 2026-12-20): WhatsApp, X and Copy under the answer,
    // the same row as the stats pages (ct-urlstate.js, loaded here if the page
    // hasn't). The link opens the Ask Banky page with the question asked, so
    // the answer is worked out afresh for whoever opens it (stats answers stay
    // for subscribers). Not under a Yorker wink or a serious-question reply.
    function shareRow(q) {
      if (!outEl || outEl.hidden || outEl.querySelector('.cts-share')) return;
      var go = function () {
        if (!window.CTUrlState || !CTUrlState.mountShareRow || outEl.querySelector('.cts-share')) return;
        var host = document.createElement('div');
        host.className = 'cts-share';
        host.style.cssText = 'margin:14px 0 4px';
        outEl.appendChild(host);
        CTUrlState.mountShareRow(host, {
          inline: true, label: 'Share this answer',
          url: function () { return location.origin + '/ask-banky.html?ask=' + encodeURIComponent(q); },
          text: function () { return 'Ask Banky: \u201c' + q + '\u201d \u00b7 The Grass Bank\u2122'; }
        });
        var box = host.querySelector('.ct-share');
        if (box) { box.style.margin = '0'; box.style.textAlign = 'left'; var row = box.querySelector('.ct-share-row'); if (row) row.style.justifyContent = 'flex-start'; }
      };
      if (window.CTUrlState) return go();
      var sc = document.createElement('script');
      sc.src = '/ct-urlstate.js'; sc.onload = go;
      document.head.appendChild(sc);
    }
    // ?timing=1 on any page with Banky: a line under each answer saying where
    // the time went (IJ, 2026-12-18). Nothing is sent anywhere.
    var TIMING = false;
    try { TIMING = new URL(location.href).searchParams.get('timing') === '1'; } catch (e) { /* old browser */ }
    var t0 = 0, marks = [];
    if (TIMING) root.__bankyMark = mark;
    function mark(name) { if (TIMING && t0) marks.push(name + ' ' + ((Date.now() - t0) / 1000).toFixed(1) + 's'); }
    function timed(name, p) { return TIMING ? p.then(function (v) { mark(name); return v; }) : p; }
    if (TIMING && typeof MutationObserver === 'function') {
      new MutationObserver(function () {
        if (!t0 || outEl.querySelector('.cts-timing') || /cts-note/.test(outEl.innerHTML.slice(0, 40))) return;
        mark('shown');
        outEl.insertAdjacentHTML('beforeend', '<p class="cts-timing" style="font-size:12px;color:#888">Timing: ' + esc(marks.join(' \u00b7 ')) + '</p>');
        t0 = 0;
      }).observe(outEl, { childList: true });
    }
    // Every box: a question from this month's Yorker gets a wink, not an answer.
    function run(q, fromUrl) {
      t0 = Date.now(); marks = [];
      q = String(q || '').trim();
      if (!q) { if (STORIES) { outEl.hidden = true; outEl.innerHTML = ''; } return; }
      input.value = q;
      outEl.hidden = false; wait([[0, 'Working it out\u2026']]);
      Promise.all([timed('answers', bankyFun()), timed('yorker check', liveYorker()), STORIES ? Promise.resolve([]) : tripGuides()]).then(function (r) {
        var fun = r[0] || {}, live = r[1];
        JOKES = fun.jokes || [];
        LIVE = live || [];
        if (fun.serious && isSerious(q, fun.serious.triggers)) {   // never logged, never a joke, no results
          outEl.innerHTML = close + renderSerious(fun.serious);
          return;
        }
        if (yorkerMatch(q, live)) {
          outEl.innerHTML = close + renderWink();
          if (!fromUrl && !STORIES) logQuestion(q, { kind: 'yorker' });
          return;
        }
        // A trip to a ground with a guide: the trip planner (subscribers) or the
        // free guide (everyone else), before Banky's country travel answers.
        var trip = !STORIES && tripMatch(q, r[2]);
        if (trip) {
          return entitled().then(function (ok) {
            outEl.innerHTML = close + (ok ? renderTrip(trip.guide, trip.days) : renderTripTeaser(trip.guide));
            mapLinks(outEl);
            if (!fromUrl) logQuestion(q, { kind: 'fun' });
            setAsk(q);
          });
        }
        var hit = !STORIES && funMatch(q, fun.items);
        if (hit) {
          outEl.innerHTML = close + renderFun(hit, live);
          if (!fromUrl) logQuestion(q, { kind: 'fun' });
          setAsk(q);
          return;
        }
        if (ALL) runAll(q, fromUrl); else answerQ(q, fromUrl);
      });
    }
    // The Ask Banky page: stats for subscribers, the whole site for everyone.
    // A subscriber's stats question: Banky's own reading when it's clean,
    // else Haiku's help (see decide()). onPage: the Ask Banky page, which also
    // lists matching pages and stories under the answer.
    var NUDGE = '<p class="cts-sub">Banky\u2019s used up his clever answers for you this month. Subscribers get five times as many, plus the stats behind every answer. <a href="/subscribe.html?from=ask-banky-haiku">Subscribe</a></p>';
    var nudged = false;
    // A signed-out reader whose question found nothing: once a visit, a line
    // saying an account helps (signed-in readers get Haiku's reading).
    var SIGNIN = '<p class="cts-sub">Sign in and Banky understands more questions. <a href="/login.html?returnUrl=%2Fask-banky.html">Sign in</a></p>';
    var signinShown = false;
    function statsAnswer(X, q, fromUrl, onPage) {
      var f = parse(q, X), r = answer(X, f);
      var after = function (ff) {
        var more = onPage ? keywordFallback(X, q, true).then(function (k) { if (k.html) outEl.insertAdjacentHTML('beforeend', k.html); }) : Promise.resolve();
        return more.then(function () { if (!fromUrl) logQuestion(q, ff); setAsk(q); });
      };
      if (cleanReading(f, r)) { outEl.innerHTML = close + render(X, f, r); return after(f); }
      wait([[0, 'Banky\u2019s reading your question\u2026'], [2500, 'Looking through the stories and the Dispatch\u2026'],
        [6000, 'Nearly there\u2026']]);
      return Promise.all([timed('Haiku', haikuAsk(q, true)), bankyFun()]).then(function (got) {
        var rep = got[0], reply = !rep || rep.reason ? null : rep;
        var d = decide(X, f, r, reply, (got[1] || {}).items);
        if (d.use === 'fun') {
          outEl.innerHTML = close + renderFun(d.item, LIVE);
          if (!fromUrl) logQuestion(q, { kind: 'fun' });
          return setAsk(q);
        }
        if (d.use === 'haiku' || d.use === 'banky') { outEl.innerHTML = close + render(X, d.f, d.r); return after(d.f); }
        var cant = d.use === 'cant' ? '<p class="cts-miss">Banky can\u2019t answer that one yet.</p>' : '';
        return keywordFallback(X, q, false, 'found', false, false, rep && Array.isArray(rep.picks) ? rep.picks : null).then(function (k) {
          outEl.innerHTML = close + cant + (k.html || (cant ? missJoke(q, JOKES) : missJoke(q, JOKES) + render(X, f, r)));
          if (!fromUrl) logQuestion(q, f); setAsk(q);
        });
      });
    }
    // The Ask Banky page: stats for subscribers, the whole site for everyone.
    function runAll(q, fromUrl) {
      timed('subscriber check', entitled()).then(function (ok) {
        if (!ok) {
          var sub = looksLikeStats(q) ? '<p class="cts-sub">Stats answers are for subscribers. <a href="/subscribe.html?from=ask-banky">Subscribe</a> to ask Banky about runs, wickets and records.</p>' : '';
          // A free account's question may be one of Banky's ready answers in
          // other words: Haiku is asked alongside the site search (signed-in
          // only; one-word questions, usually a name, don't use it).
          var chatty = String(q).trim().split(/\s+/).length >= 2;
          var hp = chatty ? timed('Haiku', haikuAsk(q)) : Promise.resolve(null);
          var kp = publicPlayers().then(function (P) { return keywordFallback(P, q, false, 'found', true, !!sub); });
          return Promise.all([kp, hp, bankyFun()]).then(function (got) {
            var k = got[0], rep = got[1], items = (got[2] || {}).items || [];
            var it = rep && rep.fun ? items.filter(function (x) { return x.id === rep.fun; })[0] : null;
            if (it) {
              outEl.innerHTML = close + renderFun(it, LIVE);
              if (!fromUrl) logQuestion(q, { kind: 'fun' });
              return setAsk(q);
            }
            var nudge = '';
            if (rep && rep.reason === 'monthly' && !k.html && !nudged) { nudge = NUDGE; nudged = true; }
            return authUser().then(function (user) {
              var signin = '';
              if (!user && chatty && !k.html && !k.sub && !sub && !signinShown) { signin = SIGNIN; signinShown = true; }
              outEl.innerHTML = close + nudge + sub + k.sub + (k.html || (k.sub || nudge ? '' : missJoke(q, JOKES) + '<p class="cts-miss">Banky couldn\u2019t find anything on that. Try a player, a ground, a series or a word from a story.</p>' + signin));
              if (!fromUrl) logQuestion(q, null);
              setAsk(q);
            });
          });
        }
        return timed('stats data', data()).then(function (X) { return statsAnswer(X, q, fromUrl, true); });
      }).catch(function () {
        outEl.innerHTML = '<p class="cts-miss">Banky couldn\u2019t load that just now. Please try again in a moment.</p>';
      });
    }
    function answerQ(q, fromUrl) {
      if (STORIES) {   // archive: Banky finds stories, nothing else
        input.value = q;
        wait([[0, 'Looking through the stories\u2026']]);
        archiveStories().then(function (items) {
          var hits = keywordSearch(items, q, 20);
          outEl.innerHTML = close + (hits.length ? renderStories(hits)
            : '<p class="cts-miss">Banky couldn\u2019t find a story about that. Try a player, a ground, a series or a word from the story.</p>');
        }).catch(function () { outEl.innerHTML = '<p class="cts-miss">The stories haven\u2019t loaded. Please try again in a moment.</p>'; });
        return;
      }
      timed('stats data', data()).then(function (X) {
        return statsAnswer(X, q, fromUrl, false);
      }).catch(function () {
        outEl.innerHTML = '<p class="cts-miss">The stats haven\u2019t loaded. Please try again in a moment.</p>';
      });
    }
    box.querySelector('form').addEventListener('submit', function (e) { e.preventDefault(); run(input.value); });

    // Spoken questions: the browser's speech recognition, words shown as they come.
    var mic = box.querySelector('.cts-mic'), rec = null;
    if (mic && Rec) {
      mic.addEventListener('click', function () {
        if (rec) { rec.stop(); return; }
        rec = new Rec();
        rec.lang = navigator.language || 'en-GB';
        rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = false;
        var said = '';
        rec.onresult = function (e) {
          said = Array.prototype.map.call(e.results, function (r) { return r[0].transcript; }).join(' ');
          input.value = said;
        };
        rec.onerror = function (e) {
          if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
            var iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
            outEl.hidden = false; outEl.innerHTML = '<p class="cts-miss">Banky can\u2019t hear you. Allow the microphone for this site in your browser\u2019s settings' +
              (iphone ? ', and check Dictation is on (Settings \u2192 General \u2192 Keyboard)' : '') + '. Or type the question.</p>';
          }
        };
        rec.onend = function () {
          mic.classList.remove('on'); mic.setAttribute('aria-label', 'Ask out loud'); rec = null;
          if (said.trim()) run(said);
        };
        mic.classList.add('on'); mic.setAttribute('aria-label', 'Stop listening');
        input.value = ''; input.placeholder = 'Listening\u2026';
        try { rec.start(); } catch (err) { rec = null; mic.classList.remove('on'); }
        setTimeout(function () { input.placeholder = placeholder; }, 4000);
      });
    }
    outEl.addEventListener('click', function (e) {
      // A result opened from Banky: remember where the answer was, so the page
      // it opens can offer a way back (ct-nav.js; IJ, 2026-12-19). This tab only.
      var link = e.target.closest('a[href]');
      if (link && link.origin === location.origin && !link.closest('.cts-close')) {
        try {
          sessionStorage.setItem('ct_banky_back', JSON.stringify({ from: location.href, to: link.pathname, at: Date.now() }));
        } catch (e3) { /* private mode: no way back, and that's fine */ }
      }
      var ex = e.target.closest('[data-cts-ex]');
      if (ex) { run(ex.getAttribute('data-cts-ex')); return; }
      if (e.target.closest('.cts-close')) {
        outEl.hidden = true; outEl.innerHTML = '';
        try { var u = new URL(location.href); u.searchParams.delete('ask'); history.replaceState(history.state, '', u.toString()); } catch (e2) { /* fine */ }
      }
    });
    var asked = null;
    try { asked = new URL(location.href).searchParams.get('ask'); } catch (e) { /* old browser */ }
    // Get ready before the question (IJ, 2026-12-18: answers were slow). On
    // page load: the ready answers, the Yorker check, the subscriber check and,
    // for subscribers, the stats data. When the reader starts typing: the site
    // search's stories, Googlies and Dispatch (heavier, so only on intent).
    function warm() {
      bankyFun(); liveYorker(); if (!STORIES) tripGuides();
      if (STORIES) return;
      entitled().then(function (ok) { if (ok) data().catch(function () { /* the question will retry */ }); });
    }
    var warmedSearch = false;
    function warmSearch() {
      if (warmedSearch || STORIES) return;
      warmedSearch = true;
      loadExtras();
      if (ALL) entitled().then(function (ok) { if (!ok) publicPlayers(); });
    }
    input.addEventListener('focus', warmSearch);
    input.addEventListener('input', warmSearch);
    if (mic) mic.addEventListener('click', warmSearch);
    if (asked) { warmSearch(); run(asked, true); } else setTimeout(warm, 0);
  }

  function start() { css(); mount(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(typeof window !== 'undefined' ? window : this);
