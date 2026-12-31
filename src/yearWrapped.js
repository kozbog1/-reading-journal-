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
  if (month === 1 && day <= 5) return year - 1;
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
  const genreTop = (metrics.topCategories || []).slice(0, 5);
  const monthRows = metrics.monthly || [];
  const activeMonths = monthRows.filter(month => month.books || month.pages || month.minutes || month.days);
  const strongestDay = metrics.bestReadingDay;
  const ratedBooks = (metrics.completedBooks || []).filter(book => book.rating > 0).sort((a, b) => b.rating - a.rating).slice(0, 5);
  const achievements = [
    ...(metrics.booksRead ? [{ title: 'Olvasási mérföldkő', value: `${metrics.booksRead} befejezett könyv` }] : []),
    ...(metrics.loggedPages ? [{ title: 'Oldalrekord', value: `${metrics.loggedPages.toLocaleString('hu-HU')} naplózott oldal` }] : []),
    ...(metrics.longestStreak >= 2 ? [{ title: 'Olvasási sorozat', value: `${metrics.longestStreak} egymást követő nap` }] : []),
    ...(metrics.challengesCompleted ? [{ title: 'Kihívás teljesítve', value: `${metrics.challengesCompleted} kihívás` }] : []),
    ...(metrics.rewardsClaimed ? [{ title: 'Jutalom beváltva', value: `${metrics.rewardsClaimed} jutalom` }] : [])
  ];
  const personality = metrics.longestStreak >= 5 || metrics.readingDays >= 30
    ? { name: 'A Következetes Olvasó', reason: `${metrics.readingDays} aktív olvasónap${metrics.longestStreak ? `, köztük ${metrics.longestStreak} egymást követő nap` : ''}.` }
    : metrics.challengesCompleted >= 2
      ? { name: 'A Kihíváskereső', reason: `${metrics.challengesCompleted} olvasási kihívást teljesítettél.` }
      : metrics.booksRead >= 12
        ? { name: 'A Könyvgyűjtő', reason: `${metrics.booksRead} könyvet fejeztél be az év során.` }
        : metrics.loggedPages >= 500
          ? { name: 'Az Oldalfordító', reason: `${metrics.loggedPages.toLocaleString('hu-HU')} oldalt rögzítettél az olvasáskövetőben.` }
          : { name: 'A Felfedező Olvasó', reason: `${metrics.booksRead} befejezett könyv és ${metrics.readingDays} aktív olvasónap adja az éved mintázatát.` };
  const firstActiveMonth = activeMonths[0]?.month;
  const lastActiveMonth = activeMonths.at(-1)?.month;
  const gap = firstActiveMonth != null && lastActiveMonth != null ? lastActiveMonth - firstActiveMonth + 1 - activeMonths.length : 0;
  const slides = [{
    type: 'cover',
    eyebrow: `${metrics.year} ÉVES ÖSSZEFOGLALÓ`,
    title: 'Az éved története',
    year: metrics.year,
    body: metrics.booksRead > 0 ? `${metrics.booksRead} könyvvel és ${metrics.readingDays ?? 0} olvasós nappal telt.`
      : metrics.coverage?.readingLog ? `${metrics.readingDays} aktív napot rögzítettél az olvasáskövetőben.` : 'Az idei olvasási adataid összefoglalója.',
    highlight: 'Készen állsz visszanézni, mit olvastál?'
  }];
  slides.push({
    type: 'numbers', eyebrow: 'AZ ÉVED SZÁMOKBAN', title: 'Minden oldal egy történet',
    metrics: [
      ...(metrics.booksRead ? [{ label: 'Elolvasott könyv', value: metrics.booksRead }] : []),
      ...(metrics.bookPages ? [{ label: 'Könyvek oldalai', value: metrics.bookPages }] : []),
      ...(metrics.loggedPages ? [{ label: 'Naplózott oldal', value: metrics.loggedPages }] : []),
      ...(metrics.readingMinutes ? [{ label: 'Olvasással töltött perc', value: metrics.readingMinutes }] : []),
      ...(metrics.readingDays ? [{ label: 'Aktív olvasónap', value: metrics.readingDays }] : [])
    ], highlight: metrics.averageRating != null ? `Értékeléseid átlaga: ${metrics.averageRating} / 5.` : 'Az összesített értékek az eltárolt könyv- és olvasáskövető adataidból készültek.'
  });
  if (metrics.completedBooks?.length) slides.push({
    type: 'bookshelf', eyebrow: 'AZ ÉV OLVASMÁNYAI', title: 'Ezeket olvastad',
    body: `${metrics.completedBooks.length} befejezett könyv az évből, borítókkal a polcodon.`,
    books: metrics.completedBooks
  });
  slides.push({
    type: 'motion', eyebrow: 'AZ ÉVED MOZGÁSBAN', title: activeMonths.length ? 'Hónapról hónapra alakult' : 'Az olvasásod ritmusa',
    monthly: monthRows,
    highlight: metrics.bestMonth ? `${metrics.bestMonth.month}. hónap volt a legerősebb (${metrics.bestMonth.pages} naplózott oldal)${metrics.quietMonth ? `, ${metrics.quietMonth.month}. hónap pedig a legvisszafogottabb rögzített aktivitású` : ''}.` : 'A havi aktivitási adatok a rögzített olvasásnaplódból készülnek.'
  });
  slides.push({
    type: 'top', eyebrow: 'A TE TOP 5-ÖD', title: genreTop.length ? 'A műfajok, amik visszatértek' : 'Az olvasmányaid kedvencei',
    items: genreTop.length ? genreTop.map((item, index) => ({ title: item.name, value: `${item.books} könyv`, rank: index + 1 }))
      : ratedBooks.map((book, index) => ({ title: book.title, value: `${book.rating} / 5`, rank: index + 1 })),
    body: genreTop.length ? 'A könyveidhez rögzített műfajok gyakorisága alapján.' : ratedBooks.length ? 'A saját értékeléseid közül a legmagasabbak.' : 'Ehhez az évhez még nincs rögzített műfaj vagy értékelés.'
  });
  slides.push({
    type: 'peak', eyebrow: 'A CSÚCSPILLANATOD', title: strongestDay ? `${strongestDay.pages} oldal egy nap alatt` : metrics.bestMonth ? 'Megvan az év legerősebb hónapja' : 'Minden befejezett könyv mérföldkő',
    body: strongestDay ? `A legtöbb naplózott oldal ${strongestDay.date} napján gyűlt össze.` : metrics.bestMonth ? `${metrics.bestMonth.month}. hónapban rögzítetted a legtöbb oldalt.` : `Ebben az évben ${metrics.booksRead} könyvet fejeztél be.`,
    metrics: [ ...(metrics.longestStreak ? [{ label: 'Leghosszabb olvasási sorozat', value: `${metrics.longestStreak} nap` }] : []) ]
  });
  slides.push({ type: 'personality', eyebrow: 'AZ OLVASÓI SZEMÉLYISÉGED', title: personality.name, body: personality.reason, symbol: '✦' });
  slides.push({
    type: 'achievements', eyebrow: 'A LEGNAGYOBB EREDMÉNYEID', title: achievements.length ? 'Ezeket elérted' : 'Az olvasás is eredmény',
    items: achievements, body: achievements.length ? 'A könyveidből, naplódból és kihívásaidból összegyűjtött mérföldkövek.' : 'Az év összesítőjében még nincs külön rögzített mérföldkő.'
  });
  const facts = [
    ...(metrics.longestStreak >= 2 ? [`A leghosszabb olvasási sorozatod ${metrics.longestStreak} napig tartott.`] : []),
    ...(metrics.favoriteGenre ? [`A leggyakoribb műfajod a(z) ${metrics.favoriteGenre.name} volt (${metrics.favoriteGenre.books} könyv).`] : []),
    ...(metrics.bestReadingDay ? [`${metrics.bestReadingDay.date} napján olvastad a legtöbb naplózott oldalt.`] : []),
    ...(metrics.bestMonth ? [`${metrics.bestMonth.month}. hónapban került a legtöbb oldal a naplódba.`] : [])
  ];
  slides.push({ type: 'facts', eyebrow: 'TUDTAD?', title: facts.length ? 'Egy apró részlet az évedből' : 'Az adataidból készülnek a felismerések', items: facts.slice(0, 3), body: facts.length ? 'Ezeket a naplódban és könyveidben szereplő adatokból számoltuk.' : 'A különleges statisztikákhoz több dátummal rögzített olvasási adat szükséges.' });
  const comparable = previousMetrics ? [
    ['booksRead', 'completedBooks', 'Elolvasott könyvek'], ['loggedPages', 'readingLog', 'Naplózott oldalak'], ['readingDays', 'readingLog', 'Olvasós napok']
  ].filter(([key, source]) => metrics.coverage?.[source] && previousMetrics.coverage?.[source]) : [];
  slides.push(comparable.length ? {
    type: 'compare', eyebrow: 'AKKOR ÉS MOST', title: 'Az előző évhez képest',
    metrics: comparable.map(([key, , label]) => ({ label, value: metrics[key] - previousMetrics[key] })),
    body: `${previousMetrics.year || metrics.year - 1} és ${metrics.year} azonos forrású, rögzített adatai.`
  } : {
    type: 'compare', eyebrow: 'AKKOR ÉS MOST', title: 'Még nincs összehasonlítható előző év',
    body: 'Az előző évhez tartozó megfelelő olvasási napló vagy befejezett könyvadat nélkül nem számolunk változást.'
  });
  const highlights = [
    ...(metrics.topRatedBook ? [{ title: metrics.topRatedBook.title, value: `${metrics.topRatedBook.rating} / 5 · legmagasabb értékelés` }] : []),
    ...(metrics.bestReadingDay ? [{ title: metrics.bestReadingDay.date, value: `${metrics.bestReadingDay.pages} oldal · legerősebb nap` }] : []),
    ...(metrics.favoriteGenre ? [{ title: metrics.favoriteGenre.name, value: `${metrics.favoriteGenre.books} könyv · legtöbbször olvasott műfaj` }] : []),
    ...((metrics.completedBooks || []).slice(-3).reverse().map(book => ({ title: book.title, value: `${book.date || ''}${book.author ? ` · ${book.author}` : ''}` })))
  ].slice(0, 5);
  slides.push({ type: 'highlights', eyebrow: 'AZ ÉVED KIEMELKEDŐ PILLANATAI', title: 'Ami veled marad', items: highlights, body: highlights.length ? 'Könyvek és konkrét naplóbejegyzések az adott évből.' : 'Ehhez az évhez még nem tartozik külön dátummal ellátott kiemelés.' });
  slides.push({
    type: 'sentence', eyebrow: 'EGY MONDATBAN', title: metrics.booksRead
      ? `${metrics.year} az év volt, amikor ${metrics.booksRead} könyv története ért véget nálad.`
      : `${metrics.year} az olvasáskövetőben ${metrics.readingDays} aktív nappal maradt meg.`,
    body: [metrics.bookPages ? `${metrics.bookPages.toLocaleString('hu-HU')} könyvoldal` : null, metrics.loggedPages ? `${metrics.loggedPages.toLocaleString('hu-HU')} naplózott oldal` : null, metrics.challengesCompleted ? `${metrics.challengesCompleted} teljesített kihívás` : null].filter(Boolean).join(' · ') || 'Az összefoglaló az évhez ténylegesen rögzített adatokból készült.'
  });
  slides.push({
    type: 'closing', eyebrow: `${metrics.year}`, title: 'Köszönöm, hogy olvastál.',
    body: `Az év legfontosabb száma: ${metrics.booksRead ? `${metrics.booksRead} könyv` : `${metrics.readingDays} aktív nap`}. Jövőre új történetek várnak.`,
    restart: true
  });
  if (metrics.longestStreak >= 3) slides.splice(5, 0, { type: 'extra-streak', eyebrow: 'EXTRA · STREAK MASTER', title: `${metrics.longestStreak} napos olvasási sorozat`, body: 'Az aktív napjaidból számolt leghosszabb, egymást követő időszakod.', metrics: [{ label: 'Leghosszabb sorozat', value: `${metrics.longestStreak} nap` }] });
  if (gap >= 3 && activeMonths.length >= 2) slides.splice(6, 0, { type: 'extra-comeback', eyebrow: 'EXTRA · VISSZATÉRÉS', title: 'Újra felvetted a fonalat', body: `Az aktivitásod legalább ${gap} hónapos kihagyás után egy későbbi hónapban ismét megjelent.` });
  if (genreTop.length >= 2) {
    const rare = genreTop.filter(item => item.books === 1);
    if (rare.length) slides.splice(7, 0, { type: 'extra-gem', eyebrow: 'EXTRA · HIDDEN GEM', title: 'Egy különleges műfaj is felbukkant', body: `${rare[0].name} egyszer szerepelt az idei befejezett könyveid műfajai között.` });
  }
  if (metrics.eveningDays >= 3 && metrics.eveningDays / Math.max(metrics.readingDays, 1) >= 0.5) {
    slides.splice(8, 0, { type: 'extra-night-owl', eyebrow: 'EXTRA · THE NIGHT OWL', title: 'Az esték is a történeted részei voltak', body: `${metrics.eveningDays} olvasónapot jelöltél esti olvasásként.` });
  }
  if (previousMetrics || historyMetrics.length) {
    const historical = historyMetrics.length ? historyMetrics : previousMetrics ? [previousMetrics] : [];
    const compareToRecord = (key, source) => {
      const usable = historical.filter(row => hasWrappedMetric(row, key, source));
      if (!usable.length || !hasWrappedMetric(metrics, key, source)) return null;
      const record = usable.slice().sort((a, b) => Number(b[key]) - Number(a[key]) || Number(b.year || 0) - Number(a.year || 0))[0];
      return { value: metrics[key], previousRecord: Number(record[key]), year: Number(record.year || 0) };
    };
    const bookRecord = compareToRecord('booksRead', 'completedBooks');
    const pageRecord = compareToRecord('loggedPages', 'readingLog');
    const brokeBooks = bookRecord && bookRecord.value > bookRecord.previousRecord;
    const brokePages = pageRecord && pageRecord.value > pageRecord.previousRecord;
    if (brokeBooks || brokePages) {
      const record = brokeBooks ? { label: `Korábbi csúcs (${bookRecord.year}) · elolvasott könyvek`, value: `${bookRecord.value}` } : { label: `Korábbi csúcs (${pageRecord.year}) · naplózott oldalak`, value: `${pageRecord.value.toLocaleString('hu-HU')}` };
      slides.splice(8, 0, { type: 'extra-record', eyebrow: 'EXTRA · RECORD BREAKER', title: 'Új személyes rekord', metrics: [record], body: 'Az elért érték nagyobb, mint a korábbi eltárolt évek legjobb összehasonlítható eredménye.' });
    }
  }
  return slides;
}
