// Plus Code (Open Location Code) encoding for 10 digits (about 14 m). Integer arithmetic, no network, works
// offline. Shared by the browser (location-first reporting) and the tests.
const ALPHABET = '23456789CFGHJMPQRVWX';
export function plusCode(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error('Latitude and longitude must be numbers.');
  const la = Math.min(Math.max(lat, -90), 90 - 1e-9), ln = ((lng + 180) % 360 + 360) % 360 - 180;
  let a = Math.floor((la + 90) * 8000 + 1e-7), o = Math.floor((ln + 180) * 8000 + 1e-7);   // units of 1/8000 degree
  const res = [160000, 8000, 400, 20, 1];
  let code = '';
  for (let i = 0; i < 5; i++) {
    const da = Math.floor(a / res[i]), dn = Math.floor(o / res[i]);
    a -= da * res[i]; o -= dn * res[i];
    code += ALPHABET[da] + ALPHABET[dn];
    if (i === 3) code += '+';
  }
  return code;
}
