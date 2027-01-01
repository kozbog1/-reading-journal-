import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { OBSERVANCES, getEventsForDate, getEventsForYear } from '../src/seasonalEvents.js';
test('minden jeles nap egyedi helyi illusztrációval rendelkezik', () => {
  assert.equal(new Set(OBSERVANCES.map(x => x.id)).size, OBSERVANCES.length);
  for (const event of OBSERVANCES) {
    const illustration = event.date.chineseNewYear ? getEventsForYear(2027).find(x => x.id === event.id).illustration : event.illustration;
    assert.ok(existsSync('public' + illustration), event.id);
    assert.ok(event.alt && event.source && Number.isFinite(event.priority), event.id);
  }
});
test('ütközéskor a magyar jeles nap az első, a többi lapozható', () => {
  assert.deepEqual(getEventsForDate('2026-02-14').map(x => x.id), ['valentin','konyvajandek']);
});
test('mozgó ünnepek és advent évente újraszámolódnak', () => {
  assert.ok(getEventsForDate('2026-11-29').some(x => x.id === 'advent-1'));
  assert.ok(getEventsForDate('2027-03-28').some(x => x.id === 'husvetvasarnap'));
  assert.equal(getEventsForYear(2028).length, OBSERVANCES.length);
});
