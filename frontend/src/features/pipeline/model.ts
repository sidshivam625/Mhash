// Words and small calculations for the Model pipeline page. Plain functions, so they can be tested without drawing anything.
import { Brain, ChartLine, Database, FileText, GitCompareArrows, Hourglass, Inbox, ScanSearch, ShieldCheck, Sparkles, Wrench, type LucideIcon } from 'lucide-react';
import type { Claim, RunTrace, Stage, StageId } from './types';

export type Doer = 'rules' | 'gemini' | 'chronos' | 'networks' | 'person';

export const DOER_LABEL: Record<Doer, string> = { rules: 'Rules', gemini: 'Gemini', chronos: 'Chronos-2', networks: 'Freshness networks', person: 'A person' };

interface StageInfo { icon: LucideIcon; doers: Doer[]; what: string; safeguard: string }

/** What each stage does and what keeps it honest, in the words a visitor needs. The numbers come from the trace. */
export const STAGE_INFO: Record<StageId, StageInfo> = {
  receive: { icon: Inbox, doers: ['rules'], what: 'Anything can arrive: a spreadsheet, a PDF, a news feed, a series of readings, a voice note. We keep the original exactly as it came, and the first moment we saw it.',
             safeguard: 'The receipt time is ours. Nothing written inside a file can make an old report look new.' },
  judge: { icon: ScanSearch, doers: ['rules', 'gemini'], what: 'Works out what each input is from the file itself, not its name, and picks the preparation it needs.',
           safeguard: 'Rules go first. Gemini is asked only when the rules are unsure, and it can never claim more than 90% confidence.' },
  preprocess: { icon: Wrench, doers: ['rules'], what: 'Turns each kind into rows or text the checks can read: tables by column, PDFs by page, feeds by item, readings in time order.',
                safeguard: 'Units are converted with the database\'s own factors. A guessed time zone is flagged, never hidden.' },
  understand: { icon: Sparkles, doers: ['gemini'], what: 'Gemini reads free text and speech and proposes claims as exact quotes: which place, which property, what value.',
                safeguard: 'A proposal only counts if its quote is really in the source, the place is one we track and the unit is known. Gemini cannot add facts.' },
  validate: { icon: ShieldCheck, doers: ['rules'], what: 'Every claim must name a known place and property, a known unit, a sane value, and a time that is not in the future.',
              safeguard: 'Anything that fails is shown with its reason. Negated, doubtful or spoken-but-unclear wording is kept as "unverified" and never counted as an observed state.' },
  ledger: { icon: Database, doers: ['rules'], what: 'Accepted claims become append-only evidence waiting in the review queue.',
            safeguard: 'Nothing is trusted yet: a person reviews every claim, and old evidence is never overwritten.' },
  compare: { icon: GitCompareArrows, doers: ['rules'], what: 'A deterministic layer classifies how reports about the same thing relate: a direct conflict, only a time difference, a correction, compatible, or a copy.',
             safeguard: 'A later report is not a contradiction of an earlier one, and a repeat from one origin is not independent confirmation.' },
  forecast: { icon: ChartLine, doers: ['chronos'], what: 'Chronos-2, a pre-trained forecaster that is never changed here, projects each numeric series forward on a 15-minute grid, with an uncertainty band.',
              safeguard: 'It needs enough regular readings; otherwise there is no forecast and we say so rather than invent one.' },
  freshness: { icon: Hourglass, doers: ['networks'], what: 'Three small neural networks, trained alike, read 48 facts about a report (its age, delays, conflicts, source record, the forecast) and each draws how long that report keeps applying.',
               safeguard: 'Their disagreement is shown as uncertainty. These are experimental scores from a candidate model, shown beside the rules, never instead of them.' },
  report: { icon: FileText, doers: ['person'], what: 'Everything above, in words, with the things that still need a person: unknown places, unconfirmed time zones, unreadable files.',
            safeguard: 'The report lists what could not be used and why, so nothing disappears silently.' }
};

export const STAGE_ICON: Record<StageId, LucideIcon> = Object.fromEntries(Object.entries(STAGE_INFO).map(([k, v]) => [k, v.icon])) as Record<StageId, LucideIcon>;
export const MODELS_ICON = Brain;

/** The one number each stage card leads with. */
export function headline(stage: Stage): string {
  const c = stage.counts;
  const n = (key: string) => Number(c[key] ?? 0);
  switch (stage.id) {
    case 'receive': return `${n('items')} input${n('items') === 1 ? '' : 's'}`;
    case 'judge': return `${Object.keys(c).filter(k => k !== 'items').length} kinds`;
    case 'preprocess': return Object.entries((c.modalities as unknown as Record<string, number>) ?? {}).map(([k, v]) => `${v} ${k}`).join(', ') || 'read';
    case 'understand': return stage.status === 'skipped' ? 'not used' : `${n('gemini_calls') + n('from_cache')} Gemini call${n('gemini_calls') + n('from_cache') === 1 ? '' : 's'}`;
    case 'validate': return `${n('accepted')} accepted`;
    case 'ledger': return stage.status === 'dry' ? 'dry run' : `${n('claims_stored')} stored`;
    case 'compare': return stage.status === 'skipped' ? 'not run' : `${Object.values(c).reduce<number>((a, v) => a + Number(v || 0), 0)} pairs`;
    case 'forecast': return stage.status === 'skipped' ? 'not run' : `${n('forecasts')} forecast${n('forecasts') === 1 ? '' : 's'}`;
    case 'freshness': return stage.status === 'skipped' ? 'not run' : `${n('claims_scored')} scored`;
    case 'report': return `${n('needs_a_person')} to do`;
  }
}

export function doersOf(stage: Stage, trace: RunTrace): Doer[] {
  const base = STAGE_INFO[stage.id].doers;
  if (stage.id === 'judge') return trace.items.some(i => i.judge.by === 'llm') ? ['rules', 'gemini'] : ['rules'];
  return base;
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '–';
  if (ms < 1) return '<1 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`;
}

export const KIND_LABEL: Record<string, string> = {
  spreadsheet: 'Spreadsheet', numeric_stream: 'Reading series', structured_json: 'Structured data', text_report: 'Text report', news_feed: 'News feed', pdf_report: 'PDF report', audio: 'Voice note', unknown: 'Not recognised'
};

export const PURPOSE_LABEL: Record<string, string> = {
  judge: 'Judge an unclear input', map_columns: 'Map table columns', extract_claims: 'Extract claims from text', speech_to_text: 'Transcribe speech', other: 'Other'
};

export const REJECTION_TEXT: Record<string, string> = {
  unknown_place: 'A place this incident does not track', not_tracked: 'Tracked place, but not for this property', audio_needs_transcription: 'Voice note (turn on Gemini to read it)',
  no_speech_found: 'No speech in the recording', audio_transcription_failed: 'Transcription failed', pdf_needs_ocr: 'Scanned PDF (needs OCR)', input_not_recognised: 'Not recognised',
  table_columns_not_understood: 'Table columns not understood', property_not_accepted: 'Property that takes no new evidence', state_not_recognised: 'Wording that is not an allowed state',
  value_not_a_number: 'Not a number', unit_mismatch: 'Unit does not fit the property', value_out_of_range: 'Value outside a sane range', time_in_future: 'Time is in the future',
  observed_after_receipt: 'Observed after it was received', processing_error: 'Could not process the file'
};

export function rejectionLabel(reason: string): string {
  return REJECTION_TEXT[reason] ?? reason.replaceAll('_', ' ');
}

/** The package's comparison kinds, in words. "(dependent)" means the two reports share an origin. */
export function conflictLabel(key: string): { title: string; meaning: string; serious: boolean } {
  const dependent = key.endsWith('(dependent)');
  const kind = key.replace(' (dependent)', '');
  const base: Record<string, { title: string; meaning: string; serious: boolean }> = {
    time_mismatch: { title: 'Different times', meaning: 'Same thing reported at different moments. Not a contradiction.', serious: false },
    direct_conflict: { title: 'Direct conflict', meaning: 'Two reports for the same moment disagree.', serious: true },
    temporal_conflict_candidate: { title: 'Possible change', meaning: 'Reports differ and the state may simply have changed.', serious: true },
    unit_or_datum_mismatch: { title: 'Unit or reference mismatch', meaning: 'Numbers cannot be compared as given.', serious: true },
    correction: { title: 'Correction', meaning: 'A source revised its own earlier report.', serious: false },
    compatible: { title: 'Compatible', meaning: 'Reports agree.', serious: false }
  };
  const info = base[kind] ?? { title: kind.replaceAll('_', ' '), meaning: '', serious: false };
  return dependent ? { ...info, title: `${info.title}, same origin`, meaning: `${info.meaning} The reports share an origin, so this is not independent evidence.` } : info;
}

/** Split a line of text into plain and highlighted parts, for the quotes that became claims. Quotes are matched literally. */
export function highlight(text: string, quotes: string[]): { text: string; hit: boolean }[] {
  const spans: [number, number][] = [];
  for (const q of quotes) {
    const i = q ? text.indexOf(q) : -1;
    if (i >= 0) spans.push([i, i + q.length]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const s of spans) { const last = merged.at(-1); if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]); else merged.push([...s]); }
  const out: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const [a, b] of merged) { if (a > at) out.push({ text: text.slice(at, a), hit: false }); out.push({ text: text.slice(a, b), hit: true }); at = b; }
  if (at < text.length) out.push({ text: text.slice(at), hit: false });
  return out.length ? out : [{ text, hit: false }];
}

export function claimValue(c: Claim): string {
  const unit = c.unit && c.unit !== 'count' ? ` ${c.unit}` : c.unit === 'count' ? '' : '';
  return typeof c.value === 'number' ? `${Number(c.value.toFixed(3))}${unit}` : String(c.value).replaceAll('_', ' ');
}

/** The mean and the range of the ensemble's members at each step (they are trained alike; their disagreement is the uncertainty). */
export function memberBand(members: number[][]): { lo: number[]; hi: number[] } | null {
  const steps = members[0]?.length ?? 0;
  if (!steps) return null;
  const at = (i: number) => members.map(m => m[i] ?? 0);
  return { lo: Array.from({ length: steps }, (_, i) => Math.min(...at(i))), hi: Array.from({ length: steps }, (_, i) => Math.max(...at(i))) };
}

/** First step at which the curve falls below a level, in hours (each step is 15 minutes), or null if it never does. */
export function hoursUntilBelow(curve: number[], level = 0.5): number | null {
  const i = curve.findIndex(v => v < level);
  return i < 0 ? null : (i * 15) / 60;
}

export function percent(v: number | null | undefined): string {
  return v === null || v === undefined ? '–' : `${Math.round(v * 100)}%`;
}

export function shortSource(source: string): string {
  return source.replace(/-sim-[a-z0-9-]+$/i, '').replaceAll('-', ' ').replace(/\b\w/g, c => c.toUpperCase());
}
