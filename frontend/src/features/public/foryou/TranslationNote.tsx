/** Shown whenever prose was machine-translated, so nobody mistakes it for the original wording. */
export function TranslationNote({ translated }: { translated: boolean }) {
  if (!translated) return null;
  return <p className="hint">Machine translation. Names and numbers are unchanged; the evidence behind it is the same.</p>;
}
