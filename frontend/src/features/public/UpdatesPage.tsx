import { useState } from 'react';
import type { Card } from '@/api/types/workspace';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { EvidenceDrawer } from '@/features/evidence/EvidenceDrawer';
import { EvidenceLedger } from '@/features/evidence/EvidenceLedger';
import { OverviewView } from '@/features/evidence/OverviewView';
import { useLanguage } from '@/state/LanguageContext';

/** Reports that have passed review (or come from sources that need none), with who published each one. */
export function UpdatesPage() {
  const { t } = useLanguage();
  const [open, setOpen] = useState<Card | null>(null);
  return (
    <OverviewView>
      {overview => (
        <div className="stack stack--lg">
          <PageHeader eyebrow={t('REPORTS BY SOURCE')} title={t('Who said what, and when.')}
            subtitle={t('Each line is one report. Observed time and received time are kept apart, because a report can arrive long after it was true.')} />
          <Notice tone="info">{t('Reports that nobody has reviewed yet are not listed here. Being listed does not mean a report is current: check its age.')}</Notice>
          <Panel><EvidenceLedger overview={overview} onOpen={setOpen} reviewedOnly /></Panel>
          <EvidenceDrawer card={open} overview={overview} onClose={() => setOpen(null)} />
        </div>
      )}
    </OverviewView>
  );
}
