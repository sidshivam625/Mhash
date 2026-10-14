// A schematic map of the places an incident tracks. No tiles and no routing: it is a picture of where the evidence
// is, with a text list underneath so nothing depends on seeing the picture.
import { useMemo, useState } from 'react';
import type { Entity } from '@/api/types/workspace';
import type { ItemState } from '@/api/types/public';
import { fitProjection, pathOf } from '@/lib/mapProjection';

interface PlaceMapProps {
  entities: Entity[];
  /** Worst state per entity, drawn as outline style as well as colour. */
  stateByEntity?: Record<string, ItemState>;
  onSelect?: (entityKey: string) => void;
}

/** With many places the labels overlap, so they appear on hover or focus instead of all at once. */
const LABEL_ALL_UP_TO = 8;
const POINT_SHAPES: Record<string, 'square' | 'diamond' | 'circle'> = { shelter: 'square', station: 'diamond' };

export function PlaceMap({ entities, stateByEntity = {}, onSelect }: PlaceMapProps) {
  const types = useMemo(() => [...new Set(entities.filter(e => e.geometry).map(e => e.entity_type))].sort(), [entities]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const shown = entities.filter(e => e.geometry && !hidden.has(e.entity_type));
  const projection = useMemo(() => fitProjection(entities.map(e => e.geometry)), [entities]);

  if (!projection) return <p className="hint">No location geometry is available for these places.</p>;
  const toggle = (type: string) => setHidden(current => { const next = new Set(current); if (!next.delete(type)) next.add(type); return next; });

  return (
    <figure className={`place-map${shown.length <= LABEL_ALL_UP_TO ? ' place-map--labelled' : ''}`}>
      <div className="place-map__filters" role="group" aria-label="Show on map">
        {types.map(type => (
          <button key={type} type="button" className={`chip${hidden.has(type) ? '' : ' is-active'}`} aria-pressed={!hidden.has(type)} onClick={() => toggle(type)}>
            {type.replaceAll('_', ' ')}
          </button>
        ))}
      </div>
      <svg viewBox={`0 0 ${projection.width} ${projection.height}`} role="img" aria-label="Schematic map of tracked places. Not a navigation map.">
        {shown.map(entity => {
          const geometry = entity.geometry!;
          const state = stateByEntity[entity.entity_key];
          const cls = `map-shape map-shape--${entity.entity_type}${state ? ` map-shape--${state}` : ''}`;
          const select = onSelect ? { onClick: () => onSelect(entity.entity_key), tabIndex: 0, role: 'button', onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') onSelect(entity.entity_key); } } : {};
          if (geometry.type === 'Point') {
            const [x, y] = projection.project(geometry.coordinates as [number, number]);
            const shape = POINT_SHAPES[entity.entity_type] ?? 'circle';
            return (
              <g key={entity.entity_key} className={cls} {...select} aria-label={entity.name}>
                <title>{entity.name}</title>
                {shape === 'square' && <rect x={x - 8} y={y - 8} width={16} height={16} />}
                {shape === 'diamond' && <polygon points={`${x},${y - 10} ${x + 10},${y} ${x},${y + 10} ${x - 10},${y}`} />}
                {shape === 'circle' && <circle cx={x} cy={y} r={8} />}
                <text x={x + 13} y={y + 4}>{entity.name}</text>
              </g>
            );
          }
          const d = pathOf(geometry, projection);
          if (!d) return null;
          const [lx, ly] = projection.project(firstPosition(geometry.coordinates));
          return (
            <g key={entity.entity_key} className={cls} {...select} aria-label={entity.name}>
              <title>{entity.name}</title>
              <path d={d} />
              <text x={lx + 6} y={ly - 6}>{entity.name}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="hint">Schematic only: shapes show where tracked places are, not routes or a basemap. Dashed outlines are out of date.</figcaption>
    </figure>
  );
}

function firstPosition(coordinates: unknown): [number, number] {
  let value = coordinates;
  while (Array.isArray(value) && Array.isArray(value[0])) value = value[0];
  return value as [number, number];
}
