// The person-first view: what changed since you last looked, the places you follow, where you are, routes to
// shelters, where nobody is reporting, a forwarded-message checker, and Ask. Panels fetch their own data;
// this page owns only what they share (the public picture, pinned places, and the two dialogs).
import { useState } from 'react';
import type { PublicItem } from '@/api/types/public';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { usePinnedPlaces } from '@/hooks/usePinnedPlaces';
import { usePlaceAlerts } from '@/hooks/usePlaceAlerts';
import { usePublicView } from '@/hooks/usePublicView';
import { useReport } from '@/state/ReportContext';
import { useLanguage } from '@/state/LanguageContext';
import { AskPanel } from './AskPanel';
import { ChangesPanel } from './ChangesPanel';
import { CheckerPanel } from './CheckerPanel';
import { ExplainDialog } from './ExplainDialog';
import { LocationPanel } from './LocationPanel';
import { MyPlacesPanel } from './MyPlacesPanel';
import { RoutePanel } from './RoutePanel';
import { ShareCardDialog } from './ShareCardDialog';
import { SilencePanel } from './SilencePanel';

export function ForYouPage() {
  const { openReport } = useReport();
  const { t } = useLanguage();
  const view = usePublicView();
  const places = usePinnedPlaces(view.data?.features.max_places ?? 20);
  const { alerts, dismiss } = usePlaceAlerts(view.data, places.pins);
  const [explaining, setExplaining] = useState<PublicItem | null>(null);
  const [sharing, setSharing] = useState<string[] | null>(null);

  if (view.error && !view.data) return <ErrorState message={view.error.message} onRetry={view.reload} />;
  if (!view.data) return <LoadingBlock label={t('Loading what is known…')} />;
  const data = view.data;

  return (
    <div className="stack stack--lg">
      <PageHeader eyebrow={t('FOR YOU')} title={t(places.pins.length ? 'Updates for your places' : 'Incident updates and your places')}
        subtitle={places.pins.length
          ? t('Following {count} {places} in {incident}. Updates below compare what was known before with what is known now. Nothing here says anything is safe.', { count: places.pins.length, places: t(places.pins.length === 1 ? 'place' : 'places'), incident: data.incident.name })
          : t('Viewing the whole {incident} incident. Follow a place below to focus updates on it. Nothing here says anything is safe.', { incident: data.incident.name })}
        actions={<Button variant="primary" onClick={() => openReport()}>{t('Share an observation')}</Button>} />

      <div className="foryou-grid">
        <MyPlacesPanel view={data} pins={places.pins} atLimit={places.atLimit} alerts={alerts} onDismissAlerts={dismiss}
          onPin={places.pin} onUnpin={places.unpin} onExplain={setExplaining} onShare={setSharing} />
        <LocationPanel view={data} onPin={places.pin} />
      </div>
      <ChangesPanel view={data} pins={places.pins} />
      <div className="foryou-grid">
        <RoutePanel />
        <SilencePanel />
      </div>
      <div className="foryou-grid">
        <CheckerPanel features={data.features} />
        <AskPanel features={data.features} />
      </div>

      <ExplainDialog item={explaining} onClose={() => setExplaining(null)} />
      <ShareCardDialog entityKeys={sharing} onClose={() => setSharing(null)} />
    </div>
  );
}
