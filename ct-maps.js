/* Map links on ground guides (IJ, 2026-12-20). Guides link each named place
 * and station to a plain Google Maps search; on Apple devices this swaps the
 * link for Apple Maps, which opens the Maps app. Opens in a new tab so the
 * guide stays open. No map is loaded on our page and nothing is stored. */
(function () {
  var G = 'https://www.google.com/maps/search/';
  function apple() {
    var ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && !/Android/.test(ua));
  }
  function fix(root) {
    var links = (root || document).querySelectorAll('a[href^="' + G + '"]'), useApple = apple();
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      a.target = '_blank'; a.rel = 'noopener nofollow';
      if (useApple) {
        try {
          var q = new URL(a.href).searchParams.get('query');
          if (q) a.href = 'https://maps.apple.com/?q=' + encodeURIComponent(q);
        } catch (e) { /* leave the Google link */ }
      }
    }
  }
  window.CTMaps = { fix: fix };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { fix(); });
  else fix();
})();
