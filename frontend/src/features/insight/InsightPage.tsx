// Evidence age, three ways. Each panel answers one question an analyst actually has, from the reports and when they arrived;
// no model is involved. The reliability models planned for the ML pipeline will later be drawn over the same decay charts.
import { useState } from 'react';
import { workspaceApi } from '@/api/workspaceApi';
import type { DecayVerdict, HeatmapRow } from '@/api/types/insight';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { useAsync } from '@/hooks/useAsync';
import { variableName } from '@/lib/evidence';
import { formatWhen } from '@/lib/time';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';
import { DecayCurves } from './DecayCurves';
import { ItemTimeline } from './ItemTimeline';
import { ZoneStaleness } from './ZoneStaleness';
import { StalenessHeatmap } from './StalenessHeatmap';

const COUNT_LABEL: Partial<Record<DecayVerdict, string>> = {
  stricter_than_needed: 'limits stricter than the evidence requires', looser_than_needed: 'limits that may be too loose',
  close_to_target: 'limits close to the target', noisy_reports: 'properties too noisy to judge'
};

export function InsightPage() {
  const { incident_key } = useRequiredIncident();
  const { bootstrap } = useSession();
  const heatmap = useAsync(signal => workspaceApi.heatmap(incident_key, null, signal), [incident_key]);
  const decay = useAsync(signal => workspaceApi.decay(incident_key, null, signal), [incident_key]);
  const [picked, setPicked] = useState<HeatmapRow | null>(null);
  const [baseline, setBaseline] = useState(false);

  const rows = heatmap.data?.rows ?? [];
  const selected = picked ?? rows[0] ?? null;
  const counts = new Map<DecayVerdict, number>();
  for (const c of decay.data?.curves ?? []) counts.set(c.verdict, (counts.get(c.verdict) ?? 0) + 1);

  return (
    <div className="stack stack--lg">
      <PageHeader eyebrow="EVIDENCE AGE" title="Is the picture current, and are the limits right?"
        subtitle="Measured from the reports and from when each one arrived. Nothing here is a prediction." />
      <Notice tone="info" title="How to read this">
        Each report counts only from the moment it arrived here and, if it needed review, was accepted. Copies of the same upstream
        report are not counted as confirmation. The freshness limits in force are all still unreviewed product rules, so the curves
        below are what an analyst needs to decide whether to change them. This page never changes a limit.
      </Notice>

      <Panel title="Where is the picture old?" subtitle="Each zone is coloured by its worst property, on a real map. Grey means nothing usable has been reported, never that it is fine.">
        <ZoneStaleness />
      </Panel>

      <Panel title="Staleness heat map" subtitle="Where and when was our picture thin? One row per tracked property, worst first. Select a row to see who reported it.">
        {heatmap.error ? <ErrorState message={heatmap.error.message} onRetry={heatmap.reload} />
          : !heatmap.data ? <LoadingBlock label="Building the heat map…" />
            : <>
              <StalenessHeatmap heatmap={heatmap.data} selectedId={selected?.id} onSelect={setPicked} />
              {heatmap.data.truncated && <p className="hint">Very large incident: only the most recent reports were used.</p>}
            </>}
      </Panel>

      <Panel title="Multi-source timeline"
        subtitle={selected ? `${selected.name} · ${variableName(bootstrap, selected.variable_key)}: who reported it, when, and how late` : 'Select a property in the heat map'}>
        {selected ? <ItemTimeline item={selected} /> : <p className="hint">No property selected.</p>}
      </Panel>

      <Panel title="Information decay" subtitle={`How fast does each kind of information go stale? Agreement between independent reports, by how far apart they are${decay.data ? ` · as of ${formatWhen(decay.data.cutoff, decay.data.time_zone)}` : ''}`}
        actions={<label className="checkbox checkbox--inline"><input type="checkbox" checked={baseline} onChange={e => setBaseline(e.target.checked)} /> Show age-only baseline</label>}>
        {decay.error ? <ErrorState message={decay.error.message} onRetry={decay.reload} />
          : !decay.data ? <LoadingBlock label="Measuring agreement…" />
            : decay.data.curves.length === 0 ? <p className="hint">There are not enough dated reports of the same property to measure decay.</p>
              : <div className="stack">
                {counts.size > 0 && (
                  <p className="lede">
                    {[...counts].filter(([v]) => COUNT_LABEL[v]).map(([v, n]) => `${n} ${COUNT_LABEL[v]}`).join(' · ') || 'The limits could not be compared with the data.'}
                  </p>
                )}
                <DecayCurves decay={decay.data} baseline={baseline} />
                <p className="hint">The dashed baseline is the simplest age-only model, 2^(−gap/half-life), fitted to the points. It is shown for comparison, not as a forecast.</p>
              </div>}
      </Panel>
    </div>
  );
}
