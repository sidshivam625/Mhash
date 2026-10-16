// Staleness heat map: one row per tracked property, one column per moment in time. A cell's colour says how old the
// newest usable report was at that moment, relative to that property's own freshness limit. A top strip summarises how
// much of the picture was in-limit over time. "Usable" means the report had ARRIVED and, if it needed review, had been
// accepted by then, so a column never shows anything that was unknown at that moment.
import { useMemo } from 'react';
import type { Heatmap, HeatmapRow } from '@/api/types/insight';
import { formatAgo, formatClock, formatWhen, formatDuration } from '@/lib/time';
import { HEAT_LABEL, heatClass, linear, ticks, type HeatClass } from '@/lib/insight';
import { variableName } from '@/lib/evidence';
import { useSession } from '@/state/SessionContext';

const LABEL_W = 230, CELL_H = 14, GAP = 1, STRIP_H = 46, AXIS_H = 26, PAD_R = 8, WIDTH = 1100;
const CLASSES: HeatClass[] = ['fresh', 'aging', 'stale', 'old', 'none'];

interface StalenessHeatmapProps {
  heatmap: Heatmap;
  selectedId?: string | null;
  onSelect?: (row: HeatmapRow) => void;
  /** Show only the worst N properties (the compact version on the analysis page). */
  limit?: number;
}

const short = (text: string, max = 34) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function StalenessHeatmap({ heatmap, selectedId, onSelect, limit }: StalenessHeatmapProps) {
  const { bootstrap } = useSession();
  const rows = useMemo(() => (limit ? heatmap.rows.slice(0, limit) : heatmap.rows), [heatmap.rows, limit]);
  if (!heatmap.columns.length || !rows.length) return <p className="hint">There are no dated reports to draw yet.</p>;

  const n = heatmap.columns.length, plotW = WIDTH - LABEL_W - PAD_R, cellW = plotW / n;
  const height = STRIP_H + 10 + rows.length * (CELL_H + GAP) + AXIS_H;
  const x = linear([0, n], [LABEL_W, LABEL_W + plotW]);
  const t0 = Date.parse(heatmap.start ?? heatmap.end), t1 = Date.parse(heatmap.end);
  const strip = linear([0, 1], [STRIP_H, 0]);
  const last = heatmap.columns[n - 1] ?? { fresh: 0, stale: 0, none: 0 };
  const stamp = (j: number) => heatmap.columns[j]?.t ?? heatmap.end;

  return (
    <figure className="heatmap">
      <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img"
        aria-label="Staleness heat map. Rows are tracked properties, columns are moments in time, colour is how old the newest usable report was compared with its freshness limit.">
        {/* summary strip */}
        <text x={0} y={14} className="heatmap__caption">Share of properties in limit</text>
        <text x={0} y={30} className="heatmap__caption heatmap__caption--muted">{last.fresh} of {last.fresh + last.stale + last.none} in limit at the end</text>
        {heatmap.columns.map((col, j) => {
          const total = col.fresh + col.stale + col.none || 1, h = strip(0) - strip(col.fresh / total), hs = strip(0) - strip(col.stale / total);
          return (
            <g key={col.t}>
              <title>{`${formatWhen(col.t, heatmap.time_zone, heatmap.end)}: ${col.fresh} in limit, ${col.stale} past the limit, ${col.none} with no usable report yet`}</title>
              <rect x={x(j)} y={strip(0) - h} width={cellW - GAP} height={h} className="heat heat--fresh" />
              <rect x={x(j)} y={strip(0) - h - hs} width={cellW - GAP} height={hs} className="heat heat--stale" />
            </g>
          );
        })}

        {/* rows */}
        {rows.map((row, i) => {
          const y = STRIP_H + 10 + i * (CELL_H + GAP), selected = row.id === selectedId;
          const label = `${row.name} · ${variableName(bootstrap, row.variable_key)}`;
          return (
            <g key={row.id} className={`heatmap__row${selected ? ' is-selected' : ''}`}>
              <text x={0} y={y + CELL_H - 3} className="heatmap__label" role={onSelect ? 'button' : undefined} tabIndex={onSelect ? 0 : undefined}
                onClick={() => onSelect?.(row)} onKeyDown={e => { if (e.key === 'Enter') onSelect?.(row); }}>
                <title>{label}</title>{short(label)}
              </text>
              {row.cells.map((age, j) => {
                const cls = heatClass(age, row.limit_seconds);
                const when = formatClock(stamp(j), heatmap.time_zone);
                const text = age === null ? 'no usable report yet' : `newest usable report is ${formatAgo(age).replace(' ago', '')} old`;
                return (
                  <rect key={j} x={x(j)} y={y} width={cellW - GAP} height={CELL_H} className={`heat heat--${cls}`}>
                    <title>{`${label} at ${when}: ${text}${row.limit_seconds ? ` (limit ${formatDuration(row.limit_seconds)})` : ''}. ${HEAT_LABEL[cls]}.`}</title>
                  </rect>
                );
              })}
              {selected && <rect x={LABEL_W - 3} y={y - 1} width={plotW + 6} height={CELL_H + 2} className="heatmap__selected" />}
            </g>
          );
        })}

        {/* time axis */}
        {ticks([0, n], 5).map(v => {
          const iso = new Date(t0 + ((t1 - t0) * v) / n).toISOString();
          return <text key={v} x={x(v)} y={height - 6} className="heatmap__axis" textAnchor={v === 0 ? 'start' : v === n ? 'end' : 'middle'}>{formatWhen(iso, heatmap.time_zone, heatmap.end)}</text>;
        })}
      </svg>
      <figcaption className="heatmap__legend">
        {CLASSES.map(c => <span key={c} className="legend-item"><span className={`legend-swatch heat--${c}`} aria-hidden />{HEAT_LABEL[c]}</span>)}
      </figcaption>
    </figure>
  );
}
