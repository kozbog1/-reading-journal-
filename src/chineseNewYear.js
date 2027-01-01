import lunar from 'lunar-javascript';
const animals = ['Patkány','Bivaly','Tigris','Nyúl','Sárkány','Kígyó','Ló','Kecske','Majom','Kakas','Kutya','Disznó'];
const animalFiles = ['rat','ox','tiger','rabbit','dragon','snake','horse','goat','monkey','rooster','dog','pig'];
const elements = ['Fa','Tűz','Föld','Fém','Víz'];
const mod = (n, m) => ((n % m) + m) % m;

export function getChineseNewYear(year) {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw new RangeError('Érvénytelen év.');
  {
    const date = lunar.Lunar.fromYmd(year, 1, 1).getSolar().toYmd();
    const animalIndex = mod(year - 4, 12);
    const elementIndex = Math.floor(mod(year - 4, 10) / 2);
    return {
      date,
      animal: animals[animalIndex], element: elements[elementIndex],
      illustration: '/chinese-new-year/' + animalFiles[animalIndex] + '-' + elementIndex + '.webp',
      yearLabel: 'A ' + elements[elementIndex] + ' ' + animals[animalIndex] + ' éve'
    };
  }
}
