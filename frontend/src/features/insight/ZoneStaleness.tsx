import { useMemo, useState } from 'react';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { useSession } from '@/state/SessionContext';
import { useOverview } from '@/hooks/useOverview';
import { variableName } from '@/lib/evidence';
import { BUCKET_LABEL, BUCKET_ORDER, bucketOf, buildZoneCoverage, type Bucket, type ZoneCell } from '@/lib/spatial';
import { formatAgo, formatDuration } from '@/lib/time';
import { GeoMap } from '@/components/map/GeoMapLazy';
import { EVIDENCE_COLOUR } from '@/lib/geoMapData';

/**
 * Where is the picture old? Each evacuation zone is coloured by its worst property, and the table beside the map says the
 * same in words. Verdicts come from the database's freshness rules; the bands are relative to each property's own limit.
 */
export function ZoneStaleness() {
  const overview = useOverview();
  const { bootstrap } = useSession();
  const [selected, setSelected] = useState<string | null>(null);

  const coverage = useMemo(() => overview.data ? buildZoneCoverage(overview.data.cards, overview.data.entities) : null, [overview.data]);

  if (overview.error) return <ErrorState message={overview.error.message} onRetry={overview.reload} />;
  if (!coverage) return <LoadingBlock label="Reading the zones…" />;
  if (!coverage.cells.length) return <p className="hint">This incident has no zones with an outline, so there is nothing to colour. The heat map below still shows every property.</p>;

  const zoneBuckets = Object.fromEntries(coverage.cells.map(c => [c.zone.entity_key, c.worst])) as Record<string, Bucket>;
  const active = coverage.cells.find(c => c.zone.entity_key === selected) ?? null;

  const columns: Column<ZoneCell>[] = [
    { header: 'Zone', render: c => <button type="button" className="link-button" onClick={() => setSelected(c.zone.entity_key)}>{c.zone.name}</button> },
    { header: 'Overall', render: c => <BucketTag bucket={c.worst} /> },
    { header: 'Tracked', render: c => c.cards.length, className: 'num' },
    { header: 'Newest report', render: c => c.newestAgeSeconds === null ? '—' : formatAgo(c.newestAgeSeconds), className: 'num' },
    { header: 'Oldest report', render: c => c.oldestAgeSeconds === null ? '—' : formatAgo(c.oldestAgeSeconds), className: 'num' }
  ];

  return (
    <div className="spatial">
      <div className="spatial__map">
        <GeoMap entities={overview.data!.entities} cards={overview.data!.cards} bucketOverride={zoneBuckets} lockColour height={460}
          selected={selected} onSelect={key => { if (coverage.cells.some(c => c.zone.entity_key === key)) setSelected(key); }} />
      </div>
      <div className="spatial__side">
        {active ? <ZoneDetail cell={active} variableLabel={key => variableName(bootstrap, key)} onClose={() => setSelected(null)} />
          : <p className="hint">Select a zone on the map or in the table to see which properties make it look old.</p>}
        <DataTable columns={columns} rows={coverage.cells} rowKey={c => c.zone.entity_key} />
        {coverage.outside.length > 0 && <p className="hint">{coverage.outside.length} tracked {coverage.outside.length === 1 ? 'property lies' : 'properties lie'} outside every zone and {coverage.outside.length === 1 ? 'is' : 'are'} shown as dots only.</p>}
      </div>
    </div>
  );
}

function BucketTag({ bucket }: { bucket: Bucket }) {
  return <span className="bucket-tag"><span className="legend-swatch" style={{ background: EVIDENCE_COLOUR[bucket] }} aria-hidden />{BUCKET_LABEL[bucket]}</span>;
}

function ZoneDetail({ cell, variableLabel, onClose }: { cell: ZoneCell; variableLabel: (key: string) => string; onClose: () => void }) {
  const rows = [...cell.cards].sort((a, b) => BUCKET_ORDER.indexOf(bucketOf(a)) - BUCKET_ORDER.indexOf(bucketOf(b)));
  return (
    <div className="zone-detail">
      <div className="row row--between"><h3>{cell.zone.name}</h3><button type="button" className="link-button" onClick={onClose}>Clear</button></div>
      {rows.length === 0 ? <p className="hint">Nothing is tracked inside this zone, so there is no evidence to age. That is a coverage gap, not good news.</p> : (
        <ul className="zone-detail__list">
          {rows.map(card => (
            <li key={`${card.entity_key}|${card.variable_key}|${card.scope_key}`}>
              <BucketTag bucket={bucketOf(card)} />
              <span>{card.name} · {variableLabel(card.variable_key)}{card.age_seconds !== null ? ` · ${formatDuration(card.age_seconds)} old` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
