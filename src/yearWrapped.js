const getIsoDate = value => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export function getLocalIsoDate(value = new Date(), timeZone) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (!timeZone) return getIsoDate(date);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const part = type => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function getActiveWrappedYear(localDate = getIsoDate(new Date())) {
  if (!localDate || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) return null;
  const [year, month, day] = localDate.split('-').map(Number);
  if (month === 12 && day >= 24) return year;
  if (month === 1 && day <= 31) return year - 1;
  return null;
}

function yearOfDate(value, timeZone) {
  if (!value) return null;
  const iso = getLocalIsoDate(value, timeZone);
  return iso ? Number(iso.slice(0, 4)) : null;
}

function monthOfDate(value, timeZone) {
  const iso = getLocalIsoDate(value, timeZone);
  return iso ? Number(iso.slice(5, 7)) : null;
}

const numeric = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

export function buildYearWrappedMetrics(year, { books = [], readingLog = [], challengeState = [] } = {}, timeZone) {
  const yearBooks = books.filter(book => book.status === 'elolvasva' && yearOfDate(book.date, timeZone) === Number(year));
  const yearLog = readingLog.filter(entry => yearOfDate(entry.log_date, timeZone) === Number(year));
  const yearChallenges = challengeState.filter(entry => {
    const completedYear = yearOfDate(entry.completed_at, timeZone);
    const claimedYear = yearOfDate(entry.claimed_at, timeZone);
    return (entry.completed && completedYear === Number(year)) || (entry.reward_claimed && claimedYear === Number(year));
  });

  const monthly = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const monthBooks = yearBooks.filter(book => monthOfDate(book.date, timeZone) === month);
    const monthLog = yearLog.filter(entry => monthOfDate(entry.log_date, timeZone) === month);
    return {
      month,
      books: monthBooks.length,
      pages: monthLog.reduce((sum, entry) => sum + numeric(entry.pages), 0),
      minutes: monthLog.reduce((sum, entry) => sum + numeric(entry.duration_minutes ?? entry.durationMinutes), 0),
      days: monthLog.filter(entry => numeric(entry.pages) > 0 || numeric(entry.duration_minutes ?? entry.durationMinutes) > 0).length
    };
  });

  const genreCounts = new Map();
  for (const book of yearBooks) {
    for (const genre of new Set(Array.isArray(book.genres) ? book.genres.filter(Boolean) : [])) {
      genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
    }
  }
  const favoriteGenre = [...genreCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'hu'))[0] || null;

  const ratedBooks = yearBooks.filter(book => numeric(book.rating) > 0)
    .sort((a, b) => numeric(b.rating) - numeric(a.rating) || String(a.title).localeCompare(String(b.title), 'hu'));
  const bestReadingDay = yearLog
    .filter(entry => numeric(entry.pages) > 0)
    .sort((a, b) => numeric(b.pages) - numeric(a.pages) || String(a.log_date).localeCompare(String(b.log_date)))[0] || null;

  const metrics = {
    year: Number(year),
    coverage: { completedBooks: yearBooks.length > 0, readingLog: yearLog.length > 0, challenges: yearChallenges.length > 0 },
    booksRead: yearBooks.length,
    bookPages: yearBooks.reduce((sum, book) => sum + numeric(book.pages), 0),
    loggedPages: yearLog.reduce((sum, entry) => sum + numeric(entry.pages), 0),
    readingMinutes: yearLog.reduce((sum, entry) => sum + numeric(entry.duration_minutes ?? entry.durationMinutes), 0),
    readingDays: yearLog.filter(entry => numeric(entry.pages) > 0 || numeric(entry.duration_minutes ?? entry.durationMinutes) > 0).length,
    averageRating: ratedBooks.length ? Number((ratedBooks.reduce((sum, book) => sum + numeric(book.rating), 0) / ratedBooks.length).toFixed(1)) : null,
    topRatedBook: ratedBooks[0] ? { title: ratedBooks[0].title, author: ratedBooks[0].author || '', rating: numeric(ratedBooks[0].rating) } : null,
    favoriteGenre: favoriteGenre ? { name: favoriteGenre[0], books: favoriteGenre[1] } : null,
    topCategories: [...genreCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'hu')).map(([name, count]) => ({ name, books: count })),
    bestReadingDay: bestReadingDay ? { date: bestReadingDay.log_date, pages: numeric(bestReadingDay.pages) } : null,
    challengesCompleted: yearChallenges.filter(entry => entry.completed && yearOfDate(entry.completed_at, timeZone) === Number(year)).length,
    rewardsClaimed: yearChallenges.filter(entry => entry.reward_claimed && yearOfDate(entry.claimed_at, timeZone) === Number(year)).length,
    monthly
  };

  const hasData = metrics.booksRead > 0 || metrics.loggedPages > 0 || metrics.readingMinutes > 0
    || metrics.challengesCompleted > 0 || metrics.rewardsClaimed > 0;
  return hasData ? metrics : null;
}

export function shouldPersistWrapped(existing, next) {
  if (!existing) return 'insert';
  if (existing.is_final || !next?.is_final) return 'skip';
  return 'finalize';
}

export function getWrappedArchiveYears(rows = [], activeYear = null) {
  return [...new Set(rows
    .filter(row => Number.isInteger(Number(row.year)) && row.payload && typeof row.payload === 'object')
    .map(row => Number(row.year))
    .filter(year => activeYear == null || year < activeYear))]
    .sort((a, b) => b - a);
}

export function hasWrappedMetric(metrics, key, sourceKey) {
  if (!metrics || !Object.hasOwn(metrics, key)) return false;
  if (metrics.coverage && sourceKey) return !!metrics.coverage[sourceKey];
  return metrics[key] !== null && metrics[key] !== undefined && Number.isFinite(Number(metrics[key]));
}

export function compareWrappedMetric(first, last, key, sourceKey) {
  if (!hasWrappedMetric(first, key, sourceKey) || !hasWrappedMetric(last, key, sourceKey)) return null;
  const start = Number(first[key]);
  const end = Number(last[key]);
  return { start, end, delta: end - start, percent: start === 0 ? null : ((end - start) / start) * 100 };
}

export function buildWrappedSlides(metrics, previousMetrics = null) {
  if (!metrics) return [];
  const slides = [{
    type: 'cover',
    eyebrow: `${metrics.year} ÉVES ÖSSZEFOGLALÓ`,
    title: 'Az éved története',
    body: metrics.booksRead > 0 ? `${metrics.booksRead} könyvvel és ${metrics.readingDays ?? 0} olvasós nappal telt.`
      : metrics.coverage?.readingLog ? `${metrics.readingDays} aktív napot rögzítettél az olvasáskövetőben.` : 'Az idei olvasási adataid összefoglalója.'
  }];
  if (metrics.booksRead || metrics.bookPages) slides.push({
    type: 'books', eyebrow: 'KÖNYVEK', title: `${metrics.booksRead} könyvet olvastál el`,
    metrics: [{ label: 'Könyvek oldalai', value: metrics.bookPages }, ...(metrics.averageRating != null ? [{ label: 'Átlagos értékelés', value: `${metrics.averageRating} / 5` }] : [])],
    highlight: metrics.topRatedBook ? `A legmagasabbra értékelt könyved: ${metrics.topRatedBook.title}` : null
  });
  if (metrics.loggedPages || metrics.readingMinutes || metrics.readingDays) slides.push({
    type: 'reading', eyebrow: 'OLVASÁSKÖVETŐ', title: 'Minden olvasós nap számított',
    metrics: [
      ...(metrics.loggedPages ? [{ label: 'Naplózott oldalak', value: metrics.loggedPages }] : []),
      ...(metrics.readingMinutes ? [{ label: 'Olvasással töltött perc', value: metrics.readingMinutes }] : []),
      ...(metrics.readingDays ? [{ label: 'Olvasós nap', value: metrics.readingDays }] : [])
    ],
    highlight: metrics.bestReadingDay ? `A legerősebb napod: ${metrics.bestReadingDay.date} · ${metrics.bestReadingDay.pages} oldal` : null
  });
  const activeMonths = (metrics.monthly || []).filter(month => month.books || month.pages || month.minutes);
  if (activeMonths.length) {
    const topMonth = [...activeMonths].sort((a, b) => b.pages - a.pages || b.books - a.books || a.month - b.month)[0];
    slides.push({
      type: 'months', eyebrow: 'HÓNAPRÓL HÓNAPRA', title: 'Ilyen volt az olvasóéved', monthly: metrics.monthly,
      highlight: topMonth ? `A legtöbb naplózott oldal ${topMonth.month}. hónapban gyűlt össze.` : null
    });
  }
  if (metrics.favoriteGenre || metrics.challengesCompleted || metrics.rewardsClaimed) slides.push({
    type: 'achievements', eyebrow: 'EREDMÉNYEK', title: 'Ami különlegessé tette',
    metrics: [
      ...(metrics.favoriteGenre ? [{ label: 'Leggyakoribb műfaj', value: metrics.favoriteGenre.name }] : []),
      ...(metrics.challengesCompleted ? [{ label: 'Teljesített kihívás', value: metrics.challengesCompleted }] : []),
      ...(metrics.rewardsClaimed ? [{ label: 'Beváltott jutalom', value: metrics.rewardsClaimed }] : [])
    ]
  });
  if (previousMetrics) {
    const comparable = [
      ['booksRead', 'completedBooks', 'Elolvasott könyvek'],
      ['loggedPages', 'readingLog', 'Naplózott oldalak'],
      ['readingDays', 'readingLog', 'Olvasós napok']
    ].filter(([key, source]) => {
      const currentAvailable = metrics.coverage ? metrics.coverage[source] : metrics[key] != null;
      const previousAvailable = previousMetrics.coverage ? previousMetrics.coverage[source] : previousMetrics[key] != null;
      return currentAvailable && previousAvailable;
    });
    if (comparable.length) {
    slides.push({
      type: 'compare', eyebrow: 'ÉVRŐL ÉVRE', title: 'Változás az előző évhez képest',
      metrics: comparable.map(([key, , label]) => ({ label, value: metrics[key] - previousMetrics[key] }))
    });
    }
  }
  slides.push({ type: 'closing', eyebrow: `${metrics.year}`, title: 'Köszönöm, hogy olvastál.', body: 'Jövőre új történetek várnak.' });
  return slides;
}
