import test from 'node:test';
import assert from 'node:assert/strict';
import { getNewYearHeader, getBudapestIsoDate } from '../src/seasonal.js';
test('az újévi fejléc minden év utolsó és első napján aktív', () => {
  for (const year of [2026, 2027, 2028]) {
    assert.equal(getNewYearHeader(year + '-12-31').year, year + 1);
    assert.equal(getNewYearHeader(year + '-01-01').year, year);
    assert.equal(getNewYearHeader(year + '-12-30'), null);
    assert.equal(getNewYearHeader(year + '-01-02'), null);
  }
  assert.equal(getNewYearHeader(getBudapestIsoDate(new Date('2026-12-31T23:00:00Z'))).year, 2027);
});
