// Language for the interface and translated server prose. The evidence behind it never changes.
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import type { LanguageCode } from '@/api/types/public';
import { useStoredState } from '@/hooks/useStoredState';
import { translateUi, type UiMessage } from '@/lib/uiTranslations';
import { useSession } from './SessionContext';

export const LANGUAGE_NAMES: Record<LanguageCode, string> = { en: 'English', hi: 'हिन्दी', kn: 'ಕನ್ನಡ', ja: '日本語' };
const FALLBACK_LANGUAGES: LanguageCode[] = ['en'];

interface LanguageValue {
  language: LanguageCode;
  languages: LanguageCode[];
  setLanguage: (language: LanguageCode) => void;
  t: (message: UiMessage, values?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { bootstrap } = useSession();
  const languages = bootstrap.features?.languages ?? FALLBACK_LANGUAGES;
  const [stored, setStored] = useStoredState<LanguageCode>('signal-language', 'en');
  const language = languages.includes(stored) ? stored : 'en';
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  const value = useMemo(() => ({ language, languages, setLanguage: setStored,
    t: (message: UiMessage, values?: Record<string, string | number>) => translateUi(language, message, values)
  }), [language, languages, setStored]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageValue {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside <LanguageProvider>.');
  return context;
}

/** Shared loading/error UI can render before LanguageProvider mounts. */
export function useUiText() {
  const context = useContext(LanguageContext);
  return context?.t ?? ((message: UiMessage, values?: Record<string, string | number>) => translateUi('en', message, values));
}
