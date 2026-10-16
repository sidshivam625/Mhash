// Small line icons for map markers, as SVG markup (24x24, stroke only). Drawn here, not fetched, so they work under the
// content-security policy and need no icon font.
const svg = (body: string): string =>
  `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  shelter: svg('<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>'),
  station: svg('<circle cx="12" cy="9" r="2"/><path d="M12 11v9"/><path d="M8 5.5a5.5 5.5 0 0 0 0 7"/><path d="M16 5.5a5.5 5.5 0 0 1 0 7"/><path d="M6 3a8.5 8.5 0 0 0 0 12"/><path d="M18 3a8.5 8.5 0 0 1 0 12"/>'),
  fire: svg('<path d="M12 3c.5 3 3 4.5 4.5 7a6 6 0 1 1-11 1.5C6 10 7.5 9 8 7c1 1 2 1 2.5 0 .5-1 1-2.5 1.5-4z"/>'),
  waves: svg('<path d="M2 8c2 0 2.5 2 5 2s3-2 5-2 2.5 2 5 2 3-2 5-2"/><path d="M2 14c2 0 2.5 2 5 2s3-2 5-2 2.5 2 5 2 3-2 5-2"/>'),
  alert: svg('<path d="M12 3 2.5 20h19z"/><path d="M12 10v4"/><path d="M12 17.2v.1"/>'),
  pin: svg('<path d="M12 21s-6.5-5.6-6.5-11A6.5 6.5 0 0 1 18.5 10c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.2"/>')
} as const;

export type IconName = keyof typeof ICONS;

/** Which icon stands for a kind of place. `hazard` is told what the hazard is from the readings, not guessed from a name. */
export function iconFor(entityType: string, hazard: 'fire' | 'waves' | 'other' = 'other'): IconName {
  if (entityType === 'shelter') return 'shelter';
  if (entityType === 'station') return 'station';
  if (entityType === 'hazard_event') return hazard === 'fire' ? 'fire' : hazard === 'waves' ? 'waves' : 'alert';
  return 'pin';
}
