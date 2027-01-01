import { getChineseNewYear } from './chineseNewYear.js';

export const EVENT_CATEGORIES = [
  { id: 'holidays', label: 'Magyar ünnepnapok' },
  { id: 'worldDays', label: 'Nemzetközi világnapok' },
  { id: 'special', label: 'Különleges alkalmak' }
];
export const DEFAULT_EVENT_PREFERENCES = { holidays: true, worldDays: true, special: true };

// kind determines display priority. category preserves the existing settings.
const priorities = { personal_event: 0, public: 1, memorial: 2, tradition: 3, international: 4, informal: 5 };
const categories = { personal_event: 'personal_event', public: 'holidays', memorial: 'holidays', tradition: 'special', international: 'worldDays', informal: 'worldDays' };
const hungarySource = 'https://njt.hu/';
const unSource = 'https://www.un.org/observances/list-days-weeks';
const unescoSource = 'https://www.unesco.org/en/days';
const whoSource = 'https://www.who.int/campaigns';
function entry(id, title, kind, date, subject, source = '') {
  return { id, title, kind, date, subject, category: categories[kind], priority: priorities[kind],
    illustration: '/observances/' + id + '.webp', alt: subject, source: kind === 'personal_event' ? 'personal' : source || hungarySource, active: true };
}
const fixed = [
 ['szuletesnapom','Születésnapom','personal_event','09-10','Születésnapi torta és ajándékok'],
 ['uj-ev','Újév','public','01-01','Pasztellszínű tűzijáték, csillagok'],
 ['vizkereszt','Vízkereszt','tradition','01-06','Aranycsillag'],
 ['magyar-kultura','A magyar kultúra napja','tradition','01-22','Könyv és írótoll'],
 ['valentin','Valentin-nap','tradition','02-14','Szív és rózsák'],
 ['nonap','Nemzetközi nőnap','tradition','03-08','Pasztell virágcsokor'],
 ['marcius-15','Nemzeti ünnep','public','03-15','Magyar kokárda'],
 ['magyar-kolteszet','A magyar költészet napja','tradition','04-11','Nyitott könyv és írótoll'],
 ['munka','A munka ünnepe','public','05-01','Szalagokkal díszített májusfa'],
 ['osszetartozas','A nemzeti összetartozás napja','memorial','06-04','Nemzeti színű szalag'],
 ['allamalapitas','Az államalapítás ünnepe','public','08-20','Szent Korona, kenyér és búza'],
 ['aradi','Az aradi vértanúk emléknapja','memorial','10-06','Visszafogott emlékgyertya'],
 ['oktober-23','Nemzeti ünnep','public','10-23','Lyukas magyar zászló'],
 ['mindenszentek','Mindenszentek','public','11-01','Gyertya és fehér virágok'],
 ['halottak','Halottak napja','memorial','11-02','Finoman világító mécses'],
 ['marton','Márton-nap','tradition','11-11','Fehér liba'],
 ['mikulas','Mikulás','tradition','12-06','Piros csizma és ajándékok'],
 ['szenteste','Szenteste','tradition','12-24','Karácsonyi csengők'],
 ['karacsony','Karácsony','public','12-25','Díszített karácsonyfa'],
 ['karacsony-masnap','Karácsony','public','12-26','Pasztellszínű karácsonyfadíszek'],
 ['szilveszter','Szilveszter','tradition','12-31','Tűzijáték és aranycsillagok']
].map(([id,title,kind,date,subject]) => entry(id,title,kind,{ fixed: date },subject));
const movable = [
 ['kinai-ujev','Kínai újév','tradition',{ chineseNewYear: true },'Kínai állatövi állat, lampionok és virágzó ágak'],
 ['hamvazoszerda','Hamvazószerda','tradition',{ easter: -46 },'Hamukereszt és hamutál'],
 ['viragvasarnap','Virágvasárnap','tradition',{ easter: -7 },'Barkaágak'],
 ['nagypentek','Nagypéntek','public',{ easter: -2 },'Egyszerű kereszt lila lepelben'],
 ['nagyszombat','Nagyszombat','tradition',{ easter: -1 },'Égő gyertya'],
 ['husvetvasarnap','Húsvétvasárnap','public',{ easter: 0 },'Nyuszi és festett tojások'],
 ['husvethetfo','Húsvéthétfő','public',{ easter: 1 },'Festett tojások és virágok'],
 ['anyak','Anyák napja','tradition',{ sunday: [5,1] },'Virágcsokor és szív'],
 ['punkosdvasarnap','Pünkösdvasárnap','public',{ easter: 49 },'Fehér galamb és pünkösdi rózsa'],
 ['punkosdhetfo','Pünkösdhétfő','public',{ easter: 50 },'Pünkösdi rózsa'],
 ['apak','Apák napja','tradition',{ sunday: [6,3] },'Szív és ajándék'],
 ['gyermeknap','Gyermeknap','tradition',{ sunday: [5,-1] },'Pasztellszínű lufik'],
 ...[1,2,3,4].map(n => ['advent-' + n, ['','Advent első vasárnapja','Advent második vasárnapja','Advent harmadik vasárnapja','Advent negyedik vasárnapja'][n], 'tradition', { advent: n }, n + ' égő adventi gyertya'])
].map(([id,title,kind,date,subject]) => entry(id,title,kind,date,subject));
const world = [
 ['oktatas','Az oktatás nemzetközi napja','01-24','Könyvek és ceruzák',unSource],
 ['konyvajandek','Nemzetközi könyvajándékozási nap','02-14','Becsomagolt könyv','https://www.bookgivingday.com/',true],
 ['anyanyelv','Az anyanyelv nemzetközi napja','02-21','Könyv lebegő betűkkel',unescoSource],
 ['vadvilag','A vadvilág világnapja','03-03','Erdei állatok',unSource],
 ['boldogsag','A boldogság világnapja','03-20','Napocska és színes felhők',unSource],
 ['kolteszet','A költészet világnapja','03-21','Verseskönyv és írótoll',unescoSource],
 ['viz','A víz világnapja','03-22','Vízcsepp és hullámok',unSource],
 ['szinhaz','Színházi világnap','03-27','Színházi maszkok','https://www.world-theatre-day.org/',true],
 ['gyerekkonyv','A gyermekkönyvek nemzetközi napja','04-02','Mesekönyv','https://www.ibby.org/',true],
 ['egeszseg','Az egészség világnapja','04-07','Szív és sztetoszkóp','https://www.who.int/campaigns/world-health-day'],
 ['muveszet','A művészet világnapja','04-15','Festőpaletta és ecset',unescoSource],
 ['fold','A Föld napja','04-22','Földgömb és virágok',unSource],
 ['konyv','A könyv és a szerzői jog világnapja','04-23','Könyvkupac',unescoSource],
 ['tanc','A tánc világnapja','04-29','Balettcipő','https://www.international-dance-day.org/',true],
 ['csalad','A család nemzetközi napja','05-15','Házikó és szívek',unSource],
 ['mehek','A méhek világnapja','05-20','Méhecske és virágok',unSource],
 ['biodiverzitas','A biológiai sokféleség nemzetközi napja','05-22','Növények és állatok',unSource],
 ['kornyezet','Környezetvédelmi világnap','06-05','Földgömb és levelek',unSource],
 ['oce an','Az óceánok világnapja','06-08','Kagylók és tengeri csillagok',unSource],
 ['hold','A Hold nemzetközi napja','07-20','Hold és csillagok',unSource],
 ['baratsag','A barátság nemzetközi napja','07-30','Összekapcsolódó szívek',unSource],
 ['macskak','A macskák nemzetközi napja','08-08','Alvó cica','https://icatcare.org/',true],
 ['kutyak','A kutyák nemzetközi napja','08-26','Kiskutya','https://www.dogdayfoundation.org/',true],
 ['irastudas','Az írástudás nemzetközi napja','09-08','Nyitott könyv és betűk',unescoSource],
 ['bek e','A béke nemzetközi napja','09-21','Fehér galamb',unSource],
 ['turizmus','A turizmus világnapja','09-27','Bőrönd és földgömb','https://www.unwto.org/world-tourism-day'],
 ['allatok','Az állatok világnapja','10-04','Erdei állatok','https://www.worldanimalday.org.uk/',true],
 ['lelki-egeszseg','A lelki egészség világnapja','10-10','Szív és puha felhők','https://www.who.int/campaigns/world-mental-health-day'],
 ['tudomany','A tudomány világnapja','11-10','Bolygók és lombik',unescoSource],
 ['kedvesseg','A kedvesség világnapja','11-13','Szívek és virágok','https://www.theworldkindnessmovement.org/',true],
 ['hegyek','A hegyek nemzetközi napja','12-11','Havas hegycsúcsok',unSource]
].map(([id,title,date,subject,source,informal]) => entry(id.replace(/ /g,''),title,informal ? 'informal' : 'international',{ fixed: date },subject,source));

export const OBSERVANCES = [...fixed, ...movable, ...world];
function iso(date) { return date.toISOString().slice(0,10); }
function utc(year, month, day) { return new Date(Date.UTC(year, month - 1, day)); }
export function getEasterSunday(year) {
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4;
  const f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30;
  const i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
  const month=Math.floor((h+l-7*m+114)/31),day=(h+l-7*m+114)%31+1;
  return iso(utc(year,month,day));
}
function shift(date, days) { return iso(new Date(new Date(date + 'T00:00:00Z').getTime() + days*86400000)); }
function resolveDate(rule, year) {
  if (rule.chineseNewYear) return getChineseNewYear(year).date;
  if (rule.fixed) return year + '-' + rule.fixed;
  if (rule.easter != null) return shift(getEasterSunday(year), rule.easter);
  if (rule.sunday) {
    const [month,n] = rule.sunday;
    if (n === -1) { const last=utc(year,month+1,0); return shift(iso(last),-last.getUTCDay()); }
    const first=utc(year,month,1);
    return shift(iso(first),(7-first.getUTCDay())%7+7*(n-1));
  }
  const christmas=utc(year,12,25);
  const fourth=shift(iso(christmas),-(christmas.getUTCDay() || 7));
  return shift(fourth,-7*(4-rule.advent));
}
export function getEventsForYear(year) {
  return OBSERVANCES.filter(item => item.active).map(item => {
    if (item.date.chineseNewYear) {
      const chinese = getChineseNewYear(year);
      return { ...item, ...chinese, alt: 'Kínai újév · ' + chinese.yearLabel };
    }
    return { ...item, date: resolveDate(item.date,year) };
  })
    .sort((a,b) => a.date.localeCompare(b.date) || a.priority-b.priority || a.id.localeCompare(b.id));
}
export function getEventsForDate(date, preferences = DEFAULT_EVENT_PREFERENCES) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return [];
  return getEventsForYear(Number(date.slice(0,4))).filter(event => event.date === date && preferences[event.category] !== false);
}
export function getEventsForMonth(year, month, preferences = DEFAULT_EVENT_PREFERENCES) {
  const prefix=year + '-' + String(month).padStart(2,'0') + '-';
  return getEventsForYear(year).filter(event => event.date.startsWith(prefix) && preferences[event.category] !== false);
}
