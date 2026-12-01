import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell } from '../web/js/util.js';

test('CSV : formules neutralisées (=, +, -, @, tabulation, retour chariot)', () => {
  for (const s of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1']) assert.ok(csvCell(s).startsWith(`"'`), s);
  assert.equal(csvCell('texte'), '"texte"');
  assert.equal(csvCell('a"b'), '"a""b"');
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell(12), '"12"');
});
