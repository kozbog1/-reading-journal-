import { buildReadingDetails, getWrappedPaperSummary } from './wrappedDetails.js';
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
  if (month === 12 && day === 31) return year;
  if (month === 1 && day <= 5 && day >= 1) return year - 1;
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
  const activeLog = yearLog
    .filter(entry => numeric(entry.pages) > 0 || numeric(entry.duration_minutes ?? entry.durationMinutes) > 0)
    .map(entry => ({ date: getLocalIsoDate(entry.log_date, timeZone), pages: numeric(entry.pages), minutes: numeric(entry.duration_minutes ?? entry.durationMinutes) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  let longestStreak = 0;
  let currentStreak = 0;
  let previousDate = null;
  for (const entry of activeLog) {
    const date = new Date(`${entry.date}T12:00:00`);
    const prior = previousDate ? new Date(`${previousDate}T12:00:00`) : null;
    currentStreak = prior && (date - prior) / 86400000 === 1 ? currentStreak + 1 : 1;
    longestStreak = Math.max(longestStreak, currentStreak);
    previousDate = entry.date;
  }
  const completedBooks = yearBooks.map(book => ({
    title: book.title,
    author: book.author || '',
    date: getLocalIsoDate(book.date, timeZone),
    startDate: book.startDate || null,
    pages: numeric(book.pages),
    rating: numeric(book.rating),
    genres: Array.isArray(book.genres) ? book.genres.filter(Boolean) : [],
    coverUrl: book.coverUrl || null
  })).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const activeMonths = monthly.filter(item => item.books || item.pages || item.minutes);
  const bestMonth = activeMonths.slice().sort((a, b) => b.pages - a.pages || b.books - a.books || b.minutes - a.minutes || a.month - b.month)[0] || null;
  const quietMonth = activeMonths.slice().sort((a, b) => a.pages - b.pages || a.books - b.books || a.minutes - b.minutes || a.month - b.month)[0] || null;

  const metrics = {
    year: Number(year),
    coverage: { completedBooks: yearBooks.length > 0, readingLog: yearLog.length > 0, challenges: yearChallenges.length > 0 },
    booksRead: yearBooks.length,
    bookPages: yearBooks.reduce((sum, book) => sum + numeric(book.pages), 0),
    loggedPages: yearLog.reduce((sum, entry) => sum + numeric(entry.pages), 0),
    readingMinutes: yearLog.reduce((sum, entry) => sum + numeric(entry.duration_minutes ?? entry.durationMinutes), 0),
    readingDays: yearLog.filter(entry => numeric(entry.pages) > 0 || numeric(entry.duration_minutes ?? entry.durationMinutes) > 0).length,
    eveningDays: yearLog.filter(entry => entry.is_evening && (numeric(entry.pages) > 0 || numeric(entry.duration_minutes ?? entry.durationMinutes) > 0)).length,
    averageRating: ratedBooks.length ? Number((ratedBooks.reduce((sum, book) => sum + numeric(book.rating), 0) / ratedBooks.length).toFixed(1)) : null,
    topRatedBook: ratedBooks[0] ? { title: ratedBooks[0].title, author: ratedBooks[0].author || '', rating: numeric(ratedBooks[0].rating) } : null,
    favoriteGenre: favoriteGenre ? { name: favoriteGenre[0], books: favoriteGenre[1] } : null,
    topCategories: [...genreCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'hu')).map(([name, count]) => ({ name, books: count })),
    bestReadingDay: bestReadingDay ? { date: bestReadingDay.log_date, pages: numeric(bestReadingDay.pages) } : null,
    activeLog,
    longestStreak,
    completedBooks,
    bestMonth,
    quietMonth,
    challengesCompleted: yearChallenges.filter(entry => entry.completed && yearOfDate(entry.completed_at, timeZone) === Number(year)).length,
    rewardsClaimed: yearChallenges.filter(entry => entry.reward_claimed && yearOfDate(entry.claimed_at, timeZone) === Number(year)).length,
    monthly
  };

  metrics.details = buildReadingDetails(year, { books, readingLog });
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

export function buildWrappedSlides(metrics, previousMetrics = null, historyMetrics = []) {
  if (!metrics) return [];
  const slides = [{ type: 'cover', title: 'Reading Journal Wrapped', year: metrics.year }];
  const paper = getWrappedPaperSummary(metrics);
  if (paper) slides.push({type:'paper',title:'Elolvasott oldalak',details:paper});
  if (metrics.details?.days) slides.push({type:'activity',title:'Olvasási aktivitás',details:metrics.details});
  if (metrics.details && (metrics.details.records.length || metrics.details.dailyRecord)) slides.push({type:'records',title:'Olvasási rekordok',details:metrics.details});
  if (metrics.details?.goals?.length) slides.push({type:'goal',title:'Éves cél',details:metrics.details});
  if (metrics.coverage?.completedBooks && !metrics.details?.pages) slides.push({ type: 'books', title: 'Elolvasott könyvek', metrics: [{ label: 'könyv', value: metrics.booksRead }] });
  if (metrics.coverage?.readingLog) {
    if (!paper) slides.push({ type: 'pages', title: 'Naplózott oldalak', metrics: [{ label: 'oldal', value: metrics.loggedPages }] });
    if (!metrics.details?.days) slides.push({ type: 'days', title: 'Olvasási napok', metrics: [{ label: 'nap', value: metrics.readingDays }] });
    if (metrics.longestStreak && !metrics.details?.streak) slides.push({ type: 'streak', title: 'Leghosszabb olvasási sorozat', metrics: [{ label: 'egymást követő nap', value: metrics.longestStreak }] });
  }
  if (metrics.monthly?.some(m => m.books || m.pages || m.minutes)) {
    slides.push({ type: 'motion', title: 'Havi statisztikák', monthly: metrics.monthly });
    const seasons = [['Tél', [12,1,2], 'winter'], ['Tavasz', [3,4,5], 'spring'], ['Nyár', [6,7,8], 'summer'], ['Ősz', [9,10,11], 'autumn']];
    for (const [title, months, season] of seasons) {
      const rows = metrics.monthly.filter(m => months.includes(m.month));
      const total = key => rows.reduce((sum, row) => sum + numeric(row[key]), 0);
      if (total('books') || total('pages') || total('days')) slides.push({ type: 'season', season, title,
        metrics: [{label:'könyv',value:total('books')},{label:'naplózott oldal',value:total('pages')},{label:'olvasási nap',value:total('days')}] });
    }
  }
  if (metrics.topCategories?.length) slides.push({ type: 'top', title: 'Műfajok', items: metrics.topCategories.slice(0,5).map((g,i) => ({title:g.name, value:g.books+' könyv', rank:i+1})) });
  const rated = (metrics.completedBooks || []).filter(b => b.rating > 0).sort((a,b) => b.rating-a.rating).slice(0,5);
  if (rated.length) slides.push({ type: 'ratings', title: 'Könyvértékelések', items: rated.map((b,i) => ({title:b.title, author:b.author, isBook:true, value:b.rating+' / 5', rank:i+1})) });
  if (metrics.completedBooks?.length) slides.push({ type:'bookshelf', title:'Elolvasott könyvek', books:metrics.completedBooks });
  for (const event of metrics.seasonalEvents || []) {
    if (event.participated && event.season && Number.isFinite(event.fraction)) slides.push({ type:'season-event', title:event.name, event });
  }
  if (metrics.challengesCompleted || metrics.rewardsClaimed) slides.push({ type:'achievements', title:'Kihívások', metrics:[
    ...(metrics.challengesCompleted ? [{label:'Teljesített kihívás',value:metrics.challengesCompleted}] : []),
    ...(metrics.rewardsClaimed ? [{label:'Beváltott jutalom',value:metrics.rewardsClaimed}] : [])
  ] });
  if (previousMetrics) {
    const comparisons = [['booksRead','completedBooks','Elolvasott könyv'],['loggedPages','readingLog','Naplózott oldal'],['readingDays','readingLog','Olvasási nap']]
      .filter(([key,source]) => hasWrappedMetric(metrics,key,source) && hasWrappedMetric(previousMetrics,key,source))
      .map(([key,,label]) => ({label,value:metrics[key]-previousMetrics[key]}));
    if (comparisons.length) slides.push({type:'compare',title:'Változás az előző évhez képest',metrics:comparisons});
  }
  return slides;
}
