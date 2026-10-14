// Lets any screen open the "share an observation" dialog, optionally already pointed at a place or carrying a note
// (for example a Plus Code from "Use my location").
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { ReportDialog } from '@/features/report/ReportDialog';
import type { Prefill } from '@/features/report/ObservationForm';

interface ReportApi {
  openReport: (prefill?: Prefill) => void;
}

const ReportContext = createContext<ReportApi | null>(null);

export function ReportProvider({ children }: { children: ReactNode }) {
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const api = useMemo(() => ({ openReport: (p: Prefill = {}) => setPrefill(p) }), []);
  return (
    <ReportContext.Provider value={api}>
      {children}
      <ReportDialog prefill={prefill} onClose={() => setPrefill(null)} />
    </ReportContext.Provider>
  );
}

export function useReport(): ReportApi {
  const context = useContext(ReportContext);
  if (!context) throw new Error('useReport must be used inside <ReportProvider>.');
  return context;
}
