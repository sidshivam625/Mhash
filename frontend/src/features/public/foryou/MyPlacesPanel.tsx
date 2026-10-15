// myPlaces: pin home, school, village. The list lives on this device. You are alerted only when something about a
// pinned place actually changes or passes its freshness limit (rules in lib/alerts.ts).
import { useState } from 'react';
import { Bell, BellRing } from 'lucide-react';
import type { PublicItem, PublicView } from '@/api/types/public';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Notice } from '@/components/ui/Notice';
import { Panel } from '@/components/ui/Panel';
import type { Alert } from '@/lib/alerts';
import { PublicItemCard } from './PublicItemCard';

interface MyPlacesPanelProps {
  view: PublicView;
  pins: string[];
  atLimit: boolean;
  alerts: Alert[];
  onDismissAlerts: () => void;
  onPin: (entityKey: string) => void;
  onUnpin: (entityKey: string) => void;
  onExplain: (item: PublicItem) => void;
  onShare: (entityKeys: string[]) => void;
}

/** Browser notifications are optional and asked for only when the person clicks. */
function NotificationButton() {
  const supported = 'Notification' in window;
  const [permission, setPermission] = useState<NotificationPermission>(supported ? Notification.permission : 'denied');
  if (!supported || permission === 'denied') return null;
  if (permission === 'granted') return <Button small disabled><BellRing size={14} aria-hidden /> Alerts on</Button>;
  return <Button small onClick={() => Notification.requestPermission().then(setPermission)}><Bell size={14} aria-hidden /> Alert me</Button>;
}

export function MyPlacesPanel({ view, pins, atLimit, alerts, onDismissAlerts, onPin, onUnpin, onExplain, onShare }: MyPlacesPanelProps) {
  const reported = new Set(view.items.map(i => i.entity_key));
  const candidates = view.places.filter(p => reported.has(p.entity_key) && !pins.includes(p.entity_key));

  return (
    <Panel eyebrow="MY PLACES · KEPT ON THIS DEVICE" title="The places you follow" actions={<NotificationButton />}>
      <div className="stack">
        <p className="hint">
          You are alerted only when a reported value changes, a report passes its freshness limit, a report expires, or sources start to disagree.
          A newer report with the same value is not an alert. Which places you follow never leaves this device.
        </p>

        {alerts.length > 0 && (
          <Notice tone="warn" title="Since you last checked">
            <ul className="plain-list">{alerts.slice(0, 5).map((a, i) => <li key={`${a.id}-${a.kind}-${i}`}><strong>{a.title}:</strong> {a.text}</li>)}</ul>
            <Button small variant="quiet" onClick={onDismissAlerts}>Dismiss</Button>
          </Notice>
        )}

        <select className="select" aria-label="Add a place" value="" disabled={atLimit || !candidates.length} onChange={e => e.target.value && onPin(e.target.value)}>
          <option value="">{atLimit ? 'You have pinned the maximum' : 'Add a place…'}</option>
          {candidates.map(p => <option key={p.entity_key} value={p.entity_key}>{p.name}</option>)}
        </select>

        {pins.length === 0
          ? <EmptyState title="No places pinned yet">Add your home, school or village above, or use your location.</EmptyState>
          : (
            <div className="card-grid">
              {pins.flatMap(key => {
                const items = view.items.filter(i => i.entity_key === key && i.state !== 'no_report');
                if (!items.length) {
                  return [<article key={key} className="item-card">
                    <h3>{view.places.find(p => p.entity_key === key)?.name ?? key}</h3>
                    <p className="hint">Nobody has reported here yet.</p>
                    <Button small variant="quiet" onClick={() => onUnpin(key)}>Unpin</Button>
                  </article>];
                }
                return items.map(item => (
                  <PublicItemCard key={item.id} item={item} timeZone={view.time_zone} nowIso={view.now} pinned
                    onTogglePin={() => onUnpin(key)} onExplain={() => onExplain(item)} onShare={() => onShare([key])} />
                ));
              })}
            </div>
          )}
      </div>
    </Panel>
  );
}
