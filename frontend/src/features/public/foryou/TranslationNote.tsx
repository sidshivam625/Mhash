/** Shown whenever prose was machine-translated, so nobody mistakes it for the original wording. */
import { useLanguage } from '@/state/LanguageContext';
export function TranslationNote({ translated }: { translated: boolean }) {
  const { t } = useLanguage();
  if (!translated) return null;
  return <p className="hint">{t('Machine translation. Names and numbers are unchanged; the evidence behind it is the same.')}</p>;
}
