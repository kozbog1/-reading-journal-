import test from 'node:test';
import assert from 'node:assert/strict';
import { getBudapestIsoDate, getNextSeasonChangeDate, getSeasonForDate, resolveSeason } from '../src/seasonal.js';
import { getEasterSunday, getEventsForDate, getEventsForMonth } from '../src/seasonalEvents.js';

test('évszakok a budapesti naptár hónapjai szerint váltanak', () => {
  assert.equal(getSeasonForDate('2026-02-28'), 'winter');
  assert.equal(getSeasonForDate('2024-02-29'), 'winter');
  assert.equal(getSeasonForDate('2026-03-01'), 'spring');
  assert.equal(getSeasonForDate('2026-06-01'), 'summer');
  assert.equal(getSeasonForDate('2026-09-01'), 'autumn');
  assert.equal(getSeasonForDate('2026-12-01'), 'winter');
});

test('a budapesti dátumot nem a böngésző időzónájából számolja', () => {
  assert.equal(getBudapestIsoDate(new Date('2026-02-28T23:30:00Z')), '2026-03-01');
});

test('a kézi évszakválasztás a következő szezonkezdetkor jár le', () => {
  assert.equal(getNextSeasonChangeDate('2026-02-28'), '2026-03-01');
  assert.equal(getNextSeasonChangeDate('2026-03-01'), '2026-06-01');
  assert.equal(getNextSeasonChangeDate('2026-12-31'), '2027-03-01');
  assert.equal(resolveSeason('2026-04-20', { season: 'winter', expiresAt: '2026-06-01' }), 'winter');
  assert.equal(resolveSeason('2026-06-01', { season: 'winter', expiresAt: '2026-06-01' }), 'summer');
});

test('a mozgó magyar ünnepnapok a húsvétdátumból készülnek', () => {
  assert.equal(getEasterSunday(2024), '2024-03-31');
  assert.equal(getEasterSunday(2026), '2026-04-05');
  assert.equal(getEventsForDate('2026-04-03').some(event => event.title === 'Nagypéntek'), true);
  assert.equal(getEventsForDate('2026-04-06').some(event => event.title === 'Húsvéthétfő'), true);
  assert.equal(getEventsForDate('2026-05-25').some(event => event.title === 'Pünkösdhétfő'), true);
});

test('a világnapok és ünnepek kategória alapján szűrhetők', () => {
  assert.equal(getEventsForDate('2026-04-23').some(event => event.title === 'A könyv és a szerzői jog világnapja'), true);
  assert.equal(getEventsForDate('2026-04-23', { holidays: true, worldDays: false, special: true }).length, 0);
  assert.equal(getEventsForMonth(2026, 3).some(event => event.title === 'Nemzeti ünnep'), true);
});
