// One card per input: what it was judged to be and why, the words it arrived with (quotes that became claims marked in place), what
// was accepted, what was kept only as unverified wording, and what could not be used, each with its reason.
import { AudioLines, FileSpreadsheet, FileText, Newspaper, Rss, TrendingUp, HelpCircle, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { claimValue, KIND_LABEL, rejectionLabel } from './model';
import type { ItemState } from './live';
import type { Claim } from './types';

const KIND_ICON: Record<string, LucideIcon> = {
  spreadsheet: FileSpreadsheet, numeric_stream: TrendingUp, structured_json: FileSpreadsheet, text_report: FileText, news_feed: Rss, pdf_report: Newspaper, audio: AudioLines
};
const STEPS: [ItemState['step'], string][] = [['received', 'Received'], ['judged', 'Judged'], ['read', 'Read'], ['validated', 'Checked']];
const ORDER = STEPS.map(s => s[0]);

const WARN: Record<string, string> = {
  from_speech: 'heard in speech', uncertain_speech: 'unclear speech', wording_is_negated: 'says it is NOT so', wording_is_questioned: 'a question',
  wording_is_uncertain: 'doubtful wording', wording_is_planned: 'a plan, not an observation', no_exact_event_time_not_admitted_as_numeric_snapshot: 'no exact time'
};
const warn = (w: string) => (w.startsWith('timezone_assumed') ? 'time zone assumed' : WARN[w] ?? w.replaceAll('_', ' '));

type Part = { text: string; claim?: Claim };

/** The source text in pieces: plain, or a quote that became a claim. Quotes are matched literally, first occurrence each. */
function marked(text: string, claims: Claim[]): Part[] {
  const spans: { a: number; b: number; claim: Claim }[] = [];
  for (const claim of claims) {
    const q = claim.passage?.trim();
    if (!q) continue;
    const a = text.indexOf(q);
    if (a >= 0 && !spans.some(s => a < s.b && a + q.length > s.a)) spans.push({ a, b: a + q.length, claim });
  }
  spans.sort((x, y) => x.a - y.a);
  const out: Part[] = [];
  let at = 0;
  for (const s of spans) { if (s.a > at) out.push({ text: text.slice(at, s.a) }); out.push({ text: text.slice(s.a, s.b), claim: s.claim }); at = s.b; }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

function Marked({ text, claims }: { text: string; claims: Claim[] }) {
  return (
    <p className="pl-source-text">
      {marked(text, claims).map((part, i) => part.claim
        ? <mark key={i} className={part.claim.assertion === 'observation' ? 'is-accepted' : 'is-unverified'}
            title={`${part.claim.place} · ${part.claim.property.replaceAll('_', ' ')} = ${claimValue(part.claim)}${part.claim.assertion !== 'observation' ? ' (unverified wording)' : ''}`}>{part.text}</mark>
        : <span key={i}>{part.text}</span>)}
    </p>
  );
}

function ClaimChip({ claim }: { claim: Claim }) {
  const ok = claim.assertion === 'observation';
  return (
    <li className={`pl-claim ${ok ? 'is-accepted' : 'is-unverified'}`}>
      <span className="pl-claim__place">{claim.place}</span>
      <span className="pl-claim__prop">{claim.property.replaceAll('_', ' ')}</span>
      <strong>{claimValue(claim)}</strong>
      <span className="hint">{claim.observed_at ? new Date(claim.observed_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'time not stated'}</span>
      {!ok && <Badge tone="warn" small>unverified</Badge>}
      {claim.warnings.slice(0, 2).map(w => <Badge key={w} tone="neutral" small>{warn(w)}</Badge>)}
    </li>
  );
}

export function InputJourney({ item }: { item: ItemState }) {
  const [all, setAll] = useState(false);
  const f = item.final;
  const judge = f?.judge ?? item.judge;
  const Icon = (judge && KIND_ICON[judge.kind]) || HelpCircle;
  const reached = ORDER.indexOf(item.step);
  const claims = f?.claims ?? [];
  const accepted = claims.filter(c => c.assertion === 'observation'), unverified = claims.filter(c => c.assertion !== 'observation');
  const rejections = f?.rejections ?? [];
  const transcript = f?.transcript ?? item.transcript;
  const geminiCalls = f?.llm_calls ?? [];
  const showText = f?.text && claims.some(c => c.passage);
  const list = all ? claims : claims.slice(0, 6);
  return (
    <article className={`pl-journey${item.step === 'validated' ? ' is-done' : ''}`}>
      <header className="pl-journey__head">
        <span className="pl-journey__icon"><Icon size={20} aria-hidden /></span>
        <div className="pl-journey__title">
          <strong>{item.name}</strong>
          <span className="hint">{item.source} · {item.bytes < 1024 ? `${item.bytes} B` : `${(item.bytes / 1024).toFixed(1)} KB`}</span>
        </div>
        {judge && <span className="row">
          <Badge tone={judge.kind === 'unknown' ? 'bad' : 'info'} small>{KIND_LABEL[judge.kind] ?? judge.kind} · {Math.round(judge.confidence * 100)}%</Badge>
          <span className={`pl-pill pl-pill--${judge.by === 'llm' ? 'gemini' : 'rules'}`}>{judge.by === 'llm' ? 'Gemini decided' : 'Rules decided'}</span>
        </span>}
      </header>

      <ol className="pl-track" aria-label="How far this input has got">
        {STEPS.map(([key, label], i) => <li key={key} className={i < reached ? 'is-done' : i === reached ? (item.step === 'validated' ? 'is-done' : 'is-current') : ''}>{label}</li>)}
      </ol>

      {judge && <p className="hint pl-journey__why">Why: {judge.reasons.join('; ')}. Plan: {judge.plan.join(' → ')}.</p>}

      {transcript && (
        <div className="pl-journey__block">
          <span className="eyebrow">What Gemini heard ({transcript.language || 'language unknown'}{transcript.unclear ? `, ${transcript.unclear} unclear` : ''})</span>
          <ol className="pl-transcript">
            {transcript.segments.map((s, i) => <li key={i}><Marked text={s.text} claims={claims} />{!s.clear && <Badge tone="warn" small>unclear</Badge>}</li>)}
          </ol>
        </div>
      )}
      {!transcript && showText && (
        <div className="pl-journey__block">
          <span className="eyebrow">The words as they arrived: <mark className="is-accepted">accepted claim</mark> <mark className="is-unverified">unverified wording</mark></span>
          <Marked text={f!.text!} claims={claims} />
        </div>
      )}

      {f && (
        <>
          <div className="pl-outcome" role="group" aria-label="Outcome">
            <span className="is-accepted"><strong>{accepted.length}</strong> accepted</span>
            <span className="is-unverified"><strong>{unverified.length}</strong> unverified wording</span>
            <span className="is-rejected"><strong>{rejections.length}</strong> could not use</span>
            {geminiCalls.length > 0 && <span className="pl-outcome__gemini"><strong>{geminiCalls.length}</strong> Gemini call{geminiCalls.length === 1 ? '' : 's'}</span>}
          </div>
          {claims.length > 0 && <ul className="pl-claims">{list.map((c, i) => <ClaimChip key={i} claim={c} />)}</ul>}
          {claims.length > 6 && <button type="button" className="btn btn--sm btn--quiet" onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${claims.length} claims`}</button>}
          {rejections.length > 0 && (
            <ul className="pl-rejects">
              {rejections.slice(0, 5).map((r, i) => (
                <li key={i}><strong>{rejectionLabel(r.reason)}</strong>{r.excerpt && <span className="pl-quote"> “{r.excerpt.slice(0, 120)}”</span>}
                  {r.suggestions.length > 0 && <span className="hint"> Did you mean {r.suggestions.map(s => <span key={s} className="pl-chip">{s}</span>)}?</span>}</li>
              ))}
              {rejections.length > 5 && <li className="hint">and {rejections.length - 5} more.</li>}
            </ul>
          )}
        </>
      )}
      {!f && item.step !== 'received' && <p className="hint">{item.step === 'judged' ? 'Reading…' : `Checking ${item.proposed ?? ''} candidate claim(s)…`}</p>}
    </article>
  );
}
