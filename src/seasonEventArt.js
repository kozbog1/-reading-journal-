export const SEASON_EVENT_ART = {
  spring: { name: 'Tavaszi event', color: '#b8a7f2', layers: [['spring-crack', 0], ['spring-layer', 1]] },
  summer: { name: 'Nyári event', color: '#bce5d1', layers: [['summer-flowers', 0], ['summer-rainbow', 1]] },
  autumn: { name: 'Őszi event', color: '#f1bde8', layers: [['autumn-logs', 0], ['autumn-flame', 0.34], ['autumn-marshmallows', 1]] },
  winter: { name: 'Téli event', color: '#a7d5f5', layers: [['winter-decor', 0], ['winter-star', 1], ['winter-gifts', 1]] }
};

export function getSeasonEventArt(season, progress) {
  const config = SEASON_EVENT_ART[season];
  if (!config) return null;
  const fraction = Math.max(0, Math.min(1, Number(progress) || 0));
  const layers = config.layers.map(([file, threshold]) => ({
    file,
    visible: fraction > threshold || (threshold === 1 && fraction === 1),
    progressive: threshold < 1,
    reveal: threshold < 1 ? Math.max(0, (fraction - threshold) / (1 - threshold)) : 1
  }));
  return { ...config, fraction, layers };
}
