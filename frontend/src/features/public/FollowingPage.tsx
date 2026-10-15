import { useNavigate } from 'react-router-dom';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { useStoredState } from '@/hooks/useStoredState';
import { useIncident } from '@/state/IncidentContext';
import { useLanguage } from '@/state/LanguageContext';

const MODE_LABEL = { live: 'Live evidence', synthetic: 'Fictional scenario', archive: 'Historical archive' } as const;

/** Incidents you follow. The list is kept on this device; following an incident does not sign you up for anything. */
export function FollowingPage() {
  const { t } = useLanguage();
  const { incidents, incident, select } = useIncident();
  const navigate = useNavigate();
  const [followed, setFollowed] = useStoredState<string[]>('signal-followed', []);
  const toggle = (key: string) => setFollowed(current => (current.includes(key) ? current.filter(k => k !== key) : [...current, key]));
  const open = (key: string) => { select(key); navigate('/for-you'); };

  return (
    <div className="stack stack--lg">
      <PageHeader eyebrow={t('FOLLOWED INCIDENTS')} title={t('The incidents you keep an eye on.')}
        subtitle={t('Kept on this device. Following one only lists it here; alerts for specific places are set up in For you.')} />
      {incidents.length === 0
        ? <EmptyState title={t('No incidents')}>{t('There are no incidents you can view yet.')}</EmptyState>
        : incidents.map(i => (
          <Panel key={i.incident_key} title={i.name} subtitle={i.hazard_type}
            actions={<>
              <Badge tone={i.data_mode === 'live' ? 'ok' : 'delayed'} small>{t(MODE_LABEL[i.data_mode])}</Badge>
              <Button small onClick={() => toggle(i.incident_key)} aria-pressed={followed.includes(i.incident_key)}>
                {followed.includes(i.incident_key) ? <><BookmarkCheck size={14} aria-hidden /> {t('Following')}</> : <><Bookmark size={14} aria-hidden /> {t('Follow')}</>}
              </Button>
            </>}>
            {i.description && <p>{i.description}</p>}
            <div className="row row--end">
              {incident?.incident_key === i.incident_key && <span className="hint">{t('Currently selected')}</span>}
              <Button variant="primary" onClick={() => open(i.incident_key)}>{t('Open')}</Button>
            </div>
          </Panel>
        ))}
    </div>
  );
}
