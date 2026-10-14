// Seeded, forkable random numbers. Same seed + same label => same stream, so changing one scenario
// parameter does not reshuffle unrelated parts of the world.
function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

export function makeRng(seed, label = '') {
  let s = (fnv1a(`${seed}:${label}`) ^ (Number(seed) >>> 0)) >>> 0;
  const next = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const api = {
    next,
    range: (a, b) => a + (b - a) * next(),
    int: (a, b) => Math.floor(a + (b - a + 1) * next()),
    chance: p => next() < p,
    pick: list => list[Math.floor(next() * list.length)],
    normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
    // Heavy-tailed positive delay around a median, e.g. a feed that is usually 15 min late but sometimes hours.
    lognormal: (median, sigma) => median * Math.exp(sigma * api.normal()),
    shuffle: list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
    fork: sub => makeRng(seed, `${label}/${sub}`)
  };
  return api;
}
