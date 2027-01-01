/* ct-photostory.js — The Grass Bank photostory slideshow
 *
 * Usage:
 *   CTPhotostory.mount(element, story)
 *
 * story = {
 *   kicker: "Photostory",                 // optional small label above the title
 *   title:  "The Year in Review",         // optional
 *   dek:    "Twelve months in twelve frames", // optional
 *   aspect: "4/3",                        // optional, frame shape for every slide (default 4/3)
 *   slides: [                             // as many as you like
 *     {
 *       image:      "https://…/1.jpg",    // required
 *       alt:        "Banky and Cranky at the nets", // describe the image for screen readers
 *       title:      "January",            // optional heading for this slide
 *       caption:    "Text under the image", // optional
 *       credit:     "Getty Images",       // optional — source of the image
 *       creditUrl:  "https://…",          // optional — link for the credit (http/https only)
 *       creditLabel:"Photo",              // optional — word before the credit (default "Photo")
 *       fit:        "contain" | "cover"   // optional, default contain (never crops)
 *     }
 *   ]
 * }
 *
 *   CTPhotostory.open(story)      // full-screen viewer (homepage cards)
 *   CTPhotostory.fromArticle(a)   // story object from an article doc (format 'photostory')
 *   CTPhotostory.isPhotostory(a)  // true if the article is a photostory with slides
 *
 * story.link / story.linkText (optional): a link shown on the last slide,
 * e.g. to the story's own page.
 *
 * story.more (optional, IJ 2026-12-23): other photostories offered after the
 * last slide, the next one first — [{ title, image, href }]. A tap goes to
 * href, or, if opts.onMore is given (the full-screen viewer), calls
 * opts.onMore(item) so the next story loads in its place, and so on.
 * Rotation stops on the last slide when there are more stories to offer.
 *
 * story.shareUrl (optional, IJ 2026-12-29): shows a Share button in the
 * slideshow (never on the small homepage card). fromArticle sets it for
 * published stories only, so a draft preview never offers its link.
 *
 *   CTPhotostory.mount(element, story, { rotate: 10 })  // move on every 10 s
 *   CTPhotostory.mount(element, story, { compact: true, onOpen: fn }) // homepage card
 *   CTPhotostory.stack(element, story)   // slides one under another (article mode)
 *
 * story.rotate / story.layout / story.homeSwipe come from the article's
 * psRotate / psLayout / psHomeSwipe (IJ, 2026-12-18).
 *
 * Moves with: the arrow buttons, swiping, or the ← → keys when the slideshow has focus.
 * Rotation never starts for readers who ask for less motion; it pauses while
 * the pointer or focus is on the slideshow, while it is off screen or the tab
 * is hidden, and stops for good once the reader moves it or presses pause.
 * All text is inserted as text (never as HTML), so nothing in a caption can run as code.
 */
(function () {
  'use strict';

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null && text !== '') n.textContent = String(text);
    return n;
  }

  function safeUrl(u) {
    if (typeof u !== 'string') return null;
    try {
      var p = new URL(u, location.href);
      return (p.protocol === 'https:' || p.protocol === 'http:') ? p.href : null;
    } catch (e) { return null; }
  }

  // Images may also be inline data:image/… (shown in <img>, which never runs scripts).
  function safeImg(u) {
    if (typeof u === 'string' && /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,]/i.test(u)) return u;
    return safeUrl(u);
  }

  // Heading, caption and source for one slide.
  function slideText(s) {
    var frag = document.createDocumentFragment();
    if (s.title) frag.appendChild(el('h3', 'ct-ps-stitle', s.title));
    if (s.caption) frag.appendChild(el('p', 'ct-ps-caption', s.caption));
    if (s.credit) {
      var c = el('p', 'ct-ps-credit');
      var href = safeUrl(s.creditUrl);
      // A slide whose source is one of our own stories (IJ, 2026-12-16; the
      // year in pictures) reads "Read the story: <title>" and opens in the
      // same tab, instead of "Photo: <credit>" in a new one.
      var own = !!href && /^https:\/\/(www\.)?thegrassbank\.com\//i.test(href);
      var label = (s.creditLabel ? String(s.creditLabel) : (own ? 'Read the story' : 'Photo')) + ': ';
      c.appendChild(document.createTextNode(label));
      if (href) {
        var a = el('a', null, s.credit);
        a.href = href;
        if (!own) { a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; }
        c.appendChild(a);
      } else {
        c.appendChild(document.createTextNode(String(s.credit)));
      }
      frag.appendChild(c);
    }
    return frag;
  }

  // The story a slide's picture opens (IJ, 2026-12-30, A year in pictures:
  // "tap any picture"): only when its source is one of our own stories, the
  // same link as "Read the story" under it. Never for an outside source.
  function ownStory(s) {
    var href = s && s.credit ? safeUrl(s.creditUrl) : null;
    return href && /^https:\/\/(www\.)?thegrassbank\.com\//i.test(href) ? href : null;
  }

  function validSlides(story) {
    return (story && Array.isArray(story.slides) ? story.slides : []).filter(function (s) { return s && safeImg(s.image); });
  }

  // "More photostories" (IJ, 2026-12-23): the next story first, then a
  // couple more. Each is a picture and a headline.
  function moreBlock(story, onMore) {
    var items = (story && Array.isArray(story.more) ? story.more : [])
      .filter(function (m) { return m && m.title && safeUrl(m.href); }).slice(0, 3);
    if (!items.length) return null;
    var box = el('nav', 'ct-ps-more');
    box.setAttribute('aria-label', 'More photostories');
    box.appendChild(el('p', 'ct-ps-more-title', 'More photostories'));
    var list = el('div', 'ct-ps-more-list');
    items.forEach(function (m, i) {
      var a = el('a', 'ct-ps-more-item' + (i === 0 ? ' is-next' : ''));
      a.href = safeUrl(m.href);
      var im = safeImg(m.image);
      if (im) {
        var img = document.createElement('img');
        img.src = im; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
        a.appendChild(img);
      }
      var t = el('span', 'ct-ps-more-text');
      if (i === 0) t.appendChild(el('span', 'ct-ps-more-next', 'Next'));
      t.appendChild(el('span', 'ct-ps-more-head', m.title));
      a.appendChild(t);
      if (typeof onMore === 'function') {
        a.addEventListener('click', function (e) {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
          e.preventDefault(); e.stopPropagation(); onMore(m);
        });
      }
      list.appendChild(a);
    });
    box.appendChild(list);
    return box;
  }

  // Share (IJ, 2026-12-29): the phone's own share sheet where there is one,
  // otherwise the link is copied and the button says so for a moment.
  function shareButton(story) {
    var url = safeUrl(story.shareUrl);
    if (!url) return null;
    var name = story.shareTitle || story.title || 'Photostory';
    var b = el('button', 'ct-ps-share');
    b.type = 'button';
    b.setAttribute('aria-label', 'Share this photostory');
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/>' +
      '<circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';
    var label = el('span', null, 'Share');
    label.setAttribute('aria-live', 'polite');
    b.appendChild(label);
    var timer = null;
    function say(t) {
      label.textContent = t;
      clearTimeout(timer);
      timer = setTimeout(function () { label.textContent = 'Share'; }, 2500);
    }
    function oldCopy() {
      var inp = document.createElement('input');
      inp.value = url; inp.readOnly = true;
      b.parentNode.appendChild(inp);            // inside the viewer, so focus stays in it
      inp.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      inp.remove(); b.focus();
      if (ok) say('Link copied');
      else window.prompt('Copy this link:', url);
    }
    function copy() {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { say('Link copied'); }, oldCopy);
      } else oldCopy();
    }
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!navigator.share) { copy(); return; }
      navigator.share({ title: name, text: name, url: url }).catch(function (err) {
        if (!err || err.name !== 'AbortError') copy();   // closing the sheet is not a failure
      });
    });
    return b;
  }

  // Article mode: every slide one under another, with its words under it.
  function stack(root, story) {
    if (!root) return null;
    var slides = validSlides(story);
    if (!slides.length) { root.hidden = true; return null; }
    root.textContent = '';
    root.classList.add('ct-ps-stack');
    slides.forEach(function (s, i) {
      var fig = el('figure', 'ct-ps-stack-item');
      var img = document.createElement('img');
      img.src = safeImg(s.image);
      img.alt = s.alt ? String(s.alt) : (s.title ? String(s.title) : '');
      img.decoding = 'async';
      if (i > 0) img.loading = 'lazy';
      var to = ownStory(s);
      if (to) {
        var pic = el('a', 'ct-ps-piclink');
        pic.href = to; pic.tabIndex = -1;       // the link under it is the one for the keyboard
        pic.appendChild(img);
        fig.appendChild(pic);
      } else fig.appendChild(img);
      var t = slideText(s);
      if (t.childNodes.length) { var cap = el('figcaption', 'ct-ps-text'); cap.appendChild(t); fig.appendChild(cap); }
      root.appendChild(fig);
    });
    var mb = moreBlock(story, null);
    if (mb) root.appendChild(mb);
    return { length: slides.length };
  }

  function mount(root, story, opts) {
    opts = opts || {};
    if (!root || !story || !Array.isArray(story.slides)) return null;
    var slides = validSlides(story);
    var compact = !!opts.compact;
    if (!slides.length) { root.hidden = true; return null; }

    root.textContent = '';
    root.classList.add('ct-ps');
    if (compact) root.classList.add('ct-ps--compact');
    root.setAttribute('role', 'region');
    root.setAttribute('aria-roledescription', 'slideshow');
    root.setAttribute('aria-label', story.title ? String(story.title) : 'Photostory');
    root.tabIndex = 0;
    if (story.aspect && /^\d+(\.\d+)?\s*\/\s*\d+(\.\d+)?$/.test(story.aspect)) {
      root.style.setProperty('--ps-aspect', story.aspect);
    }

    // Header
    var head = null;
    if (!compact && (story.kicker || story.title || story.dek)) {
      head = el('div', 'ct-ps-head');
      if (story.kicker) head.appendChild(el('p', 'ct-ps-kicker', story.kicker));
      if (story.title) head.appendChild(el('h2', 'ct-ps-title', story.title));
      if (story.dek) head.appendChild(el('p', 'ct-ps-dek', story.dek));
      root.appendChild(head);
    }

    var progress = el('div', 'ct-ps-progress');
    var bar = el('span');
    progress.appendChild(bar);
    root.appendChild(progress);

    // Stage
    var stage = el('div', 'ct-ps-stage');
    var track = el('div', 'ct-ps-track');
    var imgs = [];
    slides.forEach(function (s, i) {
      var sl = el('div', 'ct-ps-slide' + (s.fit === 'cover' ? ' is-cover' : ''));
      sl.setAttribute('role', 'group');
      sl.setAttribute('aria-roledescription', 'slide');
      sl.setAttribute('aria-label', (i + 1) + ' of ' + slides.length);
      var img = document.createElement('img');
      img.alt = s.alt ? String(s.alt) : (s.title ? String(s.title) : '');
      img.decoding = 'async';
      img.draggable = false;
      img.dataset.src = safeImg(s.image);
      if (!compact && ownStory(s)) sl.classList.add('is-link');
      sl.appendChild(img);
      track.appendChild(sl);
      imgs.push(img);
    });
    stage.appendChild(track);

    var prev = el('button', 'ct-ps-btn ct-ps-prev', '‹');
    prev.type = 'button'; prev.setAttribute('aria-label', 'Previous slide');
    var next = el('button', 'ct-ps-btn ct-ps-next', '›');
    next.type = 'button'; next.setAttribute('aria-label', 'Next slide');
    stage.appendChild(prev); stage.appendChild(next);
    root.appendChild(stage);

    // Caption area
    var foot = el('div', 'ct-ps-foot');
    var count = el('div', 'ct-ps-count');
    var pauseBtn = el('button', 'ct-ps-pause');
    pauseBtn.type = 'button';
    var text = el('div', 'ct-ps-text');
    text.setAttribute('aria-live', 'polite');
    foot.appendChild(count); foot.appendChild(text);
    if (!compact) root.appendChild(foot);
    else { count.className = 'ct-ps-badgecount'; stage.appendChild(count); }
    var shareBtn = compact ? null : shareButton(story);

    // Phones (IJ, 2026-12-19): nothing sits on the picture. The arrows (and,
    // on a homepage card, the "Photostory · 3 of 15" label and Pause) move to
    // a strip above it, since slides are full of text right up to the edges.
    // Wider screens keep them on the picture. Same buttons, just moved.
    var nav = el('div', 'ct-ps-nav');
    root.insertBefore(nav, stage);
    var phone = null;
    try { phone = window.matchMedia('(max-width: 600px)'); } catch (_) {}
    function placeControls() {
      var on = !!(phone && phone.matches);
      if (on) {
        if (compact) { nav.appendChild(count); if (pauseBtn.isConnected) nav.appendChild(pauseBtn); }
        if (shareBtn) nav.appendChild(shareBtn);
        nav.appendChild(prev); nav.appendChild(next);
      } else {
        stage.appendChild(prev); stage.appendChild(next);
        if (shareBtn) (head || foot).appendChild(shareBtn);   // the header, if any, is always in view
        if (compact) { stage.appendChild(count); if (pauseBtn.isConnected) stage.appendChild(pauseBtn); }
      }
      root.classList.toggle('ct-ps--navbar', on);
      root.classList.toggle('ct-ps--headshare', !on && !!shareBtn && !!head);
    }

    var idx = 0, moved = false;

    // A picture shows only once it is fully loaded and decoded (IJ,
    // 2026-12-23): on a phone, a big card used to appear half drawn, its
    // bottom missing, while it was still arriving. Until then the frame
    // shows its plain background and a small "Loading" note.
    function shown(im) { im.classList.add('is-loaded'); }
    function load(i) {
      var im = imgs[i];
      if (!im || im.src || !im.dataset.src) return;
      im.addEventListener('load', function () {
        if (im.decode) im.decode().then(function () { shown(im); }, function () { shown(im); });
        else shown(im);
      });
      im.addEventListener('error', function () { shown(im); });
      im.src = im.dataset.src;
    }

    function renderText() {
      var s = slides[idx];
      text.textContent = '';
      if (compact) return;
      text.appendChild(slideText(s));
      // A nudge on the first slide until the reader has moved (IJ, 2026-12-18).
      if (idx === 0 && !moved && slides.length > 1) {
        text.appendChild(el('p', 'ct-ps-hint', 'Swipe, or tap › for the next slide'));
      }
      if (idx === slides.length - 1) {
        var row = el('div', 'ct-ps-endrow');
        if (slides.length > 1) {
          var r = el('button', 'ct-ps-restart', 'Back to the start');
          r.type = 'button';
          r.addEventListener('click', function () { stopAuto(); go(0); root.focus(); });
          row.appendChild(r);
        }
        var lh = safeUrl(story.link);
        if (lh) {
          var a2 = el('a', 'ct-ps-pagelink', story.linkText || 'Go to the story page');
          a2.href = lh;
          row.appendChild(a2);
        }
        if (row.firstChild) text.appendChild(row);
        var mb = moreBlock(story, opts.onMore);
        if (mb) text.appendChild(mb);
      }
    }

    function go(i) {
      var was = idx;
      idx = Math.max(0, Math.min(slides.length - 1, i));
      if (idx !== was) moved = true;
      track.style.transform = 'translateX(' + (-idx * 100) + '%)';
      load(idx); load(idx + 1); load(idx - 1); load(idx + 2);
      count.textContent = compact ? 'Photostory · ' + (idx + 1) + ' of ' + slides.length : (idx + 1) + ' / ' + slides.length;
      bar.style.width = ((idx + 1) / slides.length * 100) + '%';
      prev.disabled = idx === 0;
      next.disabled = idx === slides.length - 1;
      renderText();
    }

    prev.addEventListener('click', function (e) { e.stopPropagation(); stopAuto(); go(idx - 1); });
    next.addEventListener('click', function (e) { e.stopPropagation(); stopAuto(); go(idx + 1); });
    root.addEventListener('keydown', function (e) {
      if (e.target.closest && e.target.closest('a, input, textarea')) return;
      if (compact && e.key === 'Enter' && e.target === root && typeof opts.onOpen === 'function') { e.preventDefault(); stopAuto(); opts.onOpen(idx); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); stopAuto(); go(idx - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stopAuto(); go(idx + 1); }
    });

    // Swipe (touch, pen, mouse drag)
    var startX = 0, startY = 0, dx = 0, dragging = false, decided = false, horizontal = false;
    stage.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button, a')) return;
      dragging = true; decided = false; horizontal = false;
      startX = e.clientX; startY = e.clientY; dx = 0;
    });
    stage.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var mx = e.clientX - startX, my = e.clientY - startY;
      if (!decided && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
        decided = true; horizontal = Math.abs(mx) > Math.abs(my);
        if (horizontal) { stopAuto(); track.classList.add('is-dragging'); try { stage.setPointerCapture(e.pointerId); } catch (_) {} }
      }
      if (!horizontal) return;
      dx = mx;
      // resist at the ends
      if ((idx === 0 && dx > 0) || (idx === slides.length - 1 && dx < 0)) dx = dx / 3;
      track.style.transform = 'translateX(calc(' + (-idx * 100) + '% + ' + dx + 'px))';
    });
    function end() {
      if (!dragging) return;
      dragging = false;
      track.classList.remove('is-dragging');
      if (!horizontal && decided === false && compact && typeof opts.onOpen === 'function') {
        stopAuto(); opts.onOpen(idx);   // a tap (no drag) on a homepage card
        return;
      }
      if (horizontal) {
        var threshold = Math.min(80, (stage.clientWidth || 300) * 0.18);
        if (dx < -threshold) go(idx + 1);
        else if (dx > threshold) go(idx - 1);
        else go(idx);
      }
    }
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    stage.addEventListener('lostpointercapture', end);
    // A tap or click (not a swipe) on a picture opens its story. The homepage
    // card has its own tap, above.
    stage.addEventListener('click', function (e) {
      if (compact || decided || (e.target.closest && e.target.closest('button, a'))) return;
      var to = ownStory(slides[idx]);
      if (!to) return;
      stopAuto();
      if (e.metaKey || e.ctrlKey || e.shiftKey) window.open(to, '_blank', 'noopener');
      else location.href = to;
    });

    // Rotation (IJ, 2026-12-18): every opts.rotate seconds, back to the first
    // slide after the last.
    var secs = Number(opts.rotate) || 0;
    var reduce = false;
    try { reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}
    var hasMore = !compact && Array.isArray(story.more) && story.more.length > 0;
    var auto = secs > 0 && slides.length > 1 && !reduce;
    var timer = null, hover = false, focusIn = false, onScreen = true, paused = false;
    function canRun() { return auto && !paused && !hover && !focusIn && onScreen && !document.hidden; }
    // Countdown (IJ, 2026-12-19): while the slideshow turns by itself, two
    // thin green bars close in on the picture's bottom-right corner, one
    // along the bottom (left to right) and one down the right side (top to
    // bottom), and meet there as the slide turns. One timer, two edges, so
    // it is still in view however much of the slide is on screen. Both sit
    // outside the picture (the picture gives up 3px of width for the side
    // bar), so nothing on the slide is covered. They go back to empty
    // whenever the countdown stops (Pause, mouse over, focus, off screen),
    // since it then starts again from the beginning, and they disappear,
    // giving the picture its full width back, once the reader takes over.
    var frame = null, cdFills = [];
    if (auto) {
      frame = el('div', 'ct-ps-frame');
      root.insertBefore(frame, stage);
      frame.appendChild(stage);
      ['ct-ps-countdown ct-ps-countdown--side', 'ct-ps-countdown ct-ps-countdown--bottom'].forEach(function (cls) {
        var bar = el('div', cls);
        bar.setAttribute('aria-hidden', 'true');
        var fill = el('span');
        bar.appendChild(fill);
        frame.appendChild(bar);
        cdFills.push(fill);
      });
    }
    function runBar(on) {
      cdFills.forEach(function (f) { f.style.transition = 'none'; f.style.transform = ''; });
      if (!on || !cdFills.length) return;
      void cdFills[0].offsetWidth;              // restart from empty
      cdFills.forEach(function (f) {
        f.style.transition = 'transform ' + secs + 's linear';
        f.style.transform = 'none';
      });
    }
    function tick() {
      timer = null; if (!canRun()) return;
      // With more stories to offer, stop on the last slide so they stay up.
      if (idx + 1 >= slides.length && hasMore) { stopAuto(); return; }
      go(idx + 1 >= slides.length ? 0 : idx + 1); schedule();
    }
    function schedule() {
      if (timer) { clearTimeout(timer); timer = null; }
      var run = canRun();
      if (run) timer = setTimeout(tick, secs * 1000);
      runBar(run);
    }
    function stopAuto() {
      if (!auto) return;
      auto = false; if (timer) { clearTimeout(timer); timer = null; }
      pauseBtn.remove();
      if (frame) { root.insertBefore(stage, frame); frame.remove(); frame = null; cdFills = []; }
    }
    if (auto) {
      pauseBtn.textContent = 'Pause';
      pauseBtn.setAttribute('aria-label', 'Pause the slideshow');
      pauseBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        paused = !paused;
        pauseBtn.textContent = paused ? 'Play' : 'Pause';
        pauseBtn.setAttribute('aria-label', paused ? 'Play the slideshow' : 'Pause the slideshow');
        schedule();
      });
      if (compact) stage.appendChild(pauseBtn); else foot.insertBefore(pauseBtn, text);
      placeControls();
      // In the full-screen viewer the mouse is always over the slideshow, and
      // the viewer puts focus on the picture itself when it opens, so neither
      // may pause it there (IJ, 2026-12-31: the viewer never turned a slide).
      // A reader still stops it by tapping an arrow, swiping or Pause.
      if (!opts.inViewer) root.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { hover = true; schedule(); } });
      root.addEventListener('pointerleave', function () { hover = false; schedule(); });
      root.addEventListener('focusin', function (e) { if (e.target === root) return; focusIn = true; schedule(); });
      root.addEventListener('focusout', function () { var ae = document.activeElement; focusIn = !!ae && ae !== root && root.contains(ae); schedule(); });
      document.addEventListener('visibilitychange', schedule);
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (es) { onScreen = es[0].isIntersecting; schedule(); }, { threshold: 0.5 }).observe(root);
      }
    }

    placeControls();
    if (phone) {
      if (phone.addEventListener) phone.addEventListener('change', placeControls);
      else if (phone.addListener) phone.addListener(placeControls);
    }
    go(opts.start || 0);
    schedule();
    return { go: go, stop: stopAuto, get index() { return idx; }, get length() { return slides.length; } };
  }

  function isPhotostory(a) {
    return !!(a && a.format === 'photostory' && Array.isArray(a.slides) &&
      a.slides.some(function (s) { return s && safeImg(s.image); }));
  }

  function fromArticle(a, opts) {
    opts = opts || {};
    var teaser = (typeof a.teaser === 'string' && a.teaser.trim()) ? a.teaser.trim()
      : (a.autoTeaser && a.autoTeaser.text) || '';
    // The story's own page, for the Share button. Published stories only, and
    // never on a draft preview, whose link isn't for passing on.
    var canShare = a.status === 'published' && a.withdrawn !== true && !window._articlePreview && /^\d+$/.test(String(a.id));
    var origin = /(^|\.)thegrassbank\.com$/.test(location.hostname) ? 'https://thegrassbank.com' : location.origin;
    return {
      shareUrl: canShare ? origin + '/a/' + a.id + '/' : null,
      shareTitle: a.headline || '',
      kicker: 'Photostory',
      title: opts.noTitle ? '' : a.headline,
      dek: opts.noTitle ? '' : (teaser || a.summary || ''),
      slides: Array.isArray(a.slides) ? a.slides : [],
      link: opts.link || null,
      linkText: opts.linkText || null,
      // How it shows (IJ, 2026-12-18). Rotation defaults to 10 seconds.
      layout: a.psLayout === 'scroll' ? 'scroll' : 'slideshow',
      rotate: (typeof a.psRotate === 'number' && a.psRotate >= 0) ? a.psRotate : 10,
      homeSwipe: a.psHomeSwipe === true
    };
  }

  // Full-screen viewer. One at a time; Esc, the close button or a tap on
  // the dark background closes it and puts focus back where it was.
  var overlay = null, lastFocus = null;
  function close() {
    if (!overlay) return;
    overlay.remove(); overlay = null;
    document.documentElement.classList.remove('ct-ps-locked');
    document.removeEventListener('keydown', onKey, true);
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab' && overlay) {
      var f = overlay.querySelectorAll('button:not([disabled]), a[href], [tabindex="0"]');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  function open(story, start) {
    close();
    lastFocus = document.activeElement;
    overlay = el('div', 'ct-ps-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', story && story.title ? String(story.title) : 'Photostory');
    var dialog = el('div', 'ct-ps-dialog');
    var x = el('button', 'ct-ps-close', '\u00D7');
    x.type = 'button'; x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    var fig = document.createElement('figure');
    dialog.appendChild(x); dialog.appendChild(fig);
    overlay.appendChild(dialog);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.body.appendChild(overlay);
    document.documentElement.classList.add('ct-ps-locked');
    document.addEventListener('keydown', onKey, true);
    var api = mount(fig, story, {
      rotate: story && story.rotate, start: start || 0, inViewer: true,
      // The next story loads in the same viewer (IJ, 2026-12-23). An item
      // with no .story (or one set to show one under another) goes to its page.
      onMore: function (m) {
        if (m && m.story && m.story.layout !== 'scroll') open(m.story, 0);
        else if (m && safeUrl(m.href)) location.href = safeUrl(m.href);
      }
    });
    if (!api) { close(); return null; }
    fig.focus();
    return api;
  }

  window.CTPhotostory = { mount: mount, stack: stack, open: open, close: close, fromArticle: fromArticle, isPhotostory: isPhotostory };
})();
