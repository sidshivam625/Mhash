import { EVIDENCE_COLOUR, HAZARD_COLOURS, HAZARD_NEUTRAL, NOT_TRACKED, type ColourBy, type MapModel } from '@/lib/geoMapData';
import { BUCKET_LABEL, BUCKET_ORDER } from '@/lib/spatial';

interface Props { model: MapModel; colourBy: ColourBy; density: boolean; pulses: boolean }

const Swatch = ({ colour, dashed = false, ring = false }: { colour: string; dashed?: boolean; ring?: boolean }) => (
  <span className={`legend-swatch${dashed ? ' legend-swatch--dashed' : ''}${ring ? ' legend-swatch--ring' : ''}`} style={{ '--c': colour } as React.CSSProperties} aria-hidden />
);

/** Every colour and symbol on the map, in words. Only what is actually drawn is listed. */
export function MapLegend({ model, colourBy, density, pulses }: Props) {
  const used = new Set<string>();
  for (const collection of [model.zones, model.roads]) for (const f of collection.features) used.add(String(f.properties?.colour));
  for (const p of model.points) used.add(p.colour);

  const evidence = BUCKET_ORDER.filter(bucket => used.has(EVIDENCE_COLOUR[bucket]));
  const hasStaleRoad = model.roads.features.some(f => f.properties?.stale === 1);
  const hasFire = model.fireAreas.length > 0;
  const readingLabels = [...new Set(model.readings.map(r => r.label))];

  return (
    <div className="map-legend">
      {colourBy === 'evidence' ? (
        <div className="map-legend__group" aria-label="Evidence age">
          <strong>How current is the newest report?</strong>
          {evidence.map(bucket => <span key={bucket} className="legend-item"><Swatch colour={EVIDENCE_COLOUR[bucket]} />{BUCKET_LABEL[bucket]}</span>)}
          {used.has(NOT_TRACKED) && <span className="legend-item"><Swatch colour={NOT_TRACKED} />Not tracked</span>}
          {hasStaleRoad && <span className="legend-item"><Swatch colour="#ef4444" dashed />Dashed road: past its limit or no usable report</span>}
        </div>
      ) : (
        <div className="map-legend__group" aria-label="Hazard level">
          <strong>How serious is the reported level?</strong>
          <span className="legend-item"><span className="legend-ramp" style={{ background: `linear-gradient(90deg, ${HAZARD_COLOURS.slice(1).join(',')})` }} aria-hidden />lowest to highest reported level</span>
          <span className="legend-item"><Swatch colour={HAZARD_NEUTRAL} />Ended, lifted or not rated</span>
          <span className="legend-item"><Swatch colour={NOT_TRACKED} />No hazard level reported</span>
          <span className="hint">A hazard level is not the same as how current the report is: switch to Evidence age for that.</span>
        </div>
      )}
      {(hasFire || readingLabels.length > 0 || pulses || density) && (
        <div className="map-legend__group" aria-label="Overlays">
          <strong>Overlays</strong>
          {hasFire && <span className="legend-item"><Swatch colour="#f97316" ring />Reported burned area, drawn as a circle of that area (not the real fire edge)</span>}
          {readingLabels.map(label => <span key={label} className="legend-item"><Swatch colour={label === 'Wave height' ? '#22d3ee' : '#38bdf8'} ring />{label}, circle sized by the reading</span>)}
          {pulses && model.pulses.features.length > 0 && <span className="legend-item"><Swatch colour="#fbbf24" ring />Pulsing ring: reports disagree</span>}
          {density && <span className="legend-item"><Swatch colour="#818cf8" />Glow: where more reports come from. Dark areas have little reporting.</span>}
          {model.readings.some(r => r.unreviewed) && <span className="hint">Faint circles use a report that has not been reviewed yet.</span>}
        </div>
      )}
    </div>
  );
}
