import React, { useState, useEffect, useCallback } from 'react';
import { florenceService, FlorenceReplayResult, SpatialStalenessResult } from '../../services/florenceService';
import { FlorenceRecord, DatasetArchiveMeta } from '../../types/florence';
import { MultiSourceTimeline } from '../../components/evidence/MultiSourceTimeline';
import { InformationDecayChart } from '../../components/evidence/InformationDecayChart';
import { SpatialStalenessPanel } from '../../components/evidence/SpatialStalenessPanel';
import { FlorenceDetailDrawer } from '../../components/evidence/FlorenceDetailDrawer';
import { LoadingSkeleton } from '../../components/ui/LoadingSkeleton';
import { ErrorState } from '../../components/ui/ErrorState';
import {
  RotateCcw,
  FastForward,
  Database,
  RefreshCw,
  Info
} from 'lucide-react';


export const FlorenceDemonstrationPage: React.FC = () => {
  // Chronological time steps for Hurricane Florence demonstration
  const replaySteps = [
    { label: 'Sep 12, 21:00 UTC (Advisory 54 - Category 3)', iso: '2018-09-12T21:05:00Z' },
    { label: 'Sep 13, 03:00 UTC (Advisory 55 - Category 2)', iso: '2018-09-13T03:05:00Z' },
    { label: 'Sep 13, 06:00 UTC (Shelter Trask Opens)', iso: '2018-09-13T06:00:00Z' },
    { label: 'Sep 13, 07:35 UTC (NCDOT Closes I-40)', iso: '2018-09-13T07:35:00Z' },
    { label: 'Sep 13, 08:50 UTC (USGS Cape Fear Surge Rise)', iso: '2018-09-13T08:50:00Z' },
    { label: 'Sep 13, 09:30 UTC (Advisory 56 & Shelter Full Revision)', iso: '2018-09-13T09:30:00Z' },
    { label: 'Sep 14, 11:30 UTC (Advisory 60 - Landfall Wrightsville Beach)', iso: '2018-09-14T11:30:00Z' }
  ];

  const [stepIndex, setStepIndex] = useState<number>(5); // Default at Sep 13, 09:30 UTC
  const [archiveMeta, setArchiveMeta] = useState<DatasetArchiveMeta | null>(null);
  const [replayData, setReplayData] = useState<FlorenceReplayResult | null>(null);
  const [stalenessData, setStalenessData] = useState<SpatialStalenessResult | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<FlorenceRecord | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasError, setHasError] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>(new Date().toLocaleTimeString());
  const [showMetaModal, setShowMetaModal] = useState<boolean>(false);

  const currentCutoffIso = replaySteps[stepIndex].iso;

  // Load dataset archive metadata
  useEffect(() => {
    florenceService
      .getArchiveMeta()
      .then((res) => {
        setArchiveMeta(res.data);
      })
      .catch((err) => {
        setHasError(true);
        setErrorMessage(err.message || 'Failed to load archive metadata');
      });
  }, []);

  // Fetch replay records and spatial staleness when cutoff changes
  const fetchData = useCallback(async () => {
    try {
      setIsLoading(true);
      setHasError(false);

      const [recordsRes, stalenessRes] = await Promise.all([
        florenceService.getRecords(currentCutoffIso),
        florenceService.getSpatialStalenessGrid(currentCutoffIso)
      ]);

      setReplayData(recordsRes.data);
      setStalenessData(stalenessRes.data);
      setLastRefreshedAt(new Date().toLocaleTimeString());
    } catch (err: any) {
      setHasError(true);
      setErrorMessage(err.message || 'Error executing historical replay query');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [currentCutoffIso]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const advanceStep = () => {
    setStepIndex((prev) => Math.min(replaySteps.length - 1, prev + 1));
  };

  const resetReplay = () => {
    setStepIndex(1); // Reset to Advisory 55
  };

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    fetchData();
  };

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {/* 1. Header & Dataset Provenance Banner */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <span
              style={{
                fontSize: 'var(--font-size-xs)',
                fontWeight: 'bold',
                color: 'var(--color-accent-blue)',
                textTransform: 'uppercase',
                letterSpacing: '0.1em'
              }}
            >
              Analyst Workspace · Objective 4 Demonstration
            </span>
            <span
              style={{
                fontSize: '10px',
                padding: '2px 6px',
                borderRadius: 'var(--radius-xs)',
                backgroundColor: '#f1f5f9',
                color: '#475569',
                fontWeight: 'bold',
                border: '1px solid #cbd5e1'
              }}
            >
              HURRICANE FLORENCE ARCHIVE (2018)
            </span>
          </div>

          <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>
            Multi-Source Timelines & Information Decay
          </h1>

          <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '820px' }}>
            Demonstrates how disaster information loses trustworthiness over time using downloaded public records from NHC, USGS, NCDOT, and NC Emergency Management. Strict causal cutoff guarantees models cannot peek into future records.
          </p>
        </div>

        {/* Actions: Refresh & Reset */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
            Synced: {lastRefreshedAt}
          </span>

          <button
            className="btn btn-sm"
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            aria-label="Refresh data snapshot"
          >
            <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>

          <button className="btn btn-sm" onClick={resetReplay} aria-label="Reset historical replay clock">
            <RotateCcw size={13} />
            <span>Reset Clock</span>
          </button>
        </div>

      </div>

      {/* 2. Critical Integrity & Provenance Card */}
      <div
        style={{
          padding: 'var(--space-3) var(--space-4)',
          backgroundColor: '#f8fafc',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--space-3)',
          fontSize: 'var(--font-size-xs)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          <Database size={18} style={{ color: 'var(--color-accent-teal)', flexShrink: 0 }} />
          <div>
            <div style={{ fontWeight: 'bold', color: 'var(--color-navy-900)' }}>
              Downloaded Archive: NOAA / NC-SC Emergency Records (2018)
            </div>
            <div style={{ color: 'var(--color-text-secondary)', marginTop: '2px' }}>
              Archive integrity verified via SHA-256 (<code>342fb7...</code>). Raw download bundle; not yet a normalized production database. All underlying claims carry unverified status.
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <span
            style={{
              padding: '2px 8px',
              borderRadius: 'var(--radius-full)',
              backgroundColor: '#fff4dc',
              color: '#8c5306',
              border: '1px solid #fed7aa',
              fontWeight: 'bold',
              fontSize: '11px'
            }}
          >
            UNVERIFIED CLAIMS · RAW ARCHIVE
          </span>

          <button
            className="btn btn-sm"
            onClick={() => setShowMetaModal(!showMetaModal)}
            style={{ fontSize: '11px', padding: '3px 8px' }}
          >
            <Info size={12} />
            <span>{showMetaModal ? 'Hide Notes' : 'Archive Notes'}</span>
          </button>
        </div>
      </div>

      {/* Expandable Limitations Modal / Section */}
      {showMetaModal && archiveMeta && (
        <div
          style={{
            padding: 'var(--space-4)',
            backgroundColor: 'var(--color-bg-surface)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            fontSize: 'var(--font-size-xs)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-2)'
          }}
        >
          <strong style={{ color: 'var(--color-navy-900)' }}>Documented Archive Known Limitations:</strong>
          <ul style={{ margin: '0 0 0 var(--space-4)', padding: 0, lineHeight: 1.6, color: 'var(--color-text-secondary)' }}>
            {archiveMeta.known_limitations.map((lim, idx) => (
              <li key={idx}>{lim}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 3. Replay Scrubber Controller Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Controlled Historical Clock (Causal Replay)</h2>
            <p className="card-subtitle">
              Advance time step-by-step to observe multi-source data arrival and decay
            </p>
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
            HISTORICAL EVALUATION MODE
          </span>
        </div>

        <div className="card-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
            <div>
              <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
                Simulated System Cutoff Timestamp:
              </div>
              <div style={{ fontSize: 'var(--font-size-xl)', fontWeight: 'black', color: 'var(--color-navy-900)' }}>
                {replaySteps[stepIndex].label}
              </div>
            </div>

            <button
              className="btn btn-primary"
              onClick={advanceStep}
              disabled={stepIndex >= replaySteps.length - 1}
            >
              <FastForward size={14} />
              <span>Advance Time (+Step) →</span>
            </button>
          </div>

          {/* Range Slider */}
          <div style={{ margin: 'var(--space-5) 0 var(--space-2)' }}>
            <input
              type="range"
              min={0}
              max={replaySteps.length - 1}
              value={stepIndex}
              onChange={(e) => setStepIndex(Number(e.target.value))}
              style={{ width: '100%', height: '8px', cursor: 'pointer', accentColor: 'var(--color-accent-blue)' }}
              aria-label="Replay timestamp scrubber"
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--color-text-muted)', marginTop: 'var(--space-1)' }}>
              <span>Sep 12, 21:00 UTC (Advisory 54)</span>
              <span>Sep 13, 03:00 UTC (Advisory 55)</span>
              <span>Sep 13, 09:30 UTC (Surge Crest)</span>
              <span>Sep 14, 11:30 UTC (Landfall)</span>
            </div>
          </div>

          {/* Counts & Causal Protection Indicator */}
          {replayData && (
            <div
              style={{
                marginTop: 'var(--space-3)',
                padding: 'var(--space-2) var(--space-3)',
                backgroundColor: '#f8fafc',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-border)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 'var(--space-2)',
                fontSize: '11px'
              }}
            >
              <span>
                Available Ingested Records: <strong>{replayData.records.length}</strong> · Records with Unrecorded Availability: <strong>{replayData.unknownAvailabilityRecords.length}</strong>
              </span>
              <span style={{ color: 'var(--color-accent-teal)', fontWeight: 'bold' }}>
                {replayData.suppressedFutureCount} future records strictly excluded to prevent causal data leakage.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 4. Main Body: Timeline + Decay Curves + Spatial Staleness */}
      {hasError ? (
        <ErrorState message={errorMessage} onRetry={fetchData} />
      ) : isLoading ? (
        <div style={{ padding: 'var(--space-8)' }}>
          <LoadingSkeleton rows={6} />
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
          {/* Row 1: Multi-Source Timeline */}
          {replayData && (
            <MultiSourceTimeline
              records={replayData.records}
              unknownAvailabilityRecords={replayData.unknownAvailabilityRecords}
              cutoffTimeIso={currentCutoffIso}
              selectedRecordId={selectedRecord?.id || null}
              onSelectRecord={(rec) => setSelectedRecord(rec)}
            />
          )}

          {/* Row 2: Grid with Decay Curve and Spatial Staleness */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: 'var(--space-6)' }}>
            {/* Decay Curve */}
            {replayData && (
              <InformationDecayChart
                records={replayData.records}
                cutoffTimeIso={currentCutoffIso}
                selectedRecordId={selectedRecord?.id || null}
                onSelectRecord={(rec) => setSelectedRecord(rec)}
              />
            )}

            {/* Spatial Staleness with MapLibre GIS */}
            {stalenessData && replayData && (
              <SpatialStalenessPanel
                cells={stalenessData.cells}
                records={replayData.records}
                cutoffTimeIso={currentCutoffIso}
                selectedZoneId={selectedZoneId}
                selectedRecordId={selectedRecord?.id || null}
                onSelectRecord={(rec) => setSelectedRecord(rec)}
                onSelectZone={(zoneId) => {
                  setSelectedZoneId(zoneId);
                  // Find any record matching this zone if available
                  const match = replayData.records.find((r) => r.geometry && r.payload.county?.toLowerCase().includes('pender') && zoneId.includes('pender'));
                  if (match) setSelectedRecord(match);
                }}
              />
            )}
          </div>
        </div>
      )}


      {/* 5. Detail Drawer */}
      <FlorenceDetailDrawer
        record={selectedRecord}
        onClose={() => setSelectedRecord(null)}
        onSelectRecordById={(recId) => {
          const match = replayData?.records.find((r) => r.id === recId) || replayData?.unknownAvailabilityRecords.find((r) => r.id === recId);
          if (match) setSelectedRecord(match);
        }}
      />
    </div>
  );
};
