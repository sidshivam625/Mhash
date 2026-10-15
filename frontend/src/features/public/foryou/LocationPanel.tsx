// "Where am I": the position is read on this device and compared with the zone shapes the server sent. Nothing about
// it is transmitted unless the person chooses to attach the Plus Code to a report.
import { useState } from 'react';
import { LocateFixed } from 'lucide-react';
import type { PublicView } from '@/api/types/public';
import { Button } from '@/components/ui/Button';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Notice } from '@/components/ui/Notice';
import { Panel } from '@/components/ui/Panel';
import { distanceText, nearest, zonesContaining, type LngLat } from '@/lib/geo';
import { followablePlaces } from '@/lib/placeChoices';
import { plusCode } from '@/lib/plusCode';
import { useReport } from '@/state/ReportContext';
import { useLanguage } from '@/state/LanguageContext';

type Fix = { point: LngLat; accuracy: number } | 'locating' | { error: string } | null;

function locate(): Promise<{ point: LngLat; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot provide a location.'));
    navigator.geolocation.getCurrentPosition(
      position => resolve({ point: [position.coords.longitude, position.coords.latitude], accuracy: position.coords.accuracy }),
      error => reject(new Error(error.code === error.PERMISSION_DENIED ? 'Location permission was declined.' : 'Could not get your location.')),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  });
}

export function LocationPanel({ view, onPin }: { view: PublicView; onPin: (entityKey: string) => void }) {
  const { t } = useLanguage();
  const { openReport } = useReport();
  const [fix, setFix] = useState<Fix>(null);

  async function find() {
    setFix('locating');
    try { setFix(await locate()); } catch (e) { setFix({ error: e instanceof Error ? e.message : 'Could not get your location.' }); }
  }

  return (
    <Panel eyebrow={t('WHERE AM I')} title={t('Use my location')}>
      <div className="stack">
        <p className="hint">{t('Your position is used on this device to find your zone and the nearest tracked places. It is sent nowhere unless you add its Plus Code to a report.')}</p>
        <div><Button onClick={find} disabled={fix === 'locating'}><LocateFixed size={14} aria-hidden /> {t('Find my place')}</Button></div>
        {fix === 'locating' && <LoadingBlock label={t('Finding you…')} />}
        {fix && typeof fix === 'object' && 'error' in fix && <Notice tone="error">{fix.error}</Notice>}
        {fix && typeof fix === 'object' && 'point' in fix && <Result fix={fix} view={view} onPin={onPin} onReport={openReport} />}
      </div>
    </Panel>
  );
}

function Result({ fix, view, onPin, onReport }: {
  fix: { point: LngLat; accuracy: number };
  view: PublicView;
  onPin: (entityKey: string) => void;
  onReport: (prefill: { entity_key: string; note: string }) => void;
}) {
  const { t } = useLanguage();
  const code = plusCode(fix.point[1], fix.point[0]);
  const followable = followablePlaces(view.places);
  const zones = zonesContaining(fix.point, followable.filter(place => place.entity_type === 'evacuation_zone'));
  const near = nearest(fix.point, followable, { max: 4 });
  return (
    <div className="stack">
      <p><strong>{t('Plus Code:')}</strong> <span className="mono">{code}</span> <span className="hint">(accurate to about {Math.max(5, Math.round(fix.accuracy))} m)</span></p>
      <p>{zones.length ? t('You are inside: {zones}.', { zones: zones.map(z => z.name).join(', ') }) : t('You are not inside any zone we track.')}</p>
      <ul className="plain-list">
        {near.map(place => (
          <li key={place.entity_key} className="row">
            <span className="grow">{place.name} · {distanceText(place.distance_m)}</span>
            <Button small variant="quiet" onClick={() => onPin(place.entity_key)}>{t('Pin')}</Button>
            <Button small variant="quiet" onClick={() => onReport({
              entity_key: place.entity_key,
              note: `Reported from Plus Code ${code}, about ${distanceText(place.distance_m)} from ${place.name}. Location shared by the reporter.`
            })}>{t('Report here')}</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
