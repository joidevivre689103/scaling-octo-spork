// Banky's trip planner (2026-12-19). Run: node --test e2e/unit/
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../../ct-search.js');

const G = [{
  slug: 'melbourne-cricket-ground', name: 'Melbourne Cricket Ground', city: 'Melbourne', path: '/ground/melbourne-cricket-ground/',
  aliases: ['Melbourne Cricket Ground', 'Melbourne', 'MCG', 'the G', 'Boxing Day Test'],
  next: [{ start: '2026-12-26', match: '3rd Test', host: 'Australia', visitor: 'New Zealand' }],
  intro: ['The G.'],
  sections: [
    { h: 'Getting there', items: ['<b>Train:</b> Jolimont.'] },
    { h: 'On the day', items: ['Arrive early.'] },
    { h: 'Where to stay', items: ['Richmond.'] },
    { h: 'Where to eat', items: ['<b>Coffee:</b> Flat white.', '<b>Breakfast:</b> Richmond cafés.', '<b>Dinner:</b> Swan Street.', '<b>Dinner:</b> Victoria Street.', '<b>Try:</b> Iced coffee.'] },
    { h: 'Make a day of it', items: ['<b>MCG Tour</b>', 'The Fitzroy Gardens.'] },
  ],
}, { slug: 'newlands', name: 'Newlands', city: 'Cape Town', path: '/ground/newlands/', aliases: ['Newlands', 'Cape Town'], sections: [] }];

test('trip questions find the ground by name, city or nickname', () => {
  assert.equal(S.tripMatch('planning to visit Melbourne for the cricket. Can you build an itinerary around that?', G).guide.slug, 'melbourne-cricket-ground');
  assert.equal(S.tripMatch('heading to the Boxing Day Test, any plan?', G).guide.slug, 'melbourne-cricket-ground');
  assert.equal(S.tripMatch('3 days in Cape Town for the Test', G).guide.slug, 'newlands');
});

test('not a trip: statistics at a ground, or no trip words, or no guide', () => {
  assert.equal(S.tripMatch('most runs at the MCG', G), null);
  assert.equal(S.tripMatch('Melbourne Cricket Ground', G), null);
  assert.equal(S.tripMatch('trip to Lord\'s', G), null);
  assert.equal(S.tripMatch('how is Smith going in Melbourne', G), null);
  assert.equal(S.tripMatch('England tour of Australia, Melbourne', G), null);
});

test('days: from the question, else five (a Test); a week is seven, capped at seven', () => {
  assert.equal(S.tripDays(' 4 days in melbourne '), 4);
  assert.equal(S.tripDays(' two days '), 2);
  assert.equal(S.tripDays(' a weekend in sydney '), 2);
  assert.equal(S.tripDays(' a week '), 7);
  assert.equal(S.tripDays(' 12 days '), 7);
  assert.equal(S.tripDays(' melbourne trip '), 5);
});

test('the plan uses only the guide\'s own lines, under day headings', () => {
  const h = S.renderTrip(G[0], 4);
  assert.match(h, /4 days in Melbourne/);
  assert.match(h, /Australia v New Zealand, 3rd Test, from 26 December/);
  assert.match(h, /where to stay<\/h4><ul><li>Richmond\.<\/li>/);
  assert.match(h, /<li><b>Train:<\/b> Jolimont\.<\/li><li>Arrive early\.<\/li>/);
  assert.match(h, /Day 2: back at the cricket<\/h4><ul><li><b>Breakfast:<\/b> Richmond cafés\.<\/li><li><b>At the cricket:<\/b> as on day 1\.<\/li><li><b>Dinner:<\/b> Victoria Street\.<\/li><\/ul>/);
  assert.match(h, /Day 1: at the cricket<\/h4><ul><li><b>Coffee:<\/b> Flat white\.<\/li><li><b>Breakfast:<\/b> Richmond cafés\.<\/li><li><b>Train:/);
  assert.match(h, /<li><b>Dinner:<\/b> Swan Street\.<\/li><li><b>Try:<\/b> Iced coffee\.<\/li><\/ul><h4>Day 2/);
  assert.match(h, /Day 3: back at the cricket<\/h4><ul><li><b>Breakfast:<\/b> Richmond cafés\.<\/li><li><b>At the cricket:<\/b> as on day 1\.<\/li><li><b>Dinner:<\/b> Swan Street/);   // taken in turn
  assert.equal((h.match(/Coffee:/g) || []).length, 1);
  assert.match(h, /Day 4: back at the cricket/);                       // a Test is five days
  assert.doesNotMatch(h, /after the Test/);
  assert.match(h, /If the Test finishes early<\/h4><ul><li><b>MCG Tour<\/b><\/li><li>The Fitzroy Gardens\.<\/li>/);
  const w = S.renderTrip(G[0], 7);
  assert.match(w, /Day 5: back at the cricket/);
  assert.match(w, /Day 6: after the Test<\/h4><ul><li><b>MCG Tour<\/b>/);
  assert.match(w, /Day 7: after the Test<\/h4><ul><li>The Fitzroy Gardens\./);
  assert.doesNotMatch(w, /finishes early/);
  assert.doesNotMatch(h, /nobody pays/);
  assert.match(S.renderTrip(Object.assign({}, G[0], { named: true }), 3), /nobody pays to be here/);
  assert.match(S.renderTrip(G[1], 7), /Day 7: back at the cricket/);   // no things to do in the guide
  assert.match(S.renderTripTeaser(G[0]), /Subscribers get Banky’s trip planner/);
});
