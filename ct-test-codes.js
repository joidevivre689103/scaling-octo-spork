/* ct-test-codes.js — TGB IDs (readable Test codes) in the browser (IJ, 2026-12-16).
 * KEEP IN STEP with super-fortnight scripts/test_codes.mjs, which makes the
 * same codes for the scorecard and series pages.
 *
 *   AUIN-H-048-120-2800 = pair (older Test nation first) · H first team at
 *   home, A second team at home, N neutral · the pair's Tests with this host ·
 *   the pair's Tests · the site's Test number.
 * Host = the country the Test was played in (D.L[m[6]]) when it is one of the
 * sides; otherwise neutral, except Pakistan's and Afghanistan's home Tests at
 * neutral venues (theirs), and Afghanistan v India (always India at home).
 * NEUTRAL lists Tests IJ named as neutral whatever the rules say.
 * Use: ctTestCode(D, testNumber) -> 'AUIN-H-048-120-2800' or ''. */
(function () {
  var TEAM_CODE = { 'England': 'EN', 'Australia': 'AU', 'South Africa': 'SA', 'West Indies': 'WI',
    'New Zealand': 'NZ', 'India': 'IN', 'Pakistan': 'PK', 'Sri Lanka': 'SL', 'Zimbabwe': 'ZW',
    'Bangladesh': 'BD', 'Ireland': 'IR', 'Afghanistan': 'AF', 'ICC World XI': 'WX', 'World XI': 'WX' };
  var ORDER = ['EN', 'AU', 'SA', 'WI', 'NZ', 'IN', 'PK', 'SL', 'ZW', 'BD', 'IR', 'AF', 'WX'];
  var NEUTRAL = { 1450: 1 };   // 1999 Asian Test Championship final, Pakistan v Sri Lanka at Dhaka
  function homeSide(t1, t2, place) {
    if (place === t1 || place === t2) return place;
    var pair = [t1, t2];
    if (pair.indexOf('Afghanistan') >= 0 && pair.indexOf('India') >= 0) return 'India';
    if (pair.indexOf('Pakistan') >= 0) return 'Pakistan';
    if (pair.indexOf('Afghanistan') >= 0) return 'Afghanistan';
    return null;
  }
  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  function build(D) {
    var T = D.T || [], L = D.L || [], out = {}, pairN = {}, hostN = {};
    var nums = Object.keys(D.M || {}).map(Number).filter(isFinite).sort(function (a, b) { return a - b; });
    nums.forEach(function (k) {
      var m = D.M[String(k)], t1 = T[m[2]], t2 = T[m[3]];
      var c1 = TEAM_CODE[t1], c2 = TEAM_CODE[t2];
      if (!c1 || !c2 || c1 === c2) return;
      var first = ORDER.indexOf(c1) <= ORDER.indexOf(c2);
      var a = first ? c1 : c2, b = first ? c2 : c1, teamA = first ? t1 : t2;
      var home = NEUTRAL[k] ? null : homeSide(t1, t2, L[m[6]]);
      var h = home == null ? 'N' : home === teamA ? 'H' : 'A';
      var pk = a + b, hk = pk + h;
      pairN[pk] = (pairN[pk] || 0) + 1; hostN[hk] = (hostN[hk] || 0) + 1;
      out[k] = pk + '-' + h + '-' + pad(hostN[hk], 3) + '-' + pad(pairN[pk], 3) + '-' + pad(k, 4);
    });
    return out;
  }
  var cacheD = null, cache = null;
  window.ctTestCode = function (D, k) {
    if (!D || !D.M) return '';
    if (D !== cacheD) { cacheD = D; cache = build(D); }
    return cache[k] || '';
  };
})();
