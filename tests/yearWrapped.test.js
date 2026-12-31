import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWrappedSlides,
  buildYearWrappedMetrics,
  getActiveWrappedYear,
  getLocalIsoDate,
  compareWrappedMetric,
  getWrappedArchiveYears,
  shouldPersistWrapped
} from '../src/yearWrapped.js';

test('Wrapped megjelenési határok helyi dátum alapján', () => {
  assert.equal(getActiveWrappedYear('2026-12-30'), null);
  assert.equal(getActiveWrappedYear('2026-12-31'), 2026);
  assert.equal(getActiveWrappedYear('2027-01-05'), 2026);
  assert.equal(getActiveWrappedYear('2027-01-06'), null);
});

test('a helyi dátumot a megadott időzónából számolja', () => {
  assert.equal(getLocalIsoDate(new Date('2026-12-31T00:30:00Z'), 'America/Los_Angeles'), '2026-12-30');
  assert.equal(getLocalIsoDate(new Date('2026-12-31T00:30:00Z'), 'Europe/Budapest'), '2026-12-31');
});

test('az éves statisztika csak az adott évi tényleges adatokat foglalja össze', () => {
  const metrics = buildYearWrappedMetrics(2026, {
    books: [
      { title: 'Könyv A', author: 'Szerző A', status: 'elolvasva', date: '2026-03-10', pages: 300, rating: 5, genres: ['Fantasy'] },
      { title: 'Könyv B', author: 'Szerző B', status: 'elolvasva', date: '2026-03-20', pages: 200, rating: 4, genres: ['Fantasy', 'Krimi'] },
      { title: 'Régi könyv', status: 'elolvasva', date: '2025-12-31', pages: 99, rating: 5, genres: [] },
      { title: 'Nincs befejezve', status: 'olvasom', date: '2026-03-21', pages: 400, rating: 0, genres: [] }
    ],
    readingLog: [
      { log_date: '2026-03-10', pages: 40, duration_minutes: 60 },
      { log_date: '2026-03-11', pages: 20, duration_minutes: 30 },
      { log_date: '2025-03-11', pages: 500, duration_minutes: 100 }
    ],
    challengeState: [
      { completed: true, completed_at: '2026-06-01T10:00:00Z', reward_claimed: true, claimed_at: '2026-06-02T10:00:00Z' },
      { completed: true, completed_at: '2025-06-01T10:00:00Z', reward_claimed: false }
    ]
  }, 'Europe/Budapest');

  assert.equal(metrics.booksRead, 2);
  assert.equal(metrics.bookPages, 500);
  assert.equal(metrics.loggedPages, 60);
  assert.equal(metrics.readingMinutes, 90);
  assert.equal(metrics.readingDays, 2);
  assert.equal(metrics.averageRating, 4.5);
  assert.deepEqual(metrics.favoriteGenre, { name: 'Fantasy', books: 2 });
  assert.deepEqual(metrics.bestReadingDay, { date: '2026-03-10', pages: 40 });
  assert.equal(metrics.challengesCompleted, 1);
  assert.equal(metrics.rewardsClaimed, 1);
  assert.deepEqual(metrics.monthly[2], { month: 3, books: 2, pages: 60, minutes: 90, days: 2 });
  assert.equal(metrics.monthly[1].books, 0);
});

test('üres adatoknál nem készít kitalált összefoglalót', () => {
  assert.equal(buildYearWrappedMetrics(2026), null);
  assert.deepEqual(buildWrappedSlides(null), []);
});

test('idempotens mentési szabály: csak új snapshot vagy egyszeri véglegesítés', () => {
  assert.equal(shouldPersistWrapped(null, { is_final: false }), 'insert');
  assert.equal(shouldPersistWrapped({ is_final: false }, { is_final: false }), 'skip');
  assert.equal(shouldPersistWrapped({ is_final: false }, { is_final: true }), 'finalize');
  assert.equal(shouldPersistWrapped({ is_final: true }, { is_final: true }), 'skip');
});

test('az archívum csak eltárolt éveket ad vissza, csökkenő sorrendben', () => {
  assert.deepEqual(getWrappedArchiveYears([
    { year: 2024, payload: { booksRead: 2 } },
    { year: 2025, payload: { booksRead: 1 } },
    { year: 2025, payload: { booksRead: 1 } },
    { year: 2026, payload: { booksRead: 4 } },
    { year: 2023, payload: null }
  ], 2026), [2025, 2024]);
});

test('a Wrapped alap slide-jai és a könyvborítós polc is elkészül', () => {
  const metrics = buildYearWrappedMetrics(2026, {
    books: [{ title: 'A', status: 'elolvasva', date: '2026-05-01', pages: 100, rating: 0, coverUrl: 'https://example.test/a.jpg' }]
  });
  const slides = buildWrappedSlides(metrics);
  assert.equal(slides.length, 13);
  assert.equal(slides.find(slide => slide.type === 'bookshelf').books[0].coverUrl, 'https://example.test/a.jpg');
  assert.equal(slides.find(slide => slide.type === 'numbers').metrics.some(metric => metric.label === 'Naplózott oldal'), false);
  assert.equal(slides.some(slide => slide.type === 'compare' && slide.metrics?.length), false);
  assert.match(slides.find(slide => slide.type === 'compare').title, /nincs összehasonlítható/);
  const previous = { year: 2025, booksRead: 1, loggedPages: 0, readingDays: 0, coverage: { completedBooks: true, readingLog: false } };
  assert.equal(buildWrappedSlides(metrics, previous).find(slide => slide.type === 'compare').metrics.length, 1);
  assert.equal(buildWrappedSlides(metrics, previous).find(slide => slide.type === 'compare').body, undefined);
});

test('a Wrapped tényleges naplóadatból számol sorozatot és csak feltétel esetén ad dinamikus oldalt', () => {
  const metrics = buildYearWrappedMetrics(2026, {
    books: [
      { title: 'Első', author: 'A', status: 'elolvasva', date: '2026-02-01', pages: 200, genres: ['Fantasy'] },
      { title: 'Második', author: 'B', status: 'elolvasva', date: '2026-02-03', pages: 150, genres: ['Krimi'] }
    ],
    readingLog: [
      { log_date: '2026-02-01', pages: 10 },
      { log_date: '2026-02-02', pages: 15 },
      { log_date: '2026-02-03', pages: 20 }
    ]
  });
  assert.equal(metrics.longestStreak, 3);
  const slides = buildWrappedSlides(metrics);
  assert.ok(slides.some(slide => slide.type === 'extra-streak'));
  assert.ok(slides.some(slide => slide.type === 'extra-gem'));
  assert.ok(slides.find(slide => slide.type === 'highlights').items.some(item => item.title === 'Második' && item.value === '2026-02-03 · B'));
  const prior = { year: 2025, booksRead: 1, loggedPages: 80, coverage: { completedBooks: true, readingLog: true } };
  assert.ok(buildWrappedSlides(metrics, prior, [prior]).some(slide => slide.type === 'extra-record'));
  const tiedRecord = { ...prior, booksRead: 2 };
  assert.ok(!buildWrappedSlides(metrics, tiedRecord, [tiedRecord]).some(slide => slide.type === 'extra-record'));
});

test('a hiányzó adat nem lesz nulla az éves összehasonlításban', () => {
  assert.equal(compareWrappedMetric(
    { booksRead: 4, coverage: { completedBooks: true } },
    { booksRead: 0, coverage: { completedBooks: false } },
    'booksRead', 'completedBooks'
  ), null);
  assert.deepEqual(compareWrappedMetric(
    { booksRead: 0, coverage: { completedBooks: true } },
    { booksRead: 3, coverage: { completedBooks: true } },
    'booksRead', 'completedBooks'
  ), { start: 0, end: 3, delta: 3, percent: null });
});
