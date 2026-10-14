import { CircleHelp, Clock, GitCompareArrows, Layers } from 'lucide-react';
import type { Overview } from '@/api/types/workspace';
import { MetricCard } from '@/components/ui/MetricCard';
import { needsAttention } from '@/lib/evidence';

export function OverviewMetrics({ overview }: { overview: Overview }) {
  const { cards, coverage } = overview;
  return (
    <div className="metrics">
      <MetricCard label="Tracked properties" icon={Layers} value={coverage.complete_inventory ? coverage.tracked_properties : '—'} caption="Within the configured inventory" />
      <MetricCard label="Needs another look" icon={Clock} value={cards.filter(c => ['stale', 'unconfirmed', 'unknown_time'].includes(c.freshness)).length} caption="Old, unconfirmed or undated" />
      <MetricCard label="Differing reports" icon={GitCompareArrows} value={cards.filter(c => c.comparison).length} caption="May be a change over time" />
      <MetricCard label="No report yet" icon={CircleHelp} value={cards.filter(c => c.freshness === 'missing').length} caption="Unknown is a meaningful state" />
    </div>
  );
}

export const attentionCards = (overview: Overview) => overview.cards.filter(needsAttention);
