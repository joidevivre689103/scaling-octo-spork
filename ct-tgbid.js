/*
 * ct-tgbid.js — the Test number and the TGB ID™ share one column (IJ, 2026-12-17).
 *
 * On a phone in portrait the TGB ID in its own column took up much of the
 * screen. Now a table shows one or the other: tap the column heading to
 * switch, like the name/email switch on the sign-in pill. The choice is
 * remembered on this browser (localStorage 'tgb_id_view' = 'code' or 'num'),
 * so every table on every page shows the same one. Both labels link to the
 * scorecard. Until the reader taps, the column follows the screen width:
 * under 640px (a phone held upright) shows the Test number, since the longer
 * ID costs it a column; 640px and wider (a phone on its side, tablets,
 * laptops) shows the TGB ID™, and it changes as the phone turns. Once the
 * reader taps, their choice holds whatever the orientation (IJ, 2026-12-17).
 *
 * Markup:  heading  <th data-tgbid-toggle><span class="tgbid-a">Test #</span><span class="tgbid-b">TGB ID™</span></th>
 *          cell     <a href="…"><span class="tgbid-a">2650</span><span class="tgbid-b">AUNZ-H-035-063-2650</span></a>
 * Used by countries.html and the /series/ pages (scripts/country_pages.mjs in super-fortnight).
 */
(function () {
  var KEY = 'tgb_id_view';
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* private mode */ }
  var wide = window.matchMedia ? window.matchMedia('(min-width: 640px)') : null;
  var chosen = saved === 'code' || saved === 'num';
  var startOn = chosen ? saved === 'code' : !!(wide && wide.matches);
  if (startOn) root.classList.add('tgbid');
  // No choice yet: follow the width as the phone turns.
  function onWidth() {
    if (chosen) return;
    root.classList.toggle('tgbid', !!wide.matches);
    labelAll();
  }
  if (wide) {
    if (wide.addEventListener) wide.addEventListener('change', onWidth);
    else if (wide.addListener) wide.addListener(onWidth);
  }

  var css = document.createElement('style');
  css.textContent =
    '.tgbid-b{display:none}' +
    'html.tgbid .tgbid-a{display:none}' +
    'html.tgbid .tgbid-b{display:inline}' +
    '.tgbid-b{font-variant-numeric:tabular-nums;white-space:nowrap}' +
    '[data-tgbid-toggle]{cursor:pointer;white-space:nowrap;user-select:none}' +
    // The switch mark: a small filled badge in the site's accent colour, so
    // it reads as something to tap (IJ: the plain arrows were barely visible).
    '[data-tgbid-toggle]::after{content:"\\21C4";display:inline-block;margin-left:6px;padding:1px 6px;' +
      'border-radius:9px;background:var(--accent,#2e7d32);color:#fff;font-size:12px;font-weight:700;' +
      'line-height:1.35;vertical-align:1px}' +
    '[data-tgbid-toggle]:hover::after{filter:brightness(1.1)}' +
    '[data-tgbid-toggle]:focus-visible{outline:2px solid var(--accent,#2e7d32);outline-offset:2px}';
  (document.head || root).appendChild(css);

  function label(th) {
    var on = root.classList.contains('tgbid');
    th.title = on ? 'TGB ID™: the pair, H home / A away / N neutral, Tests between them there, Tests between them, Test number. Tap to show the Test number.'
                  : 'Tap to show the TGB ID™';
  }
  function labelAll() { document.querySelectorAll('[data-tgbid-toggle]').forEach(label); }
  function flip() {
    var on = !root.classList.contains('tgbid');
    chosen = true;
    root.classList.toggle('tgbid', on);
    try { localStorage.setItem(KEY, on ? 'code' : 'num'); } catch (e) { /* this page only */ }
    labelAll();
  }
  function hit(e) { return e.target && e.target.closest ? e.target.closest('[data-tgbid-toggle]') : null; }
  document.addEventListener('click', function (e) { if (hit(e)) { e.preventDefault(); flip(); } });
  document.addEventListener('keydown', function (e) {
    if (hit(e) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip(); }
  });
  // Headings drawn later (countries.html builds its tables after loading data).
  new MutationObserver(function () {
    document.querySelectorAll('[data-tgbid-toggle]:not([tabindex])').forEach(function (th) {
      th.tabIndex = 0; th.setAttribute('role', 'button'); label(th);
    });
  }).observe(root, { childList: true, subtree: true });
  window.ctTgbidLabel = function (num, code) {
    var esc = function (v) { return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    return '<span class="tgbid-a">' + esc(num) + '</span><span class="tgbid-b">' + esc(code || num) + '</span>';
  };
})();
