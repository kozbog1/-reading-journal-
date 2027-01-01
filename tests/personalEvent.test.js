import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventsForDate } from '../src/seasonalEvents.js';

test('a születésnap minden évben elsődleges személyes esemény', () => {
  for (const year of [2026, 2027, 2028]) {
    const events = getEventsForDate(year + '-09-10');
    assert.equal(events[0].id, 'szuletesnapom');
    assert.equal(events[0].category, 'personal_event');
    assert.equal(events[0].title, 'Születésnapom');
    assert.ok(!getEventsForDate(year + '-09-11').some(e => e.id === 'szuletesnapom'));
  }
});
