// Open Location Code ("Plus Code") encoder, 10 digits (about 14 m). Integer arithmetic throughout so floating-point
// error cannot flip a digit. Works offline, which is the point: a code can be read out over a bad phone line.
const ALPHABET = '23456789CFGHJMPQRVWX';
const PAIR_RESOLUTIONS = [20, 1, 0.05, 0.0025, 0.000125];   // degrees per digit pair

export function plusCode(latitude: number, longitude: number): string {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) throw new RangeError('Latitude and longitude must be numbers.');
  const lat = Math.min(Math.max(latitude, -90), 90 - 1e-9) + 90;
  const lng = ((((longitude + 180) % 360) + 360) % 360);
  // Work in units of the finest cell (1/8000 degree) so every later step is integer division.
  let latUnits = Math.floor(lat * 8000 + 1e-6), lngUnits = Math.floor(lng * 8000 + 1e-6);
  const code: string[] = [];
  const cellsPerDegree = PAIR_RESOLUTIONS.map(r => Math.round(r * 8000));    // 160000, 8000, 400, 20, 1
  for (let i = 0; i < cellsPerDegree.length; i++) {
    const size = cellsPerDegree[i] as number;
    const latDigit = Math.floor(latUnits / size), lngDigit = Math.floor(lngUnits / size);
    code.push(ALPHABET[latDigit] as string, ALPHABET[lngDigit] as string);
    latUnits -= latDigit * size;
    lngUnits -= lngDigit * size;
  }
  return `${code.slice(0, 8).join('')}+${code.slice(8).join('')}`;
}
