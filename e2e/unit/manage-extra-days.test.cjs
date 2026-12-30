// The "Includes N extra days, free" line on manage.html (2026-12-30).
// Run: node --test e2e/unit/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../../manage.html'), 'utf8');
const src = html.match(/function extraDays\(sub, m\) \{[\s\S]*?\n  \}/)[0];
const extraDays = new Function(`${src}; return extraDays;`)();
const t = (d) => Date.parse(d) / 1000;
const m = (debut, over) => ({ seasonsPaid: 1, debutAt: { toDate: () => new Date(debut) }, ...over });

test('counts the days past a year from the first payment', () => {
  assert.equal(extraDays({ currentPeriodEnd: t('2028-01-11T23:30:00Z') }, m('2026-12-11T22:50:50Z')), 31);
  assert.equal(extraDays({ currentPeriodEnd: t('2027-12-30T15:57:29Z') }, m('2026-10-09T02:41:39Z')), 83);
});
test('nothing for an ordinary year, a later season, a refund or missing dates', () => {
  const end = { currentPeriodEnd: t('2028-01-11T23:30:00Z') };
  assert.equal(extraDays({ currentPeriodEnd: t('2027-12-11T22:50:40Z') }, m('2026-12-11T22:50:50Z')), 0);
  assert.equal(extraDays(end, m('2026-12-11T22:50:50Z', { seasonsPaid: 2 })), 0);
  assert.equal(extraDays(end, m('2026-12-11T22:50:50Z', { refundedSeasons: [{}] })), 0);
  assert.equal(extraDays(end, m('nonsense')), 0);
  assert.equal(extraDays(end, null), 0);
  assert.equal(extraDays(null, m('2026-12-11T22:50:50Z')), 0);
});
