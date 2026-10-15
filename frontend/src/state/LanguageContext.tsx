// Language for explanations, answers and cards. It affects only machine-translated prose the server returns; the
// evidence behind it never changes.
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { LanguageCode } from '@/api/types/public';
import { useStoredState } from '@/hooks/useStoredState';
import { useSession } from './SessionContext';

export const LANGUAGE_NAMES: Record<LanguageCode, string> = { en: 'English', hi: 'हिन्दी', kn: 'ಕನ್ನಡ', ja: '日本語' };
const FALLBACK_LANGUAGES: LanguageCode[] = ['en'];

interface LanguageValue {
  language: LanguageCode;
  languages: LanguageCode[];
  setLanguage: (language: LanguageCode) => void;
}

const LanguageContext = createContext<LanguageValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { bootstrap } = useSession();
  const languages = bootstrap.features?.languages ?? FALLBACK_LANGUAGES;
  const [stored, setStored] = useStoredState<LanguageCode>('signal-language', 'en');
  const language = languages.includes(stored) ? stored : 'en';
  const value = useMemo(() => ({ language, languages, setLanguage: setStored }), [language, languages, setStored]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageValue {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside <LanguageProvider>.');
  return context;
}
