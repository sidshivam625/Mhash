import { useEffect, useMemo, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type { Card, Overview } from '@/api/types/workspace';
import { Button } from '@/components/ui/Button';
import { GeoMap } from '@/components/map/GeoMapLazy';
import { formatWhen } from '@/lib/time';

const STEPS = 12;
const PAUSE_MS = 1400;

/**
 * The map as the evidence stood at a moment in the past, with a scrubber and a play button. Each step asks the server for
 * the picture that was KNOWN then (later arrivals and later reviews are hidden), so what appears is what an analyst or a
 * model could actually have seen. Steps are evenly spaced between the first report and now; they are not events.
 */
export function ReplayMap({ overview, asOf, playing, onPlaying, onChange, onOpen }: {
  overview: Overview; asOf: string | null; playing: boolean; onPlaying: (playing: boolean) => void;
  onChange: (iso: string | null) => void; onOpen: (card: Card | null) => void;
}) {
  const range = overview.replay_range;
  const first = range ? Date.parse(range.first_known_at) : 0;
  const last = range ? Date.parse(range.server_now) : 0;
  const steps = useMemo(() => Array.from({ length: STEPS + 1 }, (_, i) => new Date(first + ((last - first) * i) / STEPS).toISOString()), [first, last]);
  const shown = Date.parse(overview.cutoff);
  const current = steps.reduce((best, iso, i) => (Math.abs(Date.parse(iso) - shown) < Math.abs(Date.parse(steps[best]!) - shown) ? i : best), 0);
  const [preview, setPreview] = useState<number | null>(null);

  // While playing: once a step has loaded, wait a moment and ask for the next one.
  useEffect(() => {
    if (!playing || !range) return;
    if (current >= STEPS) { onPlaying(false); return; }
    const id = window.setTimeout(() => onChange(steps[current + 1]!), PAUSE_MS);
    return () => window.clearTimeout(id);
  }, [playing, overview.cutoff]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!range) return <p className="hint">There is no replayable history for this incident yet.</p>;
  const label = (i: number) => formatWhen(steps[i]!, overview.time_zone, overview.cutoff);
  const at = preview ?? current;

  return (
    <div className="stack">
      <div className="replay-scrubber">
        <Button small variant={playing ? 'secondary' : 'primary'} onClick={() => { if (!playing && current >= STEPS) onChange(steps[0]!); onPlaying(!playing); }}>
          {playing ? <><Pause size={14} aria-hidden /> Pause</> : <><Play size={14} aria-hidden /> Play</>}
        </Button>
        <input type="range" min={0} max={STEPS} step={1} value={at} aria-label="Moment to replay"
          onChange={e => { onPlaying(false); setPreview(Number(e.target.value)); }}
          onPointerUp={() => { if (preview !== null) { onChange(steps[preview]!); setPreview(null); } }}
          onKeyUp={() => { if (preview !== null) { onChange(steps[preview]!); setPreview(null); } }} />
        <span className="replay-scrubber__time" aria-live="polite">{label(at)}{asOf === null && at === STEPS ? ' (now)' : ''}</span>
      </div>
      <GeoMap entities={overview.entities} cards={overview.cards} height={480}
        onSelect={key => onOpen(overview.cards.find(c => c.entity_key === key) ?? null)} />
      <p className="hint">Each step loads the evidence as it was known at that moment. Places turn grey, red or pulse as reports arrive, age, or disagree.</p>
    </div>
  );
}
