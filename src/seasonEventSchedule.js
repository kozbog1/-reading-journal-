import { getEasterSunday } from './seasonalEvents.js';

function shiftDate(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function getSeasonEventForDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) return null;
  const year = Number(isoDate.slice(0, 4));
  const easter = getEasterSunday(year);
  const windows = [
    { season: 'spring', start: shiftDate(easter, -2), end: shiftDate(easter, 7) },
    { season: 'summer', start: `${year}-06-21`, end: `${year}-07-01` },
    { season: 'autumn', start: `${year}-09-24`, end: `${year}-10-01` },
    { season: 'winter', start: `${year}-11-24`, end: `${year}-12-01` }
  ];
  const event = windows.find(window => isoDate >= window.start && isoDate < window.end);
  if (!event) return null;
  const daysRemaining = Math.round((Date.parse(event.end) - Date.parse(isoDate)) / 86400000);
  return { ...event, year, daysRemaining };
}

export function getSeasonEventPreview(season, isoDate) {
  if (!['spring', 'summer', 'autumn', 'winter'].includes(season)) return null;
  return { season, year: Number(isoDate.slice(0, 4)), daysRemaining: null, preview: true };
}
