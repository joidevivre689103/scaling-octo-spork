/*
 * ct-wtc.js — World Test Championship cycles, shared by batting.html and
 * bowling.html (added 2026-11-28, IJ: "a filter for WTC cycles so we can look
 * at performances specific to tests played in each cycle").
 *
 * WHY EXPLICIT TEST LISTS, NOT DATE WINDOWS
 * D.M holds only the year, and even a perfect date window is wrong: a cycle
 * is a set of series, not a stretch of the calendar. Inside 2019–21 alone,
 * New Zealand v England (Nov 2019, #2370–71) and England v New Zealand
 * (June 2021, #2422–23) were bilateral Tests between two WTC sides that
 * carried no points, and West Indies v South Africa #2426 was a 2019–21 Test
 * played the same week as, and numbered after, the Southampton final. So each
 * completed cycle is the exact list of Test numbers Cricinfo files under that
 * edition (records → team-match-results, checked 2026-11-28):
 *   2019–21   61 Tests   #2353 Edgbaston Ashes → #2426, final #2425 Southampton
 *   2021–23   70 Tests   #2428 Trent Bridge v India → final #2505 The Oval
 *   2023–25   70 Tests   #2507 Edgbaston Ashes → final #2585 Lord's
 * Each final counts in its own cycle.
 *
 * THE CURRENT CYCLE (2025–27) is still being played, so it is a rule rather
 * than a list: every Test from #2586 (Sri Lanka v Bangladesh, Galle, June
 * 2025) between two of the nine WTC sides. Afghanistan, Ireland and
 * Zimbabwe are not in the championship. Every Test Cricinfo had filed under
 * 2025–27 when checked matches that rule. If a points-free bilateral between
 * two of the nine is ever played, add its number to EXCLUDE. When the cycle
 * ends, swap the rule for its list, the way the others are done.
 *
 * Test numbers are the standard ones the dataset already keys D.M on (the
 * Bazball window resolves to #2464–#2623 against the same numbering). That is
 * checked, not assumed: each cycle names anchor Tests and the teams that
 * must be in them, and if any anchor disagrees with the data, every cycle
 * is switched off rather than shown against the wrong matches.
 */
(function () {
  'use strict';

  var NINE = ['australia', 'bangladesh', 'england', 'india', 'new zealand',
              'pakistan', 'south africa', 'sri lanka', 'west indies'];

  // [a, b] is the inclusive range a..b; a bare number is one Test.
  var CYCLES = [
    { key: 'wtc1921', label: 'WTC 2019–21', short: '2019–21', count: 61, finalTest: 2425,
      finalName: 'Southampton', winner: 'New Zealand',
      tests: [[2353, 2360], [2362, 2366], [2368, 2369], [2372, 2380], 2382, 2384, 2385,
              [2387, 2412], 2414, [2416, 2419], [2424, 2426]],
      anchors: { 2353: ['England', 'Australia'], 2425: ['India', 'New Zealand'], 2426: ['West Indies', 'South Africa'] } },
    { key: 'wtc2123', label: 'WTC 2021–23', short: '2021–23', count: 70, finalTest: 2505,
      finalName: 'The Oval', winner: 'Australia',
      tests: [[2428, 2488], 2490, 2493, [2495, 2500], 2505],
      anchors: { 2428: ['England', 'India'], 2464: ['England', 'New Zealand'], 2505: ['Australia', 'India'] } },
    { key: 'wtc2325', label: 'WTC 2023–25', short: '2023–25', count: 70, finalTest: 2585,
      finalName: 'Lord’s', winner: 'South Africa',
      tests: [[2507, 2526], [2528, 2531], [2533, 2539], [2541, 2572], [2575, 2580], 2585],
      anchors: { 2507: ['England', 'Australia'], 2585: ['Australia', 'South Africa'] } },
    { key: 'wtc2527', label: 'WTC 2025–27', short: '2025–27', from: 2586, open: true,
      anchors: { 2586: ['Sri Lanka', 'Bangladesh'], 2587: ['England', 'India'] } }
  ];

  // Points-free Tests between two of the nine inside the open cycle. None so far.
  var EXCLUDE = [];

  function expand(list) {
    var out = [];
    list.forEach(function (t) {
      if (Array.isArray(t)) { for (var n = t[0]; n <= t[1]; n++) out.push(n); }
      else out.push(t);
    });
    return out;
  }

  function lc(v) { return String(v || '').toLowerCase(); }
  function bothNine(teams) {
    return !!(teams && teams.length === 2 && NINE.indexOf(lc(teams[0])) >= 0 && NINE.indexOf(lc(teams[1])) >= 0);
  }
  function sameTeams(teams, want) {
    if (!teams || teams.length !== 2) return false;
    var a = [lc(teams[0]), lc(teams[1])].sort().join('|');
    var b = [lc(want[0]), lc(want[1])].sort().join('|');
    return a === b;
  }

  /* Resolve the cycles against the loaded data.
       D           the decoded dataset (D.M keyed by Test number, m[7] = year)
       matchTeams  Map testNo → [countryA, countryB], the page's MATCH_TEAMS
       tag         console prefix, e.g. 'batting'
     Returns { ok, byTest: Map testNo → cycleKey, info: { key → {...} } }.
     Never throws; on any doubt the cycle (or all of them) is marked not ok. */
  function resolve(D, matchTeams, tag) {
    var res = { ok: false, byTest: new Map(), info: {} };
    var pre = '[' + (tag || 'wtc') + '] ';
    if (!D || !D.M || !matchTeams) { console.warn(pre + 'WTC cycles not resolved: no match data.'); return res; }

    // 1. Anchors: the numbering must be the one the lists were written against.
    var bad = [];
    CYCLES.forEach(function (c) {
      Object.keys(c.anchors || {}).forEach(function (n) {
        if (!D.M[n]) return;   // not in the data yet: nothing to contradict
        if (!sameTeams(matchTeams.get(+n), c.anchors[n])) {
          bad.push('#' + n + ' should be ' + c.anchors[n].join(' v ') + ', data has ' +
                   ((matchTeams.get(+n) || ['?', '?']).join(' v ')));
        }
      });
    });
    if (bad.length) {
      console.warn(pre + 'WTC cycles switched OFF: the Test numbering does not match the cycle lists. ' + bad.join('; '));
      CYCLES.forEach(function (c) { res.info[c.key] = { ok: false, tests: 0, reason: 'numbering' }; });
      return res;
    }

    var exclude = new Set(EXCLUDE);
    var maxTest = 0;
    Object.keys(D.M).forEach(function (k) { if (+k > maxTest) maxTest = +k; });

    // 2. Each cycle's Tests, as far as the data holds them.
    CYCLES.forEach(function (c) {
      var nums = c.open ? [] : expand(c.tests);
      if (c.open) {
        for (var n = c.from; n <= maxTest; n++) {
          if (D.M[n] && !exclude.has(n) && bothNine(matchTeams.get(n))) nums.push(n);
        }
      }
      var have = [], odd = [], first = null, last = null;
      nums.forEach(function (n) {
        var m = D.M[n];
        if (!m) return;
        if (!c.open && !bothNine(matchTeams.get(n))) odd.push(n);
        have.push(n);
        res.byTest.set(n, c.key);
        if (first === null || n < first) first = n;
        if (last === null || n > last) last = n;
      });
      var missing = c.open ? 0 : nums.length - have.length;
      res.info[c.key] = {
        ok: have.length > 0, tests: have.length, expected: c.open ? null : c.count, missing: missing,
        first: first, last: last,
        firstYear: first !== null ? D.M[first][7] : null,
        lastYear: last !== null ? D.M[last][7] : null,
        hasFinal: !!(c.finalTest && D.M[c.finalTest])
      };
      if (!c.open && nums.length !== c.count) {
        console.warn(pre + c.label + ': list expands to ' + nums.length + ' Tests, expected ' + c.count + '.');
      }
      if (odd.length) {
        console.warn(pre + c.label + ': ' + odd.length + ' listed Test(s) do not show two WTC sides in the data: #' + odd.join(', #'));
      }
      console.info(pre + c.label + ': ' + have.length + ' Tests in the data' +
        (c.open ? ' (from #' + c.from + ', still in progress)' : ' of ' + c.count) +
        (missing ? ', ' + missing + ' not in the dataset' : '') +
        (first !== null ? ', #' + first + '–#' + last : '') + '.');
    });
    res.ok = CYCLES.some(function (c) { return res.info[c.key].ok; });
    return res;
  }

  /* Tooltip line for one cycle's option. */
  function describe(key, info) {
    var c = CYCLES.filter(function (x) { return x.key === key; })[0];
    if (!c || !info || !info.ok) return 'This cycle’s Tests are not in the dataset.';
    if (c.open) {
      return 'In progress: ' + info.tests + ' Tests so far (#' + info.first + '–#' + info.last +
        '), every Test since June 2025 between two of the nine WTC sides.';
    }
    return info.tests + ' WTC Tests, #' + info.first + '–#' + info.last +
      ', final included (' + c.finalName + ', won by ' + c.winner + ')' +
      (info.missing ? '; ' + info.missing + ' not in the dataset' : '') + '.';
  }

  window.CTWtc = {
    CYCLES: CYCLES,
    KEYS: CYCLES.map(function (c) { return c.key; }),
    LABEL: CYCLES.reduce(function (o, c) { o[c.key] = c.label; return o; }, {}),
    NINE: NINE,
    resolve: resolve,
    describe: describe
  };
})();
