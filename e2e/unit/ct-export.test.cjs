// Checks for ct-export.js's formula guard (security check 2026-12-18).
// Run: node --test e2e/unit/
const test = require('node:test');
const assert = require('node:assert/strict');
global.window = global;
global.document = { addEventListener() {}, readyState: 'complete' };
require('../../ct-export.js');
const { csvCell, noFormula } = window.CTExport._internals;

test('text that a spreadsheet would run as a formula is made plain text', () => {
  assert.equal(csvCell('+1+1'), "'+1+1");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('-2+3'), "'-2+3");
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(noFormula('\t=1'), "'\t=1");
});

test('numbers, names and a lone dash are left alone', () => {
  for (const v of ['DG Bradman', '99.94', '-12.5', '-', '', 'a, b']) assert.equal(noFormula(v), v);
  assert.equal(csvCell(-3), '-3');
  assert.equal(csvCell(0), '0');
  assert.equal(csvCell(null), '');
});
