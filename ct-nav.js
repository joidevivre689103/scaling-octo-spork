/* ═══════════════════════════════════════════════════════════════════
   The Grass Bank — Shared Chrome Include

   Single source of truth for site-wide masthead, primary nav, and
   footer. Renders into any element tagged with:
     data-ct-nav="masthead"   → masthead with date/name/tagline/descriptor
     data-ct-nav="primary"    → 12-item nav bar
     data-ct-nav="footer"     → footer with nav + copyright

   Active nav state auto-detected from URL.

   To change chrome site-wide, edit the constants/CSS in this file and
   redeploy. No other pages need touching.
   ═══════════════════════════════════════════════════════════════════ */
(function() {
  'use strict';

  // Hrefs are root-absolute [2026-06-05]: the chrome now also renders on
  // subdirectory pages (/yorker/<edition>/), where relative hrefs would
  // resolve into the subdirectory and 404.
  var NAV_ITEMS = [
    { href: '/',                label: 'Home' },        // was 'Stories' until 2026-10-27
    // WTC Race (2026-10-27): footer only, on purpose. The page is the site's
    // free draw, and readers should reach it by scrolling the homepage to its
    // strip at the bottom, past the articles, not straight from the top nav.
    { href: '/wtc.html',        label: 'WTC Race', footerOnly: true },
    // Fixtures (2026-11-18, IJ): free, footer only like WTC Race, so the top
    // nav (and the homepage's A–Z titles) stay as they are.
    { href: '/fixtures.html',   label: 'Fixtures', footerOnly: true },
    // Scores (2026-11-19, IJ): every match in the live feed. Footer only, and
    // "All scores →" under State of play on the homepage.
    { href: '/scores.html',     label: 'Scores', footerOnly: true },
    { href: '/countries.html',  label: 'Countries' },
    { href: '/batting.html',    label: 'Batting' },
    { href: '/bowling.html',    label: 'Bowling' },
    { href: '/keeping.html',    label: 'Keeping' },
    { href: '/captaincy.html',  label: 'Captaincy' },
    // Records (2026-12-18, IJ): free top-10 Test records, /records/.
    // Footer only (IJ, 2026-12-18): in the top nav it pushed the row past the
    // page width, cutting off the first and last items.
    { href: '/records/',        label: 'Records', footerOnly: true },
    { href: '/compare.html',    label: 'Compare' },
    { href: '/simulations.html', label: 'Simulations' },
    // Renamed 2026-08-14: the quiz brand was "Oracle" until CricketArchive's own
    // Oracle search made the name a collision. Labels AND urls moved; the old
    // /oracle paths were deleted outright, not redirected. Firestore collections,
    // CT_PAGE_ID values and the ct_oracle_* localStorage keys keep the old
    // spelling deliberately — those are identifiers, not addresses.
    { href: '/yorker.html',      label: 'Yorker' },
    { href: '/yorker-archives.html', label: 'Yorker Archives' },
    // Yorker Leaderboard: footer only (added 2026-08-14, removed 2026-10-21 while
    // the page was unbuilt, back 2026-11-25 with the page).
    { href: '/yorker-leaderboard.html', label: 'Yorker Leaderboard', footerOnly: true },
    // Game Plan (2026-12-14, IJ): by invitation first. Nobody is sent
    // a link: the two footer links stay hidden and appear only once an
    // invited reader is signed in (revealGamePlanLinks below). When the game
    // opens (config/gamePlan.open) every subscriber sees them.
    { href: '/game-plan.html', label: 'Game Plan', footerOnly: true, gated: 'gamePlan' },
    { href: '/game-plan-leaderboard.html', label: 'Game Plan Leaderboard', footerOnly: true, gated: 'gamePlan' },
    // The Dispatch archive (2026-11-26): every newsletter issue. Footer only.
    { href: '/dispatch/', label: 'The Dispatch', footerOnly: true },
    // All stories (2026-12-04, IJ): every published article, free and plain,
    // written by super-fortnight scripts/all_stories.mjs. Footer only.
    { href: '/all-stories/', label: 'All stories', footerOnly: true },
    // Members' Archive (IJ, 2026-12-04): the subscribers' searchable archive,
    // named apart from the free All stories list.
    { href: '/archive.html',     label: 'Members\u2019 Archive' },
    { href: '/audio.html',       label: 'Audio' },
    // What's different (IJ, 2026-12-12): moved from the footer extras to the
    // right-hand end of the top nav. The footer still lists it under Read.
    { href: '/different.html',   label: 'What\u2019s different' }
  ];

  // Footer appends these to the primary items
  //
  // `gated: 'paidAccess'` [2026-07-24] renders the link hidden and reveals it only
  // for readers who actually hold paid access — Stripe subscribers AND complimentary
  // (`paidSubscriber` role) readers alike. See revealGatedLinks() for the mechanism
  // and why it fails closed.
  //
  // 'Service Area' [2026-08-14] is deliberately NOT gated. It lists the countries in
  // which paid subscriptions are sold (Terms §5.3), so the readers who most need it
  // are precisely those who cannot subscribe — gating it would hide it from them.
  // It sits after Manage Subscription, which means that for a signed-out or
  // non-paying reader (Manage hidden) it renders immediately after Subscribe.
  //
  // 'Pages' [2026-11-07] is the guide to every page on the site (pages.html),
  // first in the extras so it sits straight after the content links.
  var FOOTER_EXTRAS = [
    { href: '/pages.html',                 label: 'Pages' },
    { href: '/ask-banky.html',             label: 'Ask Banky' },   // 2026-12-17, IJ: one box for the whole site
    { href: '/honours.html',               label: 'Honours Board' },   // 2026-11-25, IJ: the first hundred, and the caps
    { href: '/players.html',               label: 'Players' },
    { href: '/country/',                   label: 'Test nations' },   // 2026-12-15, IJ: country and series pages, written by super-fortnight scripts/country_pages.mjs
    { href: '/bts.html',                   label: 'Behind the Scenes' },
    { href: '/about.html',                 label: 'About' },
    { href: '/contributors/',              label: 'Contributors' },   // 2026-12-09, IJ: written by super-fortnight scripts/contributors.mjs
    { href: '/submit.html',                label: 'Write for us' },   // 2026-12-09, IJ: the submit page made public
    { href: 'mailto:contact@thegrassbank.com', label: 'Contact' },
    { href: '/subscribe.html',             label: 'Subscribe' },
    { href: '/manage.html',                label: 'Manage Subscription', gated: 'paidAccess' },
    { href: '/servicearea.html',          label: 'Service Area' },
    // Voices removed from the footer 2026-11-28 (IJ). voices.html stays live.
    { href: '/advertise.html',             label: 'Advertise' },   // 2026-11-23, IJ: for advertisers
    { href: '/terms.html',                 label: 'Terms of Service' },
    { href: '/privacy.html',               label: 'Privacy Policy' }
  ];

  // The Grass Bank's own social accounts (2026-11-28, IJ), shown as a plain
  // "Follow" line in the footer's legal column. Only accounts that have posts:
  // YouTube joins when it has a video; Threads, LinkedIn and TikTok when they
  // exist (add them to index.html's sameAs list at the same time).
  var SOCIAL_LINKS = [
    { href: 'https://x.com/thegrassbank',                label: 'X' },
    { href: 'https://bsky.app/profile/thegrassbank.com', label: 'Bluesky' },
    { href: 'https://www.facebook.com/thegrassbank',     label: 'Facebook' },
    { href: 'https://www.instagram.com/thegrassbank',    label: 'Instagram' },
    { href: 'https://whatsapp.com/channel/0029VbECMTR23n3gJRXpjp2N', label: 'WhatsApp' }   // 2026-12-29, IJ: the channel
  ];

  // Brand — renamed from Cricket Times on 2026-10-16. The masthead stacks three
  // lines, each with one job: the NAME (large, Playfair), the TAGLINE directly
  // under it in italics so "where" reads straight off the name, and the
  // DESCRIPTOR in small spaced caps like a newspaper's edition line.
  var BRAND_NAME = 'The Grass Bank™';
  var TAGLINE = 'where every number has a heartbeat';
  var DESCRIPTOR = 'A Journal of Cricket';
  // Three-tone name: ink "The", turf-green "Grass" (2026-11-01, IJ: evokes the
  // grass of the grounds), crimson "Bank" (styled by .ct-masthead-logo span;
  // .ct-grass outranks it). The footer keeps the whole name white.
  var BRAND_HTML = 'The <span class="ct-grass">Grass</span> <span>Bank</span><sup class="gb-tm" style="font-size:.4em;font-weight:400;line-height:0;letter-spacing:0;margin-left:.06em">&trade;</sup>';

  // Firestore project for CMS-driven tagline override. See applyTaglineOverride().
  var FIRESTORE_PROJECT = 'hitwicket-cba02';

  // ── Self-contained CSS ──
  // All colors hardcoded, no per-page CSS variable dependency. These
  // values mirror bowling.html's canonical palette.
  var CHROME_CSS = [
    // Unified site background (overrides each page's body bg to one cream)
    'body{background:#fdfaf3}',

    // Masthead
    // Child rules are scoped under .ct-masthead (2026-10-16) so they outrank the
    // leftover per-page .ct-masthead-* rules on the stats pages, which uppercased
    // the tagline and set the logo span in italic 400.
    '.ct-masthead{text-align:center;padding:20px 24px 16px;border-bottom:2px solid #1a1917;position:relative;background:#fdfaf3}',
    '.ct-masthead .ct-masthead-date{font-family:\'Inter\',sans-serif;font-size:11px;font-weight:500;letter-spacing:1.2px;text-transform:uppercase;color:#8a8176;margin-bottom:8px}',
    '.ct-masthead .ct-masthead-logo{font-family:\'Playfair Display\',serif;font-size:clamp(36px,8vw,58px);font-weight:700;font-style:normal;letter-spacing:-1px;line-height:1.05}',
    '.ct-masthead .ct-masthead-logo a{text-decoration:none;color:#1a1917}',
    // Explicit font-style+font-weight overrides: some pages set italic/400 on this span.
    '.ct-masthead .ct-masthead-logo span{color:#8b0000;font-style:normal;font-weight:700}',
    '.ct-masthead .ct-masthead-logo span.ct-grass{color:#4f8a2b}',
    // Tagline: italic serif, sentence case, sits tight under the name.
    '.ct-masthead .ct-masthead-tagline{font-family:\'Playfair Display\',serif;font-style:italic;font-weight:400;font-size:clamp(15px,2.4vw,19px);letter-spacing:0;text-transform:none;color:#4a453e;margin-top:4px}',
    // Descriptor: small spaced caps, the edition line.
    '.ct-masthead .ct-masthead-descriptor{font-family:\'Inter\',sans-serif;font-size:10.5px;font-weight:500;letter-spacing:3px;text-transform:uppercase;color:#8b0000;margin-top:10px}',

    // Primary nav
    '.ct-nav-bar{border-bottom:1px solid #e5e0d8;background:#fff;position:sticky;top:0;z-index:100}',
    // overflow-x + scrollbar-hiding are UNCONDITIONAL as of 2026-07-24, not
    // media-scoped. They used to live only in the max-width:1100px block below,
    // which left 1101px–1448px (viewport wider than the breakpoint but narrower
    // than max-width 1400 + 48 padding) with no escape hatch: 12 centred items
    // simply clipped. Pages happened to be covered because several carried
    // their own duplicate `.ct-nav-inner{overflow-x:auto}` — dead CSS in every
    // other respect (this block outranks it: injectCss appends to <head> after
    // the page's own <style>), but load-bearing for exactly this one property.
    // Folding it in here is what lets those page-level blocks be deleted.
    '.ct-nav-inner{max-width:1400px;margin:0 auto;padding:0 24px;display:flex;justify-content:center;gap:0;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none}',
    '.ct-nav-inner::-webkit-scrollbar{display:none}',
    // Explicit border:0 override: some pages use border-bottom for their own active-underline, causing a double-line.
    // white-space:nowrap likewise unconditional (same 2026-07-24 reason): without
    // it a two-word label ("Behind the Scenes", "Yorker Archives") wraps mid-item
    // above the breakpoint instead of the row scrolling.
    '.ct-nav-link{font-family:\'Inter\',sans-serif;font-size:12px;font-weight:600;letter-spacing:0.5px;text-transform:uppercase;color:#5a5450;text-decoration:none;padding:14px 14px;position:relative;transition:color 0.2s;white-space:nowrap;border:0;border-bottom:0}',
    '.ct-nav-link:hover{color:#8b0000;border-bottom:0}',
    // font-weight repeated from .ct-nav-link on purpose. Several pages carry a
    // legacy `.ct-nav-link.active{font-weight:600}` in their own <style>, which
    // outranks the single-class base rule above (0,2,0 beats 0,1,0). Declaring it
    // on the equally specific selector here lets load order settle it — this sheet
    // is appended to <head> last, so at equal specificity it wins.
    '.ct-nav-link.active{color:#8b0000;font-weight:600;border-bottom:0}',
    '.ct-nav-link.active::after{content:\'\';position:absolute;bottom:0;left:14px;right:14px;height:2px;background:#8b0000}',
    // Breakpoint raised 900→1100px when nav grew 10→12 items (2026-06-05):
    // 12 centered no-wrap items clip between ~900-1100px without scroll.
    '@media(max-width:1100px){',
    '  .ct-nav-inner{justify-content:flex-start}',
    '  .ct-nav-link{padding:12px 14px;font-size:11px}',
    '}',

    // Footer
    '.ct-footer{background:#1a1917;color:rgba(255,255,255,0.7);padding:48px 24px 32px;margin-top:60px}',
    '.ct-footer-inner{max-width:1400px;margin:0 auto}',
    '.ct-footer-top{display:flex;justify-content:flex-start;align-items:baseline;gap:48px;flex-wrap:wrap;padding-bottom:32px;border-bottom:1px solid rgba(255,255,255,0.1);margin-bottom:24px}',
    '.ct-footer-brand{font-family:\'Playfair Display\',serif;font-size:28px;font-weight:700;color:#fff;white-space:nowrap;letter-spacing:-0.5px;line-height:1}',
    // Brand link styling — uniform white treatment against dark background. The masthead
    // used crimson for "Times" (pre-rebrand) because the cream backdrop provides contrast; on the dark
    // footer, crimson reads muddy, so both halves stay white here.
    '.ct-footer-brand a{text-decoration:none;color:#fff}',
    '.ct-footer-brand span{color:#fff;font-style:normal;font-weight:700}',
    '.ct-footer-nav{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:24px 32px;flex:1;min-width:0}',
    '.ct-footer-col{display:flex;flex-direction:column;gap:9px}',
    '.ct-footer-col-head{font-family:\'Inter\',sans-serif;font-size:10px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:rgba(255,255,255,0.4);margin-bottom:3px}',
    '.ct-paid-mark{color:#c9a45c;font-size:9px;margin-left:5px;vertical-align:1px}',
    '.ct-footer-key{grid-column:1/-1;font-family:\'Inter\',sans-serif;font-size:11px;color:rgba(255,255,255,0.45)}',
    '.ct-footer-key .ct-paid-mark{margin:0 4px 0 0}',
    '.ct-footer-nav a{font-family:\'Inter\',sans-serif;font-size:12px;font-weight:500;color:rgba(255,255,255,0.6);text-decoration:none}',
    '.ct-footer-nav a:hover{color:#fff}',
    // Entitlement-gated footer links start hidden and are revealed by
    // revealGatedLinks() (attribute removed). Hiding in CSS rather than by
    // omitting the node keeps the reveal a single attribute write with no
    // re-render, and means the link is never briefly visible to the wrong reader.
    '.ct-footer-nav a[data-ct-gated]{display:none}',
    // flex-wrap:wrap folded in from the page-level chrome blocks (2026-07-24).
    // Above the 900px breakpoint this row is legal text left / data attribution
    // right; without wrap a long attribution line overlaps rather than dropping.
    '.ct-footer-bottom{font-family:\'Inter\',sans-serif;font-size:11px;color:rgba(255,255,255,0.4);display:flex;justify-content:space-between;align-items:flex-start;gap:24px;flex-wrap:wrap}',
    // Left column: copyright + no-copying notice stacked vertically
    '.ct-footer-legal{display:flex;flex-direction:column;gap:6px;max-width:48%}',
    '.ct-footer-copy{color:rgba(255,255,255,0.5)}',
    '.ct-footer-notice{color:rgba(255,255,255,0.4);font-style:italic;line-height:1.6}',
    '.ct-footer-social{color:rgba(255,255,255,0.5)}',
    '.ct-footer-social a{color:rgba(255,255,255,0.7);text-decoration:none;border-bottom:1px dotted rgba(255,255,255,0.25)}',
    '.ct-footer-social a:hover{color:#fff;border-bottom-color:rgba(255,255,255,0.5)}',
    '.ct-footer-attrib{text-align:right;line-height:1.7}',
    '.ct-footer-attrib a{color:rgba(255,255,255,0.55);text-decoration:none;border-bottom:1px dotted rgba(255,255,255,0.25)}',
    '.ct-footer-attrib a:hover{color:rgba(255,255,255,0.8);border-bottom-color:rgba(255,255,255,0.5)}',
    '@media(max-width:900px){.ct-footer-top{flex-direction:column;gap:24px}.ct-footer-nav{grid-template-columns:repeat(2,minmax(0,1fr));gap:22px 20px;width:100%}.ct-footer-bottom{flex-direction:column;gap:12px}.ct-footer-legal{max-width:100%}.ct-footer-attrib{text-align:left}}'
  ].join('');

  // ── Ensure Playfair Display + Inter fonts are loaded ──
  // Served from our own site since 2026-10-23 (no Google Fonts request).
  // Skipped when the page already links one of our font stylesheets.
  function ensureFonts() {
    if (document.getElementById('ct-nav-fonts')) return;
    if (document.querySelector('link[href^="/fonts/fonts"]')) return;
    var link = document.createElement('link');
    link.id = 'ct-nav-fonts';
    link.rel = 'stylesheet';
    link.href = '/fonts/fonts.css';
    (document.head || document.documentElement).appendChild(link);
  }

  // ── Inject shared CSS once ──
  function injectCss() {
    if (document.getElementById('ct-nav-styles')) return;
    var style = document.createElement('style');
    style.id = 'ct-nav-styles';
    style.textContent = CHROME_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  // ── Detect current page filename ──
  function currentPage() {
    var path = window.location.pathname;
    // Permanent edition pages (/yorker/<edition>/) highlight the Yorker
    // nav item [2026-06-05]. The returned value must match the NAV_ITEMS href
    // filename above — renaming the folder without renaming this string silently
    // kills the active underline on every edition page.
    if (path.indexOf('/yorker/') === 0) return 'yorker.html';
    if (path.indexOf('/records/') === 0) return 'records/';
    var seg = path.split('/').filter(Boolean).pop() || '';
    // Post index-swap (2026-06-05): the homepage lives at / (index.html).
    // NOTE for the CMS tagline override: the homepage slug is now 'index'
    // (was 'stories') — taglinePages must list 'index' to target it.
    if (!seg || seg === '/') return 'index.html';
    if (seg.indexOf('.') === -1) return seg + '.html';
    return seg;
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ── Formatted date like "Thursday, April 16, 2026" ──
  function todayString() {
    try {
      return new Date().toLocaleDateString('en-US', {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
      });
    } catch (e) {
      return '';
    }
  }

  // ── Render masthead into placeholder ──
  function renderMasthead(el) {
    el.className = 'ct-masthead';
    el.innerHTML =
      '<div class="ct-masthead-date">' + esc(todayString()) + '</div>' +
      '<div class="ct-masthead-logo"><a href="/">' + BRAND_HTML + '</a></div>' +
      '<div class="ct-masthead-tagline">' + esc(TAGLINE) + '</div>' +
      '<div class="ct-masthead-descriptor">' + esc(DESCRIPTOR) + '</div>';
  }

  // ── Render primary nav ──
  function renderPrimary(el) {
    var active = currentPage();
    var inner = NAV_ITEMS.filter(function(item) {
      // footerOnly items render in the footer only. Added 2026-08-14 so the
      // Yorker Leaderboard could sit next to Yorker Archives in the footer
      // without pushing the primary bar to 13 items — the bar already needed
      // its breakpoint raised at 12 (see the @media note above).
      return !item.footerOnly;
    }).map(function(item) {
      // item.href is root-absolute ('/x.html') or '/' for the homepage;
      // currentPage() returns a bare filename ('x.html', 'index.html').
      var hrefFile = item.href === '/' ? 'index.html' : item.href.replace(/^\//, '');
      var cls = 'ct-nav-link' + (hrefFile === active ? ' active' : '');
      return '<a href="' + esc(item.href) + '" class="' + cls + '">' + esc(item.label) + '</a>';
    }).join('');
    el.className = 'ct-nav-bar';
    el.innerHTML = '<div class="ct-nav-inner">' + inner + '</div>';
  }

  // ── Render footer ──
  // FOOTER GROUPS (IJ, 2026-12-04): the footer's links in five newspaper-style
  // columns instead of one long list, with a small mark on the pages that are
  // for subscribers. Links come from NAV_ITEMS and FOOTER_EXTRAS by address,
  // so labels and the paid-access gate stay defined in one place; anything
  // added there but not placed here lands in the last column, so nothing new
  // ever goes missing from the footer.
  var FOOTER_GROUPS = [
    { title: 'Read',  hrefs: ['/', '/ask-banky.html', '/all-stories/', '/dispatch/', '/audio.html', '/players.html', '/country/', '/honours.html', '/different.html'] },
    { title: 'Stats', hrefs: ['/records/', '/countries.html', '/batting.html', '/bowling.html', '/keeping.html', '/captaincy.html', '/compare.html', '/simulations.html', '/scores.html', '/fixtures.html', '/wtc.html'] },
    { title: 'Play',  hrefs: ['/yorker.html', '/yorker-archives.html', '/yorker-leaderboard.html', '/game-plan.html', '/game-plan-leaderboard.html'] },
    { title: 'Members', hrefs: ['/archive.html', '/bts.html', '/subscribe.html', '/manage.html'] },
    { title: 'The Grass Bank', hrefs: ['/about.html', '/contributors/', '/submit.html', '/pages.html', 'mailto:contact@thegrassbank.com', '/advertise.html', '/servicearea.html', '/terms.html', '/privacy.html'] }
  ];
  // Pages a subscription opens (featureGates' Paid bucket). Marked ✦.
  var FOOTER_PAID = ['/countries.html', '/batting.html', '/bowling.html', '/keeping.html', '/captaincy.html', '/compare.html',
    '/simulations.html', '/archive.html', '/audio.html', '/yorker-archives.html', '/game-plan.html', '/game-plan-leaderboard.html',
    '/bts.html', '/manage.html'];

  function renderFooter(el) {
    var all = NAV_ITEMS.concat(FOOTER_EXTRAS);
    var byHref = {};
    all.forEach(function(item) { byHref[item.href] = item; });
    var placed = {};
    FOOTER_GROUPS.forEach(function(g) { g.hrefs.forEach(function(h) { placed[h] = true; }); });
    var linkHtml = function(item) {
      var attrs = item.gated ? ' data-ct-gated="' + esc(item.gated) + '"' : '';
      var paid = FOOTER_PAID.indexOf(item.href) !== -1;
      return '<a href="' + esc(item.href) + '"' + attrs + (paid ? ' class="ct-paid" title="For subscribers"' : '') + '>' +
        esc(item.label) + (paid ? '<span class="ct-paid-mark" aria-label="for subscribers">\u2726</span>' : '') + '</a>';
    };
    var links = FOOTER_GROUPS.map(function(g, gi) {
      var items = g.hrefs.map(function(h) { return byHref[h]; }).filter(Boolean);
      if (gi === FOOTER_GROUPS.length - 1) {
        all.forEach(function(item) { if (!placed[item.href]) items.push(item); });
      }
      return '<div class="ct-footer-col"><div class="ct-footer-col-head">' + esc(g.title) + '</div>' +
        items.map(linkHtml).join('') + '</div>';
    }).join('') + '<div class="ct-footer-key"><span class="ct-paid-mark">\u2726</span> For subscribers</div>';
    var social = SOCIAL_LINKS.map(function(s) {
      return '<a href="' + esc(s.href) + '" target="_blank" rel="noopener me">' + esc(s.label) + '</a>';
    }).join(' · ');
    el.className = 'ct-footer';
    el.innerHTML =
      '<div class="ct-footer-inner">' +
        '<div class="ct-footer-top">' +
          '<div class="ct-footer-brand"><a href="/">' + BRAND_HTML + '</a></div>' +
          '<nav class="ct-footer-nav">' + links + '</nav>' +
        '</div>' +
        '<div class="ct-footer-bottom">' +
          '<div class="ct-footer-legal">' +
            '<span class="ct-footer-copy">&copy; 2026 ' + esc(BRAND_NAME) + '. All rights reserved.</span>' +
            '<span class="ct-footer-notice">Site code, content, and design may not be copied or republished without permission.</span>' +
            '<span class="ct-footer-social">Follow The Grass Bank on ' + social + '</span>' +
          '</div>' +
          '<span class="ct-footer-attrib">' +
            // Both sources credited without saying which data comes from where (IJ, 2026-11-10).
            // Ananth named first (IJ, 2026-11-25).
            'Test scorecards from Ananth Narayanan, used with permission, ' +
            'and from <a href="https://cricsheet.org/" target="_blank" rel="noopener">Cricsheet (cricsheet.org)</a>, ' +
            'licensed under <a href="https://opendatacommons.org/licenses/by/1-0/" target="_blank" rel="noopener">ODC-BY 1.0</a>.<br>' +
            'Player details from Wikipedia and Wikidata. Figures our scorecards lack, such as runs scored day by day, come from published match reports.' +
          '</span>' +
        '</div>' +
      '</div>';
  }

  // ── CMS-driven tagline override ──
  // The CMS (Tagline view) writes { tagline, taglinePages } to config/site in
  // Firestore. Each page checks at load time whether its slug is in the
  // allowlist; if so, the hardcoded TAGLINE is replaced by the CMS value.
  //
  // Design notes:
  // - Uses the Firestore REST API directly (no SDK). ct-nav.js runs on pages
  //   with no Firebase, pages using the modular v10 SDK (stories.html), and
  //   pages using the compat v9 SDK (cms.html). REST is the only approach
  //   that works across all three.
  // - Slug = filename stem (stories.html → "stories"). Must match the value=
  //   attributes on the CMS checkboxes in cms.html.
  // - Silent failure: any network/parse/shape error leaves the hardcoded
  //   fallback in place. Pages never render empty or broken.
  // - Pop-in is accepted (~200ms). Masthead renders synchronously with the
  //   fallback; this swaps in async once Firestore responds.
  function currentSlug() {
    var page = currentPage();            // e.g. "stories.html"
    return page.replace(/\.html$/i, ''); // e.g. "stories"
  }

  function applyTaglineOverride() {
    var slug = currentSlug();
    var url = 'https://firestore.googleapis.com/v1/projects/' +
              FIRESTORE_PROJECT + '/databases/(default)/documents/config/site';

    fetch(url).then(function(r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(function(doc) {
      // Firestore REST wraps values: { fields: { tagline: { stringValue: "…" },
      //                                          taglinePages: { arrayValue: { values: [{stringValue:"…"}, …] } } } }
      var fields = (doc && doc.fields) || {};
      var tagline = fields.tagline && fields.tagline.stringValue;
      var pagesArr = fields.taglinePages &&
                     fields.taglinePages.arrayValue &&
                     fields.taglinePages.arrayValue.values;
      if (!tagline || !pagesArr) return;

      var pages = pagesArr.map(function(v) { return v.stringValue; });
      if (pages.indexOf(slug) === -1) return;  // not in allowlist → keep fallback

      var nodes = document.querySelectorAll('.ct-masthead-tagline');
      for (var i = 0; i < nodes.length; i++) nodes[i].textContent = tagline;
    }).catch(function() {
      // Silent: fallback stays. Don't spam the console on offline/404.
    });
  }

  // ── Entitlement-gated footer links ──
  // Added 2026-07-24 for the "Manage Subscription" link.
  //
  // MUST be getUserHasPaidAccess (Stripe OR `paidSubscriber` role), NOT
  // getUserIsPaid (Stripe only). Using the latter would hide the link from exactly
  // the complimentary readers it most needs to reach — the same Stripe-only
  // assumption behind the manage/subscribe bugs fixed in #73 and the
  // serveDerivedData parity break.
  //
  // WHY THIS IS NOT A PLAIN window.getUserHasPaidAccess() CALL (fixed 2026-07-24):
  // the first cut of this function probed bare `window` and called the function
  // with no arguments. Both were wrong, and it warned on every page:
  //   1. feature-flags.js exports nothing onto bare window. Its entire API hangs
  //      off window.CTFeatureFlags (single namespace object, assigned last).
  //   2. The signature is getUserHasPaidAccess(db, email) — a Firestore instance
  //      and an email address. Called bare it hits `if (!email) return false` and
  //      reports "not paid" for everyone, which fails closed but silently and for
  //      the wrong reason. Worse, it would look like it was working.
  // So we have to supply db and email ourselves.
  //
  // THE "NO FIREBASE SDK" RULE, AND WHY WE BEND IT HERE:
  // ct-nav.js deliberately loads no Firebase SDK (see the tagline-override note
  // above — it runs on pages with no Firebase, with modular v10, and with compat
  // v9, so REST is the only portable call). That rule still holds for the tagline.
  // Here we bend it, narrowly and safely: we only reach for the SDK *after*
  // __ctFlagsLoaded is true, i.e. only on pages where feature-flags.js is present
  // and has already called initializeApp(). We never initialize anything — we
  // await CTFeatureFlags.firebaseReady and use the app it hands back. On a page
  // with no feature-flags.js this branch is never entered and no SDK is fetched.
  //
  // The alternative — re-deriving entitlement over Firestore REST right here —
  // was rejected: it would make this the FIFTH place the paid predicate is
  // spelled out (feature-flags.js, firestore.rules, serveDerivedData.js,
  // manage.html's hasComplimentaryAccess, and this). Delegating to
  // CTFeatureFlags keeps exactly one definition of "paid" on the client.
  //
  // FAILS CLOSED. No flags, no namespace, no such function, an SDK import failure,
  // an anonymous visitor, an error, or a timeout all leave the link hidden. A
  // missing link is a discoverability annoyance; a link shown to a non-subscriber
  // sends them to a page telling them to subscribe, which is worse.
  var FLAGS_WAIT_MS = 6000;   // generous: cold Firestore read on mobile data
  var FLAGS_POLL_MS = 100;
  var GATE_WAIT_MS  = 9000;   // hard ceiling on the whole resolve chain

  // MUST match the version pinned in feature-flags.js and every gated page.
  // Same URL string ⇒ the browser reuses the already-fetched module graph, so
  // this adds no network cost on a page that has loaded feature-flags.js, and
  // guarantees we're not mixing SDK versions against the same FirebaseApp
  // (the cross-version Firestore/Auth gotcha in the 7.5 notes).
  // On a version bump this file is caught by `grep -r "firebasejs/13\.0\.0"`.
  var FB_FIRESTORE_URL = 'https://www.gstatic.com/firebasejs/13.0.0/firebase-firestore.js';
  var FB_AUTH_URL      = 'https://www.gstatic.com/firebasejs/13.0.0/firebase-auth.js';

  function whenFlagsReady(cb) {
    var waited = 0;
    (function poll() {
      if (window.__ctFlagsLoaded) return cb(true);
      if (waited >= FLAGS_WAIT_MS) return cb(false);
      waited += FLAGS_POLL_MS;
      setTimeout(poll, FLAGS_POLL_MS);
    })();
  }

  // Returns Promise<boolean>. Rejects only on a genuinely unexpected failure;
  // every "we can't tell" path resolves false so the caller stays fail-closed.
  //
  // Order matters: auth first, then Firestore. If nobody is signed in there is
  // no email, so there is nothing to look up and we skip the Firestore import
  // and both document reads entirely — the common case on public pages.
  function resolvePaidAccess(CTFF) {
    var app;
    return CTFF.firebaseReady
      .then(function(a) {
        app = a;
        return import(FB_AUTH_URL);
      })
      .then(function(authMod) {
        var auth = authMod.getAuth(app);
        // The first onAuthStateChanged emission — NOT auth.currentUser. See the
        // authSettled note in feature-flags.js: currentUser is synchronously
        // null until Firebase rehydrates a persisted session, so reading it
        // directly would report "signed out" for a signed-in returning visitor
        // and hide the link from the exact people who need it. The first
        // emission fires only after persistence resolves.
        return new Promise(function(resolve) {
          var unsub = authMod.onAuthStateChanged(auth, function(user) {
            if (typeof unsub === 'function') unsub();
            resolve(user);
          });
        });
      })
      .then(function(user) {
        var email = user && user.email;
        if (!email) return false;     // anonymous — nothing to reveal
        // [2026-11-25, IJ] Complimentary readers (Honorary members and the
        // Twelfth Man) must always see Manage Subscription: it is where their
        // membership and end date are shown. Their access is the
        // `paidSubscriber` custom claim on their own token, so read it here
        // first, from the exact user just resolved, with one forced refresh
        // when the token carries no role yet (as manage.html does). This needs
        // no Firestore read and does not depend on feature-flags.js finding
        // the user on its own. Paying readers fall through to the full check.
        return isComplimentary(user).then(function(comp) {
          if (comp) return true;
          return import(FB_FIRESTORE_URL).then(function(fsMod) {
            var db = fsMod.getFirestore(app);
            // The single source of truth for "should this person see paid
            // content?" — Stripe active/past_due OR the paidSubscriber role.
            return CTFF.getUserHasPaidAccess(db, email, user);
          });
        });
      })
      .then(function(v) { return v === true; });
  }

  // True when the signed-in reader's token carries the complimentary role,
  // or an admin/superadmin role (IJ, 2026-12-07). Never throws: any failure answers false and the full check decides.
  function isComplimentary(user) {
    if (!user || typeof user.getIdTokenResult !== 'function') return Promise.resolve(false);
    return user.getIdTokenResult()
      .then(function(r) {
        if (r && r.claims && r.claims.role) return r;
        // Refresh at most once per tab, so a free reader (no role) doesn't
        // pay for a token refresh on every page.
        var tried = false;
        try { tried = sessionStorage.getItem('ct_nav_role_refresh') === '1'; } catch (_) {}
        if (tried) return r;
        try { sessionStorage.setItem('ct_nav_role_refresh', '1'); } catch (_) {}
        return user.getIdTokenResult(true);
      })
      .then(function(r) {
        var role = r && r.claims && r.claims.role;
        // [2026-12-07, IJ] Admins see Manage Subscription too. manage.html
        // carries admin-only tools (the setter's own Yorker scores), so the
        // owner needs the link even without a paid subscription.
        return role === 'paidSubscriber' || role === 'admin' || role === 'superadmin';
      })
      .catch(function() { return false; });
  }

  function revealGatedLinks() {
    var gated = document.querySelectorAll('.ct-footer-nav a[data-ct-gated="paidAccess"]');
    if (!gated.length) return;

    whenFlagsReady(function(ready) {
      if (!ready) {
        // Not an error worth shouting about: on an ungated page feature-flags.js
        // may simply not be present. Left hidden by design.
        return;
      }
      var CTFF = window.CTFeatureFlags;
      if (!CTFF || typeof CTFF.getUserHasPaidAccess !== 'function') {
        // Loud, because __ctFlagsLoaded was true — feature-flags.js ran but did
        // not expose the API we expect. That's a contract break, not a missing
        // dependency, and it silently hides the link for every paying user.
        console.warn('[ct-nav] window.CTFeatureFlags.getUserHasPaidAccess is not ' +
          'a function — the "Manage Subscription" footer link will stay hidden ' +
          'for everyone. feature-flags.js loaded (__ctFlagsLoaded is true) but ' +
          'its export shape changed. Update this probe to match.');
        return;
      }
      if (!CTFF.firebaseReady || typeof CTFF.firebaseReady.then !== 'function') {
        console.warn('[ct-nav] CTFeatureFlags.firebaseReady is missing or not a ' +
          'promise; cannot obtain a Firestore instance. Gated links stay hidden.');
        return;
      }

      // One chain, one hard timeout, one fail-closed catch.
      var settled = false;
      var timer = setTimeout(function() {
        if (settled) return;
        settled = true;
        console.warn('[ct-nav] entitlement check exceeded ' + GATE_WAIT_MS +
          'ms; leaving gated links hidden.');
      }, GATE_WAIT_MS);

      resolvePaidAccess(CTFF).then(function(hasAccess) {
        if (settled) return;          // timed out already; do not reveal late
        settled = true;
        clearTimeout(timer);
        if (!hasAccess) return;
        for (var i = 0; i < gated.length; i++) gated[i].removeAttribute('data-ct-gated');
      }).catch(function(e) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        console.warn('[ct-nav] entitlement check failed; gated links stay hidden.', e);
      });
    });
  }

  // ── Game Plan links: invited readers only (IJ, 2026-12-14) ────────
  // Shown to a signed-in reader with paid access who also has their own gamePlanInvites/{emailKey}
  // document (firestore.rules lets them get only that one), when the game is
  // open to all (config/gamePlan.open, public), or to an admin. Anything
  // else, signed out, an error or a timeout leaves them hidden. When the game
  // is open the page's own paid gate still applies.
  function revealGamePlanLinks() {
    var links = document.querySelectorAll('.ct-footer-nav a[data-ct-gated="gamePlan"]');
    if (!links.length) return;
    whenFlagsReady(function(ready) {
      var CTFF = window.CTFeatureFlags;
      if (!ready || !CTFF || !CTFF.firebaseReady || typeof CTFF.firebaseReady.then !== 'function') return;
      var settled = false;
      var timer = setTimeout(function() { settled = true; }, GATE_WAIT_MS);
      var app;
      CTFF.firebaseReady
        .then(function(a) { app = a; return import(FB_AUTH_URL); })
        .then(function(authMod) {
          return new Promise(function(resolve) {
            var unsub = authMod.onAuthStateChanged(authMod.getAuth(app), function(user) {
              if (typeof unsub === 'function') unsub();
              resolve(user);
            });
          });
        })
        .then(function(user) {
          if (!user || !user.email) return false;
          return user.getIdTokenResult().then(function(r) {
            var role = r && r.claims && r.claims.role;
            if (role === 'admin' || role === 'superadmin') return true;
            return import(FB_FIRESTORE_URL).then(function(fs) {
              var db = fs.getFirestore(app);
              var key = String(user.email).toLowerCase().replace(/[.@]/g, '_');
              return fs.getDoc(fs.doc(db, 'config', 'gamePlan'))
                .then(function(c) { return c.exists() && c.data().open === true; }, function() { return false; })
                .then(function(isOpen) {
                  if (isOpen) return true;
                  return fs.getDoc(fs.doc(db, 'gamePlanInvites', key))
                    .then(function(d) { return d.exists(); }, function() { return false; });
                });
            });
          });
        })
        // Invited AND paid (IJ, 2026-12-14): an invitation alone shows nothing
        // to a reader without a subscription, so it can't become a back door
        // or a dead end. resolvePaidAccess is the Manage Subscription check
        // (Stripe active/past_due, complimentary, or admin).
        .then(function(invited) { return invited ? resolvePaidAccess(CTFF) : false; })
        .then(function(show) {
          if (settled) return;
          settled = true; clearTimeout(timer);
          if (show) for (var i = 0; i < links.length; i++) links[i].removeAttribute('data-ct-gated');
        })
        .catch(function() { settled = true; clearTimeout(timer); });
    });
  }

  // ── Wide tables on a phone (IJ, 2026-11-01) ─────────────────────────────
  // Any data table wider than its sideways-scrolling box gets:
  //  • its leading column(s) pinned while you scroll sideways: the name
  //    column, plus a rank column in front of it if there is one, so the
  //    name never leaves the screen. Tables that already pin a column
  //    (compare.html) are left as they are.
  //  • in portrait on a phone, a one-line hint above it to swipe or turn
  //    the phone sideways. Gone in landscape and on tables that fit.
  // Re-checked whenever a table re-renders (sort, filter, load), so pages
  // need no changes. Layout only: no data, no reading of the numbers.
  var WIDE_CSS = [
    'table.ct-pin > * > tr > :first-child,table.ct-pin2 > * > tr > :nth-child(2){position:sticky;z-index:1;background:var(--ct-pin-bg,#fff)}',
    'table.ct-pin > * > tr > :first-child{left:0}',
    'table.ct-pin2 > * > tr > :nth-child(2){left:var(--ct-pin-l2,0px)}',
    'table.ct-pin:not(.ct-pin2) > * > tr > :first-child,table.ct-pin2 > * > tr > :nth-child(2){box-shadow:6px 0 6px -6px rgba(0,0,0,.22)}',
    'table.ct-pin > thead > tr > :first-child,table.ct-pin2 > thead > tr > :nth-child(2){z-index:2;background:var(--ct-pin-head,var(--ct-pin-bg,#fff))}',
    '.ct-wide-hint{display:none;align-items:center;gap:6px;margin:0 0 6px;font-family:Inter,system-ui,sans-serif;font-size:12px;color:var(--text3,#7a7a74)}',
    '@media (orientation:portrait) and (max-width:760px){.ct-wide-hint.on{display:flex}}'
  ].join('\n');
  var RANK_LABEL = /^(#|no\.?|rank|pos\.?|)$/i;

  function scrollBox(t) {
    for (var a = t.parentElement; a && a !== document.body; a = a.parentElement) {
      var o = getComputedStyle(a).overflowX;
      if (o === 'auto' || o === 'scroll') return a;
    }
    return null;
  }
  function solidBg(el) {
    for (var a = el; a; a = a.parentElement) {
      var c = getComputedStyle(a).backgroundColor;
      if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
    }
    return '#fff';
  }
  function fitWideTables() {
    var tables = document.querySelectorAll('table');
    for (var i = 0; i < tables.length; i++) {
      var t = tables[i], box = scrollBox(t);
      if (!box) continue;
      var wide = t.scrollWidth > box.clientWidth + 2;
      var hint = box.previousElementSibling && box.previousElementSibling.classList &&
                 box.previousElementSibling.classList.contains('ct-wide-hint') ? box.previousElementSibling : null;
      if (wide && !hint) {
        hint = document.createElement('div');
        hint.className = 'ct-wide-hint';
        hint.setAttribute('aria-hidden', 'true');
        hint.textContent = '\u2194 Swipe the table sideways, or turn your phone for every column';
        box.parentNode.insertBefore(hint, box);
      }
      if (hint) hint.classList.toggle('on', wide);
      // Pinning: skip tables whose first column the page already pins to the
      // LEFT (compare.html). A header cell that is only sticky to the top
      // (batting.html's column headers) doesn't count.
      var first = t.querySelector('tbody tr > :first-child') || t.querySelector('tr > :first-child');
      if (!first) continue;
      var fcs = getComputedStyle(first);
      if (!t.classList.contains('ct-pin') && fcs.position === 'sticky' && fcs.left !== 'auto') continue;
      if (!wide) { t.classList.remove('ct-pin', 'ct-pin2'); continue; }
      var head = t.querySelector('thead tr') || t.querySelector('tr');
      var cells = head ? head.children : [];
      var rankFirst = cells.length > 2 && RANK_LABEL.test((cells[0].textContent || '').trim());
      t.style.setProperty('--ct-pin-bg', solidBg(t));
      // The header row often has its own shade: match it (measured on a
      // header cell that isn't pinned, so our own background isn't read back).
      var hc = t.querySelector('thead tr > :nth-child(3)') || t.querySelector('thead tr > :last-child');
      if (hc) t.style.setProperty('--ct-pin-head', solidBg(hc));
      t.classList.add('ct-pin');
      t.classList.toggle('ct-pin2', rankFirst);
      if (rankFirst) t.style.setProperty('--ct-pin-l2', cells[0].getBoundingClientRect().width + 'px');
    }
  }
  function watchWideTables() {
    var st = document.createElement('style');
    st.id = 'ct-wide-tables';
    st.textContent = WIDE_CSS;
    document.head.appendChild(st);
    var timer = null;
    var run = function () { clearTimeout(timer); timer = setTimeout(fitWideTables, 120); };
    new MutationObserver(function (list) {
      // Ignore our own hint insertions; react to tables being (re)built.
      for (var k = 0; k < list.length; k++) {
        var n = list[k].target;
        if (!(n.classList && n.classList.contains('ct-wide-hint'))) { run(); return; }
      }
    }).observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', run);
    window.addEventListener('orientationchange', run);
    run();
  }

  // Site-wide notice (2026-11-23, IJ; ads-spec.md §6): the privacy policy's
  // advertising change, shown just below the masthead (above the nav, clear of
  // the fixed Sign in button) on every page for the 30
  // days the policy promises, then gone by itself. Plain text, no storage.
  var NOTICE = {
    until: '2026-12-26',   // first day it no longer shows (the change's effective date)
    text: 'From 26 December, the free pages may show advertisements. No cookies, no tracking, and none for subscribers.',
    link: 'What changes',
    href: '/privacy.html#coming-change'
  };
  function renderNotice(masthead) {
    var d = new Date();
    var today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    if (today >= NOTICE.until || document.getElementById('ct-site-notice')) return;
    var st = document.createElement('style');
    st.textContent = '#ct-site-notice{background:#f3ede0;border-top:1px solid #e2d9c6;font-family:\'Inter\',sans-serif;' +
      'font-size:12px;line-height:1.5;color:#4a453e;text-align:center;padding:7px 16px}' +
      '#ct-site-notice a{color:#8b0000;font-weight:600;text-decoration:none;margin-left:6px;white-space:nowrap}' +
      '#ct-site-notice a:hover{text-decoration:underline}@media print{#ct-site-notice{display:none}}';
    document.head.appendChild(st);
    var bar = document.createElement('div');
    bar.id = 'ct-site-notice';
    bar.setAttribute('role', 'note');
    bar.appendChild(document.createTextNode(NOTICE.text));
    var a = document.createElement('a');
    a.href = NOTICE.href;
    a.textContent = NOTICE.link + ' \u2192';
    bar.appendChild(a);
    masthead.parentNode.insertBefore(bar, masthead.nextSibling);
  }

  // Back to Banky (IJ, 2026-12-19): a page opened from Ask Banky's results
  // shows a small button, bottom centre, back to the answer. It sits apart
  // from the page, so breadcrumbs and layout are untouched. Only in the same
  // tab, only on the page the result pointed to, and for an hour. Back uses
  // the browser's own back step when it leads there, so the answer comes back
  // as it was, without asking Banky again.
  function renderBankyBack() {
    var b;
    try { b = JSON.parse(sessionStorage.getItem('ct_banky_back') || 'null'); } catch (e) { return; }
    if (!b || !b.from || !b.to || Date.now() - b.at > 3600000) return;
    var from;
    try { from = new URL(b.from); } catch (e) { return; }
    if (from.origin !== location.origin || b.to.replace(/\/index\.html$/, '/') !== location.pathname.replace(/\/index\.html$/, '/')) return;
    if (document.getElementById('ct-banky-back')) return;
    var st = document.createElement('style');
    st.textContent = '#ct-banky-back{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:900;display:flex;align-items:center;' +
      'background:#fff;border:1px solid #e2d9c6;border-radius:22px;box-shadow:0 2px 10px rgba(0,0,0,.12);font-family:\'Inter\',sans-serif;font-size:14px}' +
      '#ct-banky-back a{color:#8b0000;font-weight:600;text-decoration:none;padding:9px 6px 9px 16px;white-space:nowrap}' +
      '#ct-banky-back button{border:0;background:none;color:#888;font-size:17px;line-height:1;padding:9px 13px 9px 6px;cursor:pointer}' +
      '@media print{#ct-banky-back{display:none}}';
    document.head.appendChild(st);
    var bar = document.createElement('div');
    bar.id = 'ct-banky-back';
    var a = document.createElement('a');
    a.href = from.href;
    a.textContent = '\u2190 Back to Banky\u2019s answer';
    a.addEventListener('click', function (e) {
      var ref = null;
      try { ref = document.referrer ? new URL(document.referrer) : null; } catch (e2) { ref = null; }
      if (ref && ref.href === from.href && history.length > 1) { e.preventDefault(); history.back(); }
    });
    var x = document.createElement('button');
    x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.textContent = '\u00d7';
    x.addEventListener('click', function () {
      bar.remove();
      try { sessionStorage.removeItem('ct_banky_back'); } catch (e) { /* fine */ }
    });
    bar.appendChild(a); bar.appendChild(x);
    document.body.appendChild(bar);
  }

  function init() {
    try { renderBankyBack(); } catch (e) { /* a way back must never break a page */ }
    ensureFonts();
    injectCss();
    try { watchWideTables(); } catch (e) { /* layout aid only */ }
    var mastheads = document.querySelectorAll('[data-ct-nav="masthead"]');
    var primaries = document.querySelectorAll('[data-ct-nav="primary"]');
    var footers   = document.querySelectorAll('[data-ct-nav="footer"]');
    for (var a = 0; a < mastheads.length; a++) renderMasthead(mastheads[a]);
    for (var b = 0; b < primaries.length; b++) renderPrimary(primaries[b]);
    for (var c = 0; c < footers.length;   c++) renderFooter(footers[c]);
    if (footers.length) revealGatedLinks();
    if (footers.length) { try { revealGamePlanLinks(); } catch (e) { /* hidden is fine */ } }
    if (mastheads.length) applyTaglineOverride();
    if (mastheads.length) { try { renderNotice(mastheads[0]); } catch (e) { /* a notice must never break a page */ } }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
