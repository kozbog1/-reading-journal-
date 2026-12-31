export const BUDAPEST_TIME_ZONE = 'Europe/Budapest';

export const SEASONS = {
  spring: { id: 'spring', name: 'Tündérkert', seasonName: 'Tavasz', base: '#F4F7EE', text: '#435343', primary: '#A9C6A0', secondary: '#E9BFCB', accent: '#B9A8D9', phrase: 'Új kezdetek, új történetek.' },
  summer: { id: 'summer', name: 'Napsütötte olvasópart', seasonName: 'Nyár', base: '#FFF5E5', text: '#574536', primary: '#F2C879', secondary: '#F2A985', accent: '#8FC7C2', phrase: 'Olvass a napfényben.' },
  autumn: { id: 'autumn', name: 'Őszi kuckó', seasonName: 'Ősz', base: '#F7EBDD', text: '#514034', primary: '#C9855D', secondary: '#B8A078', accent: '#89916C', phrase: 'Még egy fejezet, még egy meghitt este.' },
  winter: { id: 'winter', name: 'Havas mesevilág', seasonName: 'Tél', base: '#EEF3F8', text: '#3E4B5D', primary: '#9EBBD5', secondary: '#C9C4E8', accent: '#D5E4ED', phrase: 'Bújj be, és olvass tovább.' }
};

export function getBudapestIsoDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: BUDAPEST_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = type => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function getSeasonForDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) return 'winter';
  const month = Number(isoDate.slice(5, 7));
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

export function getNextSeasonChangeDate(isoDate) {
  const year = Number(isoDate.slice(0, 4));
  const candidates = [3, 6, 9, 12].map(month => `${year}-${String(month).padStart(2, '0')}-01`);
  return candidates.find(date => date > isoDate) || `${year + 1}-03-01`;
}

export function resolveSeason(isoDate, override = null) {
  if (override && SEASONS[override.season] && /^\d{4}-\d{2}-\d{2}$/.test(override.expiresAt || '') && isoDate < override.expiresAt) return override.season;
  return getSeasonForDate(isoDate);
}

export const SEASONAL_CHALLENGES = {
  spring: ['Olvass el egy verseskötetet.', 'Fedezz fel egy új szerzőt.', 'Válassz egy könyvet virágos borítóval.'],
  summer: ['Olvass egy könyvet a szabadban.', 'Fedezz fel egy új műfajt.', 'Válassz egy történetet, amely vízparton játszódik.'],
  autumn: ['Olvass el egy krimit vagy thrillert.', 'Válassz egy magyar szerzőtől könyvet.', 'Próbálj ki egy Dark Academia történetet.'],
  winter: ['Olvass el egy kuckózós téli történetet.', 'Keress havas borítójú könyvet.', 'Fejezz be egy könyvet egy téli estén.']
};
