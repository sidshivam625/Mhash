import React, { useState } from 'react';
import { FlorenceRecord } from '../../types/florence';
import { Info } from 'lucide-react';


interface InformationDecayChartProps {
  records: FlorenceRecord[];
  cutoffTimeIso: string;
  selectedRecordId: string | null;
  onSelectRecord: (record: FlorenceRecord) => void;
}

export const InformationDecayChart: React.FC<InformationDecayChartProps> = ({
  records,
  cutoffTimeIso,
  selectedRecordId,
  onSelectRecord
}) => {
  // Domain half-life presets in hours
  const [selectedHalfLife, setSelectedHalfLife] = useState<number>(3.0);

  const cutoffMs = new Date(cutoffTimeIso).getTime();

  // SVG dimensions
  const width = 640;
  const height = 260;
  const padding = { top: 30, right: 30, bottom: 40, left: 50 };
  const graphWidth = width - padding.left - padding.right;
  const graphHeight = height - padding.top - padding.bottom;

  // Max elapsed time on X-axis: 12 hours
  const maxElapsedHours = 12;

  // Lambda for exponential decay F(t) = exp(-lambda * t)
  const lambda = Math.LN2 / selectedHalfLife;

  // Generate SVG path for theoretical decay curve
  const curvePoints: [number, number][] = [];
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    const hours = (i / steps) * maxElapsedHours;
    const freshness = Math.exp(-lambda * hours);
    const x = padding.left + (hours / maxElapsedHours) * graphWidth;
    const y = padding.top + (1 - freshness) * graphHeight;
    curvePoints.push([x, y]);
  }

  const pathD = curvePoints.reduce((acc, [x, y], idx) => {
    return idx === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
  }, '');

  // Calculate coordinates for actual records
  const plottedRecords = records.map((rec) => {
    if (!rec.observed_at) {
      // Missing observation timestamp: use publication timestamp as fallback with uncertainty flag
      const pubMs = rec.published_at ? new Date(rec.published_at).getTime() : cutoffMs;
      const elapsedHours = Math.max(0, (cutoffMs - pubMs) / (1000 * 60 * 60));
      const freshness = Math.exp(-lambda * elapsedHours);
      return {
        record: rec,
        elapsedHours,
        freshness,
        hasMissingObservedAt: true,
        x: padding.left + Math.min(graphWidth, (elapsedHours / maxElapsedHours) * graphWidth),
        y: padding.top + (1 - freshness) * graphHeight
      };
    }

    const obsMs = new Date(rec.observed_at).getTime();
    const elapsedHours = Math.max(0, (cutoffMs - obsMs) / (1000 * 60 * 60));
    const freshness = Math.exp(-lambda * elapsedHours);
    return {
      record: rec,
      elapsedHours,
      freshness,
      hasMissingObservedAt: false,
      x: padding.left + Math.min(graphWidth, (elapsedHours / maxElapsedHours) * graphWidth),
      y: padding.top + (1 - freshness) * graphHeight
    };
  });

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <h2 className="card-title">Information Decay & Staleness Model</h2>
            <span
              style={{
                fontSize: '10px',
                fontWeight: 'bold',
                padding: '2px 6px',
                borderRadius: 'var(--radius-xs)',
                backgroundColor: '#fff4dc',
                color: '#a9670a',
                border: '1px solid #fed7aa'
              }}
            >
              PROVISIONAL MODEL · UNAPPROVED
            </span>
          </div>
          <p className="card-subtitle">
            Illustrates how physical disaster knowledge loses operational freshness over elapsed time (Δt = t_cutoff - t_observed).
          </p>
        </div>

        {/* Half-Life Selector & Continuous Slider */}
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>Domain Preset:</span>
            <select
              value={selectedHalfLife}
              onChange={(e) => setSelectedHalfLife(Number(e.target.value))}
              className="form-input"
              style={{ width: 'auto', padding: '2px 8px', fontSize: 'var(--font-size-xs)' }}
              aria-label="Decay model domain preset"
            >
              <option value={1.5}>1.5h (River Gauges)</option>
              <option value={3.0}>3.0h (Road Passability)</option>
              <option value={4.0}>4.0h (Shelter Capacity)</option>
              <option value={6.0}>6.0h (NHC Advisories)</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>t½:</span>
            <input
              type="range"
              min={0.5}
              max={12.0}
              step={0.5}
              value={selectedHalfLife}
              onChange={(e) => setSelectedHalfLife(Number(e.target.value))}
              style={{ width: '80px', cursor: 'pointer', accentColor: 'var(--color-accent-blue)' }}
              aria-label="Continuous half-life adjustment"
            />
            <span className="mono" style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--color-navy-900)' }}>
              {selectedHalfLife.toFixed(1)}h
            </span>
          </div>
        </div>
      </div>


      <div className="card-body">
        {/* Safety Disclaimer Banner */}
        <div
          style={{
            padding: 'var(--space-2) var(--space-3)',
            backgroundColor: '#f8fafc',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            marginBottom: 'var(--space-4)',
            fontSize: 'var(--font-size-xs)',
            color: 'var(--color-text-secondary)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 'var(--space-2)'
          }}
        >
          <Info size={15} style={{ color: 'var(--color-accent-blue)', marginTop: '2px', flexShrink: 0 }} />
          <div>
            <strong>Operational Definition:</strong> Freshness is a measure of elapsed information age under an exponential model (F(Δt) = e^(-λ · Δt)). It is <em>not</em> proof of claim accuracy, truth, or ground-truth verification.
          </div>
        </div>


        {/* SVG Chart Canvas */}
        <div style={{ width: '100%', overflowX: 'auto', textAlign: 'center' }}>
          <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', maxWidth: '720px', height: 'auto' }}>
            {/* Grid Lines */}
            {[0.25, 0.5, 0.75, 1.0].map((val) => {
              const y = padding.top + (1 - val) * graphHeight;
              return (
                <g key={val}>
                  <line
                    x1={padding.left}
                    y1={y}
                    x2={width - padding.right}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray="4 4"
                  />
                  <text
                    x={padding.left - 8}
                    y={y + 3}
                    fontSize="10"
                    fill="#94a3b8"
                    textAnchor="end"
                  >
                    {val.toFixed(2)}
                  </text>
                </g>
              );
            })}

            {/* X-Axis Hour Labels */}
            {[0, 2, 4, 6, 8, 10, 12].map((hr) => {
              const x = padding.left + (hr / maxElapsedHours) * graphWidth;
              return (
                <g key={hr}>
                  <line
                    x1={x}
                    y1={padding.top}
                    x2={x}
                    y2={height - padding.bottom}
                    stroke="#f1f5f9"
                  />
                  <text
                    x={x}
                    y={height - padding.bottom + 15}
                    fontSize="10"
                    fill="#94a3b8"
                    textAnchor="middle"
                  >
                    +{hr}h
                  </text>
                </g>
              );
            })}

            {/* Axes Lines */}
            <line
              x1={padding.left}
              y1={height - padding.bottom}
              x2={width - padding.right}
              y2={height - padding.bottom}
              stroke="#cbd5e1"
              strokeWidth="1.5"
            />
            <line
              x1={padding.left}
              y1={padding.top}
              x2={padding.left}
              y2={height - padding.bottom}
              stroke="#cbd5e1"
              strokeWidth="1.5"
            />

            {/* Axis Titles */}
            <text
              x={width / 2}
              y={height - 5}
              fontSize="11"
              fontWeight="bold"
              fill="#64748b"
              textAnchor="middle"
            >
              Elapsed Time Since Observation (Hours)
            </text>
            <text
              x={15}
              y={height / 2}
              fontSize="11"
              fontWeight="bold"
              fill="#64748b"
              textAnchor="middle"
              transform={`rotate(-90 15 ${height / 2})`}
            >
              Freshness Index
            </text>

            {/* Theoretical Exponential Decay Curve */}
            <path d={pathD} fill="none" stroke="#2563eb" strokeWidth="2.5" />

            {/* Half-Life Guide Line */}
            {(() => {
              const halfLifeX = padding.left + (selectedHalfLife / maxElapsedHours) * graphWidth;
              const halfLifeY = padding.top + 0.5 * graphHeight;
              return (
                <g>
                  <circle cx={halfLifeX} cy={halfLifeY} r="4" fill="#2563eb" />
                  <text
                    x={halfLifeX + 8}
                    y={halfLifeY - 6}
                    fontSize="10"
                    fontWeight="bold"
                    fill="#2563eb"
                  >
                    t½ ({selectedHalfLife}h, F=0.50)
                  </text>
                </g>
              );
            })()}

            {/* Plotted Real Records */}
            {plottedRecords.map(({ record, elapsedHours, freshness, hasMissingObservedAt, x, y }) => {
              const isSelected = selectedRecordId === record.id;

              return (
                <g
                  key={record.id}
                  onClick={() => onSelectRecord(record)}
                  style={{ cursor: 'pointer' }}
                >
                  <title>{`${record.source.name} (${record.id}): Age +${elapsedHours.toFixed(1)}h, Freshness: ${freshness.toFixed(2)}`}</title>

                  {/* Uncertainty Band for records with missing observation timestamp */}
                  {hasMissingObservedAt && (
                    <rect
                      x={Math.max(padding.left, x - 25)}
                      y={y - 8}
                      width="50"
                      height="16"
                      rx="4"
                      fill="rgba(245, 158, 11, 0.18)"
                      stroke="#f59e0b"
                      strokeDasharray="2 2"
                    />
                  )}

                  {/* Marker Dot */}
                  <circle
                    cx={x}
                    cy={y}
                    r={isSelected ? 6 : 4.5}
                    fill={hasMissingObservedAt ? '#f59e0b' : '#0e625c'}
                    stroke={isSelected ? '#1e293b' : 'white'}
                    strokeWidth={isSelected ? 2 : 1.5}
                  />

                  {/* Label */}
                  <text
                    x={x}
                    y={y - 8}
                    fontSize="9"
                    fontWeight={isSelected ? 'bold' : 'normal'}
                    fill={isSelected ? '#0f172a' : '#475569'}
                    textAnchor="middle"
                  >
                    {record.source.id} ({freshness.toFixed(2)})
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Legend / Uncertainty Explanation */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            marginTop: 'var(--space-3)',
            paddingTop: 'var(--space-3)',
            borderTop: '1px solid var(--color-border-subtle)',
            fontSize: '11px',
            color: 'var(--color-text-secondary)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#0e625c' }}></span>
              Known Observation Time
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: '#f59e0b' }}></span>
              Uncertain Observation Time (Publication proxy band)
            </span>
          </div>

          <div style={{ fontStyle: 'italic', color: 'var(--color-text-muted)' }}>
            Formula: F(Δt) = e^(-0.693 · Δt / {selectedHalfLife}h)
          </div>
        </div>
      </div>
    </div>
  );
};
