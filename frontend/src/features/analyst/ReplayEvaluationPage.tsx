import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { evidenceService } from '../../services/evidenceService';
import { EvidenceRecord } from '../../types/evidence';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { RotateCcw, FastForward, CheckSquare, Square, Layers, Sparkles } from 'lucide-react';
import { FlorenceDemonstrationPage } from './FlorenceDemonstrationPage';
import { IllustrativeMapPanel, MOCK_MAP_FEATURES } from '../../components/evidence/IllustrativeMapPanel';


export const ReplayEvaluationPage: React.FC = () => {
  const { selectedIncidentId, setSelectedIncidentId } = useIncident();

  // Slider step from 0 to 6, corresponding to 5-minute increments starting at 10:00 UTC
  // 0: 10:00, 1: 10:05, 2: 10:10, 3: 10:20, 4: 10:25, 5: 10:30, 6: 10:35
  const timeSteps = [
    '2026-10-14T10:00:00Z',
    '2026-10-14T10:05:00Z',
    '2026-10-14T10:10:00Z',
    '2026-10-14T10:20:00Z',
    '2026-10-14T10:25:00Z',
    '2026-10-14T10:30:00Z',
    '2026-10-14T10:35:00Z'
  ];

  const isFlorence = selectedIncidentId === 'florence_2018';
  const [stepIndex, setStepIndex] = useState(3); // Default at 10:20 UTC
  const [evidenceAtReplay, setEvidenceAtReplay] = useState<EvidenceRecord[]>([]);
  const [allEvidence, setAllEvidence] = useState<EvidenceRecord[]>([]);
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(null);

  const currentReplayTime = timeSteps[stepIndex];
  const formattedReplayTime = new Date(currentReplayTime).toUTCString().slice(17, 22) + ' UTC';

  useEffect(() => {
    // Fetch all evidence to determine future vs revealed counts
    evidenceService.getEvidenceByIncident(selectedIncidentId).then((res) => {
      setAllEvidence(res.data);
    });
  }, [selectedIncidentId]);

  useEffect(() => {
    // Strictly filter evidence by availableAt <= currentReplayTime
    evidenceService.getEvidenceByIncident(selectedIncidentId, currentReplayTime).then((res) => {
      setEvidenceAtReplay(res.data);
    });
  }, [selectedIncidentId, currentReplayTime]);

  const advanceStep = () => {
    setStepIndex((prev) => Math.min(timeSteps.length - 1, prev + 1));
  };

  const resetReplay = () => {
    setStepIndex(0);
  };

  // Filter Tohoku map features based on chronologically revealed evidence
  const revealedIds = new Set(evidenceAtReplay.map((e) => e.id));
  const tohkMapFeatures = MOCK_MAP_FEATURES.filter(
    (f) => f.id === 'unit-4-pos' || revealedIds.has(f.id)
  );

  // Evaluation checklist state
  const [checklist, setChecklist] = useState<Record<string, boolean>>({
    leakage: true,
    transfer: true,
    baseline: false,
    calibration: false,
    failure: true
  });

  const toggleChecklist = (key: string) => {
    setChecklist((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {/* Dataset Selection Tabs */}
      <div
        style={{
          display: 'flex',
          gap: 'var(--space-2)',
          borderBottom: '1px solid var(--color-border)',
          paddingBottom: 'var(--space-2)'
        }}
      >
        <button
          className={`btn btn-sm ${isFlorence ? 'btn-primary' : ''}`}
          onClick={() => setSelectedIncidentId('florence_2018')}
          style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <Sparkles size={14} />
          <span>Objective 4: Hurricane Florence Real Multi-Source Archive</span>
        </button>

        <button
          className={`btn btn-sm ${!isFlorence ? 'btn-primary' : ''}`}
          onClick={() => setSelectedIncidentId('inc-tohk-01')}
          style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <Layers size={14} />
          <span>Tohoku Baseline Evaluation</span>
        </button>
      </div>

      {isFlorence ? (
        <FlorenceDemonstrationPage key="florence-demonstration" />
      ) : (
        <>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
            <div>
              <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-blue)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                Analyst Workspace · Evaluation & Benchmarking
              </div>
              <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>Historical Replay & Temporal Scrubber</h1>

          <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
            Inspect system state and knowledge at any past timestamp. Strict causal cutoff guarantees models and analysts cannot access evidence before its platform ingestion timestamp (<code>available_at</code>).
          </p>
        </div>

        <button className="btn" onClick={resetReplay}>
          <RotateCcw size={14} />
          <span>Reset Replay</span>
        </button>
      </div>

      {/* Replay Controller Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Controlled Historical Clock</h2>
            <p className="card-subtitle">Scrub time to observe chronological evidence ingestion</p>
          </div>
          <span
            style={{
              padding: '3px 8px',
              borderRadius: 'var(--radius-full)',
              backgroundColor: 'var(--status-replay-bg)',
              color: 'var(--status-replay-text)',
              fontSize: 'var(--font-size-xs)',
              fontWeight: 'bold',
              border: '1px solid var(--status-replay-border)'
            }}
          >
            REPLAY MODE ACTIVE
          </span>
        </div>
        <div className="card-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
            <div>
              <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>Simulated Platform Knowledge At:</div>
              <div style={{ fontSize: 'var(--font-size-2xl)', fontWeight: 'black', color: 'var(--color-navy-900)' }}>
                {formattedReplayTime}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <button
                className="btn btn-primary"
                onClick={advanceStep}
                disabled={stepIndex >= timeSteps.length - 1}
              >
                <FastForward size={14} />
                <span>Advance Step →</span>
              </button>
            </div>
          </div>

          {/* Range Slider */}
          <div style={{ margin: 'var(--space-6) 0 var(--space-2)' }}>
            <input
              type="range"
              min={0}
              max={timeSteps.length - 1}
              value={stepIndex}
              onChange={(e) => setStepIndex(Number(e.target.value))}
              style={{ width: '100%', height: '8px', cursor: 'pointer', accentColor: 'var(--color-accent-blue)' }}
              aria-label="Replay simulation timestamp scrubber"
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)', marginTop: 'var(--space-1)' }}>
              <span>10:00 UTC (Event Start)</span>
              <span>10:15 UTC</span>
              <span>10:20 UTC (Water Surge)</span>
              <span>10:35 UTC (Recent)</span>
            </div>
          </div>

          <div
            style={{
              marginTop: 'var(--space-4)',
              padding: 'var(--space-3)',
              backgroundColor: '#f8fafc',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: 'var(--font-size-xs)'
            }}
          >
            <span>
              Revealed Evidence: <strong>{evidenceAtReplay.length}</strong> of {allEvidence.length} records.
            </span>
            <span style={{ color: 'var(--color-text-muted)' }}>
              {allEvidence.length - evidenceAtReplay.length} future records suppressed to prevent causal leakage.
            </span>
          </div>
        </div>
      </div>

      {/* Tohoku Geographic Extent & Evidence Map */}
      <div className="card">
        <div className="card-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <h2 className="card-title">Tōhoku Coastal Sector MapLibre GIS Viewport</h2>
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 'bold',
                  padding: '2px 6px',
                  borderRadius: 'var(--radius-xs)',
                  backgroundColor: 'var(--color-accent-blue-subtle)',
                  color: 'var(--color-accent-blue)',
                  border: '1px solid var(--color-border)'
                }}
              >
                JAPAN EXTENT · [141.295°E, 38.425°N]
              </span>
            </div>
            <p className="card-subtitle">
              Baseline disaster intelligence map showing Miyagi / Ishinomaki Bay inundation extent, Route R-12 access corridor, and field observations.
            </p>
          </div>
        </div>
        <div className="card-body">
          <IllustrativeMapPanel
            key={`tohk-japan-map-${selectedIncidentId}`}
            height="440px"
            features={tohkMapFeatures}
            selectedFeatureId={selectedFeatureId}
            onSelectFeature={(id) => setSelectedFeatureId(id)}
          />
        </div>
      </div>

      {/* Grid: Revealed Records at Cutoff & Rigor Checklist */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(340px, 1fr)', gap: 'var(--space-5)' }}>
        {/* Revealed Evidence Table */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Evidence Ingested at or Before {formattedReplayTime}</h2>
              <p className="card-subtitle">Gated strictly by available_at &lt;= cutoff</p>
            </div>
          </div>
          <div className="card-body">
            {evidenceAtReplay.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                {evidenceAtReplay.map((e) => (
                  <div
                    key={e.id}
                    onClick={() => setSelectedFeatureId(e.id)}
                    style={{
                      padding: 'var(--space-3)',
                      border: selectedFeatureId === e.id ? '2px solid var(--color-accent-blue)' : '1px solid var(--color-border)',
                      backgroundColor: selectedFeatureId === e.id ? 'var(--color-accent-blue-subtle)' : 'transparent',
                      borderRadius: 'var(--radius-md)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)' }}>{e.entityName}</span>
                      <StatusBadge status={e.status} label={e.statusLabel} severity={e.severityLevel} size="sm" />
                    </div>
                    <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                      <strong>{e.featureName}:</strong> {e.value}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                      <span>Observed: {new Date(e.observedAt).toUTCString().slice(17, 22)} UTC</span>
                      <span style={{ color: 'var(--color-accent-teal)', fontWeight: 'bold' }}>
                        Became Available: {new Date(e.availableAt).toUTCString().slice(17, 22)} UTC
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: 'var(--space-8)', color: 'var(--color-text-muted)' }}>
                No records were available to the system yet at {formattedReplayTime}.
              </div>
            )}
          </div>
        </div>

        {/* Evaluation Checklist */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Causal Evaluation Checklist</h2>
              <p className="card-subtitle">Model benchmarking criteria</p>
            </div>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {[
              {
                id: 'leakage',
                title: 'No Future Data Leakage',
                desc: 'Inputs are strictly cut off by available_at, never by retrospective labels.'
              },
              {
                id: 'transfer',
                title: 'Incident Transferability',
                desc: 'Held-out disaster families are evaluated without retraining data contamination.'
              },
              {
                id: 'baseline',
                title: 'Baseline Model Comparison',
                desc: 'Candidate architecture is evaluated against persistence heuristics and simple rules.'
              },
              {
                id: 'calibration',
                title: 'Calibration & Uncertainty Check',
                desc: 'Confidence indices are checked against empirical ground truth, not assumed to be calibrated probabilities.'
              },
              {
                id: 'failure',
                title: 'Failure Mode Classification',
                desc: 'False positives, missed conflicts, and stale assumptions are logged with counterfactual evidence.'
              }
            ].map((item) => (
              <div
                key={item.id}
                onClick={() => toggleChecklist(item.id)}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 'var(--space-3)',
                  padding: 'var(--space-2)',
                  borderRadius: 'var(--radius-md)',
                  cursor: 'pointer',
                  backgroundColor: checklist[item.id] ? 'var(--color-accent-blue-subtle)' : 'transparent'
                }}
              >
                {checklist[item.id] ? (
                  <CheckSquare size={18} style={{ color: 'var(--color-accent-blue)', marginTop: '2px', flexShrink: 0 }} />
                ) : (
                  <Square size={18} style={{ color: 'var(--color-text-muted)', marginTop: '2px', flexShrink: 0 }} />
                )}
                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)' }}>{item.title}</div>
                  <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                    {item.desc}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  )}
</div>
  );
};

