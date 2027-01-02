import { isOwnedShelfBook, shelfRowStatus } from './shelfOwnership.js';
import { splitBookAuthors, authorIdentity } from './bookAuthors.js';
import './installBackToTop.js';
import { paperHeight, buildReadingDetails, paperStackGraphic, formatPaperHeight } from './wrappedDetails.js';
import { supabase } from './lib/supabaseClient.js';
import * as authService from './services/authService.js';
import * as bookService from './services/bookService.js';
import * as logService from './services/readingLogService.js';
import * as coverService from './services/coverService.js';
import { importFromJson } from './services/importService.js';
import * as challengeService from './services/challengeService.js';
import * as yearWrappedService from './services/yearWrappedService.js';
import { buildYearWrappedMetrics, buildWrappedSlides, compareWrappedMetric, getActiveWrappedYear, getLocalIsoDate, getWrappedArchiveYears, hasWrappedMetric } from './yearWrapped.js';
import { getBudapestIsoDate, getNewYearHeader, getNextSeasonChangeDate, getSeasonForDate, resolveSeason, SEASONS, SEASONAL_CHALLENGES } from './seasonal.js';
import { DEFAULT_EVENT_PREFERENCES, EVENT_CATEGORIES, getEventsForDate, getEventsForMonth } from './seasonalEvents.js';
import { getChristmasHeader, WINTER_HEADER, SUMMER_HEADER, SPRING_HEADER, AUTUMN_HEADER } from './holidayHeaders.js';
import { getSeasonEventArt } from './seasonEventArt.js';
import { getSeasonEventForDate } from './seasonEventSchedule.js';
import { getSeasonEventArt as wrappedEventArt } from './seasonEventArt.js';

const SEASON_OVERRIDE_STORAGE_KEY = 'reading-journal-season-override-v1';
const EVENT_PREFERENCES_STORAGE_KEY = 'reading-journal-event-preferences-v1';
const SEASON_CHALLENGE_STORAGE_KEY = 'reading-journal-season-challenges-v1';
const SEASON_COMPLETION_STORAGE_KEY = 'reading-journal-season-completions-v1';

/* ============================================================
   TOAST (egyszeru visszajelzes sikeres/sikertelen mentesekhez)
   ============================================================ */
function showToast(message, type = 'info', duration = 3500) {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' toast-error' : type === 'success' ? ' toast-success' : '');
  el.textContent = message;
  container.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, duration);
}

/* ============ STATE & CONSTANTS ============ */
let books = [];
let readingLog = {}; // { 'YYYY-MM-DD': pagesInt }
let currentUser = null;
let currentFilter = 'mind';
let currentYearFilter = 'mind';
let currentPlanYear = new Date().getFullYear();
let currentGenreFilter = 'mind';
let currentSeriesFilter = '';
let currentActivityMonth = new Date().getMonth() + 1;
let currentActivityYear = new Date().getFullYear();
let pendingImageBlob = null;
let pendingImagePreviewUrl = null;
let tbrLastIndex = -1;
let readingLogMeta = {};
let challengeState = {};
let customChallenges = [];
let currentChallengeCategory = 'mind';
let justCompletedKeys = new Set();
let showCustomChallengeForm = false;
let challengeEdits = {};
let editingChallengeKey = null;
let wrappedRows = [];
let wrappedTimeZone = 'Europe/Budapest';
let wrappedSlides = [];
let wrappedSlideIndex = 0;
let wrappedThemeYear = null;
let wrappedTouchStartX = null;
let wrappedTouchStartY = null;
let selectedComparisonYears = [];
let eventPreferences = loadEventPreferences();
let selectedSeasonalChallenges = loadSeasonalChallengeSelections();
let seasonalCompletions = loadSeasonalCompletions();

const statusLabels = { meglévő: 'Meglévő', olvasom: 'Olvasom', elolvasva: 'Elolvasva', tervezem: 'Tervezem', eves_terv: 'Éves terv', kivansaglista: 'Kívánságlista' };
function storedStatusFromSelection(selection) {
  if (selection.startsWith('eves_terv_')) return 'eves_terv';
  if (selection.startsWith('elolvasva_')) return 'elolvasva';
  return selection;
}
function selectionFromBook(book) {
  if (book.status === 'eves_terv') return {
    category: book.fromTbr ? 'kivansaglista' : 'meglévő',
    detail: book.fromTbr ? 'eves_terv_kivansaglista' : 'eves_terv_meglevo'
  };
  if (book.status === 'olvasom') return { category: 'meglévő', detail: 'olvasom' };
  if (book.status === 'elolvasva') return { category: 'meglévő', detail: 'elolvasva_meglevo' };
  if (book.status === 'kivansaglista') return { category: 'kivansaglista', detail: 'kivansaglista' };
  return { category: 'meglévő', detail: 'meglévő' };
}
function parseSeriesEntry(value) {
  const text = String(value || '').trim();
  const match = text.match(/^(.*?)(?:\s+#?(\d+(?:[.,]\d+)?))\.?$/);
  return match && match[1].trim()
    ? { name: match[1].trim(), number: Number(match[2].replace(',', '.')) }
    : { name: text, number: null };
}
function formatSeriesNumber(number) {
  return new Intl.NumberFormat('hu-HU', { useGrouping: false, maximumFractionDigits: 10 }).format(number);
}
function formatSeriesEntry(value) {
  const { name, number } = parseSeriesEntry(value);
  return number !== null ? `${name} ${formatSeriesNumber(number)}.` : name;
}
function seriesNameKey(value) {
  return String(value || '').trim().toLocaleLowerCase('hu-HU');
}
function syncStatusDetails(selectedDetail = '') {
  const category = document.getElementById('f-status').value;
  const wrap = document.getElementById('f-status-detail-wrap');
  const detail = document.getElementById('f-status-detail');
  const options = category === 'meglévő' ? [
    ['meglévő', 'Meglévő'],
    ['olvasom', 'Olvasom'],
    ['elolvasva_meglevo', 'Elolvasva'],
    ['eves_terv_meglevo', 'Éves terv']
  ] : category === 'kivansaglista' ? [
    ['kivansaglista', 'Kívánságlista'],
    ['eves_terv_kivansaglista', 'Éves terv']
  ] : [];
  wrap.style.display = options.length ? 'block' : 'none';
  detail.innerHTML = options.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
  if (options.some(([value]) => value === selectedDetail)) detail.value = selectedDetail;
  updateStatusDependentFields();
}
function selectedStatusForBookForm() {
  const category = document.getElementById('f-status').value;
  if (category === 'elolvasva') return 'elolvasva';
  return document.getElementById('f-status-detail').value || category;
}
function updateStatusDependentFields() {
  const selection = selectedStatusForBookForm();
  document.getElementById('olvasomFields').style.display = selection === 'olvasom' ? 'grid' : 'none';
  document.getElementById('planFields').style.display = selection.startsWith('eves_terv_') ? 'grid' : 'none';
}
const GENRES = ['Romantikus', 'Thriller', 'Krimi', 'Horror', 'Fantasy', 'Erotikus', 'Sci-fi', 'Ifjúsági', 'Ismeretterjesztő', 'Önfejlesztő', 'Pszichológia', 'Spiritualitás', 'Szépirodalom', 'Történelmi', 'Misztikus', 'Regény', 'Novella', 'Elbeszélés', 'Vers', 'Esszé', 'Memoár', 'Mese'];
const MONTH_NAMES = ['Január', 'Február', 'Március', 'Április', 'Május', 'Június', 'Július', 'Augusztus', 'Szeptember', 'Október', 'November', 'December'];

const TBR_CARDS = [
"Egyszavas cím", "Két szóból álló cím", "Három szóból álló cím", "Négy vagy több szóból álló cím",
"Kék borító", "Piros borító", "Fekete borító", "Fehér borító", "Zöld borító", "Lila borító",
"Virág van a borítón", "Állat van a borítón", "Ember van a borítón", "Korona van a borítón",
"Fegyver van a borítón", "Hold vagy csillag a borítón", "Arany részletek a borítón", "Élfestett könyv",
"Fantasy", "Romantasy", "Sci-fi", "Dystopia", "Horror", "Gótikus regény", "Thriller", "Pszichothriller",
"Krimi", "Cozy mystery", "Történelmi regény", "Kortárs regény", "Klasszikus", "Young Adult", "New Adult",
"Dark Romance", "Paranormális romantika", "Mitológiai", "Kalandregény", "Enemies to Lovers", "Friends to Lovers",
"Slow Burn", "Fake Dating", "Forced Proximity", "Second Chance Romance", "Found Family", "Chosen One", "Villain",
"Morally Grey főszereplő", "Erős női főszereplő", "Antihero főszereplő", "Több nézőpont", "Megbízhatatlan narrátor",
"Egyetlen nézőpont", "Első személyű elbeszélés", "Harmadik személyű elbeszélés", "Debütáló szerző", "Magyar szerző",
"Európai szerző", "Ázsiai szerző", "Amerikai szerző", "Női szerző", "Férfi szerző", "Több szerző írta",
"2026-ban megjelent könyv", "2020 előtti megjelenés", "300 oldal alatt", "300–500 oldal között", "500 oldal felett",
"BookTok ajánlás", "Barát ajánlotta", "Véletlenszerűen választott könyv", "Már legalább egy éve a polcodon van",
"Frissen vásárolt könyv", "4 csillag feletti Goodreads-értékelésű", "Kevesebb mint 10 000 Goodreads-értékelés",
"Film vagy sorozat készült belőle", "Sárkány szerepel benne", "Mágia szerepel benne", "Egy évszak szerepel a címben",
"A főszereplő nem ember", "Titkos társaság szerepel benne", "Levelek vagy naplóbejegyzések is vannak benne",
"Egy nap alatt játszódik a történet"
];

const CHALLENGE_CATEGORIES = {
  streak: '🔥 Olvasási sorozatok',
  pages: '📄 Oldalszám',
  books: '📚 Könyvek',
  evening: '🌙 Esti olvasás',
  time: '⏱️ Olvasással töltött idő',
  tbr: '📖 TBR kihívások',
  genre: '🎨 Műfajok'
};

const CHALLENGES = [
  { key: 'streak_30_7', category: 'streak', name: '7 nap – napi 30 oldal', desc: '7 egymást követő napon legalább 30 oldal.', target: 7, unit: 'nap', reward: 'Kedvenc csoki', threshold: 30 },
  { key: 'streak_50_7', category: 'streak', name: '7 nap – napi 50 oldal', desc: '7 egymást követő napon legalább 50 oldal.', target: 7, unit: 'nap', reward: 'Új könyvjelző', threshold: 50 },
  { key: 'streak_80_7', category: 'streak', name: '7 nap – napi 80 oldal', desc: '7 egymást követő napon legalább 80 oldal.', target: 7, unit: 'nap', reward: 'Új könyvszámláló', threshold: 80 },
  { key: 'pages_100', category: 'pages', name: '100 oldal', desc: 'Olvass el összesen 100 oldalt.', target: 100, unit: 'oldal', reward: 'Hosszú fürdő + arcápolás' },
  { key: 'pages_500', category: 'pages', name: '500 oldal', desc: 'Olvass el összesen 500 oldalt.', target: 500, unit: 'oldal', reward: 'Süti' },
  { key: 'pages_750', category: 'pages', name: '750 oldal', desc: 'Olvass el összesen 750 oldalt.', target: 750, unit: 'oldal', reward: 'Arcmaszk / beauty apróság' },
  { key: 'pages_1000', category: 'pages', name: '1000 oldal', desc: 'Olvass el összesen 1000 oldalt.', target: 1000, unit: 'oldal', reward: 'Színház' },
  { key: 'books_5', category: 'books', name: '5 könyv', desc: 'Olvass el 5 könyvet.', target: 5, unit: 'könyv', reward: '1 új könyv' },
  { key: 'books_10', category: 'books', name: '10 könyv', desc: 'Olvass el 10 könyvet.', target: 10, unit: 'könyv', reward: 'Mozizás' },
  { key: 'books_15', category: 'books', name: '15 könyv', desc: 'Olvass el 15 könyvet.', target: 15, unit: 'könyv', reward: '2 új könyv' },
  { key: 'books_30', category: 'books', name: '30 könyv', desc: 'Olvass el 30 könyvet.', target: 30, unit: 'könyv', reward: 'Különleges könyv' },
  { key: 'books_50', category: 'books', name: '50 könyv', desc: 'Olvass el 50 könyvet.', target: 50, unit: 'könyv', reward: 'E-reader' },
  { key: 'evening_10', category: 'evening', name: '15 oldalas napok', desc: 'Olvass legalább 15 oldalt 10 különböző napon.', target: 10, unit: 'nap', reward: 'Manikűr' },
  { key: 'time_30x30', category: 'time', name: 'Olvasással töltött idő', desc: '30 alkalommal legalább 30 perc olvasás.', target: 30, unit: 'alkalom', reward: 'Sushi' },
  { key: 'tbr_1', category: 'tbr', name: 'Régóta halogatott könyv', desc: 'Fejezd be a kiválasztott, régóta halogatott könyvet.', target: 1, unit: 'könyv', reward: 'Új gyertya', pickBook: true },
  { key: 'tbr_3', category: 'tbr', name: '3 TBR könyv', desc: 'Olvass el 3 könyvet a TBR-listádról.', target: 3, unit: 'könyv', reward: 'Pedikűr' },
  { key: 'tbr_5', category: 'tbr', name: '5 TBR könyv', desc: 'Olvass el 5 könyvet a TBR-listádról.', target: 5, unit: 'könyv', reward: 'Kedvenc étterem' },
  { key: 'genre_3', category: 'genre', name: '3 különböző műfaj', desc: 'Olvass el legalább 3 különböző műfajt.', target: 3, unit: 'műfaj', reward: 'Brunch' },
  { key: 'genre_5', category: 'genre', name: '5 különböző műfaj', desc: 'Olvass el legalább 5 különböző műfajt.', target: 5, unit: 'műfaj', reward: 'Új ruhadarab' }
];

function challengeEditStorageKey() {
  return currentUser ? `reading-journal-challenge-edits:${currentUser.id}` : null;
}
function loadChallengeEdits() {
  try {
    const raw = challengeEditStorageKey();
    challengeEdits = raw ? JSON.parse(localStorage.getItem(raw) || '{}') : {};
  } catch { challengeEdits = {}; }
}
function getConfiguredChallenges() {
  return CHALLENGES.map(ch => ({ ...ch, ...(challengeEdits[ch.key] || {}) }));
}
function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
function bookCompletionDate(book) {
  if (book.date) return book.date;
  if (!book.createdAt) return null;
  return localDateString(new Date(book.createdAt));
}

function computeStreak(threshold, startDate) {
  let count = 0;
  let d = new Date();
  for (let i = 0; i < 3650; i++) {
    const dateStr = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    if (startDate && dateStr < startDate) break;
    const pages = readingLog[dateStr];
    if (pages !== undefined && pages >= threshold) {
      count++;
      d.setDate(d.getDate() - 1);
    } else break;
  }
  return count;
}

function computeChallengeProgress(ch) {
  if (isChallengeMilestoneLocked(ch.key)) return 0;
  const state = challengeState[ch.key];
  const startDate = state ? state.start_date : null;

  if (ch.custom) {
    return state ? (state.manual_progress || 0) : 0;
  }

  switch (ch.category) {
    case 'streak':
      return computeStreak(ch.threshold, startDate);
    case 'pages':
      return books.filter(b => b.status === 'elolvasva' && (!startDate || (b.date && b.date >= startDate)))
        .reduce((s, b) => s + (b.pages || 0), 0);
    case 'books':
      if ((ch.key === 'books_30' || ch.key === 'books_50') && !startDate) return 0;
      return books.filter(b => {
        if (b.status !== 'elolvasva') return false;
        const completedDate = bookCompletionDate(b);
        return !startDate || (completedDate && completedDate >= startDate);
      }).length;
    case 'evening':
      return Object.entries(readingLog).filter(([date, pages]) =>
        (!startDate || date >= startDate) && pages >= 15
      ).length;
    case 'time':
      return Object.entries(readingLogMeta).filter(([date, meta]) =>
        (!startDate || date >= startDate) && (meta.durationMinutes || 0) >= 30
      ).length;
    case 'tbr':
      if (ch.pickBook) {
        if (!state || !state.target_book_id) return 0;
        const b = books.find(x => x.id === state.target_book_id);
        return (b && b.status === 'elolvasva') ? 1 : 0;
      }
      return books.filter(b => b.status === 'elolvasva' && b.fromTbr && (!startDate || (b.date && b.date >= startDate))).length;
    case 'genre': {
      const ids = state && Array.isArray(state.target_book_ids) ? state.target_book_ids : [];
      const set = new Set();
      books.filter(b => ids.includes(b.id) && b.status === 'elolvasva').forEach(b => (b.genres || []).forEach(g => set.add(g)));
      return set.size;
    }
    default:
      return 0;
  }
}

function isChallengeMilestoneLocked(key) {
  const state = challengeState[key];
  if (['books_30', 'books_50'].includes(key)) return !state?.start_date;
  const previousKey = {
    pages_500: 'pages_100',
    pages_750: 'pages_500',
    pages_1000: 'pages_750'
  }[key];
  if (!previousKey) return false;
  if (!state?.start_date) return true;
  const previousChallenge = getConfiguredChallenges().find(challenge => challenge.key === previousKey);
  return !previousChallenge || computeChallengeProgress(previousChallenge) < previousChallenge.target;
}

const BINGO_ITEMS = [
"Olvass el egy 500+ oldalas könyvet",
"Olvass el egy 200 oldal alatti könyvet",
"Olvass el egy könyvet, ami legalább 5 éve van a TBR-listádon",
"Olvass el egy magyar szerzőtől származó könyvet",
"Olvass el egy ázsiai szerzőtől származó könyvet",
"Olvass el egy elsőkönyves szerzőtől származó könyvet",
"Olvass el egy klasszikust",
"Olvass el egy olyan műfajt, amit ritkán olvasol",
"Olvass el egy thrillert",
"Olvass el egy fantasy könyvet",
"Olvass el egy romantikus könyvet",
"Olvass el egy horror könyvet",
"Olvass el egy könyvet, amiből film vagy sorozat készült",
"Olvass el egy könyvet, amit valaki ajánlott neked",
"Olvass el egy könyvet, amit spontán választottál",
"Olvass el egy könyvet, amit a borítója miatt választottál",
"Olvass el egy könyvet, aminek egy szín szerepel a címében",
"Olvass el egy könyvet, amelynek egy helyszín a címében",
"Olvass el egy könyvet, amelynek egyszavas címe van",
"Olvass el egy könyvet egy sorozatból",
"Fejezz be egy teljes trilógiát vagy sorozatot",
"Olvass el egy könyvet, amelynek nő a főszereplője",
"Olvass el egy könyvet, amelynek férfi a főszereplője",
"Olvass el egy könyvet, amelynek nem ember a főszereplője",
"Olvass el egy könyvet, amely megsiratott",
"Olvass el egy könyvet, amitől nem tudtál elszakadni",
"Olvass el egy könyvet, amitől teljesen mást vártál",
"Olvass el egy könyvet egy nap alatt",
"Olvass el egy könyvet, amelynek a borítóján állat szerepel",
"Olvass el egy könyvet, amelynek a borítóján őszi kép szerepel"
];

let bingoCompleted = [];

const ICON_PATHS = {
  book: '<path d="M8 10c4-3 10-3 14 0v26c-4-3-10-3-14 0z"/><path d="M40 10c-4-3-10-3-14 0v26c4-3 10-3 14 0z"/>',
  heart: '<path d="M24 40S8 29 8 18a8 8 0 0 1 16-2 8 8 0 0 1 16 2c0 11-16 22-16 22z"/>',
  skull: '<circle cx="24" cy="20" r="14"/><circle cx="18" cy="20" r="2.3" fill="currentColor"/><circle cx="30" cy="20" r="2.3" fill="currentColor"/><path d="M18 30l2 6M30 30l-2 6M24 30v6"/>',
  crown: '<path d="M8 34V18l8 8 8-14 8 14 8-8v16z"/>',
  sword: '<path d="M14 34L34 14M30 10l4 4M10 30l4 4M14 34l-4 4M34 14l4-4"/>',
  moon: '<path d="M30 8a16 16 0 1 0 10 26 12 12 0 0 1-10-26z"/><path d="M36 12l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/>',
  sparkle: '<path d="M24 6l3 12 12 3-12 3-3 12-3-12-12-3 12-3z"/>',
  flower: '<circle cx="24" cy="24" r="4"/><circle cx="24" cy="12" r="6"/><circle cx="24" cy="36" r="6"/><circle cx="12" cy="24" r="6"/><circle cx="36" cy="24" r="6"/>',
  paw: '<circle cx="24" cy="28" r="8"/><circle cx="12" cy="16" r="4"/><circle cx="20" cy="9" r="4"/><circle cx="28" cy="9" r="4"/><circle cx="36" cy="16" r="4"/>',
  person: '<circle cx="24" cy="14" r="6"/><path d="M12 40c0-8 6-14 12-14s12 6 12 14"/>',
  dragon: '<path d="M6 30c4-10 12-18 22-18 6 0 10 4 10 8 0 6-6 8-10 6 4 6 2 12-4 14 2-4 0-8-4-8-6 0-8 6-14 4 4-2 4-6 0-6z"/>',
  rocket: '<path d="M24 6c6 4 8 12 8 20l-8 8-8-8c0-8 2-16 8-20z"/><circle cx="24" cy="18" r="3"/><path d="M16 28l-4 10M32 28l4 10M20 34h8"/>',
  ghost: '<path d="M12 40V22a12 12 0 0 1 24 0v18l-4-4-4 4-4-4-4 4-4-4z"/><circle cx="19" cy="22" r="2" fill="currentColor"/><circle cx="29" cy="22" r="2" fill="currentColor"/>',
  magnifier: '<circle cx="20" cy="20" r="10"/><path d="M27 27l10 10"/>',
  castle: '<path d="M8 40V18h6v-6h4v6h4v-8h4v8h4v-6h4v6h6v22z"/><path d="M8 26h32"/>',
  compass: '<circle cx="24" cy="24" r="16"/><path d="M30 18l-4 10-10 4 4-10z"/>',
  feather: '<path d="M36 8C20 12 10 24 8 40c16-2 28-12 32-28z"/><path d="M14 34L30 18"/>',
  letter: '<rect x="8" y="12" width="32" height="24" rx="2"/><path d="M8 14l16 12 16-12"/>',
  clock: '<circle cx="24" cy="24" r="16"/><path d="M24 14v10l8 4"/>',
  star: '<path d="M24 6l5 13 14 1-11 9 4 14-12-8-12 8 4-14-11-9 14-1z"/>',
  clapper: '<path d="M8 20h32v18H8z"/><path d="M8 20l6-8h6l-6 8zm12 0l6-8h6l-6 8zm12 0l6-8h4l-6 8z"/>',
  mask: '<path d="M8 16c6-4 12-4 16 0 4-4 10-4 16 0-2 12-8 20-16 20S10 28 8 16z"/><circle cx="16" cy="18" r="2" fill="currentColor"/><circle cx="32" cy="18" r="2" fill="currentColor"/>'
};

function renderIcon(name) {
  const path = ICON_PATHS[name] || ICON_PATHS.book;
  return '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>';
}

function pickIcon(text) {
  const t = text.toLowerCase();
  const colorMap = { 'kék': '#2E5FA3', 'piros': '#B3231C', 'fekete': '#1a1a1a', 'fehér': '#f5f5f5', 'zöld': '#2f6e3f', 'lila': '#6a3f9e' };
  if (t.includes('borító')) {
    for (const key in colorMap) { if (t.includes(key)) return { kind: 'color', color: colorMap[key] }; }
  }
  if (t.includes('virág') || t.includes('évszak')) return { kind: 'icon', name: 'flower' };
  if (t.includes('nem ember') || t.includes('állat')) return { kind: 'icon', name: 'paw' };
  if (t.includes('ember van')) return { kind: 'icon', name: 'person' };
  if (t.includes('korona')) return { kind: 'icon', name: 'crown' };
  if (t.includes('fegyver')) return { kind: 'icon', name: 'sword' };
  if (t.includes('hold') || (t.includes('csillag') && !t.includes('goodreads'))) return { kind: 'icon', name: 'moon' };
  if (t.includes('arany')) return { kind: 'icon', name: 'sparkle' };
  if (t.includes('sárkány') || t.includes('mitológ') || t.includes('mágia') || t.includes('fantasy')) return { kind: 'icon', name: 'dragon' };
  if (t.includes('romantasy') || t.includes('romance') || t.includes('lovers') || t.includes('dating') || t.includes('proximity') || t.includes('burn')) return { kind: 'icon', name: 'heart' };
  if (t.includes('sci-fi') || t.includes('dystopia')) return { kind: 'icon', name: 'rocket' };
  if (t.includes('horror') || t.includes('gótikus') || t.includes('titkos társaság')) return { kind: 'icon', name: 'ghost' };
  if (t.includes('pszichothriller') || t.includes('thriller') || t.includes('villain') || t.includes('morally grey') || t.includes('antihero')) return { kind: 'icon', name: 'skull' };
  if (t.includes('krimi') || t.includes('mystery')) return { kind: 'icon', name: 'magnifier' };
  if (t.includes('történelmi')) return { kind: 'icon', name: 'castle' };
  if (t.includes('kalandregény')) return { kind: 'icon', name: 'compass' };
  if (t.includes('szerző')) return { kind: 'icon', name: 'feather' };
  if (t.includes('narrátor') || t.includes('nézőpont') || t.includes('elbeszélés') || t.includes('levelek') || t.includes('napló')) return { kind: 'icon', name: 'letter' };
  if (t.includes('egy nap alatt')) return { kind: 'icon', name: 'clock' };
  if (t.includes('goodreads') || t.includes('booktok') || t.includes('ajánl') || t.includes('young adult') || t.includes('new adult')) return { kind: 'icon', name: 'star' };
  if (t.includes('film') || t.includes('sorozat')) return { kind: 'icon', name: 'clapper' };
  if (t.includes('chosen one') || t.includes('found family') || t.includes('erős női') || t.includes('főszereplő')) return { kind: 'icon', name: 'mask' };
  return { kind: 'icon', name: 'book' };
}

/* ============ THEME ============ */
const themes = Object.values(SEASONS).map(season => ({
  id: season.id, name: season.seasonName, text: season.text, accent: season.primary,
  primary: season.primary, secondary: season.secondary, activity: season.primary, onAccent: '#FFFCF5', base: season.base
}));
let currentTheme = resolveSeason(getBudapestIsoDate(), readSeasonOverride());

function safeLocalStorageRead(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeLocalStorageWrite(key, value) {
  try { localStorage.setItem(key, value); } catch (error) { console.warn('A helyi beállítást nem sikerült elmenteni.', error); }
}
function readSeasonOverride() {
  try {
    const stored = JSON.parse(safeLocalStorageRead(SEASON_OVERRIDE_STORAGE_KEY) || 'null');
    if (!stored || !SEASONS[stored.season]) return null;
    if (getBudapestIsoDate() >= stored.expiresAt) {
      localStorage.removeItem(SEASON_OVERRIDE_STORAGE_KEY);
      return null;
    }
    return stored;
  } catch { return null; }
}
function loadEventPreferences() {
  try { return { ...DEFAULT_EVENT_PREFERENCES, ...JSON.parse(safeLocalStorageRead(EVENT_PREFERENCES_STORAGE_KEY) || '{}') }; }
  catch { return { ...DEFAULT_EVENT_PREFERENCES }; }
}
function loadSeasonalChallengeSelections() {
  try { return JSON.parse(safeLocalStorageRead(SEASON_CHALLENGE_STORAGE_KEY) || '{}') || {}; }
  catch { return {}; }
}
function loadSeasonalCompletions() {
  try { return JSON.parse(safeLocalStorageRead(SEASON_COMPLETION_STORAGE_KEY) || '{}') || {}; }
  catch { return {}; }
}
function recordSeasonalEventYear(season) {
  const year = getBudapestIsoDate().slice(0, 4);
  selectedSeasonalChallenges.byYear ||= {};
  selectedSeasonalChallenges.byYear[year] ||= {};
  selectedSeasonalChallenges.byYear[year][season] = {
    selected: [...(selectedSeasonalChallenges[season] || [])],
    completed: [...(seasonalCompletions[season] || [])]
  };
  safeLocalStorageWrite(SEASON_CHALLENGE_STORAGE_KEY, JSON.stringify(selectedSeasonalChallenges));
}

function hexToRgb(hex) {
  hex = hex.replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const n = parseInt(hex, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
function mix(hexA, hexB, amt) {
  const a = hexToRgb(hexA), b = hexToRgb(hexB);
  return rgbToHex(a.r + (b.r - a.r) * amt, a.g + (b.g - a.g) * amt, a.b + (b.b - a.b) * amt);
}

function applyTheme(themeId) {
  const theme = themes.find(t => t.id === themeId) || themes[0];
  currentTheme = theme.id;
  const root = document.documentElement.style;
  document.body.dataset.theme = theme.id;
  document.body.dataset.season = theme.id;
  root.setProperty('--page-wallpaper', 'none');

  root.setProperty('--paper', theme.base);
  root.setProperty('--paper-dark', mix(theme.base, theme.text, 0.12));
  root.setProperty('--ink', theme.text);
  root.setProperty('--ink-soft', mix(theme.text, theme.base, 0.24));
  root.setProperty('--accent', theme.accent);
  root.setProperty('--on-accent', theme.onAccent);
  root.setProperty('--season-primary', theme.accent);
  root.setProperty('--season-secondary', theme.secondary);
  root.setProperty('--season-accent', SEASONS[theme.id].accent);
  root.setProperty('--accent-soft', mix(theme.base, theme.accent, 0.18));
  root.setProperty('--surface', mix(theme.base, theme.text, 0.025));
  root.setProperty('--surface-raised', mix(theme.base, theme.primary, 0.09));
  root.setProperty('--border-color', `rgba(${hexToRgb(theme.text).r},${hexToRgb(theme.text).g},${hexToRgb(theme.text).b},0.16)`);
  root.setProperty('--burgundy', theme.accent);
  root.setProperty('--burgundy-deep', theme.accent);
  root.setProperty('--gold', theme.accent);
  root.setProperty('--gold-bright', theme.accent);
  root.setProperty('--forest', theme.primary);

  const inkRgb = hexToRgb(theme.text);
  const c = `${inkRgb.r},${inkRgb.g},${inkRgb.b}`;
  root.setProperty('--shelf-shadow-soft', `rgba(${c}, 0.12)`);
  root.setProperty('--shelf-shadow-strong', `rgba(${c}, 0.35)`);
  root.setProperty('--activity-empty', mix(theme.base, theme.activity, 0.08));
  root.setProperty('--activity-light', mix(theme.activity, theme.base, 0.5));
  root.setProperty('--activity-mid', theme.activity);
  root.setProperty('--activity-dark', mix(theme.activity, '#000000', 0.4));
  root.setProperty('--vignette-color', `rgba(${c}, 0.045)`);

  root.setProperty('--pattern-image', 'none');
  root.setProperty('--pattern-size', 'auto');

  document.querySelectorAll('.swatch').forEach(s => {
    s.classList.toggle('active', s.dataset.theme === theme.id);
  });
  document.querySelectorAll('.season-theme-choice').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.theme === theme.id)));
  renderSeasonModeNote();
  render();
}

function renderSeasonThemeOptions() {
  const picker = document.getElementById('seasonThemeOptions');
  if (!picker) return;
  picker.innerHTML = themes.map(theme => `<button type="button" class="season-theme-choice" data-theme="${theme.id}" aria-pressed="${theme.id === currentTheme}" style="--preview-base:${theme.base};--preview-primary:${theme.primary};--preview-secondary:${theme.secondary};--preview-accent:${theme.secondary}"><span class="season-theme-swatches"><i></i><i></i><i></i></span><strong>${theme.name}</strong><small>${theme.base} · ${theme.primary}</small></button>`).join('');
  picker.querySelectorAll('.season-theme-choice').forEach(button => button.addEventListener('click', () => setManualSeason(button.dataset.theme)));
  renderSeasonModeNote();
}

async function loadThemeFromProfile() {
  if (currentUser) {
    try {
      const { data, error } = await supabase.from('profiles').select('bingo_completed').eq('id', currentUser.id).single();
      if (!error && data) {
        if (Array.isArray(data.bingo_completed)) bingoCompleted = data.bingo_completed;
      }
    } catch (e) { /* marad az alapertelmezett */ }
  }
  currentTheme = resolveSeason(getBudapestIsoDate(), readSeasonOverride());
  renderSeasonThemeOptions();
  applyTheme(currentTheme);
}

function setManualSeason(seasonId) {
  if (!SEASONS[seasonId]) return;
  const date = getBudapestIsoDate();
  safeLocalStorageWrite(SEASON_OVERRIDE_STORAGE_KEY, JSON.stringify({ season: seasonId, expiresAt: getNextSeasonChangeDate(date) }));
  applyTheme(seasonId);
  renderSeasonThemeOptions();
  showToast(`${SEASONS[seasonId].seasonName} téma bekapcsolva a következő évszakváltásig.`, 'success');
}

function resetSeasonToAutomatic() {
  try { localStorage.removeItem(SEASON_OVERRIDE_STORAGE_KEY); } catch { /* a téma ettől még visszaállhat */ }
  const season = getSeasonForDate(getBudapestIsoDate());
  applyTheme(season);
  renderSeasonThemeOptions();
  showToast('Az automatikus évszakos téma aktív.', 'success');
}

function renderSeasonModeNote() {
  const note = document.getElementById('seasonalModeNote');
  if (!note) return;
  const override = readSeasonOverride();
  note.textContent = override
    ? `Kézi téma: ${SEASONS[override.season].seasonName}. Automatikusan ${override.expiresAt} napján vált vissza.`
    : `Automatikus téma: ${SEASONS[getSeasonForDate(getBudapestIsoDate())].seasonName}. A következő évszakváltásig bármelyik témát ideiglenesen kiválaszthatod.`;
}

function renderSeasonalHero() {
  const hero = document.getElementById('seasonalHero');
  if (!hero) return;
  const today = getBudapestIsoDate();
  const newYear = getNewYearHeader(today);
  const activeEvent = newYear ? null : getSeasonEventForDate(today);
  const birthday = !activeEvent && today.slice(5) === '09-10';
  const season = SEASONS[activeEvent?.season || currentTheme] || SEASONS.winter;
  const christmas = activeEvent ? null : getChristmasHeader(today);
  const winter = season.id === 'winter' && !christmas && !newYear && !activeEvent ? WINTER_HEADER : null;
  const summer = season.id === 'summer' && !christmas && !newYear && !activeEvent ? SUMMER_HEADER : null;
  const spring = season.id === 'spring' && !christmas && !newYear && !activeEvent ? SPRING_HEADER : null;
  const autumn = season.id === 'autumn' && !christmas && !newYear && !activeEvent ? AUTUMN_HEADER : null;
  hero.classList.toggle('new-year-hero', Boolean(newYear));
  hero.classList.toggle('christmas-hero', Boolean(christmas));
  hero.classList.toggle('winter-hero', Boolean(winter));
  hero.classList.toggle('summer-hero', Boolean(summer));
  hero.classList.toggle('spring-hero', Boolean(spring));
  hero.classList.toggle('autumn-hero', Boolean(autumn));
  hero.classList.toggle('season-event-hero', Boolean(activeEvent));
  hero.classList.toggle('birthday-hero', birthday);
  if (activeEvent) hero.dataset.eventSeason = activeEvent.season;
  else delete hero.dataset.eventSeason;
  if (christmas) {
    hero.dataset.holiday = christmas.id;
    hero.dataset.holidayTone = christmas.tone;
  } else {
    delete hero.dataset.holiday;
    delete hero.dataset.holidayTone;
  }
  hero.dataset.season = season.id;
  renderHeroEvent(activeEvent, hero);
  const eyebrow = document.getElementById('seasonalEyebrow');
  eyebrow.textContent = birthday ? 'Születésnapom' : newYear ? String(newYear.year) : '';
  eyebrow.hidden = !eyebrow.textContent;
  document.getElementById('seasonalGreeting').textContent = 'Reading Journal';
  document.getElementById('seasonalPhrase').textContent = '';
  document.getElementById('seasonalPhrase').hidden = true;
  document.getElementById('seasonalStatus').textContent = '';
  document.getElementById('seasonalStatus').hidden = true;
  const art = document.getElementById('seasonalHeroArt');
  const seasonalDetails = {
    spring: '<circle class="scene-sun" cx="220" cy="80" r="34"/><path class="scene-hill scene-hill-back" d="M0 204Q82 120 160 174T320 153V260H0Z"/><path class="scene-hill scene-hill-front" d="M0 222Q94 161 180 203T320 188V260H0Z"/><path class="scene-trunk" d="M232 212q4-65-7-105m7 39q27-30 43-34m-44 51q-26-26-46-27"/><g class="scene-blooms"><circle cx="225" cy="89" r="7"/><circle cx="268" cy="107" r="6"/><circle cx="182" cy="124" r="6"/><circle cx="253" cy="148" r="7"/></g>',
    summer: '<circle class="scene-sun" cx="236" cy="73" r="39"/><path class="scene-hill scene-hill-back" d="M0 185Q74 144 150 178T320 142V260H0Z"/><path class="scene-hill scene-hill-front" d="M0 212Q80 171 171 205T320 178V260H0Z"/><path class="scene-water" d="M136 217q34-12 69 0t69 0v17q-34 12-69 0t-69 0Z"/><path class="scene-trunk" d="M71 215v-72m0 29q-26-25-37-22m38 42q24-29 40-28"/><ellipse class="scene-leaf" cx="37" cy="151" rx="13" ry="6" transform="rotate(28 37 151)"/><ellipse class="scene-leaf" cx="108" cy="158" rx="14" ry="6" transform="rotate(-27 108 158)"/>',
    autumn: '<circle class="scene-sun" cx="241" cy="77" r="31"/><path class="scene-hill scene-hill-back" d="M0 190Q95 124 169 174T320 151V260H0Z"/><path class="scene-hill scene-hill-front" d="M0 218Q99 164 180 205T320 178V260H0Z"/><path class="scene-cottage" d="M192 202v-43l40-34 42 34v43z"/><path class="scene-roof" d="m183 160 49-41 51 41"/><rect class="scene-window" x="223" y="169" width="19" height="25" rx="3"/><path class="scene-trunk" d="M72 210v-78m0 29q-24-26-40-26m40 47q25-29 45-30"/><ellipse class="scene-leaf" cx="35" cy="131" rx="13" ry="6" transform="rotate(24 35 131)"/><ellipse class="scene-leaf" cx="117" cy="153" rx="14" ry="6" transform="rotate(-26 117 153)"/>',
    winter: '<circle class="scene-sun" cx="242" cy="73" r="29"/><path class="scene-hill scene-hill-back" d="M0 189Q87 147 158 177T320 149V260H0Z"/><path class="scene-hill scene-hill-front" d="M0 216Q85 181 174 205T320 177V260H0Z"/><path class="scene-cottage" d="M192 206v-45l38-30 40 30v45z"/><path class="scene-roof" d="m183 164 47-37 50 37"/><rect class="scene-window" x="220" y="173" width="18" height="25" rx="3"/><path class="scene-snowflake" d="M77 98v28m-12-21 24 14m0-14-24 14"/><path class="scene-snowflake" d="M139 60v21m-9-16 18 11m0-11-18 11"/>'
  }[season.id];
  art.innerHTML = `<svg viewBox="0 0 320 260" class="seasonal-landscape" role="img" aria-label="${season.seasonName} tájkép"><defs><linearGradient id="seasonSky" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${season.secondary}"/><stop offset="1" stop-color="${season.accent}"/></linearGradient></defs><rect x="0" y="0" width="320" height="260" rx="30" fill="url(#seasonSky)" opacity=".55"/>${seasonalDetails}<path class="scene-book" d="M99 201q26-13 51 2v38q-25-14-51-1zm51 2q24-15 51-2v39q-27-13-51 1z"/><path class="scene-book-lines" d="M109 214q16-6 28 1m-28 9q16-6 28 1m24-9q16-7 29-1m-29 10q16-7 29-1"/></svg>`;
}

function renderHeroEvent(event, hero) {
  let panel = document.getElementById('heroEventPanel');
  if (!event) { panel?.remove(); hero.querySelector('.hero-event-art')?.remove(); return; }
  const season = event.season;
  const completed = seasonalCompletions[season] || [];
  const selected = (selectedSeasonalChallenges[season] || []).filter(item => SEASONAL_CHALLENGES[season].includes(item));
  const count = selected.filter(item => completed.includes(item)).length;
  const art = getSeasonEventArt(season, selected.length ? count / selected.length : 0);
  const percent = Math.round(art.fraction * 100);
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'heroEventPanel';
    panel.className = 'hero-event-panel';
    hero.append(panel);
  }
  let artwork = hero.querySelector('.hero-event-art');
  if (!artwork) {
    artwork = document.createElement('div');
    artwork.className = 'hero-event-art';
    artwork.setAttribute('aria-hidden', 'true');
    hero.prepend(artwork);
  }
  const artKey = season + ':' + percent;
  if (artwork.dataset.key !== artKey) {
    artwork.dataset.key = artKey;
    artwork.innerHTML = art.layers.map(layer => `<img class="hero-event-layer ${layer.visible ? 'is-visible' : ''} ${layer.progressive ? 'is-reveal' : ''} ${layer.file === 'spring-crack' ? 'is-crack' : ''}" src="/season-events/${layer.file}.webp" alt="" style="--reveal:${Math.round(layer.reveal * 100)}%">`).join('');
  }
  panel.innerHTML = `<h2>${art.name}</h2>
    <div class="season-event-progress" role="progressbar" aria-label="Teljesített célok" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><i style="width:${percent}%"></i></div>
    <p>${count === selected.length && selected.length ? 'Teljesítve · ' : ''}${count} / ${selected.length} cél · ${percent}%</p>
    <p>Hátralévő idő: ${event.daysRemaining} nap</p>
    <div class="seasonal-prompts">${SEASONAL_CHALLENGES[season].map((challenge,index) => {
      const chosen = selected.includes(challenge);
      return `<div class="season-event-prompt"><button type="button" class="seasonal-prompt ${chosen ? 'selected' : ''}" data-season-challenge="${index}" aria-pressed="${chosen}">${escapeHtml(challenge)}</button>${chosen ? `<label class="season-event-complete"><input type="checkbox" data-season-complete="${index}" ${completed.includes(challenge) ? 'checked' : ''}> Teljesítettem</label>` : ''}</div>`;
    }).join('')}</div>`;
  panel.querySelectorAll('[data-season-challenge]').forEach(button => button.addEventListener('click', () => {
    const index = Number(button.dataset.seasonChallenge);
    const challenge = SEASONAL_CHALLENGES[season][index];
    const chosen = new Set(selectedSeasonalChallenges[season] || []);
    if (chosen.has(challenge)) chosen.delete(challenge); else chosen.add(challenge);
    selectedSeasonalChallenges[season] = [...chosen];
    recordSeasonalEventYear(season);
    safeLocalStorageWrite(SEASON_CHALLENGE_STORAGE_KEY, JSON.stringify(selectedSeasonalChallenges));
    renderHeroEvent(event, hero);
    panel.querySelector('[data-season-challenge="' + index + '"]')?.focus();
  }));
  panel.querySelectorAll('[data-season-complete]').forEach(input => input.addEventListener('change', () => {
    const index = Number(input.dataset.seasonComplete);
    const challenge = SEASONAL_CHALLENGES[season][index];
    const done = new Set(seasonalCompletions[season] || []);
    if (input.checked) done.add(challenge); else done.delete(challenge);
    seasonalCompletions[season] = [...done];
    recordSeasonalEventYear(season);
    safeLocalStorageWrite(SEASON_COMPLETION_STORAGE_KEY, JSON.stringify(seasonalCompletions));
    renderHeroEvent(event, hero);
    panel.querySelector('[data-season-complete="' + index + '"]')?.focus();
  }));
}

function updateHomeFeatureRow() {
  const row = document.getElementById('homeFeatureRow');
  if (row) row.hidden = !row.querySelector('.wrapped-home-card, .observance-home-slot:not([hidden])');
}

let observanceDate = '';
let observanceIndex = 0;
function renderSeasonalDecoration() {
  const container = document.getElementById('observanceHomeSlot');
  if (!container) return;
  const date = getBudapestIsoDate();
  if (date !== observanceDate) { observanceDate = date; observanceIndex = 0; }
  const events = getEventsForDate(date, eventPreferences);
  const wrappedCard = document.querySelector('.wrapped-home-card');
  if (wrappedCard) wrappedCard.hidden = false;
  if (!events.length) { container.innerHTML = ''; container.hidden = true; updateHomeFeatureRow(); return; }
  observanceIndex = Math.min(observanceIndex, events.length - 1);
  const event = events[observanceIndex];
  if (wrappedCard) wrappedCard.hidden = event.id === 'kinai-ujev' || event.id === 'szuletesnapom';
  const wrappedYear = getActiveWrappedYear(date);
  container.hidden = false;
  updateHomeFeatureRow();
  const personal = event.category === 'personal_event';
  container.innerHTML = `<article class="seasonal-summary-card observance-card${personal ? ' observance-birthday' : event.yearLabel ? ' observance-chinese' : ''}"${personal || event.yearLabel ? ` style="--observance-background:url('${escapeHtml(event.illustration)}')"` : ''}${!personal && event.yearLabel && wrappedYear != null ? ' role="button" tabindex="0" aria-label="Kínai újév – Wrapped megnyitása" data-chinese-open-wrapped' : ''}>
    ${personal || event.yearLabel ? '' : `<img class="observance-art" src="${escapeHtml(event.illustration)}" alt="${escapeHtml(event.alt)}" decoding="async">`}
    <div class="observance-details"><h3>${escapeHtml(event.title)}</h3>
    ${event.yearLabel ? `<p>${escapeHtml(event.yearLabel)}</p>` : ''}
    ${events.length > 1 ? `<div class="observance-nav"><button type="button" data-observance-step="-1" aria-label="Előző jeles nap">←</button><span>${observanceIndex + 1} / ${events.length}</span><button type="button" data-observance-step="1" aria-label="Következő jeles nap">→</button></div>` : ''}</div>
    </article>`;
  const chineseCard = container.querySelector('[data-chinese-open-wrapped]');
  chineseCard?.addEventListener('click', event => { if (!event.target.closest('button')) openYearWrapped('wrapped'); });
  chineseCard?.addEventListener('keydown', event => {
    if (event.target === chineseCard && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault(); openYearWrapped('wrapped');
    }
  });
  container.querySelectorAll('[data-observance-step]').forEach(button => button.addEventListener('click', () => {
    observanceIndex = (observanceIndex + Number(button.dataset.observanceStep) + events.length) % events.length;
    renderSeasonalDecoration();
    container.querySelector('[data-observance-step="' + button.dataset.observanceStep + '"]')?.focus();
  }));
}

function renderSeasonalDashboard() {
  const dashboard = document.getElementById('seasonalDashboard');
  if (!dashboard) return;
  const today = getBudapestIsoDate();
  const event = getSeasonEventForDate(today);
  dashboard.hidden = false;
  const currentReads = books.filter(book => book.status === 'olvasom');
  const recent = books.filter(book => book.status === 'elolvasva').slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 4);
  const year = Number(getBudapestIsoDate().slice(0, 4));
  const planned = books.filter(book => book.plannedMonth != null && Number(book.plannedYear) === year && book.status !== 'kivansaglista');
  const plannedNotOwned = books.filter(book => book.plannedMonth != null && Number(book.plannedYear) === year && (book.status === 'kivansaglista' || (book.status === 'eves_terv' && book.fromTbr)));
  const bookThumb = (book, className = '') => book.coverUrl
    ? `<img class="${className}" src="${escapeHtml(book.coverUrl)}" alt="${escapeHtml(book.title)} borító" loading="lazy" decoding="async">`
    : `<span class="dashboard-cover-fallback ${className}">${escapeHtml((book.title || '?').slice(0, 1).toLocaleUpperCase('hu-HU'))}</span>`;
  dashboard.innerHTML = `
    <div class="seasonal-dashboard-grid">
      <article class="seasonal-summary-card reading-now-card"><div class="seasonal-card-heading"><span class="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M12 2.5 14.94 8.46 21.52 9.42 16.76 14.06 17.88 20.62 12 17.52 6.12 20.62 7.24 14.06 2.48 9.42 9.06 8.46Z" fill="currentColor"/></svg></span><div><p class="seasonal-card-label">MOST OLVASOM · ${currentReads.length} KÖNYV</p><h3>Éppen olvasott könyveid</h3></div></div>${currentReads.length ? `<div class="dashboard-current-books">${currentReads.map(book => { const progress = book.pages ? Math.max(0, Math.min(100, Math.round((Number(book.pagesRead) || 0) / book.pages * 100))) : 0; return `<div class="dashboard-current-book">${bookThumb(book)}<div><strong>${bookTitleButton(book)}</strong><small>${escapeHtml(book.author || 'Szerző nélkül')}</small><div class="reading-progress-track"><i style="width:${progress}%"></i></div><small>${progress}% ${book.pagesRead || 0}${book.pages ? ` / ${book.pages} oldal` : ' kész'}</small></div></div>`; }).join('')}</div>` : '<p class="seasonal-empty-copy">Válassz egy könyvet az olvasás folytatásához.</p>'}</article>
      <article class="seasonal-summary-card seasonal-goal-card"><div class="seasonal-card-heading"><span class="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M12 2.5 14.94 8.46 21.52 9.42 16.76 14.06 17.88 20.62 12 17.52 6.12 20.62 7.24 14.06 2.48 9.42 9.06 8.46Z" fill="currentColor"/></svg></span><div><p class="seasonal-card-label">ÉVES TERVED</p><h3>${year} olvasási célja</h3></div></div><strong class="seasonal-goal-count">${planned.length}</strong><p>${planned.length ? `könyv szerepel az idei tervedben.` : 'Még nincs könyv az idei tervedben.'}</p><a href="#planView" class="seasonal-card-link" data-open-plan>Az éves terv megnyitása →</a><div class="planned-not-owned"><strong>${plannedNotOwned.length}</strong> még nincs meg${plannedNotOwned.length ? `<div class="planned-not-owned-covers" tabindex="0" aria-label="Még nincs meg – könyvborítók">${plannedNotOwned.map(book => `<div title="${escapeHtml(book.title)}">${bookThumb(book)}</div>`).join('')}</div>` : ''}</div></article>
      <article class="seasonal-summary-card seasonal-recent-card"><div class="seasonal-card-heading"><span class="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M12 2.5 14.94 8.46 21.52 9.42 16.76 14.06 17.88 20.62 12 17.52 6.12 20.62 7.24 14.06 2.48 9.42 9.06 8.46Z" fill="currentColor"/></svg></span><div><h3>Legutóbb elolvasott könyvek</h3></div></div>${recent.length ? `<div class="dashboard-recent-books">${recent.map(book => `<div>${bookThumb(book)}<span>${bookTitleButton(book)}</span></div>`).join('')}</div>` : '<p class="seasonal-empty-copy">Nincs elolvasott könyv.</p>'}</article>
      <div class="home-feature-row" id="homeFeatureRow" hidden>
      ${getActiveWrappedYear(getLocalIsoDate(new Date(), wrappedTimeZone)) != null ? `<article class="seasonal-summary-card wrapped-home-card"><div class="seasonal-card-heading"><span class="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M12 2.5 14.94 8.46 21.52 9.42 16.76 14.06 17.88 20.62 12 17.52 6.12 20.62 7.24 14.06 2.48 9.42 9.06 8.46Z" fill="currentColor"/></svg></span><div><h3>${getActiveWrappedYear(getLocalIsoDate(new Date(), wrappedTimeZone))} Wrapped</h3></div></div><button type="button" class="tab wrapped-home-tab" data-open-wrapped>Megnyitás →</button></article>` : ''}
      <div id="observanceHomeSlot" class="observance-home-slot" hidden></div>
      </div>
    </div>`;
  renderSeasonalDecoration();
  dashboard.querySelector('[data-open-wrapped]')?.addEventListener('click', () => openYearWrapped('wrapped'));
  dashboard.querySelector('[data-open-plan]')?.addEventListener('click', event => {
    event.preventDefault();
    document.getElementById('toggleListBtn').click();
    document.querySelector('[data-filter="eves_terv"]')?.click();
    document.getElementById('listSectionBody').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function renderSettingsPreferences() {
  renderSeasonThemeOptions();
  document.querySelectorAll('[data-event-preference]').forEach(input => { input.checked = eventPreferences[input.dataset.eventPreference] !== false; });
}

document.getElementById('settingsOpenBtn')?.addEventListener('click', () => {
  renderSettingsPreferences();
  document.getElementById('settingsModal').hidden = false;
  document.body.classList.add('settings-open');
  document.getElementById('settingsTitle').focus?.();
});
document.querySelectorAll('[data-settings-close]').forEach(button => button.addEventListener('click', () => {
  document.getElementById('settingsModal').hidden = true;
  document.body.classList.remove('settings-open');
}));
document.getElementById('seasonResetBtn')?.addEventListener('click', resetSeasonToAutomatic);
document.querySelectorAll('[data-event-preference]').forEach(input => input.addEventListener('change', () => {
  eventPreferences[input.dataset.eventPreference] = input.checked;
  safeLocalStorageWrite(EVENT_PREFERENCES_STORAGE_KEY, JSON.stringify(eventPreferences));
  renderActivity();
  renderSeasonalDashboard();
  renderSeasonalDecoration();
}));

async function loadWrappedProfileAndRows() {
  if (!currentUser) return;
  wrappedTimeZone = 'Europe/Budapest';
  try { await yearWrappedService.refreshCurrentYearWrapped(); }
  catch (error) { console.info('Year Wrapped server refresh is not available until its database update is applied.', error); }
  try { wrappedRows = await yearWrappedService.listYearWrapped(currentUser.id); }
  catch (error) { wrappedRows = []; console.info('Year Wrapped storage is not available until its database update is applied.', error); }
  renderYearWrappedTabs();
}

/* ============ UTIL ============ */
function spineColor(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) { hash = id.charCodeAt(i) + ((hash << 5) - hash); }
  const palette = [mix('#333333', '#000000', 0.1), mix('#333333', '#ffffff', 0.15)];
  return palette[Math.abs(hash) % palette.length];
}
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}
function formatDate(d) {
  try { return new Date(d).toLocaleDateString('hu-HU', { year: 'numeric', month: 'short', day: 'numeric' }); }
  catch (e) { return d; }
}
function getYear(dateStr) {
  if (!dateStr) return null;
  const y = new Date(dateStr).getFullYear();
  return isNaN(y) ? null : y;
}
function daysInMonth(year, month) { return new Date(year, month, 0).getDate(); }
function pad2(n) { return String(n).padStart(2, '0'); }

async function mapWithConcurrencyLimit(items, limit, fn) {
  const results = [];
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current], current);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
  return results;
}

/* ============ DATA LOADING (Supabase) ============ */
async function loadBooksAndLog() {
  if (!currentUser) return;
  loadChallengeEdits();

  try {
    books = await bookService.listBooks(currentUser.id);
  } catch (e) {
    console.error(e);
    showToast('Nem sikerült betölteni a könyveket. Ellenőrizd az internetkapcsolatot.', 'error');
    books = [];
  }

  const coverUrlsPromise = mapWithConcurrencyLimit(books, 5, async (b) => {
    b.coverUrl = b.coverPath ? await coverService.getCoverUrl(b.coverPath) : null;
  });

  const readingLogTask = logService.loadReadingLog(currentUser.id).then((result) => {
    readingLog = result.log;
    readingLogMeta = result.meta;
  }).catch((e) => {
    console.error(e);
    showToast('Nem sikerült betölteni az olvasási naplót.', 'error');
    readingLog = {};
    readingLogMeta = {};
  });

  const challengeStateTask = challengeService.loadChallengeState(currentUser.id).then((result) => {
    challengeState = result;
  }).catch((e) => {
    console.error(e);
    challengeState = {};
  });

  const customChallengesTask = challengeService.loadCustomChallenges(currentUser.id).then((result) => {
    customChallenges = result;
  }).catch((e) => {
    console.error(e);
    customChallenges = [];
  });

  await Promise.all([readingLogTask, challengeStateTask, customChallengesTask]);
  render();
  coverUrlsPromise.then(render).catch((e) => console.error('Nem sikerült betölteni néhány borítókép URL-jét:', e));
}

async function deleteBook(id) {
  const book = books.find(b => b.id === id);
  books = books.filter(b => b.id !== id);
  render();
  try {
    if (book && book.coverPath) await coverService.deleteCover(book.coverPath);
    await bookService.deleteBookRow(id);
    showToast('A könyv törölve.', 'success');
  } catch (e) {
    console.error(e);
    showToast('Nem sikerült törölni a könyvet. Ellenőrizd az internetkapcsolatot.', 'error');
    await loadBooksAndLog();
  }
}

/* ============ IMAGE HANDLING ============ */
document.getElementById('f-image').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  const preview = document.getElementById('f-image-preview');
  if (!file) { pendingImageBlob = null; preview.style.display = 'none'; return; }
  try {
    pendingImageBlob = await coverService.resizeImageToBlob(file);
    if (pendingImagePreviewUrl) URL.revokeObjectURL(pendingImagePreviewUrl);
    pendingImagePreviewUrl = URL.createObjectURL(pendingImageBlob);
    preview.src = pendingImagePreviewUrl;
    preview.style.display = 'block';
  } catch (err) {
    console.error(err);
    showToast('Nem sikerült feldolgozni a képet.', 'error');
  }
});

/* ============ ADD BOOK FORM ============ */
document.getElementById('f-status').addEventListener('change', () => syncStatusDetails());
document.getElementById('f-status-detail').addEventListener('change', updateStatusDependentFields);
document.getElementById('f-date').addEventListener('input', (event) => {
  const input = event.currentTarget;
  const digitsBeforeCursor = input.value.slice(0, input.selectionStart ?? input.value.length).replace(/\D/g, '').length;
  const digits = input.value.replace(/\D/g, '').slice(0, 8);
  let formatted = digits.slice(0, 4);
  if (digits.length > 4) formatted += `-${digits.slice(4, 6)}`;
  if (digits.length > 6) formatted += `-${digits.slice(6, 8)}`;
  input.value = formatted;
  const cursor = Math.min(formatted.length, digitsBeforeCursor + (digitsBeforeCursor >= 4 ? 1 : 0) + (digitsBeforeCursor >= 6 ? 1 : 0));
  input.setSelectionRange(cursor, cursor);
});

function populatePlanMonthSelect() {
  const sel = document.getElementById('f-planmonth');
  sel.innerHTML = MONTH_NAMES.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
}
function populateGenreChecks() {
  const wrap = document.getElementById('genreChecks');
  wrap.innerHTML = GENRES.map(g => `<label class="genre-check"><input type="checkbox" value="${g}"> ${g}</label>`).join('');
}

function renderSeriesTags() {
  const wrap = document.getElementById('seriesTags');
  wrap.innerHTML = pendingSeries.map((s, i) => `
    <span class="series-tag">${escapeHtml(formatSeriesEntry(s))}<button type="button" data-remove-series="${i}" aria-label="Sorozat eltávolítása">×</button></span>
  `).join('');
  wrap.querySelectorAll('[data-remove-series]').forEach(btn => {
    btn.addEventListener('click', () => {
      pendingSeries.splice(parseInt(btn.dataset.removeSeries), 1);
      renderSeriesTags();
    });
  });
}

let pendingAuthors = [];
function renderAuthorTags() {
  const wrap = document.getElementById('authorTags');
  wrap.innerHTML = pendingAuthors.map((name, i) => `<span class="series-tag">${escapeHtml(name)}<button type="button" data-remove-author="${i}" aria-label="Szerző eltávolítása">×</button></span>`).join('');
  wrap.querySelectorAll('[data-remove-author]').forEach(button => button.addEventListener('click', () => {
    pendingAuthors.splice(Number(button.dataset.removeAuthor), 1);
    renderAuthorTags();
  }));
}
function commitAuthorInput() {
  const input = document.getElementById('f-author');
  const name = input.value.trim().replace(/\s+/g, ' ');
  if (name && !pendingAuthors.some(a => a.toLocaleLowerCase('hu-HU') === name.toLocaleLowerCase('hu-HU'))) {
    pendingAuthors.push(name);
    renderAuthorTags();
  }
  input.value = '';
}
document.getElementById('addAuthorBtn').addEventListener('click', () => {
  commitAuthorInput();
  document.getElementById('f-author').focus();
});
document.getElementById('f-author').addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); commitAuthorInput(); }
});

function commitSeriesInputs(showEmptyError = false) {
  const nameInput = document.getElementById('f-series-input');
  const numberInput = document.getElementById('f-series-number');
  const name = nameInput.value.trim();
  const numberValue = numberInput.value.trim();
  const normalizedNumber = numberValue.replace(',', '.');
  const number = numberValue ? Number(normalizedNumber) : null;
  if (!name && !numberValue) {
    if (showEmptyError) { showToast('Add meg a sorozat nevét.', 'error'); nameInput.focus(); return false; }
    return true;
  }
  if (!name) { showToast('Add meg a sorozat nevét.', 'error'); nameInput.focus(); return false; }
  if (numberValue && (!/^\d+(?:\.\d+)?$/.test(normalizedNumber) || !Number.isFinite(number) || number < 0)) {
    showToast('A sorszám 0 vagy annál nagyobb szám legyen.', 'error'); numberInput.focus(); return false;
  }
  const value = number !== null ? `${name} ${formatSeriesNumber(number)}.` : name;
  const duplicate = pendingSeries.some(item => {
    const parsed = parseSeriesEntry(item);
    return seriesNameKey(parsed.name) === seriesNameKey(name) && parsed.number === number;
  });
  if (!duplicate) {
    pendingSeries.push(value);
    renderSeriesTags();
  }
  nameInput.value = '';
  numberInput.value = '';
  return true;
}
document.getElementById('addSeriesBtn').addEventListener('click', () => {
  if (commitSeriesInputs(true)) document.getElementById('f-series-input').focus();
});
document.getElementById('f-series-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); document.getElementById('addSeriesBtn').click(); }
});
document.getElementById('f-series-number').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); document.getElementById('addSeriesBtn').click(); }
});

let editingId = null;
let editingCoverPath = null;
let pendingSeries = [];

function resetAddForm() {
  document.getElementById('f-title').value = '';
  document.getElementById('f-author').value = '';
  pendingAuthors = [];
  renderAuthorTags();
  document.getElementById('f-pages').value = '';
  document.getElementById('f-rating').value = '0';
  document.getElementById('f-date').value = '';
  document.getElementById('f-status').value = 'meglévő';
  syncStatusDetails('meglévő');
  document.getElementById('f-pagesread').value = '';
  document.getElementById('f-planyear').value = '';
  document.getElementById('f-image').value = '';
  document.getElementById('f-series-input').value = '';
  document.getElementById('f-series-number').value = '';
  document.getElementById('f-image-preview').style.display = 'none';
  document.querySelectorAll('#genreChecks input:checked').forEach(c => c.checked = false);
  document.getElementById('olvasomFields').style.display = 'none';
  document.getElementById('planFields').style.display = 'none';
  if (pendingImagePreviewUrl) { URL.revokeObjectURL(pendingImagePreviewUrl); pendingImagePreviewUrl = null; }
  pendingImageBlob = null;
  pendingSeries = [];
  renderSeriesTags();
  editingId = null;
  editingCoverPath = null;
  document.getElementById('addBtn').textContent = 'Hozzáadás a naplóhoz';
  document.getElementById('addSectionHeading').textContent = 'Új könyv hozzáadása';
  document.getElementById('cancelEditBtn').style.display = 'none';
  setAddBookFormOpen(false);
}

function setAddBookFormOpen(isOpen) {
  const section = document.getElementById('addBookSection');
  section.style.display = isOpen ? 'block' : 'none';
  document.getElementById('toggleAddBookBtn').textContent = isOpen ? '✕ Bezárás' : '+ Új könyv hozzáadása';
}

document.getElementById('toggleAddBookBtn').addEventListener('click', () => {
  const section = document.getElementById('addBookSection');
  const isOpen = section.style.display !== 'none';
  setAddBookFormOpen(!isOpen);
  if (!isOpen) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

function startEditBook(id) {
  const b = books.find(x => x.id === id);
  if (!b) return;
  editingId = id;
  editingCoverPath = b.coverPath || null;
  document.getElementById('f-title').value = b.title || '';
  document.getElementById('f-author').value = '';
  pendingAuthors = splitBookAuthors(b.author);
  renderAuthorTags();
  document.getElementById('f-pages').value = b.pages || '';
  const statusChoice = selectionFromBook(b);
  document.getElementById('f-status').value = statusChoice.category;
  syncStatusDetails(statusChoice.detail);
  document.getElementById('f-rating').value = b.rating || 0;
  document.getElementById('f-date').value = b.date || '';
  document.getElementById('f-pagesread').value = b.pagesRead || '';
  document.getElementById('f-planmonth').value = b.plannedMonth || 1;
  document.getElementById('f-planyear').value = b.plannedYear || '';
  document.querySelectorAll('#genreChecks input').forEach(c => { c.checked = Array.isArray(b.genres) && b.genres.includes(c.value); });
  pendingImageBlob = null;
  pendingSeries = Array.isArray(b.series) ? b.series.slice() : [];
  renderSeriesTags();
  const preview = document.getElementById('f-image-preview');
  if (b.coverUrl) { preview.src = b.coverUrl; preview.style.display = 'block'; }
  else { preview.style.display = 'none'; }
  updateStatusDependentFields();
  document.getElementById('addBtn').textContent = 'Módosítások mentése';
  document.getElementById('addSectionHeading').textContent = 'Könyv szerkesztése';
  setAddBookFormOpen(true);
  document.getElementById('cancelEditBtn').style.display = 'inline-block';
  document.querySelector('.add-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function bookTitleButton(book) {
  const id = book.id || book.bookId;
  if (!id) return escapeHtml(book.title);
  return `<button type="button" class="book-title-link" data-open-book="${escapeHtml(String(id))}">${escapeHtml(book.title)}</button>`;
}
function findCurrentBook(title, author = '') {
  const normalize = value => String(value || '').trim().toLocaleLowerCase('hu-HU').replace(/\s+/g, ' ');
  const matches = books.filter(book => normalize(book.title) === normalize(title) && (!author || normalize(book.author) === normalize(author)));
  return matches.length === 1 ? matches[0] : null;
}
function wrappedBookTitle(title, author = '') {
  const book = findCurrentBook(title, author);
  return book ? bookTitleButton(book) : escapeHtml(title);
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-open-book]');
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  if (button.closest('#yearWrappedScreen')) closeYearWrapped();
  startEditBook(button.dataset.openBook);
});
document.getElementById('cancelEditBtn').addEventListener('click', resetAddForm);

async function addBook() {
  const title = document.getElementById('f-title').value.trim();
  commitAuthorInput();
  const author = pendingAuthors.join('; ');
  const pages = parseInt(document.getElementById('f-pages').value) || 0;
  const statusSelection = selectedStatusForBookForm();
  const status = storedStatusFromSelection(statusSelection);
  const rating = parseInt(document.getElementById('f-rating').value) || 0;
  const date = document.getElementById('f-date').value;
  const note = editingId ? (books.find(b => b.id === editingId)?.note || '') : '';
  const pagesRead = parseInt(document.getElementById('f-pagesread').value) || 0;
  const plannedMonth = parseInt(document.getElementById('f-planmonth').value) || null;
  const plannedYear = parseInt(document.getElementById('f-planyear').value) || new Date().getFullYear();
  const genres = Array.from(document.querySelectorAll('#genreChecks input:checked')).map(c => c.value);

  if (!title) { showToast('Add meg legalább a könyv címét.', 'error'); return; }
  const normalizeBookIdentity = value => (value || '').normalize('NFC').trim().toLocaleLowerCase('hu-HU').replace(/\s+/g, ' ');
  const normalizedTitle = normalizeBookIdentity(title);
  const normalizedAuthor = authorIdentity(author);
  const duplicate = books.find(book => book.id !== editingId
    && normalizeBookIdentity(book.title) === normalizedTitle
    && authorIdentity(book.author) === normalizedAuthor);
  if (duplicate) {
    showToast(`Ez a könyv már szerepel a naplódban: „${duplicate.title}”${duplicate.author ? ` – ${duplicate.author}` : ''}.`, 'error');
    return;
  }
  if (!commitSeriesInputs()) return;
  const series = pendingSeries.slice();
  if (date) {
    const parsedDate = new Date(`${date}T00:00:00`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || localDateString(parsedDate) !== date) {
      showToast('A dátum formátuma ÉÉÉÉ-HH-NN legyen, például 2026-05-18.', 'error');
      return;
    }
  }
  if (!currentUser) { showToast('Nincs bejelentkezve felhasználó.', 'error'); return; }

  const fromTbrValue = ['kivansaglista', 'eves_terv_kivansaglista'].includes(statusSelection);

  const existingBook = editingId ? books.find(b => b.id === editingId) : null;
  // Keep the plan assignment while a planned book moves through reading and completion.
  const keepPlan = ['meglévő', 'olvasom', 'elolvasva'].includes(status)
    && existingBook?.plannedMonth != null
    && existingBook?.plannedYear != null;
  const fields = {
    title, author, pages, status, rating, date, note, genres, series,
    fromTbr: fromTbrValue,
    pagesRead: status === 'olvasom' ? pagesRead : 0,
    startDate: existingBook?.startDate || (status === 'olvasom' && pagesRead > 0 ? getBudapestIsoDate() : null),
    plannedMonth: status === 'eves_terv' ? plannedMonth : (keepPlan ? existingBook.plannedMonth : null),
    plannedYear: status === 'eves_terv' ? plannedYear : (keepPlan ? existingBook.plannedYear : null)
  };

  const addBtn = document.getElementById('addBtn');
  const originalLabel = addBtn.textContent;
  addBtn.disabled = true;
  addBtn.textContent = 'Mentés...';

  try {
    if (editingId) {
      let coverPath = editingCoverPath;
      if (pendingImageBlob) coverPath = await coverService.uploadCover(currentUser.id, editingId, pendingImageBlob);
      const updated = await bookService.updateBook(editingId, { ...fields, coverPath }, currentUser.id);
      updated.coverUrl = coverPath ? await coverService.getCoverUrl(coverPath) : null;
      const idx = books.findIndex(b => b.id === editingId);
      if (idx > -1) books[idx] = updated;
      showToast('A könyv módosításai elmentve.', 'success');
    } else {
      const inserted = await bookService.insertBook({ ...fields, coverPath: null }, currentUser.id);
      if (pendingImageBlob) {
        const path = await coverService.uploadCover(currentUser.id, inserted.id, pendingImageBlob);
        const updated = await bookService.updateBook(inserted.id, { ...fields, coverPath: path }, currentUser.id);
        updated.coverUrl = await coverService.getCoverUrl(path);
        books.unshift(updated);
      } else {
        inserted.coverUrl = null;
        books.unshift(inserted);
      }
      showToast('A könyv mentése sikerült.', 'success');
    }
    resetAddForm();
    render();
  } catch (e) {
    console.error(e);
    const reason = e && typeof e.message === 'string' ? e.message : 'Ellenőrizd az internetkapcsolatot.';
    showToast(`Nem sikerült menteni a könyvet: ${reason}`, 'error');
  } finally {
    addBtn.disabled = false;
    if (addBtn.textContent === 'Mentés...') addBtn.textContent = originalLabel;
  }
}
document.getElementById('addBtn').addEventListener('click', addBook);

/* ============ RENDER: STATS ============ */
function renderStats() {
  const remaining = books.filter(b => b.status === 'meglévő' || b.status === 'tervezem' || b.status === 'olvasom').length;
  const read = books.filter(b => b.status === 'elolvasva');
  const totalPages = read.reduce((s, b) => s + (b.pages || 0), 0);
  document.getElementById('statTotal').textContent = remaining;
  document.getElementById('statRead').textContent = read.length;
  document.getElementById('statPages').textContent = totalPages.toLocaleString('hu-HU');
}

let currentStatsYear = new Date().getFullYear();

function populateStatsYearFilter() {
  const sel = document.getElementById('statsYearFilter');
  const now = new Date().getFullYear();
  const bookYears = books.map(b => getYear(b.date)).filter(y => y !== null);
  const rangeYears = [];
  for (let y = now - 5; y <= now + 1; y++) rangeYears.push(y);
  const years = [...new Set([...rangeYears, ...bookYears])].sort((a, b) => b - a);
  sel.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
  sel.value = currentStatsYear;
}

function renderStatsYear() {
  const read = books.filter(b => b.status === 'elolvasva' && getYear(b.date) === currentStatsYear);
  const totalPages = read.reduce((s, b) => s + (b.pages || 0), 0);
  document.getElementById('statYearRead').textContent = read.length;
  document.getElementById('statYearPages').textContent = totalPages.toLocaleString('hu-HU');
}

document.getElementById('statsYearFilter').addEventListener('change', (e) => {
  currentStatsYear = parseInt(e.target.value);
  renderStatsYear();
});

/* ============ RENDER: ACTIVITY (havi olvasáskövető) ============ */
function populateMonthFilter() {
  const sel = document.getElementById('monthFilter');
  if (sel.options.length === 0) {
    sel.innerHTML = MONTH_NAMES.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
    sel.value = currentActivityMonth;
  }
}
function populateActivityYearFilter() {
  const sel = document.getElementById('activityYearFilter');
  const now = new Date().getFullYear();
  const bookYears = books.map(b => getYear(b.date)).filter(y => y !== null);
  const logYears = Object.keys(readingLog).map(d => parseInt(d.slice(0, 4)));
  const rangeYears = [];
  for (let y = now - 5; y <= now + 1; y++) rangeYears.push(y);
  const years = [...new Set([...rangeYears, ...bookYears, ...logYears])].sort((a, b) => b - a);
  sel.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
  sel.value = currentActivityYear;
}
function activityYear() { return currentActivityYear; }
function classifyPages(p) {
  if (p >= 71) return 'dark';
  if (p >= 36) return 'mid';
  return 'light';
}

function renderActivity() {
  const grid = document.getElementById('activityGrid');
  const year = activityYear();
  const month = currentActivityMonth;
  const numDays = daysInMonth(year, month);
  let html = '';
  for (let d = 1; d <= numDays; d++) {
    const dateStr = `${year}-${pad2(month)}-${pad2(d)}`;
    const pages = readingLog[dateStr];
    let cls = '';
    if (pages !== undefined && pages !== null) cls = classifyPages(pages);
    html += `<div class="activity-day ${cls}" data-date="${dateStr}" title="${d}. nap${pages !== undefined ? ' — ' + pages + ' oldal' : ''}">${d}</div>`;
  }
  grid.innerHTML = html;
}

function closeActivityPopover() {
  const existing = document.getElementById('activityPopover');
  if (existing) existing.remove();
}
function openActivityPopover(dayEl) {
  closeActivityPopover();
  const date = dayEl.dataset.date;
  const existingPages = readingLog[date];
  const rect = dayEl.getBoundingClientRect();
  const pop = document.createElement('div');
  pop.className = 'activity-popover';
  pop.id = 'activityPopover';
  const existingMeta = readingLogMeta[date] || {};
  pop.innerHTML = `
    <div class="pop-date">${date}</div>
    <label class="pop-field-label" for="popPagesInput">Hány oldalt olvastál?</label>
    <input type="number" min="0" id="popPagesInput" placeholder="Oldalszám" value="${existingPages !== undefined ? existingPages : ''}">
    <label class="pop-field-label" for="popMinutesInput">Hány percig olvastál? (opcionális)</label>
    <input type="number" min="0" id="popMinutesInput" placeholder="Perc" value="${existingMeta.durationMinutes || ''}">
    <div class="pop-row">
      <button class="primary" id="popSaveBtn">Mentés</button>
      <button id="popDeleteBtn">Törlés</button>
    </div>
  `;
  document.body.appendChild(pop);
  const topBelow = rect.bottom + 8;
  const top = topBelow + pop.offsetHeight <= window.innerHeight - 8
    ? topBelow
    : Math.max(8, rect.top - pop.offsetHeight - 8);
  const left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, rect.left));
  pop.style.top = top + 'px';
  pop.style.left = left + 'px';

  const deleteEntry = async () => {
    const previousPages = readingLog[date];
    const previousMeta = readingLogMeta[date];
    delete readingLog[date];
    delete readingLogMeta[date];
    renderActivity();
    try {
      await logService.deleteReadingLogEntry(currentUser.id, date);
    } catch (e) {
      console.error(e);
      if (previousPages !== undefined) readingLog[date] = previousPages;
      if (previousMeta !== undefined) readingLogMeta[date] = previousMeta;
      renderActivity();
      showToast('Nem sikerült törölni a bejegyzést.', 'error');
    }
    closeActivityPopover();
  };

  document.getElementById('popSaveBtn').addEventListener('click', async () => {
    const pagesInput = document.getElementById('popPagesInput').value.trim();
    if (pagesInput === '') {
      await deleteEntry();
      return;
    }
    const val = parseInt(pagesInput, 10);
    const minutesVal = parseInt(document.getElementById('popMinutesInput').value);
    const durationMinutes = isNaN(minutesVal) ? 0 : minutesVal;
    if (!isNaN(val) && val >= 0) {
      readingLog[date] = val;
      const isEvening = !!existingMeta.isEvening;
      readingLogMeta[date] = { ...existingMeta, isEvening, durationMinutes };
      renderActivity();
      try { await logService.upsertReadingLogEntry(currentUser.id, date, val, { isEvening, durationMinutes }); }
      catch (e) { console.error(e); showToast('Nem sikerült menteni az olvasott oldalszámot.', 'error'); }
    }
    closeActivityPopover();
  });

  document.getElementById('popDeleteBtn').addEventListener('click', async () => {
    await deleteEntry();
  });
  setTimeout(() => {
    document.addEventListener('click', function outsideClick(e) {
      if (!pop.contains(e.target) && e.target !== dayEl) {
        closeActivityPopover();
        document.removeEventListener('click', outsideClick);
      }
    });
  }, 0);
}
document.getElementById('activityGrid').addEventListener('click', (e) => {
  const day = e.target.closest('.activity-day');
  if (day) openActivityPopover(day);
});
document.getElementById('activityYearFilter').addEventListener('change', (e) => {
  currentActivityYear = parseInt(e.target.value);
  renderActivity();
});
document.getElementById('monthFilter').addEventListener('change', (e) => {
  currentActivityMonth = parseInt(e.target.value);
  renderActivity();
});

/* ============ RENDER: ÉV / MŰFAJ SZŰRŐK ============ */
function populateYearFilter() {
  const select = document.getElementById('yearFilter');
  const years = [...new Set([
    ...books.map(b => getYear(b.date)).filter(y => y !== null),
    ...books.map(b => b.plannedYear).filter(y => y != null)
  ])].sort((a, b) => b - a);
  const prevValue = currentYearFilter;
  select.innerHTML = '<option value="mind">Minden év</option>' + years.map(y => `<option value="${y}">${y}</option>`).join('');
  if (years.includes(parseInt(prevValue))) select.value = prevValue;
  else { currentYearFilter = 'mind'; select.value = 'mind'; }
}
document.getElementById('yearFilter').addEventListener('change', (e) => {
  currentYearFilter = e.target.value;
  renderActivity();
  renderList();
  renderShelf();
  renderPlanView();
});
function populateGenreFilter() {
  const select = document.getElementById('genreFilter');
  if (select.options.length <= 1) {
    select.innerHTML = '<option value="mind">Minden műfaj</option>' + GENRES.map(g => `<option value="${g}">${g}</option>`).join('');
  }
}
document.getElementById('genreFilter').addEventListener('change', (e) => {
  currentGenreFilter = e.target.value;
  renderList();
});

/* ============ RENDER: POLC ============ */
function showBooksForSeries(seriesName) {
  currentSeriesFilter = seriesName;
  currentFilter = 'mind';
  currentYearFilter = 'mind';
  currentGenreFilter = 'mind';
  document.getElementById('yearFilter').value = 'mind';
  document.getElementById('genreFilter').value = 'mind';
  document.querySelectorAll('#tabs .tab').forEach(tab => tab.classList.toggle('active', tab.dataset.filter === 'mind'));
  const listBody = document.getElementById('listSectionBody');
  listBody.classList.remove('collapsed');
  document.getElementById('toggleListLabel').textContent = 'Könyveim elrejtése';
  document.getElementById('toggleListArrow').textContent = '▲';
  updateTabViews();
  document.getElementById('toggleListBtn').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderShelf() {
  const shelfBooks = books.filter(isOwnedShelfBook);
  // Normál nézetben a kívánságlista nem része a polcnak; kereséskor viszont
  // az összes mentett könyvet meg kell találni.
  let read = shelfSearchQuery ? books.slice() : shelfBooks;
  // Kereséskor a teljes saját könyvállományból keressünk, ne csak az éppen
  // kiválasztott év polcán szereplő könyvek között.
  if (!shelfSearchQuery && currentYearFilter !== 'mind') {
    read = read.filter(b => b.status === 'eves_terv'
      ? (!b.fromTbr || b.plannedYear === parseInt(currentYearFilter))
      : b.status !== 'elolvasva' || getYear(b.date) === parseInt(currentYearFilter));
  }
  if (shelfSearchQuery) {
    const queryParts = shelfSearchQuery.normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(Boolean);
    read = read.filter(b => {
      const searchable = `${b.title || ''} ${b.author || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('hu-HU').replace(/\s+/g, ' ');
      const words = searchable.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      return queryParts.every(part => searchable.includes(part) || words.some(word => {
        const prefixLength = Math.min(4, part.length, word.length);
        return prefixLength >= 4 && word.startsWith(part.slice(0, prefixLength));
      }));
    });
  }

  const shelf = document.getElementById('shelf');
  if (!read.length) {
    shelf.innerHTML = '<div class="shelf-empty">Nincs megjeleníthető könyv ezen a polcon.</div>';
    return;
  }

  const renderBook = b => {
    const cover = b.coverUrl
      ? `<img src="${b.coverUrl}" alt="${escapeHtml(b.title)} borító" loading="lazy" decoding="async">`
      : `<span class="shelf-cover-fallback">${escapeHtml((b.title || '?').trim().charAt(0).toUpperCase())}</span>`;
    const rating = Number(b.rating) || 0;
    const stars = [1, 2, 3, 4, 5].map(i =>
      `<span class="shelf-star ${i <= rating ? 'filled' : ''}" data-book-id="${b.id}" data-rate="${i}" aria-label="${i} csillag">${i <= rating ? '★' : '☆'}</span>`
    ).join('');
    const seriesTags = (b.series || []).map(entry => {
      const series = parseSeriesEntry(entry);
      return `<button type="button" class="series-filter-tag shelf-series-tag" data-series-filter="${escapeHtml(series.name)}" aria-pressed="${seriesNameKey(currentSeriesFilter) === seriesNameKey(series.name)}">📚 ${escapeHtml(formatSeriesEntry(entry))}</button>`;
    }).join('');
    return `
    <div class="shelf-book">
      <div class="shelf-stars">${stars}</div>
      <div class="shelf-series-tags">${seriesTags}</div>
      <div class="shelf-cover" style="${!b.coverUrl ? `background:${spineColor(b.id)};` : ''}">${cover}</div>
      <div class="shelf-book-title">${bookTitleButton(b)}</div>
      <div class="shelf-book-author${b.author ? '' : ' is-empty'}">${b.author ? escapeHtml(b.author) : '&nbsp;'}</div>
    </div>`;
  };
  const rows = [
    { status: 'olvasom', label: 'Éppen olvasom' },
    { status: 'meglévő', label: 'Meglévő' },
    { status: 'elolvasva', label: 'Elolvasva' }
  ];
  if (shelfSearchQuery) rows.push({ status: 'kivansaglista', label: 'Kívánságlista' });
  shelf.innerHTML = rows.map(row => {
    const rowBooks = read.filter(book => shelfRowStatus(book) === row.status);
    if (!rowBooks.length) return '';
    return `<div class="shelf-row"><div class="shelf-row-label">${row.label}</div><div class="shelf-row-books">${rowBooks.map(renderBook).join('')}</div></div>`;
  }).join('');
  shelf.querySelectorAll('.shelf-row').forEach(row => {
    const seriesSlots = [...row.querySelectorAll('.shelf-series-tags')];
    const sharedHeight = Math.max(52, ...seriesSlots.map(slot => slot.scrollHeight));
    seriesSlots.forEach(slot => { slot.style.height = `${sharedHeight}px`; });
  });
}

async function setRating(id, value) {
  const book = books.find(b => b.id === id);
  if (!book) return;
  const newRating = (book.rating === value) ? 0 : value;
  book.rating = newRating;
  renderShelf();
  renderList();
  try { await bookService.updateBook(id, book, currentUser.id); }
  catch (e) { console.error(e); showToast('Nem sikerült menteni az értékelést.', 'error'); }
}
document.getElementById('shelf').addEventListener('click', (e) => {
  const seriesTag = e.target.closest('.shelf-series-tag');
  if (seriesTag) { showBooksForSeries(seriesTag.dataset.seriesFilter); return; }
  const star = e.target.closest('.shelf-star');
  if (star) { setRating(star.dataset.bookId, parseInt(star.dataset.rate)); return; }
  const titleEl = e.target.closest('[data-edit-id]');
  if (titleEl) startEditBook(titleEl.dataset.editId);
});

/* ============ RENDER: KÖNYVLISTA ============ */
function renderList() {
  let filtered = currentSeriesFilter
    ? books.filter(b => Array.isArray(b.series) && b.series.some(series => seriesNameKey(parseSeriesEntry(series).name) === seriesNameKey(currentSeriesFilter)))
    : (currentFilter === 'mind' ? books.slice() : books.filter(b => b.status === currentFilter));
  if (!currentSeriesFilter && currentYearFilter !== 'mind') {
    filtered = filtered.filter(b => getYear(b.date) === parseInt(currentYearFilter) || (b.status === 'eves_terv' && b.plannedYear === parseInt(currentYearFilter)));
  }
  if (!currentSeriesFilter && currentGenreFilter !== 'mind') {
    filtered = filtered.filter(b => Array.isArray(b.genres) && b.genres.includes(currentGenreFilter));
  }
  if (currentSeriesFilter) {
    const seriesNumber = book => Math.min(...(book.series || [])
      .map(parseSeriesEntry)
      .filter(item => seriesNameKey(item.name) === seriesNameKey(currentSeriesFilter) && item.number !== null)
      .map(item => item.number), Number.POSITIVE_INFINITY);
    filtered.sort((a, b) => seriesNumber(a) - seriesNumber(b) || (a.title || '').localeCompare(b.title || '', 'hu'));
  }

  const seriesNotice = document.getElementById('seriesFilterNotice');
  seriesNotice.innerHTML = currentSeriesFilter
    ? `<div class="series-filter-notice">Sorozat: <strong>${escapeHtml(currentSeriesFilter)}</strong><button type="button" data-clear-series-filter>Szűrés törlése ×</button></div>`
    : '';
  seriesNotice.querySelector('[data-clear-series-filter]')?.addEventListener('click', () => {
    currentSeriesFilter = '';
    renderList();
  });

  const listEl = document.getElementById('bookList');
  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="empty-msg">Nincs ide tartozó könyv.</div>';
    return;
  }
  listEl.innerHTML = filtered.map(b => {
    const isWishlistBook = b.status === 'kivansaglista';
    const stars = b.rating > 0 ? '<span class="stars">' + '★'.repeat(b.rating) + '☆'.repeat(5 - b.rating) + '</span>' : '';
    const noteHtml = b.note ? `<div class="book-note quote">${escapeHtml(b.note)}</div>` : '';
    const dateHtml = b.date ? `<span>${formatDate(b.date)}</span>` : '';
    const genreTags = (b.genres || []).map(g => `<span class="genre-tag">${escapeHtml(g)}</span>`).join(' ');
    const seriesTags = (b.series || []).map(s => {
      const series = parseSeriesEntry(s);
      return `<button type="button" class="series-filter-tag" data-series-filter="${escapeHtml(series.name)}" aria-pressed="${seriesNameKey(currentSeriesFilter) === seriesNameKey(series.name)}">📚 ${escapeHtml(formatSeriesEntry(s))}</button>`;
    }).join(' ');
    const wishlistCover = isWishlistBook ? `
      <div class="wishlist-cover">
        ${b.coverUrl ? `<img src="${b.coverUrl}" alt="${escapeHtml(b.title)} borító" loading="lazy" decoding="async">` : `<span>${escapeHtml((b.title || '?').trim().charAt(0).toUpperCase())}</span>`}
      </div>` : '';
    const progressHtml = b.status === 'olvasom' ? `
      <div class="progress-row">
        <input type="number" min="0" data-progress-id="${b.id}" value="${b.pagesRead || 0}">
        <span>/ ${b.pages || '?'} oldal olvasva</span>
      </div>` : '';
    const planHtml = b.status === 'eves_terv' ? `<span>${MONTH_NAMES[(b.plannedMonth || 1) - 1]} ${b.plannedYear || ''}</span>` : '';
    return `
    <div class="book-card${isWishlistBook ? ' wishlist-book-card' : ''}">
      ${wishlistCover}
      ${isWishlistBook ? '' : '<div class="book-color-tag"></div>'}
      <div class="book-main">
        <div class="book-top">
          <div>
            <span class="book-title">${bookTitleButton(b)}</span>
            ${b.author ? `<span class="book-author"> — ${escapeHtml(b.author)}</span>` : ''}
          </div>
          <span class="status-pill">${statusLabels[b.status] || b.status}</span>
        </div>
        <div class="book-meta">
          ${b.pages ? `<span>${b.pages} oldal</span>` : ''}
          ${stars}
          ${dateHtml}
          ${planHtml}
          ${genreTags}
          ${seriesTags}
        </div>
        ${progressHtml}
        ${noteHtml}
        <div class="book-actions">
          <button class="link-btn danger" data-del="${b.id}">Törlés</button>
        </div>
      </div>
    </div>`;
  }).join('');

  listEl.querySelectorAll('[data-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (confirm('Biztosan törlöd ezt a könyvet a naplóból?')) deleteBook(btn.dataset.del);
    });
  });
  listEl.querySelectorAll('[data-series-filter]').forEach(btn => {
    btn.addEventListener('click', () => showBooksForSeries(btn.dataset.seriesFilter));
  });
  listEl.querySelectorAll('[data-progress-id]').forEach(inp => {
    inp.addEventListener('change', async () => {
      const book = books.find(b => b.id === inp.dataset.progressId);
      if (!book) return;
      const previous = { pagesRead: book.pagesRead, startDate: book.startDate };
      book.pagesRead = Math.max(0, parseInt(inp.value) || 0);
      if (book.pagesRead > 0 && !book.startDate) book.startDate = getBudapestIsoDate();
      try {
        await bookService.updateBook(book.id, book, currentUser.id);
        showToast('Előrehaladás elmentve.', 'success');
      } catch (e) {
        Object.assign(book, previous);
        inp.value = book.pagesRead || '';
        console.error(e);
        showToast('Nem sikerült menteni az előrehaladást.', 'error');
      }
    });
  });
  listEl.querySelectorAll('[data-edit-id]').forEach(el => {
    el.addEventListener('click', () => startEditBook(el.dataset.editId));
  });
}

/* ============ RENDER: ÉVES TERV ============ */
function renderPlanView() {
  const el = document.getElementById('planView');
  const nowYear = new Date().getFullYear();
  const firstAvailableYear = 2026;
  const lastAvailableYear = Math.max(nowYear + 5, ...books.map(b => b.plannedYear || 0));
  const years = [...new Set([
    ...Array.from({ length: lastAvailableYear - firstAvailableYear + 1 }, (_, i) => firstAvailableYear + i),
    ...books.map(b => b.plannedYear).filter(y => y != null && y >= 2026)
  ])].sort((a, b) => a - b);
  if (!years.includes(currentPlanYear)) currentPlanYear = nowYear;

  const yearBooks = books.filter(b => b.plannedYear === currentPlanYear && b.plannedMonth != null && b.status !== 'kivansaglista');
  const renderMonth = (name, idx) => {
      const monthNum = idx + 1;
      const monthBooks = yearBooks.filter(b => b.plannedMonth === monthNum);
      const totalPages = monthBooks.reduce((s, b) => s + (b.pages || 0), 0);
      const bookItems = monthBooks.map(b => `<div class="plan-book-item${b.status === 'elolvasva' ? ' is-read' : ''}">
        <input class="plan-book-complete" type="checkbox" data-plan-book-id="${escapeHtml(b.id)}" ${b.status === 'elolvasva' ? 'checked' : ''} aria-label="${b.status === 'elolvasva' ? 'Olvasottként jelölés visszavonása' : 'Könyv olvasottként jelölése'}">
        <span>${bookTitleButton(b)}${b.author ? ` <span class="pb-author">— ${escapeHtml(b.author)}</span>` : ''}</span>
      </div>`).join('');
      return `
      <div class="plan-month">
        <div class="plan-month-header">
          <span class="plan-month-name">${name}</span>
          <span class="plan-month-pages">${totalPages} oldal</span>
        </div>
        ${bookItems}
      </div>`;
  };
  const firstHalf = MONTH_NAMES.slice(0, 6).map(renderMonth).join('');
  const secondHalf = MONTH_NAMES.slice(6).map((name, idx) => renderMonth(name, idx + 6)).join('');
  el.innerHTML = `
    <div class="plan-year-select-wrap">
      <label for="planYearFilter">Év</label>
      <select id="planYearFilter">${years.map(y => `<option value="${y}" ${y === currentPlanYear ? 'selected' : ''}>${y}</option>`).join('')}</select>
    </div>
    <div class="plan-month-columns">
      <div class="plan-month-column">${firstHalf}</div>
      <div class="plan-month-column">${secondHalf}</div>
    </div>`;
  document.getElementById('planYearFilter').addEventListener('change', e => {
    currentPlanYear = parseInt(e.target.value);
    renderPlanView();
  });
  el.querySelectorAll('[data-plan-book-id]').forEach(checkbox => {
    checkbox.addEventListener('change', async () => {
      const book = books.find(item => item.id === checkbox.dataset.planBookId);
      if (!book) return;
      const previousStatus = book.status;
      book.status = checkbox.checked ? 'elolvasva' : 'eves_terv';
      render();
      try {
        const updated = await bookService.updateBook(book.id, book, currentUser.id);
        updated.coverUrl = book.coverUrl || null;
        const bookIndex = books.findIndex(item => item.id === book.id);
        if (bookIndex !== -1) books[bookIndex] = updated;
        render();
      } catch (e) {
        console.error(e);
        book.status = previousStatus;
        render();
        showToast('Nem sikerült elmenteni az olvasási állapotot.', 'error');
      }
    });
  });
}

/* ============ RENDER: KERESÉS ============ */
let shelfSearchQuery = '';
document.getElementById('searchInput').addEventListener('input', (e) => {
  shelfSearchQuery = e.target.value.trim().toLowerCase().replace(/\s+/g, ' ');
  renderShelf();
});

document.addEventListener('click', (e) => {
  const wrap = document.querySelector('.search-wrap');
  const resultsEl = document.getElementById('searchResults');
  if (wrap && !wrap.contains(e.target)) resultsEl.classList.remove('visible');
});

/* ============ TBR ============ */
function setTbrCardContent() {
  let idx;
  do { idx = Math.floor(Math.random() * TBR_CARDS.length); } while (idx === tbrLastIndex && TBR_CARDS.length > 1);
  tbrLastIndex = idx;
  const text = TBR_CARDS[idx];
  const icon = pickIcon(text);
  const iconEl = document.getElementById('tbrCardIcon');
  if (icon.kind === 'color') {
    iconEl.innerHTML = `<svg viewBox="0 0 48 48"><rect x="6" y="6" width="36" height="36" rx="6" fill="${icon.color}" stroke="var(--ink)" stroke-width="2"/></svg>`;
  } else {
    iconEl.innerHTML = renderIcon(icon.name);
  }
  document.getElementById('tbrCardText').textContent = text;
}
function drawTbrCard() {
  const card = document.getElementById('tbrCard');
  document.getElementById('tbrCardWrap').style.display = 'flex';
  if (card.classList.contains('flipped')) {
    card.classList.remove('flipped');
    setTimeout(setTbrCardContent, 650);
  } else {
    card.classList.remove('flipped');
    setTbrCardContent();
  }
}
document.getElementById('tbrDrawTile').addEventListener('click', () => {
  document.getElementById('tbrDrawWrap').style.display = 'none';
  drawTbrCard();
  document.getElementById('tbrRedrawWrap').style.display = 'flex';
});
document.getElementById('drawAgainBtn').addEventListener('click', drawTbrCard);
document.getElementById('tbrCard').addEventListener('click', (e) => {
  e.target.closest('.tbr-card').classList.toggle('flipped');
});

/* ============ BINGO ============ */
function renderBingoView() {
  const el = document.getElementById('bingoView');
  el.innerHTML = `<div class="bingo-grid">${BINGO_ITEMS.map((text, i) => `
    <div class="bingo-cell ${bingoCompleted.includes(i) ? 'done' : ''}" data-bingo-index="${i}">
      <span>${escapeHtml(text)}</span>
    </div>`).join('')}</div>`;
}
document.getElementById('bingoView').addEventListener('click', async (e) => {
  const cell = e.target.closest('.bingo-cell');
  if (!cell) return;
  const idx = parseInt(cell.dataset.bingoIndex);
  if (bingoCompleted.includes(idx)) {
    bingoCompleted = bingoCompleted.filter(i => i !== idx);
  } else {
    bingoCompleted.push(idx);
  }
  renderBingoView();
  if (!currentUser) return;
  try {
    await supabase.from('profiles').update({ bingo_completed: bingoCompleted }).eq('id', currentUser.id);
  } catch (err) {
    console.error(err);
    showToast('Nem sikerült menteni a bingó haladást.', 'error');
  }
});

/* ============ FÜLEK ============ */

function updateTabViews() {
  if (currentFilter === 'wrapped' || currentFilter === 'wrapped_archive' || currentFilter === 'wrapped_compare') {
    openYearWrapped(currentFilter);
    return;
  }
  closeYearWrapped();
  const isList = ['mind', 'meglévő', 'olvasom', 'elolvasva', 'tervezem', 'kivansaglista'].includes(currentFilter);
  const isPlan = currentFilter === 'eves_terv';
  const isTbr = currentFilter === 'tbr';
  const isChallenges = currentFilter === 'challenges';
  const isBingo = currentFilter === 'bingo';
  document.getElementById('bookList').style.display = isList ? 'block' : 'none';
  document.getElementById('genreFilterWrap').style.display = isList ? 'flex' : 'none';
  document.getElementById('planView').style.display = isPlan ? 'block' : 'none';
  document.getElementById('tbrView').style.display = isTbr ? 'block' : 'none';
  document.getElementById('challengesView').style.display = isChallenges ? 'block' : 'none';
  document.getElementById('bingoView').style.display = isBingo ? 'block' : 'none';
  if (isList) renderList();
  if (isPlan) renderPlanView();
  if (isChallenges) renderChallengesView();
  if (isBingo) renderBingoView();
}

document.getElementById('tabs').addEventListener('click', (e) => {
  if (e.target.classList.contains('tab')) {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    e.target.classList.add('active');
    currentFilter = e.target.dataset.filter;
    updateTabViews();
  }
});

function renderYearWrappedTabs() {
  const tabs = document.getElementById('tabs');
  if (!tabs) return;
  const activeTab = tabs.querySelector('[data-filter="wrapped"]');
  activeTab?.remove();
  let archiveTab = tabs.querySelector('[data-filter="wrapped_archive"]');
  if (!archiveTab) {
    archiveTab = document.createElement('button');
    archiveTab.className = 'tab';
    archiveTab.dataset.filter = 'wrapped_archive';
    archiveTab.textContent = 'Wrapped archívum';
    tabs.append(archiveTab);
  }
  archiveTab.textContent = 'Wrapped archívum';
  archiveTab.hidden = false;
}

function wrappedCurrentRows() {
  return books.map(book => ({ ...book }));
}

function wrappedMetricsWithCurrentCovers(metrics) {
  if (!metrics?.completedBooks?.length) return metrics;
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('hu-HU').replace(/\s+/g, ' ');
  const readBooks = books.filter(book => book.status === 'elolvasva');
  return {
    ...metrics,
    completedBooks: metrics.completedBooks.map(snapshot => {
      const candidates = readBooks.filter(book => normalize(book.title) === normalize(snapshot.title) && normalize(book.author) === normalize(snapshot.author));
      const match = candidates.find(book => !snapshot.date || String(book.date || '').slice(0, 10) === String(snapshot.date).slice(0, 10)) || candidates[0];
      return match ? { ...snapshot, bookId: match.id, coverUrl: snapshot.coverUrl || match.coverUrl } : snapshot;
    })
  };
}

function renderWrappedArchive() {
  const activeYear = getActiveWrappedYear(getLocalIsoDate(new Date(), wrappedTimeZone));
  const years = getWrappedArchiveYears(wrappedRows, activeYear);
  const screen = document.getElementById('yearWrappedScreen');
  screen.classList.add('wrapped-archive-mode');
  const cards = years.map(year => {
    const metrics = wrappedRows.find(item => Number(item.year) === year)?.payload;
    if (!metrics) return '';
    const highlights = [
      hasWrappedMetric(metrics, 'booksRead', 'completedBooks') ? `${wrappedNumber(metrics.booksRead)} könyv` : null,
      hasWrappedMetric(metrics, 'loggedPages', 'readingLog') ? `${wrappedNumber(metrics.loggedPages)} naplózott oldal` : null,
      hasWrappedMetric(metrics, 'readingDays', 'readingLog') ? `${wrappedNumber(metrics.readingDays)} olvasós nap` : null
    ].filter(Boolean).slice(0, 3);
    return `<article class="wrapped-archive-card" style="--wrapped-year-hue:${(year * 37) % 360}"><div class="wrapped-card-cover"><span>${year}</span><i>✦</i><b>READING<br>JOURNAL</b></div><div class="wrapped-card-info"><h3>${year} Wrapped</h3><div class="wrapped-card-metrics">${highlights.map(item => `<span>${escapeHtml(item)}</span>`).join('')}</div><button type="button" class="wrapped-year-button" data-year="${year}">Megnyitás <span>→</span></button></div></article>`;
  }).join('');
  screen.innerHTML = `<div class="wrapped-archive wrapped-archive-full"><button class="wrapped-close" type="button" aria-label="Bezárás">×</button><div class="wrapped-internal-nav"><button type="button" class="active" data-wrapped-mode="wrapped_archive">Éves archívum</button><button type="button" data-wrapped-mode="wrapped_compare">Évek összehasonlítása</button></div><p class="wrapped-eyebrow">ÉVRŐL ÉVRE</p><h2>Wrapped archívum</h2><p>A lezárt, eltárolt olvasóéveid.</p>${cards ? `<div class="wrapped-archive-grid">${cards}</div>` : '<div class="wrapped-empty-state"><span>✦</span><h3>Még nincs korábbi Wrapped</h3><p>Az első összefoglalód december 31-én jelenik meg. A lezárt évek később itt maradnak elérhetők.</p></div>'}</div>`;
  screen.querySelector('.wrapped-close').addEventListener('click', closeYearWrapped);
  screen.querySelectorAll('[data-wrapped-mode]').forEach(button => button.addEventListener('click', () => openYearWrapped(button.dataset.wrappedMode)));
  screen.querySelectorAll('.wrapped-year-button').forEach(button => button.addEventListener('click', () => {
    const row = wrappedRows.find(item => Number(item.year) === Number(button.dataset.year));
    if (row?.payload) showWrappedSlides(row.payload, row.year, true, wrappedRows.find(item => Number(item.year) === Number(row.year) - 1)?.payload || null, wrappedRows.filter(item => Number(item.year) < Number(row.year)).map(item => item.payload));
  }));
}

function wrappedMetricAvailable(metrics, key, sourceKey) {
  return hasWrappedMetric(metrics, key, sourceKey);
}

function renderWrappedComparison() {
  const screen = document.getElementById('yearWrappedScreen');
  screen.classList.add('wrapped-archive-mode');
  const availableRows = [...wrappedRows].filter(row => row.payload).sort((a, b) => Number(a.year) - Number(b.year));
  const years = availableRows.map(row => Number(row.year));
  selectedComparisonYears = selectedComparisonYears.filter(year => years.includes(year));
  if (!selectedComparisonYears.length) selectedComparisonYears = years.slice(-2);
  const selectedRows = selectedComparisonYears.map(year => availableRows.find(row => Number(row.year) === year)).filter(Boolean);
  const screenYears = availableRows.map(row => `<label class="wrapped-year-check"><input type="checkbox" value="${row.year}" ${selectedComparisonYears.includes(Number(row.year)) ? 'checked' : ''}><span>${row.year}</span></label>`).join('');
  const measures = [
    { key: 'booksRead', coverage: 'completedBooks', label: 'Elolvasott könyvek', suffix: 'könyv' },
    { key: 'loggedPages', coverage: 'readingLog', label: 'Naplózott oldalak', suffix: 'oldal' },
    { key: 'readingMinutes', coverage: 'readingLog', label: 'Olvasással töltött idő', suffix: 'perc' },
    { key: 'readingDays', coverage: 'readingLog', label: 'Olvasós napok', suffix: 'nap' },
    { key: 'challengesCompleted', coverage: 'challenges', label: 'Teljesített kihívások', suffix: 'db' }
  ];
  const metricRows = measures.map(measure => {
    const values = selectedRows.map(row => wrappedMetricAvailable(row.payload, measure.key, measure.coverage) ? row.payload[measure.key] : null);
    const trendValue = values.length >= 2 ? compareWrappedMetric(selectedRows[0].payload, selectedRows.at(-1).payload, measure.key, measure.coverage) : null;
    const percent = trendValue?.percent;
    const trend = trendValue === null ? '<span class="wrapped-change neutral">Összehasonlításhoz nincs elég adat</span>' : percent === null ? `<span class="wrapped-change neutral">${trendValue.delta > 0 ? '+' : ''}${wrappedNumber(trendValue.delta)} · előző érték 0</span>` : `<span class="wrapped-change ${percent >= 0 ? 'up' : 'down'}">${percent >= 0 ? '↑' : '↓'} ${Math.abs(percent).toFixed(1)}%</span>`;
    return `<article class="wrapped-compare-stat"><span>${measure.label}</span><div class="wrapped-compare-values">${values.map((value, index) => `<strong><i style="--wrapped-series-hue:${(selectedRows[index].year * 37) % 360}"></i>${value === null ? '—' : `${wrappedNumber(value)} <small>${measure.suffix}</small>`}<em>${selectedRows[index].year}</em></strong>`).join('')}</div>${trend}</article>`;
  }).join('');
  const bookRows = selectedRows.filter(row => wrappedMetricAvailable(row.payload, 'booksRead', 'completedBooks'));
  const best = bookRows.length ? [...bookRows].sort((a, b) => b.payload.booksRead - a.payload.booksRead)[0] : null;
  const weakest = bookRows.length ? [...bookRows].sort((a, b) => a.payload.booksRead - b.payload.booksRead)[0] : null;
  const monthChart = buildWrappedMonthChart(selectedRows);
  const topCategories = selectedRows.map(row => ({ year: row.year, categories: row.payload.topCategories || (row.payload.favoriteGenre ? [row.payload.favoriteGenre] : []) }));
  const categoryComparison = topCategories.some(item => item.categories.length) ? `<section class="wrapped-chart-card"><h3>Műfajok az években</h3><p>A könyveidhez rögzített műfajcímkék darabszáma.</p><div class="wrapped-category-years">${topCategories.map(item => `<div><h4>${item.year}</h4>${item.categories.length ? item.categories.slice(0, 4).map(category => `<span>${escapeHtml(category.name)} <b>${wrappedNumber(category.books)}</b></span>`).join('') : '<small>Nincs műfajadat rögzítve.</small>'}</div>`).join('')}</div></section>` : '';
  const barRows = bookRows.length >= 2 ? `<section class="wrapped-chart-card"><h3>Elolvasott könyvek évente</h3><p>Összesített könyvdarabszám az eltárolt években.</p><div class="wrapped-bar-chart">${bookRows.map(row => `<div class="wrapped-bar-column"><strong>${wrappedNumber(row.payload.booksRead)}</strong><span style="height:${Math.max(4, row.payload.booksRead / Math.max(...bookRows.map(item => item.payload.booksRead), 1) * 150)}px;--wrapped-year-hue:${(Number(row.year) * 37) % 360}"></span><small>${row.year}</small></div>`).join('')}</div></section>` : '';
  screen.innerHTML = `<div class="wrapped-archive wrapped-compare-screen"><button class="wrapped-close" type="button" aria-label="Bezárás">×</button><div class="wrapped-internal-nav"><button type="button" data-wrapped-mode="wrapped_archive">Éves archívum</button><button type="button" class="active" data-wrapped-mode="wrapped_compare">Évek összehasonlítása</button></div><p class="wrapped-eyebrow">YEAR COMPARISON</p><h2>Az éveid egymás mellett</h2><p>Válassz legalább két eltárolt évet. A hiányzó adatot „—” jelöli, és nem számítjuk nullának.</p>${availableRows.length < 2 ? '<div class="wrapped-empty-state"><span>↗</span><h3>Még nincs két összehasonlítható év</h3><p>Az összehasonlítás akkor jelenik meg, amikor legalább két Wrapped-év rendelkezésre áll.</p></div>' : `<div class="wrapped-year-select">${screenYears}</div><div class="wrapped-compare-grid">${metricRows}</div><div class="wrapped-comparison-highlights">${bookRows.length >= 2 ? `<article><span>Legjobb év · elolvasott könyvek</span><strong>${best.year}</strong><small>${wrappedNumber(best.payload.booksRead)} könyv</small></article><article><span>Legkevesebb · elolvasott könyvek</span><strong>${weakest.year}</strong><small>${wrappedNumber(weakest.payload.booksRead)} könyv</small></article>` : ''}</div>${barRows}${monthChart}${categoryComparison}`}</div>`;
  screen.querySelector('.wrapped-close').addEventListener('click', closeYearWrapped);
  screen.querySelectorAll('[data-wrapped-mode]').forEach(button => button.addEventListener('click', () => openYearWrapped(button.dataset.wrappedMode)));
  screen.querySelectorAll('.wrapped-year-check input').forEach(input => input.addEventListener('change', () => {
    const year = Number(input.value);
    if (input.checked && !selectedComparisonYears.includes(year)) selectedComparisonYears.push(year);
    if (!input.checked) selectedComparisonYears = selectedComparisonYears.filter(value => value !== year);
    if (selectedComparisonYears.length < 2) { input.checked = true; if (!selectedComparisonYears.includes(year)) selectedComparisonYears.push(year); showToast('Legalább két évet válassz ki.'); return; }
    selectedComparisonYears.sort((a, b) => a - b); renderWrappedComparison();
  }));
}

function buildWrappedMonthChart(rows) {
  const comparableRows = rows.filter(row => wrappedMetricAvailable(row.payload, 'loggedPages', 'readingLog'));
  if (comparableRows.length < 2) return '<div class="wrapped-empty-chart">A havi oldalaktivitás grafikonhoz legalább két év olvasáskövető-adata szükséges.</div>';
  const width = 760; const height = 250; const left = 38; const right = 18; const top = 18; const bottom = 38;
  const max = Math.max(1, ...comparableRows.flatMap(row => (row.payload.monthly || []).map(month => month.pages || 0)));
  const paths = comparableRows.map(row => {
    const points = (row.payload.monthly || []).map((month, index) => `${left + index * (width - left - right) / 11},${height - bottom - ((month.pages || 0) / max) * (height - top - bottom)}`).join(' ');
    const hue = (Number(row.year) * 37) % 360;
    return `<polyline points="${points}" fill="none" stroke="hsl(${hue} 92% 78%)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><text x="${width - right}" y="${top + comparableRows.indexOf(row) * 20}" text-anchor="end" fill="hsl(${hue} 92% 82%)" font-size="13">${row.year}</text>`;
  }).join('');
  const labels = MONTH_NAMES.map((month, index) => `<text x="${left + index * (width - left - right) / 11}" y="${height - 10}" text-anchor="middle">${month.slice(0, 3)}</text>`).join('');
  return `<section class="wrapped-chart-card"><h3>Havi naplózott oldalak</h3><p>Ugyanaz a mutató és forrás minden kiválasztott évben.</p><div class="wrapped-chart-scroll"><svg class="wrapped-line-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Havi naplózott oldalak összehasonlítása"><line x1="${left}" x2="${width - right}" y1="${height - bottom}" y2="${height - bottom}" stroke="rgba(255,255,255,.25)"/>${paths}${labels}</svg></div></section>`;
}

function openYearWrapped(mode = 'wrapped') {
  const screen = document.getElementById('yearWrappedScreen');
  if (!screen) return;
  screen.style.display = 'grid';
  document.body.classList.add('wrapped-open');
  if (mode === 'wrapped_archive') { renderWrappedArchive(); return; }
  if (mode === 'wrapped_compare') { renderWrappedComparison(); return; }
  const year = getActiveWrappedYear(getLocalIsoDate(new Date(), wrappedTimeZone));
  if (year == null) {
    screen.innerHTML = '<div class="wrapped-archive"><button class="wrapped-close" type="button" aria-label="Bezárás">×</button><h2>A Wrapped jelenleg az archívumban érhető el</h2><p>Az éves összefoglaló december 31-től január 5-ig jelenik meg a főoldalon.</p></div>';
    screen.querySelector('.wrapped-close').addEventListener('click', closeYearWrapped);
    return;
  }
  const existing = wrappedRows.find(row => Number(row.year) === year);
  const liveMetrics = buildYearWrappedMetrics(year, {
    books: wrappedCurrentRows(),
    readingLog: Object.entries(readingLog).map(([log_date, pages]) => ({ log_date, pages, duration_minutes: readingLogMeta[log_date]?.durationMinutes || 0, is_evening: !!readingLogMeta[log_date]?.isEvening })),
    challengeState: Object.values(challengeState)
  }, wrappedTimeZone);
  if (liveMetrics) liveMetrics.seasonalEvents = getWrappedSeasonEvents(year);
  const metrics = existing?.is_final ? existing.payload : (liveMetrics || existing?.payload || null);
  if (!metrics) {
    screen.innerHTML = `<div class="wrapped-archive"><button class="wrapped-close" type="button">×</button><p class="wrapped-eyebrow">${year} ÉVES ÖSSZEFOGLALÓ</p><h2>Még nincs mit összefoglalni</h2><p>Ha lesz az idei évhez rögzített olvasási adatod, itt jelenik meg a Wrapped.</p></div>`;
    screen.querySelector('.wrapped-close').addEventListener('click', closeYearWrapped);
    return;
  }
  const previous = wrappedRows.find(row => Number(row.year) === year - 1)?.payload || null;
  showWrappedSlides(metrics, year, false, previous, wrappedRows.filter(row => Number(row.year) < year).map(row => row.payload));
}

function closeYearWrapped() {
  const screen = document.getElementById('yearWrappedScreen');
  if (screen) screen.style.display = 'none';
  document.body.classList.remove('wrapped-open');
  document.querySelectorAll('#tabs .tab').forEach(tab => tab.classList.toggle('active', tab.dataset.filter === currentFilter));
}

function wrappedNumber(value) {
  return typeof value === 'number' ? value.toLocaleString('hu-HU') : String(value ?? '');
}

function getWrappedSeasonEvents(year) {
  const saved = loadSeasonalChallengeSelections();
  return Object.entries(SEASONAL_CHALLENGES).flatMap(([season, goals]) => {
    const entry = saved.byYear?.[year]?.[season];
    const selected = (entry?.selected || []).filter(goal => goals.includes(goal));
    if (!selected.length) return [];
    const completed = selected.filter(goal => (entry.completed || []).includes(goal));
    const fraction = completed.length / selected.length;
    return [{ season, name: wrappedEventArt(season, fraction).name, selected, completed, fraction }];
  });
}

function showWrappedSlides(metrics, year, archived = false, previousMetrics = null, historyMetrics = []) {
  const screen = document.getElementById('yearWrappedScreen');
  if (!metrics.details && (metrics.sourceBooks || metrics.sourceLog)) metrics.details = buildReadingDetails(year, { books: metrics.sourceBooks || [], readingLog: metrics.sourceLog || [] });
  metrics = wrappedMetricsWithCurrentCovers({ ...metrics, seasonalEvents: metrics.seasonalEvents || getWrappedSeasonEvents(year) });
  wrappedSlides = buildWrappedSlides(metrics, previousMetrics, historyMetrics);
  wrappedThemeYear = Number(year);
  const palette = getWrappedYearPalette(year);
  const paletteStyle = `--wrapped-year-deep:${palette.deep};--wrapped-year-mid:${palette.mid};--wrapped-year-accent:${palette.accent};--wrapped-year-glow:${palette.glow};--wrapped-year-warm:${palette.warm};--wrapped-year-dust:${palette.dust}`;
  wrappedSlideIndex = 0;
  screen.classList.remove('wrapped-archive-mode');
  const render = () => {
    const slide = wrappedSlides[wrappedSlideIndex];
    const d = slide.details;
    const fmt = n => new Intl.NumberFormat('hu-HU',{maximumFractionDigits:1}).format(n);
    const stat = (label,value) => value == null ? '' : `<div class="wrapped-stat"><strong>${fmt(value)}</strong><span>${escapeHtml(label)}</span></div>`;
    const height = d ? paperHeight(d.paperMm) : null;
    const paper = slide.type === 'paper' ? `<div class="wrapped-paper-total"><strong>${formatPaperHeight(d.pages)}</strong></div>
      <p class="wrapped-paper-caption">Az elolvasott oldalak becsült magassága</p>
      <div class="wrapped-paper-stack" style="--measure-center:${(108-paperStackGraphic(d.paperMm).height/2)/120*100}%">${paperStackGraphic(d.paperMm).svg}<span class="paper-measure">${formatPaperHeight(height.value)} ${height.unit}</span></div>` : '';
    const activity = slide.type === 'activity' ? `<div class="wrapped-calendar">${d.calendar.map((days,m)=>`<div class="wrapped-calendar-row" data-season="${['winter','winter','spring','spring','spring','summer','summer','summer','autumn','autumn','autumn','winter'][m]}"><b>${MONTH_NAMES[m].slice(0,3)}</b><div>${days.map(day=>`<button type="button" class="calendar-dot ${day.future?'future':day.pages?'read':''}" title="${day.date}: ${day.pages} oldal" aria-label="${day.date}: ${day.pages} oldal" data-day="${day.date}: ${day.pages} oldal"></button>`).join('')}</div></div>`).join('')}</div><p class="calendar-selection" aria-live="polite"></p><div class="wrapped-stats">${stat('Olvasónap',d.days)}${stat('Olvasás nélküli nap',d.unread)}${stat('Olvasónap aránya (%)',d.percent)}${d.streak?stat('Leghosszabb sorozat (nap)',d.streak.days):''}</div><p>${d.streak?d.streak.start+' – '+d.streak.end:''}</p><p>${d.weekdays.length?'Legaktívabb hétköznap: '+d.weekdays.map(i=>['vasárnap','hétfő','kedd','szerda','csütörtök','péntek','szombat'][i]).join(', '):''}</p>${[['Oldalak',d.bestPages],['Könyvek',d.bestBooks],['Olvasónapok',d.bestDays]].filter(([,v])=>v.length).map(([label,v])=>`<p>${label}: ${v.map(m=>MONTH_NAMES[m-1]).join(', ')}</p>`).join('')}` : '';
    const records = slide.type === 'records' ? `<div class="wrapped-records">${d.records.map(r=>`<section><b>${escapeHtml(r.label)} · ${fmt(r.value)} ${r.unit}</b>${r.books.map(b=>`<div>${b.coverUrl?`<img src="${escapeHtml(b.coverUrl)}" alt="">`:''}<span>${bookTitleButton(b)}</span></div>`).join('')}</section>`).join('')}${d.authors.length?`<p>Szerző: ${d.authors.map(a=>escapeHtml(a.name)+' · '+a.count).join(', ')}</p>`:''}${d.genres.length?`<p>Műfaj: ${d.genres.map(a=>escapeHtml(a.name)+' · '+a.count).join(', ')}</p>`:''}${d.dailyRecord?`<p>Napi rekord: ${d.dailyRecord.pages} oldal · ${d.dailyRecord.dates.join(', ')}</p>`:''}${d.weeklyRecord?`<p>Heti rekord: ${d.weeklyRecord.pages} oldal · ${d.weeklyRecord.dates.join(', ')}</p>`:''}</div>` : '';
    const goals = slide.type === 'goal' ? d.goals.map(g=>`<div class="wrapped-goal-ring" style="--progress:${Math.min(100,g.percent)}%"><strong>${g.percent}%</strong></div><p>${fmt(g.actual)} / ${fmt(g.target)} ${g.unit==='pages'?'oldal':'könyv'} · ${g.percent>=100?'Teljesítve':'Nem teljesítve'} · Célon felül: ${fmt(g.extra)}</p><p>${g.reached||''}</p>`).join('') : '';
    const metricCards = (slide.metrics || []).map(metric => `<div class="wrapped-stat"><strong>${wrappedNumber(metric.value)}</strong><span>${escapeHtml(metric.label)}</span></div>`).join('');
    const monthlyMax = Math.max(1, ...(slide.monthly || []).map(item => item.pages || item.books || item.minutes || 0));
    const monthly = slide.monthly ? `<div class="wrapped-month-grid wrapped-month-chart" role="img" aria-label="Havi olvasási aktivitás">${slide.monthly.map(item => { const amount = item.pages || item.books || item.minutes || 0; const unit = item.pages ? 'oldal' : item.books ? 'könyv' : item.minutes ? 'perc' : 'adat nélkül'; return `<div title="${MONTH_NAMES[item.month - 1]}: ${wrappedNumber(amount)} ${unit}"><span>${MONTH_NAMES[item.month - 1].slice(0, 3)}</span><i style="--month-height:${Math.max(amount ? 8 : 2, amount / monthlyMax * 100)}%"></i><strong>${amount ? wrappedNumber(amount) : '—'}</strong><small>${item.days ? `${wrappedNumber(item.days)} nap` : unit}</small></div>`; }).join('')}</div>` : '';
    const items = slide.items?.length ? `<ol class="wrapped-story-list">${slide.items.map(item => `<li>${item.rank ? `<b class="wrapped-rank">${item.rank}</b>` : '<i class="wrapped-list-mark">✦</i>'}<span>${item.isBook ? wrappedBookTitle(item.title, item.author) : escapeHtml(item.title || String(item))}</span>${item.value ? `<small>${escapeHtml(item.value)}</small>` : ''}</li>`).join('')}</ol>` : '';
    const bookShelf = slide.type === 'bookshelf' && slide.books?.length ? `<div class="wrapped-bookshelf-scroll"><div class="wrapped-bookshelf">${Array.from({ length: Math.ceil(slide.books.length / 4) }, (_, rowIndex) => `<div class="wrapped-bookshelf-row">${slide.books.slice(rowIndex * 4, rowIndex * 4 + 4).map(book => `<article class="wrapped-shelf-book" title="${escapeHtml(`${book.title}${book.author ? ` · ${book.author}` : ''}`)}"><div class="wrapped-shelf-cover">${book.coverUrl ? `<img src="${escapeHtml(book.coverUrl)}" alt="${escapeHtml(book.title)} borító" loading="lazy" decoding="async">` : `<span>${escapeHtml(book.title)}</span>`}</div><div class="wrapped-shelf-caption"><strong>${bookTitleButton(book)}</strong>${book.author ? `<small>${escapeHtml(book.author)}</small>` : ''}</div></article>`).join('')}</div>`).join('')}</div></div>` : '';
    const personality = slide.type === 'personality' ? '<div class="wrapped-personality-mark" aria-hidden="true">✦</div>' : '';
    const coverYear = Number(slide.year || year);
    const hideCoverYear = coverYear === 2027 && getBudapestIsoDate() >= '2027-01-02';
    const yearMark = slide.type === 'cover' && !hideCoverYear ? `<div class="wrapped-year-mark">${escapeHtml(String(coverYear))}</div>` : '';
    const artFiles = { spring: '/spring-meadow.webp', summer: '/summer-seaside.webp', autumn: '/autumn-sunflowers.webp', winter: '/winter-snowflakes.webp' };
    const visual = slide.type === 'cover'
      ? '<img class="wrapped-cover-art" src="/wrapped-cover.webp" alt="">'
      : slide.season ? `<img class="wrapped-season-art" src="${artFiles[slide.season]}" alt="">`
      : slide.type === 'season-event' ? `<div class="wrapped-event-art"><img src="/season-events/${slide.event.season}-base.webp" alt="">${wrappedEventArt(slide.event.season, slide.event.fraction).layers.filter(l => l.visible).map(l => `<img class="${l.progressive ? 'wrapped-layer' : ''}" style="--reveal:${l.reveal * 100}%" src="/season-events/${l.file}.webp" alt="">`).join('')}</div>` : '';
    const eventDetails = slide.event ? `<div class="wrapped-stats"><div class="wrapped-stat"><strong>${Math.round(slide.event.fraction * 100)}%</strong><span>Teljesítés</span></div><div class="wrapped-stat"><strong>${slide.event.completed.length} / ${slide.event.selected.length}</strong><span>Teljesített cél</span></div></div><ul>${slide.event.selected.map(g => `<li>${escapeHtml(g)}</li>`).join('')}</ul>` : '';
    screen.innerHTML = `<div class="wrapped-story" data-wrapped-year="${Number(year)}" data-slide-type="${slide.type}" style="${paletteStyle}"><div class="wrapped-progress">${wrappedSlides.map((_, index) => `<span class="${index <= wrappedSlideIndex ? 'done' : ''}"></span>`).join('')}</div><button class="wrapped-close" type="button" aria-label="Bezárás">×</button><div class="wrapped-story-content">${visual}${yearMark}<h2>${escapeHtml(slide.title || '')}</h2>${slide.body ? `<p class="wrapped-story-body">${escapeHtml(slide.body)}</p>` : ''}${metricCards ? `<div class="wrapped-stats">${metricCards}</div>` : ''}${paper}${activity}${records}${goals}${monthly}${items}${bookShelf}${eventDetails}${slide.highlight ? `<p class="wrapped-highlight">${escapeHtml(slide.highlight)}</p>` : ''}</div><div class="wrapped-controls"><button type="button" class="wrapped-prev" ${wrappedSlideIndex === 0 ? 'disabled' : ''}>← Előző</button><span>${wrappedSlideIndex + 1} / ${wrappedSlides.length}</span><button type="button" class="wrapped-next">${wrappedSlideIndex === wrappedSlides.length - 1 ? 'Vége' : wrappedSlideIndex === 0 ? 'Kezdés →' : 'Tovább →'}</button></div><div class="wrapped-actions">${slide.restart ? '<button type="button" class="wrapped-restart">Újrakezdés</button>' : ''}<button type="button" class="wrapped-nav-link" data-wrapped-mode="wrapped_archive">Archívum</button><button type="button" class="wrapped-nav-link" data-wrapped-mode="wrapped_compare">Évek összehasonlítása</button><button type="button" class="wrapped-export">Kép mentése</button><button type="button" class="wrapped-share">Megosztás</button></div></div>`;
    screen.querySelectorAll('[data-day]').forEach(button=>button.addEventListener('click',()=>{screen.querySelector('.calendar-selection').textContent=button.dataset.day}));
    screen.querySelector('.wrapped-close').addEventListener('click', closeYearWrapped);
    screen.querySelector('.wrapped-prev').addEventListener('click', () => { if (wrappedSlideIndex > 0) { wrappedSlideIndex--; render(); } });
    screen.querySelector('.wrapped-next').addEventListener('click', () => { if (wrappedSlideIndex < wrappedSlides.length - 1) { wrappedSlideIndex++; render(); } else closeYearWrapped(); });
    screen.querySelector('.wrapped-export').addEventListener('click', exportWrappedSlide);
    screen.querySelector('.wrapped-share').addEventListener('click', shareWrapped);
    screen.querySelectorAll('[data-wrapped-mode]').forEach(button => button.addEventListener('click', () => openYearWrapped(button.dataset.wrappedMode)));
    screen.querySelector('.wrapped-restart')?.addEventListener('click', () => { wrappedSlideIndex = 0; render(); });
  };
  render();
}

const WRAPPED_YEAR_PALETTES = [
  { deep: '#04171d', mid: '#063b43', accent: '#7df5df', glow: '#13aaab', warm: '#f0a77a', dust: '#d8fff7' },
  { deep: '#08170f', mid: '#163d2b', accent: '#c4e6a5', glow: '#3e9b69', warm: '#e8c891', dust: '#efffe1' },
  { deep: '#210713', mid: '#59142b', accent: '#ff9bb5', glow: '#d73568', warm: '#ffc078', dust: '#ffe2e9' },
  { deep: '#061425', mid: '#0b3761', accent: '#a8d8ff', glow: '#287bd0', warm: '#c7b5ff', dust: '#e1f4ff' },
  { deep: '#1e1008', mid: '#583017', accent: '#ffc58f', glow: '#dc6a2f', warm: '#f6d677', dust: '#ffead2' },
  { deep: '#0a1030', mid: '#202b68', accent: '#b7c8ff', glow: '#526fe3', warm: '#e6b9ff', dust: '#e5eaff' },
  { deep: '#171007', mid: '#493514', accent: '#f6dc91', glow: '#b77b2f', warm: '#efaa86', dust: '#fff1cb' },
  { deep: '#190b20', mid: '#4b1f54', accent: '#edb4f5', glow: '#a64ab7', warm: '#f2b18c', dust: '#ffe4ff' }
];

function getWrappedYearPalette(year) {
  const numericYear = Number(year);
  if (numericYear === 2026) return { deep: '#08030f', mid: '#240744', accent: '#e0b6ff', glow: '#9b50f0', warm: '#e5b775', dust: '#f2daff' };
  const index = ((2025 - numericYear) % WRAPPED_YEAR_PALETTES.length + WRAPPED_YEAR_PALETTES.length) % WRAPPED_YEAR_PALETTES.length;
  return WRAPPED_YEAR_PALETTES[index];
}

function wrappedSlideCanvas(slideIndex, scale = 2) {
  const slide = wrappedSlides[slideIndex];
  const canvas = document.createElement('canvas');
  canvas.width = 1080 * scale / 2;
  canvas.height = 1920 * scale / 2;
  const ctx = canvas.getContext('2d');
  const is2026 = wrappedThemeYear === 2026;
  const palette = getWrappedYearPalette(wrappedThemeYear);
  const accent = palette.accent;
  const warm = palette.warm;
  const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  if (is2026) { gradient.addColorStop(0, '#08030f'); gradient.addColorStop(0.42, '#240744'); gradient.addColorStop(0.72, '#100520'); gradient.addColorStop(1, '#05030a'); }
  else { gradient.addColorStop(0, palette.deep); gradient.addColorStop(0.55, palette.mid); gradient.addColorStop(1, palette.deep); }
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = palette.glow; ctx.globalAlpha = 0.18;
  for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.arc((i * 181 + 70) % canvas.width, (i * 277 + 100) % canvas.height, 40 + (i % 3) * 28, 0, Math.PI * 2); ctx.fill(); }
  if (is2026) {
    ctx.globalAlpha = 0.34;
    for (let band = 0; band < 5; band++) {
      const pathGradient = ctx.createLinearGradient(0, band * 190, canvas.width, (band + 1) * 235);
      pathGradient.addColorStop(0, warm); pathGradient.addColorStop(0.35, palette.glow); pathGradient.addColorStop(0.68, accent); pathGradient.addColorStop(1, palette.deep);
      ctx.strokeStyle = pathGradient; ctx.lineWidth = band === 0 ? 5 : 2;
      ctx.beginPath(); ctx.moveTo(-80, band * 205 + 80); ctx.bezierCurveTo(canvas.width * 0.26, band * 205 + 20, canvas.width * 0.58, band * 205 + 190, canvas.width + 90, band * 205 + 65); ctx.stroke();
    }
    ctx.globalAlpha = 0.32;
    for (let i = 0; i < 180; i++) { const x = (i * 97 + 31) % canvas.width; const y = (i * 173 + 59) % canvas.height; ctx.fillStyle = i % 7 === 0 ? warm : accent; ctx.fillRect(x, y, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1); }
  } else {
    ctx.globalAlpha = 0.3;
    for (let band = 0; band < 4; band++) {
      const pathGradient = ctx.createLinearGradient(0, band * 240, canvas.width, (band + 1) * 260);
      pathGradient.addColorStop(0, palette.warm); pathGradient.addColorStop(0.42, palette.glow); pathGradient.addColorStop(0.72, palette.accent); pathGradient.addColorStop(1, palette.deep);
      ctx.strokeStyle = pathGradient; ctx.lineWidth = band === 0 ? 4 : 2;
      ctx.beginPath(); ctx.moveTo(-80, band * 245 + 70); ctx.bezierCurveTo(canvas.width * 0.22, band * 245 + 10, canvas.width * 0.64, band * 245 + 195, canvas.width + 90, band * 245 + 60); ctx.stroke();
    }
    ctx.globalAlpha = 0.28;
    for (let i = 0; i < 160; i++) { const x = (i * 97 + 31) % canvas.width; const y = (i * 173 + 59) % canvas.height; ctx.fillStyle = i % 7 === 0 ? warm : palette.dust; ctx.fillRect(x, y, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1); }
  }
  ctx.globalAlpha = 1; ctx.fillStyle = accent; ctx.textAlign = 'center'; ctx.font = '500 28px sans-serif'; ctx.fillText(slide.eyebrow || '', canvas.width / 2, canvas.height * 0.26);
  ctx.fillStyle = '#fffafc'; ctx.font = '700 58px sans-serif';
  const words = String(slide.title || '').split(/\s+/); let line = ''; let y = canvas.height * 0.39;
  for (const word of words) { const next = line ? `${line} ${word}` : word; if (ctx.measureText(next).width > canvas.width * 0.82 && line) { ctx.fillText(line, canvas.width / 2, y); y += 72; line = word; } else line = next; }
  if (line) { ctx.fillText(line, canvas.width / 2, y); y += 90; }
  if (slide.body) { ctx.font = '400 28px sans-serif'; ctx.fillText(slide.body.slice(0, 65), canvas.width / 2, y, canvas.width * 0.8); y += 72; }
  for (const item of slide.metrics || []) { ctx.fillStyle = accent; ctx.font = '700 46px sans-serif'; ctx.fillText(wrappedNumber(item.value), canvas.width / 2, y); y += 48; ctx.fillStyle = '#fffafc'; ctx.font = '400 23px sans-serif'; ctx.fillText(item.label, canvas.width / 2, y); y += 58; }
  if (slide.monthly) {
    const active = slide.monthly.filter(month => month.books || month.pages || month.minutes);
    const chartTop = Math.min(y + 24, canvas.height * 0.62);
    const chartBottom = canvas.height * 0.76;
    const maxPages = Math.max(...active.map(month => month.pages), 1);
    const step = (canvas.width * 0.78) / 12;
    slide.monthly.forEach((month, index) => {
      const barHeight = Math.max(5, (month.pages / maxPages) * (chartBottom - chartTop - 34));
      const x = canvas.width * 0.11 + index * step;
      ctx.fillStyle = month.pages ? accent : 'rgba(255,250,252,.2)';
      ctx.beginPath(); ctx.roundRect(x, chartBottom - barHeight, step * 0.58, barHeight, 5); ctx.fill();
      ctx.fillStyle = '#fffafc'; ctx.font = '400 12px sans-serif';
      ctx.fillText(MONTH_NAMES[index].slice(0, 3), x + step * 0.29, chartBottom + 20);
    });
  }
  if (slide.items?.length) {
    let itemY = Math.max(y + 20, canvas.height * 0.63);
    ctx.textAlign = 'left';
    for (const [index, item] of slide.items.slice(0, 5).entries()) {
      ctx.fillStyle = 'rgba(255,255,255,.1)'; ctx.beginPath(); ctx.roundRect(canvas.width * 0.11, itemY - 30, canvas.width * 0.78, 64, 12); ctx.fill();
      ctx.fillStyle = accent; ctx.font = '700 22px sans-serif'; ctx.fillText(item.rank || String(index + 1).padStart(2, '0'), canvas.width * 0.14, itemY + 5);
      ctx.fillStyle = '#fffafc'; ctx.font = '600 19px sans-serif'; ctx.fillText(String(item.title || item).slice(0, 38), canvas.width * 0.22, itemY + 1, canvas.width * 0.43);
      if (item.value) { ctx.fillStyle = accent; ctx.font = '400 14px sans-serif'; ctx.textAlign = 'right'; ctx.fillText(String(item.value).slice(0, 30), canvas.width * 0.86, itemY + 1, canvas.width * 0.2); ctx.textAlign = 'left'; }
      itemY += 76;
    }
  }
  if (slide.details) {
    const d=slide.details, format=n=>new Intl.NumberFormat('hu-HU',{maximumFractionDigits:1}).format(n);
    const height=slide.type==='paper' ? paperHeight(d.paperMm) : null;
    const rows=slide.type==='paper' ? []
      : slide.type==='activity' ? [['Olvasónap',d.days],['Olvasás nélküli nap',d.unread],['Olvasónap aránya (%)',d.percent],['Leghosszabb sorozat',d.streak?.days],['Kezdés',d.streak?.start],['Befejezés',d.streak?.end]]
      : slide.type==='records' ? [...d.records.flatMap(r=>r.books.map(b=>[r.label,b.title+' · '+format(r.value)+' '+r.unit])),['Napi rekord',d.dailyRecord?.pages],['Heti rekord',d.weeklyRecord?.pages],...d.authors.map(a=>['Szerző',a.name+' · '+a.count]),...d.genres.map(a=>['Műfaj',a.name+' · '+a.count])]
      : d.goals.map(g=>['Éves cél',g.percent+'% · '+g.actual+'/'+g.target]);
    let lineY=canvas.height*.49;
    ctx.textAlign='center';
    if (slide.type==='paper') {
      const graphic=paperStackGraphic(d.paperMm);
      const x=canvas.width*.23, h=graphic.height, y=canvas.height*.36+96-h, w=155;
      ctx.save();
      ctx.shadowColor='#b19acb99';ctx.shadowBlur=12;ctx.shadowOffsetY=6;
      ctx.fillStyle='#fff6e8';ctx.fillRect(x,y,w,h);
      ctx.restore();
      ctx.fillStyle='#cbb9d5';
      for(let offset=2;offset<h;offset+=3) ctx.fillRect(x,y+offset,w,1);
      const marker=x+w+14;
      ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.beginPath();
      ctx.moveTo(marker-5,y);ctx.lineTo(marker+5,y);ctx.moveTo(marker,y);ctx.lineTo(marker,y+h);
      ctx.moveTo(marker-5,y+h);ctx.lineTo(marker+5,y+h);ctx.stroke();
      ctx.textAlign='left';ctx.fillStyle='#fffafc';ctx.font='600 25px serif';
      ctx.fillText(formatPaperHeight(height.value)+' '+height.unit,marker+12,y+h/2+8);
      ctx.textAlign='center';ctx.fillStyle=accent;ctx.font='500 23px sans-serif';
      ctx.fillText('Az elolvasott oldalak becsült magassága',canvas.width/2,y-18,canvas.width*.85);
      ctx.fillStyle='#fffafc';ctx.font='600 42px serif';
      ctx.fillText(formatPaperHeight(d.pages),canvas.width/2,y-52);
      lineY=canvas.height*.52;ctx.textAlign='center';
    }
    for(const [label,value] of rows.filter(([,v])=>v!=null)) {
      if(lineY>canvas.height*.86) break;
      ctx.fillStyle=accent;ctx.font='600 25px sans-serif';ctx.fillText(String(label),canvas.width/2,lineY,canvas.width*.85);
      ctx.fillStyle='#fffafc';ctx.font='600 34px serif';ctx.fillText(typeof value==='number'?format(value):String(value),canvas.width/2,lineY+36,canvas.width*.85);lineY+=82;
    }
  }
  if (slide.highlight) { ctx.fillStyle = '#fffafc'; ctx.font = '400 24px sans-serif'; ctx.fillText(slide.highlight.slice(0, 80), canvas.width / 2, canvas.height * 0.78, canvas.width * 0.8); }
  ctx.textAlign = 'center'; ctx.fillStyle = accent; ctx.font = '500 20px sans-serif'; ctx.fillText('READING JOURNAL', canvas.width / 2, canvas.height * 0.91);
  return new Promise(resolve => canvas.toBlob(blob => resolve({ blob, canvas }), 'image/png'));
}

async function exportWrappedSlide() {
  const { blob } = await wrappedSlideCanvas(wrappedSlideIndex);
  const url = URL.createObjectURL(blob); const link = document.createElement('a');
  link.href = url; link.download = `reading-journal-wrapped-${(wrappedSlides[wrappedSlideIndex].type || "slide").replace(/[^a-z0-9]+/gi, '-')}.png`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function shareWrapped() {
  if (navigator.share) {
    try {
      const imageFiles = [];
      for (let index = 0; index < wrappedSlides.length; index++) {
        const { blob } = await wrappedSlideCanvas(index);
        imageFiles.push(new File([blob], `reading-journal-wrapped-${index + 1}.png`, { type: 'image/png' }));
      }
      const data = { title: 'Reading Journal Wrapped', text: 'Az én éves olvasási összefoglalóm', files: imageFiles };
      if (navigator.canShare?.({ files: imageFiles })) await navigator.share(data);
      else { await navigator.share({ title: data.title, text: data.text }); }
      return;
    } catch (error) { if (error.name === 'AbortError') return; }
  }
  await exportWrappedSlide(); showToast('A jelenlegi Wrapped-kép letöltődött, ezt tudod megosztani.');
}

/* ============ KIHÍVÁSOK ============ */
function renderChallengesDashboard() {
  const completedCount = getConfiguredChallenges().filter(ch => computeChallengeProgress(ch) >= ch.target).length;
  const totalPages = books.filter(b => b.status === 'elolvasva').reduce((s, b) => s + (b.pages || 0), 0);
  const totalBooks = books.filter(b => b.status === 'elolvasva').length;
  const streak = Math.max(computeStreak(1), 0);
  const totalMinutes = Object.values(readingLogMeta).reduce((s, m) => s + (m.durationMinutes || 0), 0);
  const claimedCount = Object.values(challengeState).filter(s => s.reward_claimed).length;

  return `
  <div class="challenges-dashboard">
    <div class="stat"><span class="stat-num">${completedCount}</span><span class="stat-label">🏆 Teljesítve</span></div>
    <div class="stat"><span class="stat-num">${totalPages.toLocaleString('hu-HU')}</span><span class="stat-label">📖 Oldal</span></div>
    <div class="stat"><span class="stat-num">${totalBooks}</span><span class="stat-label">📚 Könyv</span></div>
    <div class="stat"><span class="stat-num">${streak}</span><span class="stat-label">🔥 Streak</span></div>
    <div class="stat"><span class="stat-num">${totalMinutes}</span><span class="stat-label">⏱️ Perc</span></div>
    <div class="stat"><span class="stat-num">${claimedCount}</span><span class="stat-label">🎁 Beváltva</span></div>
  </div>`;
}

function renderChallengeCard(ch) {
  const progress = computeChallengeProgress(ch);
  const isCompleted = progress >= ch.target;
  const state = challengeState[ch.key];
  const isLockedMilestone = isChallengeMilestoneLocked(ch.key);
  const isClaimed = !!(state && state.reward_claimed);
  const pct = Math.min(100, Math.round((progress / ch.target) * 100));
  const statusLabel = isLockedMilestone ? '🔒 Feloldásra vár' : (isCompleted ? '🎉 Teljesítve' : (progress > 0 ? '📖 Folyamatban' : '🔒 Zárolva'));
  const justCompletedClass = justCompletedKeys.has(ch.key) ? ' just-completed' : '';
  const startDateVal = state && state.start_date ? state.start_date : '';
  const nextMilestone = {
    books_15: 'books_30', books_30: 'books_50',
    pages_100: 'pages_500', pages_500: 'pages_750', pages_750: 'pages_1000'
  }[ch.key];
  const canUnlockNext = isCompleted && nextMilestone && isChallengeMilestoneLocked(nextMilestone);

  let pickHtml = '';
  if (ch.pickBook && !isClaimed) {
    const tbrBooks = books.filter(b => b.status === 'tervezem' || b.status === 'meglévő' || b.status === 'eves_terv');
    const selected = state ? state.target_book_id : '';
    pickHtml = `
      <select class="challenge-pick-select" data-pick-challenge="${ch.key}">
        <option value="">— válassz könyvet —</option>
        ${tbrBooks.map(b => `<option value="${b.id}" ${b.id === selected ? 'selected' : ''}>${escapeHtml(b.title)}</option>`).join('')}
      </select>${selected && tbrBooks.some(book => book.id === selected) ? `<div class="challenge-selected-book">${bookTitleButton(tbrBooks.find(book => book.id === selected))}</div>` : ''}`;
  }

  let genrePickHtml = '';
  if (ch.category === 'genre' && !isClaimed) {
    const pickableBooks = books.filter(b => b.status !== 'kivansaglista');
    const selectedIds = state && Array.isArray(state.target_book_ids) ? state.target_book_ids : [];
    genrePickHtml = `
      <div class="challenge-genre-picks">
        ${pickableBooks.length === 0
          ? '<div style="opacity:0.6;">Nincs még könyved a naplóban.</div>'
          : pickableBooks.map(b => `
            <div class="challenge-book-pick-row">
              <input type="checkbox" aria-label="${escapeHtml(b.title)} kiválasztása" data-genre-pick="${ch.key}" data-book-id="${b.id}" ${selectedIds.includes(b.id) ? 'checked' : ''}>
              ${bookTitleButton(b)}
              <span style="opacity:0.6;">
                (${statusLabels[b.status] || b.status}${b.status === 'elolvasva' ? '' : ' — még nincs elolvasva'})
              </span>
            </div>`).join('')}
      </div>`;
  }

  const startDateHtml = (!isLockedMilestone && !ch.pickBook && ch.category !== 'genre' && !ch.custom) ? `
    <div class="challenge-start-date">
      <label for="start-${ch.key}">Kezdés:</label>
      <input type="text" inputmode="numeric" maxlength="10" placeholder="2026-05-18" id="start-${ch.key}" data-start-challenge="${ch.key}" value="${escapeHtml(startDateVal)}">
    </div>` : '';

  const manualControls = ch.custom ? `
    <div class="challenge-manual-controls">
      <button type="button" class="challenge-manual-btn" data-manual-dec="${ch.key}">−</button>
      <span>${Math.min(progress, ch.target)} / ${ch.target}</span>
      <button type="button" class="challenge-manual-btn" data-manual-inc="${ch.key}">+</button>
    </div>` : '';

  const claimBtn = isCompleted
    ? (isClaimed
      ? `<button class="challenge-claim-btn" disabled>🎁 Már beváltva</button>`
      : `<button class="challenge-claim-btn" data-claim-challenge="${ch.key}">🎁 Jutalom beváltása</button>`)
    : '';

  const deleteBtn = ch.custom ? `<button type="button" class="challenge-delete-btn" data-delete-custom="${ch.id}" title="Törlés">✕</button>` : '';
  const editForm = editingChallengeKey === ch.key ? `
    <div class="challenge-edit-form">
      <label>Név<input type="text" data-edit-field="name" value="${escapeHtml(ch.name)}"></label>
      <label>Leírás<textarea data-edit-field="desc" rows="2">${escapeHtml(ch.desc)}</textarea></label>
      <label>Cél<input type="number" min="1" data-edit-field="target" value="${ch.target}"></label>
      <label>Mértékegység<input type="text" data-edit-field="unit" value="${escapeHtml(ch.unit)}"></label>
      <label>Jutalom<input type="text" data-edit-field="reward" value="${escapeHtml(ch.reward)}"></label>
      <div class="challenge-edit-actions">
        <button type="button" data-save-challenge="${ch.key}">Mentés</button>
        <button type="button" data-cancel-challenge-edit>Mégse</button>
      </div>
    </div>` : `
    <div class="challenge-inline-actions">
      <button type="button" data-edit-challenge="${ch.key}">Szerkesztés</button>
      ${canUnlockNext ? `<button type="button" class="challenge-unlock-btn" data-unlock-challenge="${nextMilestone}">${nextMilestone.startsWith('pages_') ? `${getConfiguredChallenges().find(item => item.key === nextMilestone)?.target || ''} oldalas cél feloldása` : `${nextMilestone === 'books_30' ? '30' : '50'} könyves cél feloldása`}</button>` : ''}
    </div>`;

  return `
  <div class="challenge-card ${isCompleted ? 'completed' : (progress === 0 || isLockedMilestone ? 'locked' : '')}${justCompletedClass}">
    ${deleteBtn}
    <div class="challenge-top">
      <span class="challenge-name">${escapeHtml(ch.name)}</span>
      <span class="challenge-status">${statusLabel}</span>
    </div>
    <div class="challenge-desc">${escapeHtml(ch.desc)}</div>
    ${pickHtml}
    ${genrePickHtml}
    ${startDateHtml}
    ${isLockedMilestone
      ? '<div class="plan-empty">Az előző könyvcél teljesítése után oldható fel.</div>'
      : ch.custom
      ? manualControls
      : `<div class="challenge-progress-bar-wrap"><div class="challenge-progress-bar" style="width:${pct}%;"></div></div>
         <div class="challenge-progress-text"><span>${Math.min(progress, ch.target)} / ${ch.target} ${ch.unit}</span><span>${pct}%</span></div>`
    }
    <div class="challenge-reward">🎁 ${escapeHtml(ch.reward)}${isClaimed ? ' — beváltva' : ''}</div>
    ${claimBtn}
    ${editForm}
  </div>`;
}

function renderChallengesView() {
  const el = document.getElementById('challengesView');
  const customAsChallenges = customChallenges.map(c => ({
    key: 'custom_' + c.id,
    id: c.id,
    category: c.category,
    name: c.name,
    desc: c.description || '',
    target: c.target,
    unit: c.unit || 'db',
    reward: c.reward || '',
    custom: true
  }));
  const allChallenges = [...getConfiguredChallenges(), ...customAsChallenges];

  const filtered = currentChallengeCategory === 'mind'
    ? allChallenges
    : allChallenges.filter(ch => ch.category === currentChallengeCategory);

  const catButtons = ['mind', ...Object.keys(CHALLENGE_CATEGORIES), 'egyeb'].map(cat => `
    <button class="challenge-cat-btn ${currentChallengeCategory === cat ? 'active' : ''}" data-cat="${cat}">
      ${cat === 'mind' ? 'Összes' : (cat === 'egyeb' ? '✨ Egyéb' : CHALLENGE_CATEGORIES[cat])}
    </button>`).join('');

  const formHtml = showCustomChallengeForm ? `
    <div class="custom-challenge-form">
      <input type="text" id="newChallengeName" placeholder="Kihívás neve" class="full-width">
      <textarea id="newChallengeDesc" placeholder="Rövid leírás" class="full-width"></textarea>
      <select id="newChallengeCategory">
        ${Object.entries(CHALLENGE_CATEGORIES).map(([k,v]) => `<option value="${k}">${v}</option>`).join('')}
        <option value="egyeb">✨ Egyéb</option>
      </select>
      <input type="number" id="newChallengeTarget" placeholder="Célérték" min="1">
      <input type="text" id="newChallengeUnit" placeholder="Mértékegység (pl. könyv, oldal)">
      <input type="text" id="newChallengeReward" placeholder="Jutalom">
      <button type="button" class="submit-btn full-width" id="saveCustomChallengeBtn" style="background:var(--ink); color:var(--paper); border-color:var(--ink);">Mentés</button>
    </div>` : '';

  el.innerHTML = `
    ${renderChallengesDashboard()}
    <button type="button" class="add-challenge-btn" id="toggleCustomChallengeForm">${showCustomChallengeForm ? '✕ Mégse' : '+ Új kihívás hozzáadása'}</button>
    ${formHtml}
    <div class="challenge-cat-filter">${catButtons}</div>
    <div class="challenge-grid">${filtered.map(renderChallengeCard).join('')}</div>
  `;

  el.querySelectorAll('[data-cat]').forEach(btn => {
    btn.addEventListener('click', () => { currentChallengeCategory = btn.dataset.cat; renderChallengesView(); });
  });

  el.querySelectorAll('[data-edit-challenge]').forEach(btn => {
    btn.addEventListener('click', () => {
      editingChallengeKey = btn.dataset.editChallenge;
      renderChallengesView();
    });
  });
  el.querySelectorAll('[data-cancel-challenge-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      editingChallengeKey = null;
      renderChallengesView();
    });
  });
  el.querySelectorAll('[data-save-challenge]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.saveChallenge;
      const challenge = allChallenges.find(ch => ch.key === key);
      const card = btn.closest('.challenge-card');
      if (!challenge || !card) return;
      const value = field => card.querySelector(`[data-edit-field="${field}"]`)?.value.trim() || '';
      const name = value('name');
      const target = parseInt(value('target'));
      if (!name || !target || target < 1) {
        showToast('A név és a célérték megadása kötelező.', 'error');
        return;
      }
      const fields = { name, desc: value('desc'), target, unit: value('unit') || 'db', reward: value('reward') };
      try {
        if (challenge.custom) {
          await challengeService.updateCustomChallenge(challenge.id, currentUser.id, {
            name: fields.name,
            description: fields.desc,
            target: fields.target,
            unit: fields.unit,
            reward: fields.reward
          });
          customChallenges = await challengeService.loadCustomChallenges(currentUser.id);
        } else {
          challengeEdits[key] = fields;
          const storageKey = challengeEditStorageKey();
          if (storageKey) localStorage.setItem(storageKey, JSON.stringify(challengeEdits));
        }
        editingChallengeKey = null;
        renderChallengesView();
        showToast('A kihívás módosításai elmentve.', 'success');
      } catch (e) {
        console.error(e);
        showToast('Nem sikerült menteni a kihívást.', 'error');
      }
    });
  });

  el.querySelectorAll('[data-unlock-challenge]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.unlockChallenge;
      try {
        await challengeService.upsertChallengeState(currentUser.id, key, { start_date: localDateString() });
        challengeState = await challengeService.loadChallengeState(currentUser.id);
        renderChallengesView();
        showToast('A következő könyves kihívás feloldva, a számláló 0-ról indul.', 'success');
      } catch (e) {
        console.error(e);
        showToast('Nem sikerült feloldani a következő kihívást.', 'error');
      }
    });
  });

  document.getElementById('toggleCustomChallengeForm').addEventListener('click', () => {
    showCustomChallengeForm = !showCustomChallengeForm;
    renderChallengesView();
  });

  const saveBtn = document.getElementById('saveCustomChallengeBtn');
  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      const name = document.getElementById('newChallengeName').value.trim();
      const description = document.getElementById('newChallengeDesc').value.trim();
      const category = document.getElementById('newChallengeCategory').value;
      const target = parseInt(document.getElementById('newChallengeTarget').value) || 1;
      const unit = document.getElementById('newChallengeUnit').value.trim() || 'db';
      const reward = document.getElementById('newChallengeReward').value.trim();
      if (!name) { showToast('Add meg a kihívás nevét.', 'error'); return; }
      try {
        await challengeService.insertCustomChallenge(currentUser.id, { name, description, category, target, unit, reward });
        customChallenges = await challengeService.loadCustomChallenges(currentUser.id);
        showCustomChallengeForm = false;
        renderChallengesView();
        showToast('Kihívás hozzáadva.', 'success');
      } catch (e) {
        console.error(e);
        showToast('Nem sikerült menteni a kihívást.', 'error');
      }
    });
  }

  el.querySelectorAll('[data-delete-custom]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Biztosan törlöd ezt a kihívást?')) return;
      try {
        await challengeService.deleteCustomChallenge(btn.dataset.deleteCustom);
        customChallenges = await challengeService.loadCustomChallenges(currentUser.id);
        renderChallengesView();
      } catch (e) {
        console.error(e);
        showToast('Nem sikerült törölni a kihívást.', 'error');
      }
    });
  });

  el.querySelectorAll('[data-pick-challenge]').forEach(sel => {
    sel.addEventListener('change', async () => {
      const key = sel.dataset.pickChallenge;
      try {
        await challengeService.upsertChallengeState(currentUser.id, key, { target_book_id: sel.value || null });
        challengeState = await challengeService.loadChallengeState(currentUser.id);
        renderChallengesView();
      } catch (e) { console.error(e); showToast('Nem sikerült elmenteni a választást.', 'error'); }
    });
  });

  el.querySelectorAll('[data-genre-pick]').forEach(cb => {
    cb.addEventListener('change', async () => {
      const key = cb.dataset.genrePick;
      const bookId = cb.dataset.bookId;
      const state = challengeState[key];
      let ids = state && Array.isArray(state.target_book_ids) ? state.target_book_ids.slice() : [];
      if (cb.checked) { if (!ids.includes(bookId)) ids.push(bookId); }
      else { ids = ids.filter(id => id !== bookId); }
      try {
        await challengeService.upsertChallengeState(currentUser.id, key, { target_book_ids: ids });
        challengeState = await challengeService.loadChallengeState(currentUser.id);
        renderChallengesView();
      } catch (e) { console.error(e); showToast('Nem sikerült menteni a kiválasztást.', 'error'); }
    });
  });

  el.querySelectorAll('[data-start-challenge]').forEach(inp => {
    inp.addEventListener('change', async () => {
      const key = inp.dataset.startChallenge;
      const startDate = inp.value.trim();
      const parsedDate = startDate ? new Date(`${startDate}T00:00:00`) : null;
      if (startDate && (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || Number.isNaN(parsedDate.getTime()) || localDateString(parsedDate) !== startDate)) {
        showToast('A dátum formátuma ÉÉÉÉ-HH-NN legyen, például 2026-05-18.', 'error');
        inp.focus();
        return;
      }
      try {
        await challengeService.upsertChallengeState(currentUser.id, key, { start_date: startDate || null });
        challengeState = await challengeService.loadChallengeState(currentUser.id);
        renderChallengesView();
      } catch (e) {
        console.error('Kezdő dátum mentési hiba:', e);
        const reason = e && typeof e.message === 'string' ? e.message : 'Ismeretlen adatbázis-hiba.';
        showToast(`Nem sikerült menteni a kezdő dátumot: ${reason}`, 'error');
      }
    });
  });

  el.querySelectorAll('[data-manual-inc], [data-manual-dec]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.manualInc || btn.dataset.manualDec;
      const delta = btn.dataset.manualInc ? 1 : -1;
      const ch = customAsChallenges.find(c => c.key === key);
      const current = (challengeState[key] && challengeState[key].manual_progress) || 0;
      const next = Math.max(0, Math.min(ch ? ch.target : 9999, current + delta));
      try {
        await challengeService.upsertChallengeState(currentUser.id, key, { manual_progress: next });
        challengeState = await challengeService.loadChallengeState(currentUser.id);
        renderChallengesView();
      } catch (e) { console.error(e); showToast('Nem sikerült menteni a haladást.', 'error'); }
    });
  });

  el.querySelectorAll('[data-claim-challenge]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.claimChallenge;
      if (!confirm('Teljesítetted ezt a kihívást! Szeretnéd beváltani a jutalmadat?')) return;
      try {
        await challengeService.upsertChallengeState(currentUser.id, key, {
          completed: true, completed_at: new Date().toISOString(),
          reward_claimed: true, claimed_at: new Date().toISOString()
        });
        challengeState = await challengeService.loadChallengeState(currentUser.id);
        justCompletedKeys.add(key);
        renderChallengesView();
        showToast('Jutalom beváltva! 🎉', 'success');
        setTimeout(() => { justCompletedKeys.delete(key); }, 800);
      } catch (e) { console.error(e); showToast('Nem sikerült beváltani a jutalmat.', 'error'); }
    });
  });
}

function render() {
  populateYearFilter();
  populateActivityYearFilter();
  populateStatsYearFilter();
  renderStats();
  renderStatsYear();
  renderActivity();
  renderShelf();
  updateTabViews();
  renderSeasonalHero();
  renderSeasonalDashboard();
  renderSeasonalDecoration();
}

/* ============================================================
   AUTHENTIKÁCIÓ (bejelentkezés / regisztráció / jelszó-visszaállítás)
   ============================================================ */
function showAuthScreen() {
  document.getElementById('authScreen').style.display = 'flex';
  document.getElementById('appScreen').style.display = 'none';
}
function showAppScreen() {
  document.getElementById('authScreen').style.display = 'none';
  document.getElementById('appScreen').style.display = 'block';
}
function setAuthMessage(msg, type) {
  const el = document.getElementById('authMessage');
  el.textContent = msg;
  el.className = 'auth-message' + (type ? ' ' + type : '');
}
function translateAuthError(err) {
  const msg = (err && err.message) || '';
  if (msg.includes('Invalid login credentials')) return 'Hibás e-mail cím vagy jelszó.';
  if (msg.includes('User already registered')) return 'Ezzel az e-mail címmel már van fiók.';
  if (msg.includes('Password should be at least')) return 'A jelszónak legalább 6 karakter hosszúnak kell lennie.';
  if (msg.includes('Email not confirmed')) return 'Még nem erősítetted meg az e-mail címed. Nézd meg a postaládád.';
  return msg || 'Ismeretlen hiba történt. Próbáld újra.';
}

document.getElementById('authTabs').addEventListener('click', (e) => {
  if (!e.target.classList.contains('auth-tab')) return;
  document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
  e.target.classList.add('active');
  const tab = e.target.dataset.authTab;
  document.getElementById('loginForm').style.display = tab === 'login' ? 'flex' : 'none';
  document.getElementById('registerForm').style.display = tab === 'register' ? 'flex' : 'none';
  document.getElementById('forgotForm').style.display = 'none';
  setAuthMessage('');
});
document.getElementById('forgotPasswordLink').addEventListener('click', () => {
  document.getElementById('loginForm').style.display = 'none';
  document.getElementById('registerForm').style.display = 'none';
  document.getElementById('forgotForm').style.display = 'flex';
  setAuthMessage('');
});
document.getElementById('backToLoginLink').addEventListener('click', () => {
  document.getElementById('forgotForm').style.display = 'none';
  document.getElementById('loginForm').style.display = 'flex';
  document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
  document.querySelector('[data-auth-tab="login"]').classList.add('active');
  setAuthMessage('');
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  setAuthMessage('Bejelentkezés...', '');
  try {
    await authService.signIn(document.getElementById('login-email').value, document.getElementById('login-password').value);
  } catch (err) {
    setAuthMessage(translateAuthError(err), 'error');
  }
});
document.getElementById('registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  setAuthMessage('Regisztráció...', '');
  try {
    const data = await authService.signUp(document.getElementById('register-email').value, document.getElementById('register-password').value);
    if (!data.session) {
      setAuthMessage('Sikeres regisztráció! Nézd meg az e-mailjeidet a megerősítéshez, majd jelentkezz be.', 'success');
      document.querySelector('[data-auth-tab="login"]').click();
    }
  } catch (err) {
    setAuthMessage(translateAuthError(err), 'error');
  }
});
document.getElementById('forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  setAuthMessage('Küldés...', '');
  try {
    await authService.sendPasswordReset(document.getElementById('forgot-email').value);
    setAuthMessage('Elküldtük a visszaállító linket, ha létezik ilyen fiók.', 'success');
  } catch (err) {
    setAuthMessage(translateAuthError(err), 'error');
  }
});
document.getElementById('resetPasswordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  setAuthMessage('Mentés...', '');
  try {
    await authService.updatePassword(document.getElementById('reset-password').value);
    setAuthMessage('Új jelszó elmentve! Átirányítunk...', 'success');
    setTimeout(() => { window.location.hash = ''; window.location.reload(); }, 1500);
  } catch (err) {
    setAuthMessage(translateAuthError(err), 'error');
  }
});
document.getElementById('logoutBtn').addEventListener('click', async () => {
  try { await authService.signOut(); } catch (e) { console.error(e); }
});

/* ============ IMPORT (migráció a régi verzióból) ============ */
document.getElementById('importDataBtn').addEventListener('click', () => {
  document.getElementById('importModal').style.display = 'flex';
});
document.getElementById('importCloseBtn').addEventListener('click', () => {
  document.getElementById('importModal').style.display = 'none';
});
document.getElementById('importFileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file || !currentUser) return;
  const statusEl = document.getElementById('importStatus');
  statusEl.textContent = 'Importálás folyamatban...';
  statusEl.className = 'auth-message';
  try {
    const text = await file.text();
    const json = JSON.parse(text);
    const result = await importFromJson(json, currentUser.id, (done, total) => {
      statusEl.textContent = `Importálás: ${done}/${total} könyv...`;
    });
    statusEl.textContent = `Kész! ${result.booksImported} könyv és ${result.logEntriesImported} naplóbejegyzés importálva.` +
      (result.errors.length ? ` (${result.errors.length} hiba - lásd a böngésző konzolját.)` : '');
    statusEl.className = 'auth-message success';
    if (result.errors.length) console.warn('Import hibák:', result.errors);
    await loadBooksAndLog();
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'Nem sikerült beolvasni a fájlt. Ellenőrizd, hogy érvényes JSON export-e.';
    statusEl.className = 'auth-message error';
  }
});

document.getElementById('toggleListBtn').addEventListener('click', () => {
  const body = document.getElementById('listSectionBody');
  const label = document.getElementById('toggleListLabel');
  const arrow = document.getElementById('toggleListArrow');
  const isCollapsed = body.classList.toggle('collapsed');
  label.textContent = isCollapsed ? 'Könyveim megjelenítése' : 'Könyveim elrejtése';
  arrow.textContent = isCollapsed ? '▼' : '▲';
});

/* ============ APP INIT ============ */
let appInitialized = false;
async function initApp() {
  const [todayYear, todayMonth, todayDay] = getBudapestIsoDate().split('-').map(Number);
  document.getElementById('todayDate').textContent = new Date(Date.UTC(todayYear, todayMonth - 1, todayDay, 12)).toLocaleDateString('hu-HU', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Europe/Budapest' });
  if (!appInitialized) {
    populatePlanMonthSelect();
    populateGenreChecks();
    populateMonthFilter();
    populateGenreFilter();
    syncStatusDetails('meglévő');
    appInitialized = true;
  }
  await loadThemeFromProfile();
  await loadBooksAndLog();
  await loadWrappedProfileAndRows();
}

document.addEventListener('keydown', event => {
  if (document.body.classList.contains('wrapped-open')) {
    if (event.key === 'Escape') closeYearWrapped();
    if (event.key === 'ArrowLeft') document.querySelector('.wrapped-prev')?.click();
    if (event.key === 'ArrowRight') document.querySelector('.wrapped-next')?.click();
  }
});

const wrappedScreen = document.getElementById('yearWrappedScreen');
wrappedScreen.addEventListener('touchstart', event => {
  wrappedTouchStartX = event.changedTouches[0].screenX;
  wrappedTouchStartY = event.changedTouches[0].screenY;
}, { passive: true });
wrappedScreen.addEventListener('touchend', event => {
  if (wrappedTouchStartX == null || wrappedTouchStartY == null) return;
  const dx = event.changedTouches[0].screenX - wrappedTouchStartX;
  const dy = event.changedTouches[0].screenY - wrappedTouchStartY;
  if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.3) {
    if (dx < 0) document.querySelector('.wrapped-next')?.click();
    if (dx > 0) document.querySelector('.wrapped-prev')?.click();
  }
  wrappedTouchStartX = null; wrappedTouchStartY = null;
}, { passive: true });
setInterval(() => { if (currentUser) renderYearWrappedTabs(); }, 60000);
let lastHeaderDate = getBudapestIsoDate();
setInterval(() => {
  const today = getBudapestIsoDate();
  const dateChanged = today !== lastHeaderDate;
  if (today !== lastHeaderDate) {
    lastHeaderDate = today;
    const [year, month, day] = today.split('-').map(Number);
    document.getElementById('todayDate').textContent = new Date(Date.UTC(year, month - 1, day, 12)).toLocaleDateString('hu-HU', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Europe/Budapest' });
    renderSeasonalDecoration();
    renderSeasonalDashboard();
  }
  const season = resolveSeason(today, readSeasonOverride());
  if (season !== currentTheme) {
    applyTheme(season);
    renderSeasonThemeOptions();
  }
  if (dateChanged) renderSeasonalHero();
}, 1000);

if (window.location.hash.includes('type=recovery')) {
  document.getElementById('loginForm').style.display = 'none';
  document.getElementById('registerForm').style.display = 'none';
  document.getElementById('forgotForm').style.display = 'none';
  document.getElementById('resetPasswordForm').style.display = 'flex';
  document.getElementById('authTabs').style.display = 'none';
}

authService.onAuthStateChange(async (event, session) => {
  if (session && session.user) {
    currentUser = session.user;
    document.getElementById('accountEmail').textContent = currentUser.email;
    showAppScreen();
    coverService.clearCoverUrlCache();
    await initApp();
  } else {
    currentUser = null;
    showAuthScreen();
  }
});
