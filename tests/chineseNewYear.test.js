import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { getChineseNewYear } from '../src/chineseNewYear.js';
import { getEventsForDate } from '../src/seasonalEvents.js';

test('kínai újév dátumok és a 60 éves ciklus', () => {
  const dates = ['2027-02-06','2028-01-26','2029-02-13','2030-02-03','2031-01-23','2032-02-11','2033-01-31','2034-02-19','2035-02-08','2036-01-28','2037-02-15','2038-02-04'];
  const labels = ['Tűz Kecske','Föld Majom','Föld Kakas','Fém Kutya','Fém Disznó','Víz Patkány','Víz Bivaly','Fa Tigris','Fa Nyúl','Tűz Sárkány','Tűz Kígyó','Föld Ló'];
  dates.forEach((date,i) => {
    const result = getChineseNewYear(2027+i);
    assert.equal(result.date,date);
    assert.equal(result.yearLabel,'A '+labels[i]+' éve');
    assert.ok(getEventsForDate(date).some(e => e.id === 'kinai-ujev'));
  });
  for(let year=2000;year<2060;year++) assert.ok(existsSync('public'+getChineseNewYear(year).illustration));
  assert.equal(getChineseNewYear(2087).yearLabel,getChineseNewYear(2027).yearLabel);
});
