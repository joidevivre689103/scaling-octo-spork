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
 * Questions kept: each search writes { q, understood, kind, at, expireAt } to
 * searchLog/ — the words only, no uid or email, deleted after 90 days by a
 * Firestore TTL policy (firestore.indexes.json in super-fortnight). Readers can't
 * read the log; firestore.rules only lets a signed-in reader add a row of that shape.
 *
 * When Banky can't read a question as a stats question, the same box falls
 * back to a keyword search of the site (IJ, 2026-12-17): players (from D.P),
 * published stories (Firestore articles, status 'published'), series and
 * country pages (from /sitemap.xml) and the main pages. So a reader never hits
 * a dead end, and words like "Bazball" find the writing about them.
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
    avg: 'batting average', bowlavg: 'bowling average', ducks: 'ducks', tests: 'Tests'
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
      matchTeams: new Map(), inns: [], appear: [], places: [], countries: new Set(), thisYear: 0 };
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
    var placeSet = new Map();
    [[D.G, 'g'], [D.C, 'c']].forEach(function (pair) {
      (pair[0] || []).forEach(function (name, i) {
        var n = norm(name); if (n && n.length >= 3 && !placeSet.has(pair[1] + n)) placeSet.set(pair[1] + n, { kind: pair[1], i: i, name: name, n: n });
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
  function parse(q, X) {
    var out = { q: q, kind: null, metric: null, players: [], team: null, opp: null, host: null, place: null,
      from: null, to: null, ha: null, n: 20, minInns: null, minWkts: null, asc: false, test: null,
      notes: [], ignored: [], alts: [], heard: [] };
    var s = ' ' + norm(q) + ' ';
    var thisYear = (X && X.thisYear) || new Date().getFullYear();
    function cut(re, fn) {
      s = s.replace(re, function () { fn.apply(null, arguments); return ' '; });
    }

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

    // Grounds and cities after "at" or "in".
    if (X) {
      cut(/\b(?:at|in)\s+((?:[a-z0-9\-]+\s?){1,5})/, function (m0, words) {
        var w = norm(words);
        for (var j = 0; j < X.places.length; j++) {
          var p = X.places[j];
          if (w === p.n || w.indexOf(p.n + ' ') === 0 || (p.n.indexOf(w.split(' ')[0]) === 0 && w.split(' ')[0].length >= 4)) {
            out.place = { kind: p.kind, i: p.i, name: p.name };
            var rest = w.indexOf(p.n) === 0 ? w.slice(p.n.length) : w.split(' ').slice(1).join(' ');
            s += ' ' + rest; return;
          }
        }
        s += ' ' + w;   // not a place: give the words back
      });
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
      if (!out.players.length) {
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

    // What kind of answer.
    if (out.metric === 'tests' && !leader && !out.players.length && (out.team || out.opp)) out.metric = null;
    if (out.players.length) out.kind = 'player';
    else if (out.metric) out.kind = 'leaders';
    else if (out.team || out.opp) {
      if (!out.team && out.opp) { out.team = out.opp; out.opp = null; }
      out.kind = 'team';
    } else if (out.host || out.place) {
      out.kind = 'leaders'; out.metric = 'runs';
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
    if (f.place && (f.place.kind === 'g' ? m[1] : m[0]) !== f.place.i) return false;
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
    if (metric === 'hs' || metric === 'bb') return inningsList(X, f, metric);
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
      if (metric === 'bb' && r.bowled && r.wk > 0) rows.push(r);
    });
    rows.sort(metric === 'hs'
      ? function (a, b) { return b.runs - a.runs || (a.out - b.out) || a.mid - b.mid; }
      : function (a, b) { return b.wk - a.wk || a.conc - b.conc || a.mid - b.mid; });
    return { kind: 'innings', metric: metric, rows: rows.slice(0, f.n) };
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
      if (f.place && (f.place.kind === 'g' ? m[1] : m[0]) !== f.place.i) return;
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

  function answer(X, f) {
    if (f.kind === 'test') return { kind: 'test', k: f.test };
    if (f.kind === 'player') return playerAnswer(X, f);
    if (f.kind === 'leaders') return leaders(X, f);
    if (f.kind === 'team') return teamAnswer(X, f);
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
    if (f.kind === 'leaders' || f.kind === 'innings') bits.push((f.asc && f.metric === 'bowlavg' ? 'best ' : 'most ') + (METRIC_LABEL[f.metric] || 'runs'));
    if (f.kind === 'team' && f.team) bits.push(f.team + (f.opp ? ' v ' + f.opp : '') + ' results');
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
      (f.heard.length ? ' <span class="cts-ign">(read ' + f.heard.map(function (x) { return '\u201c' + esc(x[0]) + '\u201d as ' + esc(x[1]); }).join(', ') + ')</span>' : '') +
      (f.ignored.length ? ' <span class="cts-ign">(didn\u2019t use: ' + esc(f.ignored.join(', ')) + ')</span>' : '') + '</div>';
    if (r.kind === 'test') {
      var m = X.D.M[r.k];
      if (!m) return h + '<p class="cts-miss">No Test with that number.</p>';
      return h + '<p><a href="' + scorecardPath(X, r.k) + '">Test #' + r.k + ': ' + esc(m[7] + ' ' + X.D.T[m[2]] + ' v ' + X.D.T[m[3]] + ', ' + ((X.D.G && X.D.G[m[1]]) || (X.D.C && X.D.C[m[0]]) || '')) + '</a></p>';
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
  var KW_ORDER = { player: 0, story: 1, series: 2, country: 3, page: 4 };
  var KW_LABEL = { player: 'Players', story: 'Stories', series: 'Series', country: 'Countries', page: 'Pages' };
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
    SITE_PAGES.forEach(function (pg) { items.push({ type: 'page', label: pg[0], href: pg[1], text: norm(pg[0] + ' ' + pg[2]) }); });
    items.forEach(function (it) { it.words = it.text.split(' '); });
    return items;
  }

  function keywordSearch(items, q, perType) {
    var toks = norm(q).split(' ').filter(function (w) { return w && (w.length >= 3 || /^\d+$/.test(w)) && !STOP.has(w); });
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

  function renderKeywords(hits, alsoNote) {
    if (!hits.length) return '';
    var groups = {};
    hits.forEach(function (it) { (groups[it.type] = groups[it.type] || []).push(it); });
    var h = alsoNote ? '<p class="cts-miss">Also on the site:</p>'
      : '<p class="cts-miss">Banky couldn\u2019t turn that into a stats question, but here\u2019s what matches on the site:</p>';
    Object.keys(KW_ORDER).forEach(function (t) {
      if (!groups[t]) return;
      h += '<div class="cts-kw"><div class="cts-kw-h">' + KW_LABEL[t] + '</div><ul>' + groups[t].map(function (it) {
        return '<li><a href="' + esc(it.href) + '">' + esc(it.label) + '</a>' + (it.note ? ' <span class="cts-c">' + esc(it.note) + '</span>' : '') + '</li>';
      }).join('') + '</ul></div>';
    });
    return h;
  }

  var core = { keywordItems: keywordItems, keywordSearch: keywordSearch, renderKeywords: renderKeywords, soundKey: soundKey, norm: norm, parse: parse, buildIndex: buildIndex, answer: answer, render: render, describe: describe, scorecardPath: scorecardPath };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  // ── The box (browser only) ──────────────────────────────────────────────
  if (root.CTSearch) return;
  root.CTSearch = { _core: core };
  var SDK = 'https://www.gstatic.com/firebasejs/13.0.0/';
  // On the Members' Archive the page's own article search box becomes Banky's
  // (<script ... data-attach="#searchInput">), with the same picture,
  // microphone and Ask button, but Banky searches the archive's stories only
  // (IJ, 2026-12-17): Ask shows the best-matching stories, ranked, with a line
  // from each. No stats answers, no other pages. Typing still narrows the list
  // below as it always did. Nothing is logged.
  var ATTACH = (document.currentScript && document.currentScript.getAttribute('data-attach')) || '';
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
      '.cts-sum{font-size:13px;color:var(--text2,#555);margin-top:2px}.cts-out-attached{margin:10px 0 0;max-width:none}',
      '.cts-attached{max-width:none;margin:0;padding:0}.cts-attached input{font-size:16px!important;width:0!important}',
      '.cts-close{float:right;border:0;background:none;font-size:18px;line-height:1;cursor:pointer;color:var(--text3,#888)}'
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

  // For the keyword fallback: published stories and the series/country pages.
  var extras = null;
  function loadExtras() {
    if (extras) return extras;
    var urls = fetch('/sitemap.xml').then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
      var out = [], re = /<loc>https:\/\/thegrassbank\.com(\/(?:series|country)\/[a-z0-9-]+\/)<\/loc>/g, m;
      while ((m = re.exec(t))) out.push(m[1]);
      return out;
    }).catch(function () { return []; });
    var FF = root.CTFeatureFlags;
    var stories = (FF && FF.firebaseReady ? FF.firebaseReady : Promise.reject()).then(function (app) {
      return import(SDK + 'firebase-firestore.js').then(function (F) {
        return F.getDocs(F.query(F.collection(F.getFirestore(app), 'articles'), F.where('status', '==', 'published')));
      });
    }).then(function (snap) {
      return snap.docs.map(function (d) {
        var a = d.data() || {};
        if (a.audioOnly) return null;
        var body = String(a.content || a.body || '').replace(/<[^>]+>/g, ' ').slice(0, 20000);
        return { id: d.id, headline: a.headline || '', summary: a.summary || a.dek || '', body: body,
          note: [a.category, a.author].filter(Boolean).join(' \u00b7 ') };
      }).filter(function (a) { return a && a.headline; });
    }).catch(function () { return []; });
    extras = Promise.all([urls, stories]).then(function (r) { return { urls: r[0], stories: r[1] }; });
    return extras;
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
        return { id: d.id, headline: a.headline, summary: a.summary || a.dek || '',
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

  var kwItems = null;
  function keywordFallback(X, q, noStories) {
    return loadExtras().then(function (ex) {
      if (!kwItems) kwItems = keywordItems(X, ex);
      var hits = keywordSearch(kwItems, q);
      if (noStories) hits = hits.filter(function (it) { return it.type !== 'story'; });
      return renderKeywords(hits, noStories);
    });
  }

  // The words only: no uid, no email. 90-day TTL on expireAt.
  function logQuestion(q, f) {
    var FF = root.CTFeatureFlags;
    if (!FF || !FF.firebaseReady) return;
    FF.firebaseReady.then(function (app) {
      return import(SDK + 'firebase-firestore.js').then(function (F) {
        return F.addDoc(F.collection(F.getFirestore(app), 'searchLog'), {
          q: String(q).slice(0, 200), understood: !!(f && f.kind), kind: (f && f.kind) || 'none',
          at: F.serverTimestamp(), expireAt: F.Timestamp.fromMillis(Date.now() + 90 * 864e5)
        });
      });
    }).catch(function () { /* logging never gets in the way */ });
  }

  var MIC_HTML = '<button type="button" class="cts-mic" aria-label="Ask out loud" title="Ask out loud">' +
    '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>';
  var BANKY_IMG = '<img class="cts-banky" src="/comics/banky.webp" alt="Banky" width="46" height="48">';

  function mount() {
    var Rec = root.SpeechRecognition || root.webkitSpeechRecognition;
    var attached = ATTACH ? document.querySelector(ATTACH) : null;
    var box, input, outEl, placeholder;
    if (attached) {
      // The archive's own box: Banky's picture before it, microphone and Ask after.
      input = attached;
      placeholder = 'Ask Banky, e.g. Kohli\u2019s technique';
      input.placeholder = placeholder; input.setAttribute('maxlength', '200');
      var row = document.createElement('div');
      row.className = 'cts cts-attached';
      row.innerHTML = '<form role="search">' + BANKY_IMG + '</form>';
      input.parentNode.insertBefore(row, input);
      var form = row.querySelector('form');
      form.appendChild(input);
      form.insertAdjacentHTML('beforeend', (Rec ? MIC_HTML : '') + '<button type="submit">Ask</button>');
      var lab = document.querySelector('label[for="' + input.id + '"]');
      if (lab) lab.textContent = 'Ask Banky about the stories';
      box = row;
      outEl = document.createElement('div');
      outEl.className = 'cts cts-out cts-out-attached'; outEl.hidden = true; outEl.setAttribute('aria-live', 'polite');
      row.parentNode.insertBefore(outEl, row.nextSibling);   // under the box, within the search field's column
    } else {
      var nav = document.querySelector('nav[data-ct-nav="primary"]');
      box = document.createElement('section');
      box.className = 'cts'; box.setAttribute('aria-label', 'Ask Banky');
      placeholder = 'Ask Banky, e.g. Root runs in Australia';
      box.innerHTML = '<form role="search">' + BANKY_IMG +
        '<input type="search" name="q" maxlength="200" autocomplete="off" ' +
        'placeholder="' + placeholder + '" aria-label="Ask Banky a stats question">' +
        (Rec ? MIC_HTML : '') + '<button type="submit">Ask</button></form><div class="cts-out" hidden aria-live="polite"></div>';
      if (nav && nav.parentNode) nav.parentNode.insertBefore(box, nav.nextSibling);
      else document.body.insertBefore(box, document.body.firstChild);
      input = box.querySelector('input'); outEl = box.querySelector('.cts-out');
    }

    function run(q, fromUrl) {
      q = String(q || '').trim();
      if (attached) {   // archive: Banky finds stories, nothing else
        if (input.value !== q) { input.value = q; input.dispatchEvent(new Event('input', { bubbles: true })); }
        if (!q) { outEl.hidden = true; outEl.innerHTML = ''; return; }
        outEl.hidden = false; outEl.innerHTML = '<p class="cts-note">Looking through the stories\u2026</p>';
        archiveStories().then(function (items) {
          var hits = keywordSearch(items, q, 20);
          var close = '<button type="button" class="cts-close" aria-label="Close">\u00d7</button>';
          outEl.innerHTML = close + (hits.length ? renderStories(hits)
            : '<p class="cts-miss">Banky couldn\u2019t find a story about that. Try a player, a ground, a series or a word from the story.</p>');
        }).catch(function () { outEl.innerHTML = '<p class="cts-miss">The stories haven\u2019t loaded. Please try again in a moment.</p>'; });
        return;
      }
      if (!q) return;
      if (input.value !== q) {
        input.value = q;
        if (attached) input.dispatchEvent(new Event('input', { bubbles: true }));   // the story list follows
      }
      outEl.hidden = false; outEl.innerHTML = '<p class="cts-note">Working it out\u2026</p>';
      data().then(function (X) {
        var f = parse(q, X), r = answer(X, f);
        var close = '<button type="button" class="cts-close" aria-label="Close">\u00d7</button>';
        outEl.innerHTML = close + (r.kind === 'none' ? '<p class="cts-note">Looking across the site\u2026</p>' : render(X, f, r));
        if (r.kind === 'none') {
          keywordFallback(X, q, !!attached).then(function (html) {
            if (attached && !html) { outEl.hidden = true; outEl.innerHTML = ''; return; }   // the story list is the answer
            outEl.innerHTML = close + (html || render(X, f, r));
          }).catch(function () { if (attached) { outEl.hidden = true; outEl.innerHTML = ''; } else outEl.innerHTML = close + render(X, f, r); });
        }
        if (!fromUrl) logQuestion(q, f);
        try {
          var u = new URL(location.href); u.searchParams.set('ask', q);
          history.replaceState(history.state, '', u.toString());
        } catch (e) { /* fine */ }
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
          if (attached) input.dispatchEvent(new Event('input', { bubbles: true }));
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
      var ex = e.target.closest('[data-cts-ex]');
      if (ex) { run(ex.getAttribute('data-cts-ex')); return; }
      if (e.target.closest('.cts-close')) {
        outEl.hidden = true; outEl.innerHTML = '';
        try { var u = new URL(location.href); u.searchParams.delete('ask'); history.replaceState(history.state, '', u.toString()); } catch (e2) { /* fine */ }
      }
    });
    var asked = null;
    try { asked = new URL(location.href).searchParams.get('ask'); } catch (e) { /* old browser */ }
    if (asked) run(asked, true);
  }

  function start() { css(); mount(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(typeof window !== 'undefined' ? window : this);
