export const BUDAPEST_TIME_ZONE = 'Europe/Budapest';

export function getNewYearHeader(isoDate) {
  if (!/^\d{4}-(12-31|01-01)$/.test(String(isoDate || ''))) return null;
  const year = Number(isoDate.slice(0, 4)) + (isoDate.endsWith('12-31') ? 1 : 0);
  return { year, greeting: 'Boldog új évet! ✨', phrase: `${year} – Egy új év, tele új történetekkel.` };
}

export const SEASONS = {
  spring: { id: 'spring', name: 'Tündérkert', seasonName: 'Tavasz', base: '#EEF2E8', text: '#314033', primary: '#55764D', secondary: '#C77A8D', accent: '#72558E', phrase: 'Új kezdetek, új történetek.' },
  summer: { id: 'summer', name: 'Napsütötte olvasópart', seasonName: 'Nyár', base: '#F5EBD7', text: '#493625', primary: '#9B5E00', secondary: '#C66B48', accent: '#397F78', phrase: 'Olvass a napfényben.' },
  autumn: { id: 'autumn', name: 'Őszi kuckó', seasonName: 'Ősz', base: '#F7EBDD', text: '#514034', primary: '#C9855D', secondary: '#B8A078', accent: '#89916C', phrase: 'Még egy fejezet, még egy meghitt este.' },
  winter: { id: 'winter', name: 'Havas mesevilág', seasonName: 'Tél', base: '#E7EDF5', text: '#303E52', primary: '#456681', secondary: '#8777B2', accent: '#5D829F', phrase: 'Bújj be, és olvass tovább.' }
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
