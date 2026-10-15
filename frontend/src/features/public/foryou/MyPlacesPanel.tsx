// myPlaces: pin home, school, village. The list lives on this device. You are alerted only when something about a
// pinned place actually changes or passes its freshness limit (rules in lib/alerts.ts).
import { useState } from 'react';
import { Bell, BellRing } from 'lucide-react';
import type { PublicItem, PublicView } from '@/api/types/public';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { Panel } from '@/components/ui/Panel';
import type { Alert } from '@/lib/alerts';
import { groupedFollowablePlaces } from '@/lib/placeChoices';
import { useLanguage } from '@/state/LanguageContext';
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
  const { t } = useLanguage();
  const supported = 'Notification' in window;
  const [permission, setPermission] = useState<NotificationPermission>(supported ? Notification.permission : 'denied');
  if (!supported || permission === 'denied') return null;
  if (permission === 'granted') return <Button small disabled><BellRing size={14} aria-hidden /> {t('Alerts on')}</Button>;
  return <Button small onClick={() => Notification.requestPermission().then(setPermission)}><Bell size={14} aria-hidden /> {t('Alert me')}</Button>;
}

export function MyPlacesPanel({ view, pins, atLimit, alerts, onDismissAlerts, onPin, onUnpin, onExplain, onShare }: MyPlacesPanelProps) {
  const { t } = useLanguage();
  const groups = groupedFollowablePlaces(view.places, pins);

  return (
    <Panel eyebrow={t('STEP 1 · CHOOSE YOUR SCOPE')} title={t('Places you follow')} actions={pins.length > 0 && <NotificationButton />}>
      <div className="stack">
        <p className="hint">{t('Follow places to focus the comparison. This browser remembers your choices; only their IDs are sent with a comparison request.')}</p>

        {alerts.length > 0 && (
          <Notice tone="warn" title={t('Since you last checked')}>
            <ul className="plain-list">{alerts.slice(0, 5).map((a, i) => <li key={`${a.id}-${a.kind}-${i}`}><strong>{a.title}:</strong> {a.text}</li>)}</ul>
            <Button small variant="quiet" onClick={onDismissAlerts}>{t('Dismiss')}</Button>
          </Notice>
        )}

        <Field label={t('Follow a place')}>
          <select className="select" value="" disabled={atLimit || !groups.length} onChange={e => e.target.value && onPin(e.target.value)}>
            <option value="">{t(atLimit ? 'Maximum places followed' : 'Choose a place…')}</option>
            {groups.map(group => <optgroup key={group.label} label={t(group.label as Parameters<typeof t>[0])}>
              {group.places.map(place => <option key={place.entity_key} value={place.entity_key}>{place.name}</option>)}
            </optgroup>)}
          </select>
        </Field>

        {pins.length === 0
          ? <p className="hint">{t('No places followed yet. The comparison below covers the whole incident.')}</p>
          : <>
            <div className="followed-list" aria-label={t('Followed places')}>
              {pins.map(key => <span className="followed-list__item" key={key}>
                {view.places.find(place => place.entity_key === key)?.name ?? key}
                <Button small variant="quiet" onClick={() => onUnpin(key)} aria-label={t('Stop following {place}', { place: view.places.find(place => place.entity_key === key)?.name ?? key })}>{t('Remove')}</Button>
              </span>)}
            </div>
            <details>
              <summary>{t('See current evidence for followed places')}</summary>
              <div className="card-grid">
              {pins.flatMap(key => {
                const items = view.items.filter(i => i.entity_key === key && i.state !== 'no_report');
                if (!items.length) {
                  return [<article key={key} className="item-card">
                    <h3>{view.places.find(p => p.entity_key === key)?.name ?? key}</h3>
                    <p className="hint">{t('Nobody has reported here yet.')}</p>
                    <Button small variant="quiet" onClick={() => onUnpin(key)}>{t('Unpin')}</Button>
                  </article>];
                }
                return items.map(item => (
                  <PublicItemCard key={item.id} item={item} timeZone={view.time_zone} nowIso={view.now} pinned
                    onTogglePin={() => onUnpin(key)} onExplain={() => onExplain(item)} onShare={() => onShare([key])} />
                ));
              })}
              </div>
            </details>
          </>}
        <details><summary>{t('What triggers an alert?')}</summary><p className="hint">{t('While this page is open, it checks for a changed reported value, a freshness limit being passed, a report expiring, or new disagreement. A newer report with the same value is not an alert. Browser notifications appear only when you grant permission and this page is in the background.')}</p></details>
      </div>
    </Panel>
  );
}
