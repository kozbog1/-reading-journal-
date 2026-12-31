export const EVENT_CATEGORIES = [
  { id: 'holidays', label: 'Magyar ünnepnapok' },
  { id: 'worldDays', label: 'Nemzetközi világnapok' },
  { id: 'special', label: 'Különleges alkalmak' }
];

export const DEFAULT_EVENT_PREFERENCES = { holidays: true, worldDays: true, special: true };

function addDays(date, amount) {
  const copy = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + amount));
  return `${copy.getUTCFullYear()}-${String(copy.getUTCMonth() + 1).padStart(2, '0')}-${String(copy.getUTCDate()).padStart(2, '0')}`;
}

export function getEasterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function fixedEvent(date, category, title, description) { return { date, category, title, description }; }

export function getEventsForYear(year) {
  const fixed = [
    fixedEvent(`${year}-01-01`, 'holidays', 'Újév', 'Az év első napja, új történetek és új kezdetek.'),
    fixedEvent(`${year}-03-15`, 'holidays', 'Nemzeti ünnep', 'Az 1848–49-es forradalom és szabadságharc emléknapja.'),
    fixedEvent(`${year}-05-01`, 'holidays', 'A munka ünnepe', 'Pihenőnap egy kis olvasással.'),
    fixedEvent(`${year}-08-20`, 'holidays', 'Szent István napja', 'Magyarország államalapításának ünnepe.'),
    fixedEvent(`${year}-10-23`, 'holidays', 'Nemzeti ünnep', 'Az 1956-os forradalom és szabadságharc emléknapja.'),
    fixedEvent(`${year}-11-01`, 'holidays', 'Mindenszentek', 'Emlékezés és csendes őszi nap.'),
    fixedEvent(`${year}-12-24`, 'holidays', 'Szenteste', 'Meghitt készülődés, fények és ünnepi történetek.'),
    fixedEvent(`${year}-12-25`, 'holidays', 'Karácsony', 'Meghitt ünnep, pihenés és egy jó könyv.'),
    fixedEvent(`${year}-12-26`, 'holidays', 'Karácsony másnapja', 'Ünnepi együttlét és nyugodt olvasóidő.'),
    fixedEvent(`${year}-12-31`, 'special', 'Szilveszter', 'Búcsúztasd az évet egy csillogó, ünnepi pillanattal.'),
    fixedEvent(`${year}-03-21`, 'worldDays', 'A költészet világnapja', 'Ünnepeld a verseket egy kedvenc soroddal.'),
    fixedEvent(`${year}-04-02`, 'worldDays', 'A gyermekkönyvek nemzetközi napja', 'Fedezz fel újra egy történetet gyerekkorodból.'),
    fixedEvent(`${year}-04-22`, 'worldDays', 'A Föld napja', 'Olvass ma a természetről, vagy tölts egy kis időt a szabadban.'),
    fixedEvent(`${year}-04-23`, 'worldDays', 'A könyv és a szerzői jog világnapja', 'Ma a könyvek és az alkotóik kerülnek a középpontba.'),
    fixedEvent(`${year}-09-08`, 'worldDays', 'Az írástudás nemzetközi napja', 'A történetekhez vezető út ünnepe.'),
    fixedEvent(`${year}-10-04`, 'worldDays', 'Az állatok világnapja', 'Olvass egy állatokról szóló történetet.'),
    fixedEvent(`${year}-11-13`, 'worldDays', 'A magyar nyelv napja', 'Ünnepeld a magyar szavakat és történeteket.'),
    fixedEvent(`${year}-02-14`, 'special', 'Valentin-nap', 'Egy szerelmes történet vagy egy kis énidő is belefér.'),
    fixedEvent(`${year}-10-31`, 'special', 'Halloween', 'Tökéletes este egy borzongató olvasmányhoz.')
  ];
  const easter = getEasterSunday(year);
  const easterDate = new Date(`${easter}T00:00:00Z`);
  const holidays = [
    fixedEvent(easter, 'holidays', 'Húsvétvasárnap', 'Tavaszi ünnep nyuszikkal, virágokkal és színes történetekkel.'),
    fixedEvent(addDays(easterDate, -2), 'holidays', 'Nagypéntek', 'Húsvét előtti munkaszüneti nap.'),
    fixedEvent(addDays(easterDate, 1), 'holidays', 'Húsvéthétfő', 'A húsvéti ünnepkör munkaszüneti napja.'),
    fixedEvent(addDays(easterDate, 50), 'holidays', 'Pünkösdhétfő', 'Pünkösd hétfői munkaszüneti napja.')
  ];
  const firstMay = new Date(Date.UTC(year, 4, 1));
  const mothersDay = 1 + ((7 - firstMay.getUTCDay()) % 7);
  fixed.push(fixedEvent(`${year}-05-${String(mothersDay).padStart(2, '0')}`, 'special', 'Anyák napja', 'Egy kedves üzenet és egy közös történet szép ajándék lehet.'));
  return [...fixed, ...holidays].sort((a, b) => a.date.localeCompare(b.date));
}

export function getEventsForDate(date, preferences = DEFAULT_EVENT_PREFERENCES) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return [];
  const year = Number(date.slice(0, 4));
  return getEventsForYear(year).filter(event => event.date === date && preferences[event.category] !== false);
}

export function getEventsForMonth(year, month, preferences = DEFAULT_EVENT_PREFERENCES) {
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;
  return getEventsForYear(year).filter(event => event.date.startsWith(prefix) && preferences[event.category] !== false);
}
