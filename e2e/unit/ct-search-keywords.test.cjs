// Ask Banky's keyword search: words about *how* to search don't match by themselves.
// Run: node --test e2e/unit/
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../../ct-search.js');
const fs = require('node:fs');
const path = require('node:path');

const dispatch = JSON.parse(fs.readFileSync(path.join(__dirname, '../../dispatch/search.json'), 'utf8')).issues;
const stories = [
  { id: 1, headline: "Amma's Rich Christmas Cake ...and Cricket", summary: 'A family recipe', body: 'cake' },
  { id: 2, headline: 'Known Unknowns and Moneyball', summary: 'Find the article on data', body: 'articles find' }
];
const items = S.keywordItems(null, { stories, dispatch });

test('"Find all articles with cake" finds only things about cake', () => {
  const hits = S.keywordSearch(items, 'Find all articles with cake');
  assert.ok(hits.length > 0);
  for (const h of hits) assert.match(h.text, /\bcake\b/, h.label + ' has no cake');
  assert.ok(hits.some(h => h.type === 'story' && /Christmas Cake/.test(h.label)));
});

test('a question with only search words finds nothing rather than everything', () => {
  assert.deepEqual(S.keywordSearch(items, 'find all articles'), []);
});
