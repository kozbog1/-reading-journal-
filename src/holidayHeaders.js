export const CHRISTMAS_HEADERS = {
  '12-24': {
    id: 'christmas-24', image: '/christmas-24.jpg', tone: 'light',
    name: 'Karácsonyi varázslat', greeting: 'Békés, boldog karácsonyt!',
    phrase: 'A legszebb történetek néha az ünnepek csendjében születnek.'
  },
  '12-25': {
    id: 'christmas-25', image: '/christmas-25.jpg', tone: 'dark',
    name: 'Ragyogó karácsony', greeting: 'Boldog karácsonyt!',
    phrase: 'Egy kis nyugalom, egy jó könyv és az ünnep varázsa.'
  },
  '12-26': {
    id: 'christmas-26', image: '/christmas-26.jpg', tone: 'dark',
    name: 'Ünnepi álom', greeting: 'Az ünnep varázsa folytatódik.',
    phrase: 'Lassíts le, helyezkedj kényelembe, és merülj el egy történetben.'
  }
};

export function getChristmasHeader(budapestIsoDate) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(budapestIsoDate || ''))
    ? CHRISTMAS_HEADERS[budapestIsoDate.slice(5)] || null : null;
}

export const WINTER_HEADER = {
  id: 'winter-snowflakes',
  image: '/winter-snowflakes.webp',
  greeting: 'TÉL · HÓPELYHEK VARÁZSA',
  phrase: 'Odakint hull a hó, idebent új történetek várnak.'
};

export const SUMMER_HEADER = {
  id: 'summer-seaside',
  image: '/summer-seaside.webp'
};

export const SPRING_HEADER = {
  id: 'spring-meadow',
  image: '/spring-meadow.webp'
};

export const AUTUMN_HEADER = {
  id: 'autumn-sunflowers',
  image: '/autumn-sunflowers.webp'
};
