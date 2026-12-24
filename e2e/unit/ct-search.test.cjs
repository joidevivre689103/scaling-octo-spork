// Checks for ct-search.js (the "Ask Banky" box). Run: node --test e2e/unit/
// Not a Playwright test: it sits outside e2e/tests so the browser checks don't pick it up.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../../ct-search.js');

const D = {
  T: ['England', 'Australia', 'India', 'South Africa'],
  L: ['England', 'Australia', 'India'],
  G: ["Lord's", 'Adelaide Oval', 'Eden Gardens'],
  C: ['London', 'Adelaide', 'Kolkata'],
  R: ['England won by 5 wickets', 'Australia won by an innings and 10 runs', 'Match drawn', 'India won by 10 runs'],
  P: [
    [1, 'JE Root', 'Joseph Edward Root', 'England', 2012, 2026],
    [2, 'SPD Smith', 'Steven Peter Devereux Smith', 'Australia', 2010, 2026],
    [3, 'NM Lyon', 'Nathan Michael Lyon', 'Australia', 2011, 2026],
    [4, 'V Kohli', 'Virat Kohli', 'India', 2011, 2025],
    [5, 'GC Smith', 'Graeme Craig Smith', 'South Africa', 2002, 2014],
  ],
  //       city ground t1 t2 . . host year result
  M: {
    1: [0, 0, 0, 1, 0, 0, 0, 2015, 0],
    2: [1, 1, 1, 0, 0, 0, 1, 2017, 1],
    3: [2, 2, 2, 0, 0, 0, 2, 2021, 3],
    4: [1, 1, 1, 2, 0, 0, 1, 2020, 2],
  },
  // [test, player, innings, runs, notOut(null = did not bat), -, overs, -, conceded, wickets]
  S: [
    [1, 1, 1, 134, 0, 0, 0, 0, 0, 0], [1, 1, 3, 50, 1, 0, 0, 0, 0, 0],
    [1, 2, 2, 33, 0, 0, 0, 0, 0, 0], [1, 2, 4, 0, 0, 0, 0, 0, 0, 0],
    [1, 3, 2, 5, 0, 0, 0, 0, 0, 0], [1, 3, 1, 0, null, 0, 30, 0, 80, 3],
    [2, 1, 1, 9, 0, 0, 0, 0, 0, 0], [2, 1, 3, 120, 0, 0, 0, 0, 0, 0],
    [2, 2, 2, 200, 0, 0, 0, 0, 0, 0],
    [2, 3, 1, 0, null, 0, 25, 0, 60, 5], [2, 3, 3, 0, null, 0, 20, 0, 50, 4],
    [3, 1, 1, 40, 0, 0, 0, 0, 0, 0], [3, 1, 2, 0, null, 0, 8, 0, 30, 1],
    [3, 4, 2, 110, 1, 0, 0, 0, 0, 0],
    [4, 2, 1, 60, 0, 0, 0, 0, 0, 0], [4, 4, 2, 8, 0, 0, 0, 0, 0, 0],
    [4, 3, 2, 0, null, 0, 33, 0, 70, 6],
  ],
};
const X = S.buildIndex(D);
const ask = (q) => { const f = S.parse(q, X); return { f, r: S.answer(X, f) }; };

test('a player career', () => {
  const { f, r } = ask('Joe Root');
  assert.equal(f.kind, 'player'); assert.deepEqual(f.ignored, []);
  const a = r.rows[0].a;
  assert.equal(a.nTests, 3); assert.equal(a.inns, 5); assert.equal(a.no, 1); assert.equal(a.runs, 353);
  assert.equal(a.avg, 88.25); assert.equal(a.hundreds, 2); assert.equal(a.fifties, 1); assert.equal(a.hs, 134);
  assert.equal(a.wkts, 1);
});

test('player v a side, and in a country', () => {
  let { f, r } = ask("Root's runs v Australia");
  assert.equal(f.opp, 'Australia'); assert.equal(r.rows[0].a.runs, 313);
  ({ f, r } = ask('Root runs in Australia'));
  assert.equal(f.host, 'Australia'); assert.equal(r.rows[0].a.runs, 129); assert.equal(r.rows[0].a.nTests, 1);
  ({ f, r } = ask('Tendulkar Australia'.replace('Tendulkar', 'Root')));
  assert.equal(f.opp, 'Australia');
});

test('a player at a ground', () => {
  const { f, r } = ask('Lyon at Adelaide');
  assert.equal(f.place.name, 'Adelaide Oval');
  const a = r.rows[0].a;
  assert.equal(a.nTests, 2); assert.equal(a.wkts, 15); assert.equal(a.bowlavg, 12); assert.deepEqual(a.bb, [6, 70]); assert.equal(a.fives, 2);
});

test('years', () => {
  assert.deepEqual([ask('Root since 2016').f.from, ask('Root since 2016').f.to], [2016, null]);
  assert.deepEqual([ask('Root 2015-2017').f.from, ask('Root 2015-2017').f.to], [2015, 2017]);
  assert.deepEqual([ask('Root in the 2010s').f.from, ask('Root in the 2010s').f.to], [2010, 2019]);
  assert.deepEqual([ask('Root before 2020').f.from, ask('Root before 2020').f.to], [null, 2019]);
  assert.equal(ask('Root since 2016').r.rows[0].a.runs, 169);
});

test('leaders', () => {
  let { f, r } = ask('most wickets');
  assert.equal(f.kind, 'leaders'); assert.equal(r.rows[0].pid, 3); assert.equal(r.rows[0].wkts, 18);
  ({ f, r } = ask('most runs v England'));
  assert.equal(f.opp, 'England'); assert.equal(r.rows[0].pid, 2);
  ({ f, r } = ask('most hundreds for England'));
  assert.equal(f.team, 'England'); assert.equal(r.rows[0].pid, 1);
  ({ f, r } = ask('best bowling average minimum 5 wickets'));
  assert.equal(f.metric, 'bowlavg'); assert.equal(f.asc, true); assert.equal(r.rows[0].pid, 3);
});

test('highest scores and best bowling at a ground', () => {
  let { r } = ask("highest scores at Adelaide");
  assert.equal(r.kind, 'innings'); assert.equal(r.rows[0].runs, 200);
  ({ r } = ask('best bowling figures'));
  assert.equal(r.rows[0].wk, 6);
});

test('a side\u2019s record', () => {
  let { f, r } = ask('England v Australia');
  assert.equal(f.kind, 'team'); assert.equal(r.p, 2); assert.equal(r.w, 1); assert.equal(r.l, 1);
  ({ f, r } = ask('England in India'));
  assert.equal(f.host, 'India'); assert.equal(r.p, 1); assert.equal(r.l, 1);
  ({ f, r } = ask('Australia at home'));
  assert.equal(r.p, 2); assert.equal(r.w, 1); assert.equal(r.d, 1);
});

test('same surname: most Tests first, the other offered', () => {
  const { f } = ask('Smith');
  assert.equal(f.players[0].id, 2); assert.equal(f.alts[0].id, 5);
});

test('a Test by number or TGB ID', () => {
  assert.equal(ask('Test 2').f.test, 2);
  assert.equal(ask('AUEN-H-001-002-0002').f.test, 2);
  assert.equal(S.scorecardPath(X, 2), '/scorecard/2-2017-australia-v-england-adelaide/');
});

test('not understood', () => {
  const { f, r } = ask('what is the meaning of life');
  assert.equal(f.kind, null); assert.equal(r.kind, 'none');
  assert.match(S.render(X, f, r), /couldn\u2019t follow/);
});

test('what readers type is escaped in the answer', () => {
  const { f, r } = ask('Root <img src=x onerror=alert(1)>');
  const html = S.render(X, f, r);
  assert.ok(!/<img/.test(html));
});

test('names by sound: misheard or mistyped', () => {
  assert.equal(S.soundKey('Kohli'), S.soundKey('coley'));
  // Kohli needs 5+ Tests to be matched by sound; give him some.
  const D2 = JSON.parse(JSON.stringify(D));
  for (let k = 10; k < 15; k++) { D2.M[k] = [2, 2, 2, 0, 0, 0, 2, 2022, 2]; D2.S.push([k, 4, 1, 20, 0, 0, 0, 0, 0, 0]); }
  const X2 = S.buildIndex(D2);
  let f = S.parse('coley v England', X2);
  assert.equal(f.players[0].id, 4); assert.deepEqual(f.heard, [['coley', 'V Kohli']]);
  f = S.parse('kholi', X2);
  assert.equal(f.players[0].id, 4);
  f = S.parse('what is the meaning of life', X2);
  assert.equal(f.kind, null);
});

test('keyword fallback: players, stories, series, pages', () => {
  const items = S.keywordItems(X, {
    stories: [{ id: 60, headline: 'Terrific Temba', summary: 'Bavuma and the Bazball question', body: 'long read', note: 'Features' },
              { id: 54, headline: 'Known Unknowns and Moneyball', summary: '', body: '' }],
    urls: ['/series/australia-in-new-zealand-1981-82/', '/country/new-zealand/'],
  });
  let hits = S.keywordSearch(items, 'bazball');
  assert.equal(hits[0].type, 'story'); assert.equal(hits[0].href, '/a/60/');
  assert.ok(hits.some((h) => h.href === '/batting.html'));
  hits = S.keywordSearch(items, 'australia new zealand 1981');
  assert.equal(hits.find((h) => h.type === 'series').label, 'Australia in New Zealand 1981-82');
  hits = S.keywordSearch(items, 'virat');
  assert.equal(hits[0].type, 'player'); assert.equal(hits[0].label, 'V Kohli');
  assert.equal(S.keywordSearch(items, 'the of and').length, 0);
  const html = S.renderKeywords(S.keywordSearch(items, '<script>bazball'));
  assert.ok(!/<script>/.test(html)); assert.match(html, /Stories/);
});

// ── Live Yorker guard (IJ, 2026-12-17) ──────────────────────────────────────
// Questions from the December 2026 edition.
const LIVE = [
  { question: 'Who has taken more Test wickets?', options: ['M Muralidaran', 'SK Warne', 'JM Anderson'], correctIndex: 0 },
  { question: 'Which spinner took 10 wickets in the match as South Africa beat Australia by 176 runs at the end of October?', options: ['a', 'b', 'c'], correctIndex: 0 },
  { question: 'How many Test hundreds did BC Lara score?', options: ['34', '32', '36'], correctIndex: 0 },
  { question: 'What is the Samoan form of cricket that Ross Taylor grew up playing?', options: ['Kilikiti', 'b', 'c'], correctIndex: 0 },
  { question: 'After Nasser Hussain won the toss and bowled at the Gabba in November 2002, by how many runs did England lose?', options: ['384', 'b', 'c'], correctIndex: 0 },
  { question: 'New Zealand beat India by 8 wickets in October 2024, despite India making 462 in their second innings. What did India make in their first?', options: ['46', 'b', 'c'], correctIndex: 0 },
];

test('a live Yorker question, as asked or reworded, is caught', () => {
  LIVE.forEach((q) => assert.ok(S.yorkerMatch(q.question, LIVE), q.question));
  ['how many hundreds did Lara score', 'Lara test hundreds', 'Samoan cricket Ross Taylor',
   'who took 10 wickets when south africa beat australia by 176 runs',
   'Nasser Hussain Gabba 2002 how many runs did England lose by',
   'Did Murali or Warne take more wickets', 'Warne v Anderson wickets'].forEach((q) => assert.ok(S.yorkerMatch(q, LIVE), q));
});

test('ordinary questions are not caught', () => {
  ['Root runs in Australia since 2015', 'most wickets v India', 'England in India', 'Lyon at Adelaide',
   'Tendulkar v Australia', 'most hundreds for Pakistan', 'Bazball', 'Warne wickets', 'Anderson wickets in England',
   'New Zealand in India', 'most runs for India in 2024', ''].forEach((q) => assert.equal(S.yorkerMatch(q, LIVE), null, q));
  assert.equal(S.yorkerMatch('Lara test hundreds', []), null);
});

test('the wink: one of several lines, with the way to the Yorker', () => {
  assert.ok(S.WINKS.length >= 3);
  const seen = new Set([0, 0.25, 0.5, 0.75, 0.99].map((r) => S.renderWink(r)));
  assert.ok(seen.size >= 3);
  seen.forEach((h) => { assert.match(h, /\u{1F609}/u); assert.match(h, /href="\/yorker\.html"/); });
});

test('live and past editions go by the edition month and the reader\u2019s date', () => {
  const dec = { published: true, goLive: '2026-12-01' };
  assert.equal(S.isLiveEdition(dec, '2026-12-17'), true);
  assert.equal(S.isLiveEdition(dec, '2027-01-01'), false);           // its month is over
  assert.equal(S.isLiveEdition({ published: true, goLive: '2027-01-01' }, '2026-12-31'), false);
  assert.equal(S.isLiveEdition({ published: false, goLive: '2026-12-01' }, '2026-12-17'), false);
  assert.equal(S.isPastEdition({ published: true, goLive: '2026-11-01' }, '2026-12-17'), true);
  assert.equal(S.isPastEdition(dec, '2026-12-17'), false);           // the live one is never "past"
  assert.equal(S.isPastEdition({ published: true, goLive: '2027-01-01' }, '2026-12-17'), false);   // not out yet
});

test('stats-looking questions are spotted for readers without the stats', () => {
  ['most wickets v India', 'Root runs', 'hundreds at Lords', 'Australia in India', 'Lara centuries'].forEach((q) => assert.ok(S.looksLikeStats(q), q));
  ['Kohli technique', 'Bazball', 'Christmas cake', 'who kept wicket in the 1983 final', 'a run out'].forEach((q) => assert.ok(!S.looksLikeStats(q), q));
});

test('past Yorker questions, Googlies and Dispatch issues are searchable, with answers', () => {
  const items = S.keywordItems(null, {
    yorker: [{ edition: 'november-2026', editionName: 'Falling Bails, November 2026', question: 'When was the third stump introduced?',
      options: ['1775', '1744'], answer: '1775', explainer: 'Too many balls passed between two stumps.' }],
    googlies: [{ date: '2026-12-10', question: 'Who kept wicket in the 1983 final?', options: ['Kirmani', 'More', 'Engineer'], answer: 'Kirmani' }],
    dispatch: [{ n: 4, title: 'Farokh, Moneyball and a Christmas cake', date: '11 December 2026', text: 'Amma\u2019s rich Christmas cake' }],
  });
  const stump = S.keywordSearch(items, 'third stump');
  assert.equal(stump[0].type, 'yorker');
  assert.equal(stump[0].href, '/yorker/november-2026/');
  const html = S.renderKeywords(S.keywordSearch(items, 'kept wicket 1983 final'), false);
  assert.match(html, /Past Googlies/);
  assert.match(html, /Answer: Kirmani/);
  assert.doesNotMatch(html, /href=""/);                              // a Googly has no page of its own
  assert.equal(S.keywordSearch(items, 'christmas cake')[0].href, '/dispatch/4/');
});

// ── Stories and past Yorker answers are for subscribers (IJ, 2026-12-17) ────
test('free readers get a count and a Subscribe link, and nothing when nothing matched', () => {
  assert.equal(S.heldLine(0, 0), '');
  assert.match(S.heldLine(1, 0), /Banky found 1 story on that\. <a href="\/subscribe\.html\?from=ask-banky">Subscribe<\/a>/);
  assert.match(S.heldLine(4, 2), /4 stories and 2 past Yorker questions/);
  assert.match(S.heldLine(0, 1), /1 past Yorker question on that\. .*to search it\./);
  assert.match(S.heldLine(4, 2), /to search them\./);
  const also = S.heldLine(3, 0, true);
  assert.match(also, /Banky also found 3 stories on that, for subscribers\./);
  assert.doesNotMatch(also, /href/);
});

test('subscribers get a link to the same search in the Members\u2019 Archive', () => {
  const items = S.keywordItems(null, { stories: [{ id: '52', headline: 'Meeting Farokh Engineer', summary: '', body: 'London' }] });
  const html = S.renderKeywords(S.keywordSearch(items, 'Farokh'), 'found', 'Farokh Engineer');
  assert.match(html, /href="\/archive\.html\?ask=Farokh%20Engineer"/);
  assert.doesNotMatch(S.renderKeywords(S.keywordSearch(items, 'Farokh'), 'found', null), /archive\.html/);
  assert.equal(S.capPerType([{ type: 'a' }, { type: 'a' }, { type: 'b' }], 1).length, 2);
});

// ── Banky's fun answers and the serious line (IJ, 2026-12-17) ───────────────
const FUN = require('../../banky-fun.json');

test('banky-fun.json: 61 answers, numbered, each with a question and an answer, links only to our pages', () => {
  assert.equal(FUN.items.length, 61);
  FUN.items.forEach((it, i) => {
    assert.equal(it.id, i + 1);
    assert.ok(it.q && it.answer, `#${it.id}`);
    if (it.story) assert.match(it.story.href, /^\/(a\/\d+\/)?$/, `#${it.id}`);
  });
  assert.ok(Number.isInteger(FUN.storiesCheckedThrough));
  assert.ok(!FUN.items.some((it) => /wife|husband|weight|diet/i.test(it.q + ' ' + it.also.join(' '))));
});

test('a clear match gets the fun answer; anything else is left to Banky as usual', () => {
  const id = (q) => { const m = S.funMatch(q, FUN.items); return m && m.id; };
  assert.equal(id("I'm not scoring runs, what should I do?"), 1);
  assert.equal(id('not scoring runs banky'), 1);
  assert.equal(id('I need a pick me up'), 26);
  assert.equal(id('pick-me-up please'), 26);
  assert.equal(id("I'm going to India. Any tips?"), 41);
  assert.equal(id('going to india'), 41);
  assert.equal(id('Thank you Banky'), 61);
  assert.equal(id('who is the goat'), 18);
  ['who is root', 'Root average and strike rate', 'how old is anderson', 'weather in adelaide', 'Root runs in Australia',
   'most wickets v India', 'Lara test hundreds', 'how do I stop fighting with my wife', ''].forEach((q) => assert.equal(id(q), null, q));
});

test('the support line: only clear first-person words, never cricket talk', () => {
  const t = FUN.serious.triggers;
  ['I want to die', 'I wanna die', 'thinking about self-harm', 'I just want to kill myself', "I can't go on", 'I feel suicidal']
    .forEach((q) => assert.ok(S.isSerious(q, t), q));
  ['suicidal single', 'a suicide run', 'crowd abuse at the gabba', 'my team is hopeless', 'this rain is killing me',
   'killer yorker', 'dying to see the final', 'Root runs in Australia', 'how do I bowl faster']
    .forEach((q) => assert.ok(!S.isSerious(q, t), q));
  const h = S.renderSerious(FUN.serious);
  assert.match(h, /href="https:\/\/findahelpline\.com"/);
  assert.match(h, /You matter/);
  assert.doesNotMatch(h, /\u{1F609}/u);
});

test('questions with an email address or a phone number are spotted (never kept)', () => {
  ['email me at sam@example.com', 'call 98765 43210', '+44 20 7946 0958', '555-123-4567'].forEach((q) => assert.ok(S.hasContactDetails(q), q));
  ['who took 6 for 9 in Mumbai 2004', 'Root runs since 2015', 'Test number 2650', '1983 final'].forEach((q) => assert.ok(!S.hasContactDetails(q), q));
});

test('a fun answer links only to our own pages', () => {
  assert.match(S.renderFun({ answer: 'x', story: { href: '/a/55/', title: 'Cake' } }), /href="\/a\/55\/">Read: Cake/);
  assert.match(S.renderFun({ answer: 'x', story: { href: '/', title: 'Home page' } }), /Go to the homepage/);
  assert.doesNotMatch(S.renderFun({ answer: 'x', story: { href: 'https://evil.example/', title: 'x' } }), /href/);
  assert.doesNotMatch(S.renderFun({ answer: 'x', story: { href: '//evil.example/', title: 'x' } }), /href/);
});

test('true stories: plain-text source, never a link, never from Cricinfo or the ICC', () => {
  const withTrue = FUN.items.filter((it) => it.true);
  assert.equal(withTrue.length, 29);
  withTrue.forEach((it) => {
    assert.ok(it.true.text && it.true.source, `#${it.id}`);
    assert.doesNotMatch(it.true.sourceUrl, /cricinfo|espn|icc-cricket/i, `#${it.id}`);
    const h = S.renderTrue(it.true, []);
    assert.match(h, /True story:/);
    assert.match(h, /Source: /);
    assert.doesNotMatch(h, /<a |href/, `#${it.id}`);
    assert.doesNotMatch(h, /https?:/, `#${it.id}`);
  });
  // The fun answer still links only to our own story, if it has one.
  const one = S.renderFun(FUN.items[0], []);
  assert.equal((one.match(/href=/g) || []).length, 1);
  assert.match(one, /href="\/a\//);
});

test('a true story is hidden while it is close to a live Yorker question', () => {
  const live = [{ question: 'Who has taken more Test wickets?', options: ['M Muralidaran', 'SK Warne', 'JM Anderson'] }];
  const murali = FUN.items.find((it) => it.id === 46).true;   // spelled Muralitharan in the story
  const warne = FUN.items.find((it) => it.id === 2).true;
  const cook = FUN.items.find((it) => it.id === 1).true;
  assert.ok(S.storyNearYorker(murali.text, live));
  assert.ok(S.storyNearYorker(warne.text, live));
  assert.equal(S.storyNearYorker(cook.text, live), null);
  assert.equal(S.renderTrue(murali, live), '');
  assert.match(S.renderTrue(cook, live), /Alastair Cook/);
  // A short question's two common words alone don't hide a story.
  const short = [{ question: 'Who has played more Tests?', options: ['Mominul Haque', 'Azhar Ali', 'RW Marsh'] }];
  assert.equal(S.storyNearYorker(FUN.items.find((it) => it.id === 50).true.text, short), null);
  // Common words in an option ("Out, but only in a Test") are not names.
  const laws = [{ question: 'The ball touches the stumps, but neither bail falls. Under the Laws today, the batter is:', options: ['Not out', 'Out bowled', 'Out, but only in a Test'] }];
  assert.equal(S.storyNearYorker(FUN.items.find((it) => it.id === 10).true.text, laws), null);
  assert.equal(S.storyNearYorker(cook.text, []), null);
});

test('the support line: helpline first, then the true story, with no other link', () => {
  const h = S.renderSerious(FUN.serious);
  assert.ok(h.indexOf('findahelpline') < h.indexOf('True story'));
  assert.match(h, /33 miners/);
  assert.equal((h.match(/href=/g) || []).length, 1);
  assert.doesNotMatch(h, /Source:|wikipedia/i);
  assert.doesNotMatch(FUN.serious.story.text, /suicid|die\b|dead/i);
});

test('nothing found: a joke from a few, but never after sad or worried words', () => {
  const J = FUN.jokes;
  assert.ok(J.length >= 5);
  J.forEach((j) => assert.doesNotMatch(j, /wife|husband|drunk|beer|kill|die|dead|stupid|fat/i, j));
  assert.match(S.missJoke('purple elephants', J, 0), /cts-wink/);
  assert.notEqual(S.missJoke('purple elephants', J, 0), S.missJoke('purple elephants', J, 0.99));
  ['my dog died', 'I feel so alone', 'my grandad is in hospital', 'I am scared of the dark', 'help me please', 'I miss her']
    .forEach((q) => assert.equal(S.missJoke(q, J, 0), '', q));
  assert.equal(S.missJoke('purple elephants', [], 0), '');
});

test('a trip to a Test nation gets its travel answer, however it is worded', () => {
  const id = (q) => (S.funMatch(q, FUN.items) || {}).id;
  assert.equal(id('Traveling to England for the Ashes - what do I do while I am there?'), 39);
  assert.equal(id('heading to sri lanka next month, any advice'), 46);
  assert.equal(id('visiting the Caribbean for the Tests'), 43);
  assert.equal(id('trip to NZ'), 44);
  assert.equal(id('what should I do in Pakistan'), 45);
  // Stats questions stay stats questions.
  ['Root runs in England', 'most hundreds in England', 'India tour of England', 'England in India'].forEach((q) => assert.equal(id(q), undefined, q));
});

test('long questions: ordinary words are not read as players by sound', () => {
  const X4 = S.buildIndex(JSON.parse(JSON.stringify(D)));
  const add = (sur, p) => { const k = S.soundKey(sur); X4.sounds.set(k, (X4.sounds.get(k) || []).concat({ p, sur })); };
  add('awais', { id: 90, name: 'Azan Awais', full: 'Azan Awais', country: 'Pakistan', tests: 5 });
  add('willey', { id: 91, name: 'P Willey', full: 'Peter Willey', country: 'England', tests: 26 });
  add('root', X4.byId.get(1));
  const f = S.parse('Traveling to England for the Ashes - what do I do while I am there?', X4);
  assert.equal(f.players.length, 0);
  assert.equal(f.heard.length, 0);
  const g = S.parse('rooot hundreds', X4);   // a short question still is
  assert.equal(g.players[0] && g.players[0].id, 1);
});

test('Haiku phrases: every example in askBankyHaiku.js parses to the intended answer', () => {
  // Copy of the EXAMPLES phrases in super-fortnight functions/askBankyHaiku.js (keep in step).
  const D3 = JSON.parse(JSON.stringify(D));
  D3.T.push('New Zealand', 'Pakistan', 'West Indies');
  D3.P.push([8, 'JJ Bumrah', 'Jasprit Jasbirsingh Bumrah', 'India', 2018, 2026], [9, 'MA Starc', 'Mitchell Aaron Starc', 'Australia', 2011, 2026],
    [10, 'KS Williamson', 'Kane Stuart Williamson', 'New Zealand', 2010, 2026], [11, 'Babar Azam', 'Babar Azam', 'Pakistan', 2016, 2026],
    [12, 'BC Lara', 'Brian Charles Lara', 'West Indies', 1990, 2006]);
  D3.G.push('Galle International Stadium'); D3.C.push('Galle');
  const X3 = S.buildIndex(D3);
  const want = [
    ['most hundreds for India v Australia', { kind: 'leaders', metric: 'hundreds', team: 'India', opp: 'Australia' }],
    ['Joe Root in Australia since 2016', { kind: 'player', host: 'Australia', from: 2016 }],
    ["most wickets at Lord's", { kind: 'leaders', metric: 'wkts' }],
    ['highest batting average for New Zealand in the 1990s minimum 20 innings', { kind: 'leaders', metric: 'avg', team: 'New Zealand', from: 1990, to: 1999, minInns: 20 }],
    ['Pakistan in England', { kind: 'team', team: 'Pakistan', host: 'England' }],
    ['Bumrah Starc', { kind: 'player' }],
    ['highest scores in West Indies', { kind: 'leaders', metric: 'hs', host: 'West Indies' }],
    ['best bowling at Galle', { kind: 'leaders', metric: 'bb' }],
    ['most ducks for England', { kind: 'leaders', metric: 'ducks', team: 'England' }],
  ];
  want.forEach(([phrase, exp]) => {
    const f = S.parse(phrase, X3);
    Object.keys(exp).forEach((k) => assert.equal(f[k], exp[k], phrase + ' → ' + k));
    assert.deepEqual(f.ignored, [], phrase);
  });
  assert.equal(S.parse('Bumrah Starc', X3).players.length, 2);
});

test('Haiku is asked only when Banky did not read the question cleanly', () => {
  const read = (q) => { const f = S.parse(q, X); return S.cleanReading(f, S.answer(X, f)); };
  assert.equal(read('Joe Root'), true);
  assert.equal(read('most wickets v India'), true);
  assert.equal(read('how did Joe Root go in Australia'), true);   // "go" is too short to matter
  assert.equal(read('purple elephants'), false);                  // nothing read
  assert.equal(read('Root and Smith compared'), false);           // a word of substance left over
});

test('decide: a ready answer, Haiku\'s reading, Banky\'s own, or "can\'t answer yet"', () => {
  const f0 = S.parse('who won the 2005 Ashes', X); const r0 = S.answer(X, f0);
  const items = FUN.items;
  // No reply (signed out, a limit, a failure): Banky's own reading, as before Haiku.
  assert.equal(S.decide(X, f0, r0, null, items).use, r0.kind === 'none' ? 'none' : 'banky');
  // A ready answer by number; an unknown number is ignored.
  assert.equal(S.decide(X, f0, r0, { fun: 39 }, items).use, 'fun');
  assert.equal(S.decide(X, f0, r0, { fun: 999 }, items).use === 'fun', false);
  // Haiku's phrase that Banky can answer.
  const d = S.decide(X, f0, r0, { phrase: 'most wickets v India' }, items);
  assert.equal(d.use, 'haiku'); assert.equal(d.f.haiku, 'most wickets v India');
  // Haiku says NONE: Banky's reading stands unless he guessed a name by sound.
  const fg = Object.assign(S.parse('Joe Root', X), { heard: [['ashes', 'Azan Awais']] });
  assert.equal(S.decide(X, fg, S.answer(X, fg), {}, items).use, 'cant');
  const fc = S.parse('Root and Smith compared', X);
  assert.equal(S.decide(X, fc, S.answer(X, fc), {}, items).use, 'banky');
  const fn = S.parse('purple elephants', X);
  assert.equal(S.decide(X, fn, S.answer(X, fn), {}, items).use, 'cant');
});

test('places: every "at"/"in" is tried, and a shared ground name goes to the busier ground', () => {
  const D5 = JSON.parse(JSON.stringify(D));
  D5.G = ["Lord's", 'Adelaide Oval', 'Eden Gardens', "Lord's"];   // 3 = the old Durban ground, no Tests here
  const X5 = S.buildIndex(D5);
  const f = S.parse('best bowling in an innings at Adelaide', X5);
  assert.equal(f.place && f.place.name, 'Adelaide Oval');
  assert.equal(S.parse("most wickets at Lord's", X5).place.i, 0);
  assert.equal((S.funMatch('What to do in SA', FUN.items) || {}).id, 42);
});

test("places: \"Lord's\" means Lord's, not \"Lord's, Durban\"", () => {
  const D6 = JSON.parse(JSON.stringify(D));
  D6.G = ["Lord's, Durban", 'Adelaide Oval', 'Eden Gardens', "Lord's"];
  const X6 = S.buildIndex(D6);
  assert.equal(S.parse("most wickets at Lord's", X6).place.name, "Lord's");
  assert.equal(S.parse('best bowling at Adelaide', X6).place.name, 'Adelaide Oval');
});

test('nicknames: Sachin becomes Tendulkar unless the surname follows', () => {
  assert.ok(!S.parse('who is better sachin or lara', X).ignored.includes('sachin'));
});

test('decide: two named players beat a ready answer', () => {
  const f0 = { q: 'x', players: [{}, {}], heard: [], ignored: ['better'] }, r0 = { kind: 'compare' };
  assert.equal(S.decide(X, f0, r0, { fun: 18 }, [{ id: 18, q: 'Who is the greatest?' }]).use, 'banky');
  assert.equal(S.decide(X, { players: [{}], heard: [] }, r0, { fun: 18 }, [{ id: 18, q: 'g' }]).use, 'fun');
});

test('the Ashes is England v Australia, never a name', () => {
  const f = S.parse('who won the Ashes in 2005', X);
  assert.deepEqual([f.team, f.opp].sort(), ['Australia', 'England'].sort());
  assert.equal(f.players.length, 0);
  assert.equal(S.funMatch('What to do in England when I go for the Ashes?', FUN.items).id, 39);
});

test('places: the Gabba under either name (Woolloongabba to 2001, Brisbane Cricket Ground since) finds every Test there', () => {
  const D7 = JSON.parse(JSON.stringify(D));
  D7.G = ["Lord's", 'Brisbane Cricket Ground', 'Eden Gardens', 'Woolloongabba, Brisbane'];
  D7.C = ['London', 'Brisbane', 'Kolkata'];
  D7.M[4][1] = 3;   // Test 4 at "Woolloongabba, Brisbane", Test 2 at "Brisbane Cricket Ground"
  const X7 = S.buildIndex(D7);
  for (const q of ['most runs at the Gabba', 'most runs at Gabba', 'most runs at Woolloongabba', 'most runs at Brisbane Cricket Ground']) {
    const f = S.parse(q, X7);
    assert.equal(f.place && f.place.name, 'Brisbane Cricket Ground', q);
    assert.deepEqual(f.place.is.slice().sort(), [1, 3], q);
  }
  const f = S.parse('Smith at the Gabba', X7), r = S.answer(X7, f);
  assert.equal(r.rows[0].a.nTests, 2);   // both Tests, one under each name
  assert.equal(r.rows[0].a.runs, 260);
});

test('hundreds on consecutive days: Banky lists the innings from D.DH', () => {
  const D8 = JSON.parse(JSON.stringify(D));
  const smith = D8.S.find(s => s[3] === 200);   // Smith's 200 in Test 2
  D8.DH = [[smith[0], smith[1], smith[2], 'Day 1', 120, 'Day 2', 80 + 25]];
  const X8 = S.buildIndex(D8);
  for (const q of ['hundreds on consecutive days', 'who scored 100 on consecutive days', 'Hundred on two days in Tests']) {
    const f = S.parse(q, X8);
    assert.equal(f.metric, 'dd', q);
    const r = S.answer(X8, f);
    assert.equal(r.kind, 'innings', q);
    assert.equal(r.rows.length, 1, q);
    assert.equal(r.rows[0].runs, 200, q);
  }
  const none = S.answer(S.buildIndex(D), S.parse('hundreds on consecutive days', S.buildIndex(D)));
  assert.equal(none.rows.length, 0);
});

test('hundreds on consecutive days: split by innings of the Test', () => {
  const D9 = JSON.parse(JSON.stringify(D));
  const smith = D9.S.find(s => s[3] === 200);
  D9.DH = [[smith[0], smith[1], smith[2], 'Day 1', 120, 'Day 2', 80]];
  const X9 = S.buildIndex(D9);
  const f1 = S.parse('hundreds on consecutive days in the ' + ['first', 'second', 'third', 'fourth'][smith[2] - 1] + ' innings', X9);
  assert.equal(f1.inns, smith[2]);
  assert.equal(S.answer(X9, f1).rows.length, 1);
  const other = smith[2] === 4 ? 'first' : 'fourth';
  assert.equal(S.answer(X9, S.parse('hundreds on consecutive days in the ' + other + ' innings', X9)).rows.length, 0);
  const html = S.render(X9, f1, S.answer(X9, f1));
  assert.match(html, /By innings of the Test/);
});

test('most runs in a day: Banky lists days of 200+ from D.D2', () => {
  const D10 = JSON.parse(JSON.stringify(D));
  const smith = D10.S.find(s => s[3] === 200);
  D10.D2 = [[smith[0], smith[1], smith[2], 'Day 2', 0, 200, 0, 200]];
  const X10 = S.buildIndex(D10);
  for (const q of ['most runs in a day', 'who scored 200 in a day', 'most runs in one day in Tests']) {
    const f = S.parse(q, X10);
    assert.equal(f.metric, 'd2', q);
    const r = S.answer(X10, f);
    assert.equal(r.kind, 'days', q);
    assert.equal(r.rows.length, 1, q);
  }
  const f = S.parse('most runs in a day', X10);
  assert.match(S.render(X10, f, S.answer(X10, f)), /Day 2: 0 \u2192 200/);
});

test('a place and a year: "Adelaide 1995" lists the Tests there (or goes to the one Test)', () => {
  const D11 = JSON.parse(JSON.stringify(D));
  D11.C = ['Adelaide', 'Brisbane', 'Kolkata'];
  D11.G = ['Adelaide Oval', 'Brisbane Cricket Ground', 'Eden Gardens'];
  const keys = Object.keys(D11.M);
  keys.forEach((k, i) => { D11.M[k][0] = i === 0 ? 0 : 2; D11.M[k][1] = i === 0 ? 0 : 2; D11.M[k][7] = 1995; });
  const X11 = S.buildIndex(D11);
  for (const q of ['Adelaide 1995', 'Adelaide Oval 1995', 'Tests in Adelaide in 1995']) {
    const f = S.parse(q, X11);
    assert.ok(f.place, q);
    const r = S.answer(X11, f);
    assert.equal(r.kind, 'test', q);
    assert.equal(String(r.k), keys[0], q);
  }
  const f2 = S.parse('Kolkata 1995', X11);
  const r2 = S.answer(X11, f2);
  assert.equal(r2.kind, 'tests');
  assert.equal(r2.rows.length, keys.length - 1);
  // Still the top scorers when that is what's asked.
  assert.equal(S.parse('most runs at Adelaide in 1995', X11).kind, 'leaders');
});
