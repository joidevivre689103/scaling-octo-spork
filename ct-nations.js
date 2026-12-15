/* ct-nations.js — Nations navigation (IJ, 2026-12-15).
 *
 * 1. CTNations.path(name): the /country/<slug>/ page of a Test nation, or null.
 *    The scores, fixtures and scorecard-so-far pages use it to link team names.
 *
 * 2. "‹ Back to …": on a page that loads this file with the data-back
 *    attribute (country, series, scorecard and player pages, all written by
 *    super-fortnight), a reader who arrived from another page of the site gets
 *    a link back to it at the top of the page. It uses the browser's own Back
 *    where it can, so the earlier page comes back where the reader left it
 *    (same tab, same scroll); opened in a new tab, it goes to that page.
 *
 *    The label is the earlier page's heading where that page also loads this
 *    file (each one notes its own heading for the tab, in sessionStorage),
 *    otherwise a name for the page from its address, otherwise "Back".
 *
 * Nothing is sent anywhere; sessionStorage is this tab's only.
 */
(function () {
  'use strict';

  // The Test nations with a page, as super-fortnight scripts/country_pages.mjs
  // writes them. Keys are lower case; a few other spellings feeds use.
  var NATIONS = {
    'australia': 'australia', 'england': 'england', 'south africa': 'south-africa',
    'west indies': 'west-indies', 'windies': 'west-indies', 'new zealand': 'new-zealand',
    'india': 'india', 'pakistan': 'pakistan', 'sri lanka': 'sri-lanka', 'zimbabwe': 'zimbabwe',
    'bangladesh': 'bangladesh', 'ireland': 'ireland', 'afghanistan': 'afghanistan'
  };
  function path(name) {
    var k = String(name || '').trim().toLowerCase().replace(/\s+men$/, '').replace(/\s+/g, ' ');
    return NATIONS[k] ? '/country/' + NATIONS[k] + '/' : null;
  }
  // A link to a nation's page, or the name as plain text (always textContent).
  function link(name, cls) {
    var p = path(name), n;
    if (p) { n = document.createElement('a'); n.href = p; n.className = cls || 'ct-nation'; }
    else n = document.createElement('span');
    n.textContent = name;
    return n;
  }
  window.CTNations = { path: path, link: link };

  var script = document.currentScript;
  if (!script || !script.hasAttribute('data-back')) return;

  var KEY = 'ct-nav-title:';
  var here = location.pathname;
  function store(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function fetch(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }

  // Names for pages that don't load this file.
  var KNOWN = {
    '/': 'Home', '/index.html': 'Home', '/scores.html': 'Scores', '/fixtures.html': 'Fixtures',
    '/scorecard-live.html': 'Scorecard so far', '/countries.html': 'Head-to-head',
    '/players.html': 'Players', '/country/': 'Test nations', '/wtc.html': 'WTC Race',
    '/batting.html': 'Batting records', '/bowling.html': 'Bowling records', '/compare.html': 'Compare players',
    '/archive.html': 'the Archive', '/all-stories/': 'All stories', '/rankings.html': 'Rankings',
    '/game-plan.html': 'Game Plan', '/simulations.html': 'Simulations', '/yorker.html': 'The Yorker'
  };

  function run() {
    var main = document.querySelector('main');
    var h1 = main && main.querySelector('h1');
    var mine = h1 ? h1.textContent.replace(/\s+/g, ' ').trim() : '';
    if (mine) store(KEY + here, mine.length > 48 ? mine.slice(0, 46) + '…' : mine);

    var ref;
    try { ref = document.referrer ? new URL(document.referrer) : null; } catch (e) { ref = null; }
    if (!main || !ref || ref.origin !== location.origin) return;
    if (ref.pathname === here) return;                     // a reload or a jump within the page
    if (/^\/(login|subscribe|comingsoon)\.html$/.test(ref.pathname)) return;

    var label = fetch(KEY + ref.pathname) || KNOWN[ref.pathname] || '';
    var a = document.createElement('a');
    a.className = 'ct-back';
    a.href = ref.pathname + ref.search + ref.hash;
    a.textContent = '‹ ' + (label ? 'Back to ' + label : 'Back');
    a.addEventListener('click', function (e) {
      // The browser's Back restores the page as it was; only when this page is
      // the first in the tab (opened in a new tab) do we follow the link.
      if (window.history.length > 1) { e.preventDefault(); window.history.back(); }
    });

    if (!document.getElementById('ct-back-css')) {
      var st = document.createElement('style');
      st.id = 'ct-back-css';
      st.textContent = '.ct-back{display:inline-block;font-family:"Inter",sans-serif;font-size:13px;font-weight:600;'
        + 'color:var(--accent,#9b1c1c);text-decoration:none;margin:0 0 12px;padding:4px 0}'
        + '.ct-back:hover{text-decoration:underline}';
      document.head.appendChild(st);
    }
    main.insertBefore(a, main.firstChild);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
