// How the models were built, from the team's handoff files (model-card.json, written by pipeline/signal_pipeline/model_card.py).
// The architecture as a diagram, the three networks' real training curves, the 48 facts they read, and what is still not proven.
import { ArrowRight, Brain, Cpu, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { linear } from '@/lib/insight';
import { sourceClass } from './charts';

export interface ModelCardData {
  bundle: { id: string; model_id: string; version: string; purpose: string };
  chronos: { id: string; revision: string; package: string; quantile_policy: string; frozen: boolean };
  heads: { version: string; spec: Record<string, number>; feature_count: number; feature_groups: { title: string; about: string; features: string[] }[];
    members: { member: number; seed: number; best_epoch: number; best_validation_loss: number; history: [number, number][] }[];
    groups_by_role: Record<string, number>; train_samples: number | null };
  protocol: { forecast_steps: number; scored_horizons: number[]; losing_relevance_threshold: number; relevance: string; forecast: string };
  status: Record<string, string>;
  extraction: { vertex_model: string; review_type: string; gold_items: number; vertex_correct: number; local_correct: number; vertex_tokens_per_item: number; selected_provider: string; selection_basis: string };
}

const W = 560, H = 220, L = 46, R = 12, T = 12, B = 34;

function TrainingCurves({ members }: { members: ModelCardData['heads']['members'] }) {
  const maxEpoch = Math.max(...members.flatMap(m => m.history.map(h => h[0])));
  const losses = members.flatMap(m => m.history.map(h => h[1]));
  const x = linear([1, maxEpoch], [L, W - R]), y = linear([Math.min(...losses) * 0.9, Math.min(1.6, Math.max(...losses))], [H - B, T]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="pl-chart" role="img" aria-label={`Validation loss of the three networks over training. Best: ${members.map(m => `network ${m.member + 1} ${m.best_validation_loss.toFixed(3)} at epoch ${m.best_epoch}`).join('; ')}`}>
      {[0.25, 0.5, 0.75, 1, 1.25, 1.5].filter(v => v >= y.domain[0] && v <= y.domain[1]).map(v => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="pl-grid" /><text x={L - 6} y={y(v) + 4} className="pl-axis" textAnchor="end">{v.toFixed(2)}</text></g>)}
      {[1, 25, 50, 75, 100].filter(e => e <= maxEpoch).map(e => <text key={e} x={x(e)} y={H - B + 16} className="pl-axis" textAnchor="middle">{e}</text>)}
      <text x={(L + W - R) / 2} y={H - 4} className="pl-axis" textAnchor="middle">epoch (validation loss on held-apart simulated groups)</text>
      {members.map((m, i) => (
        <g key={m.member} className={sourceClass(i)}>
          <path d={m.history.map(([e, v], j) => `${j ? 'L' : 'M'}${x(e).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')} className="pl-curve is-selected" />
          <circle cx={x(m.best_epoch)} cy={y(m.best_validation_loss)} r={4.5} className="pl-best"><title>{`Network ${m.member + 1}: best ${m.best_validation_loss.toFixed(3)} at epoch ${m.best_epoch} (kept)`}</title></circle>
        </g>
      ))}
    </svg>
  );
}

export function ModelCard({ card }: { card: ModelCardData }) {
  const [group, setGroup] = useState(0);
  const spec = card.heads.spec;
  const roles = card.heads.groups_by_role;
  const g = card.heads.feature_groups[group];
  const ex = card.extraction;
  return (
    <div className="stack stack--lg">
      <div className="pl-arch" aria-label="How a report becomes a freshness score">
        <div className="pl-arch__box pl-arch__box--gemini">
          <header><Sparkles size={16} aria-hidden /><strong>Gemini agent</strong></header>
          <p>Reads prose, PDFs and speech. Proposes each claim as an <em>exact quote</em> with place, property, value, unit and time.</p>
          <p className="hint">Guardrails: our code checks the quote is really in the source and the place is in the registry. Rules decide first; Gemini only judges a file when rules are under 70% sure (capped at 90%). Budget and cache per run.</p>
        </div>
        <ArrowRight className="pl-arch__arrow" aria-hidden />
        <div className="pl-arch__box">
          <header><strong>Evidence journal</strong></header>
          <p>Every claim, fed at the moment <em>we</em> learned it, so the model can never see a report early. Reports are compared: direct conflict, change over time, correction, copy.</p>
        </div>
        <ArrowRight className="pl-arch__arrow" aria-hidden />
        <div className="pl-arch__box pl-arch__box--chronos">
          <header><Cpu size={16} aria-hidden /><strong>Chronos-2 (frozen)</strong></header>
          <p>Amazon&apos;s pre-trained time-series model, unchanged. Forecasts {card.protocol.forecast_steps} steps of 15 minutes (24 h) as quantiles: a median and a band.</p>
          <p className="hint"><code>{card.chronos.id}</code> rev <code>{card.chronos.revision.slice(0, 8)}</code> · never trained here</p>
        </div>
        <ArrowRight className="pl-arch__arrow" aria-hidden />
        <div className="pl-arch__box pl-arch__box--networks">
          <header><Brain size={16} aria-hidden /><strong>{spec.members} freshness networks</strong></header>
          <p>{card.heads.feature_count} facts per report → a small network (width {spec.width}) → the chance the report still applies, for each of the next {spec.horizon} steps.</p>
          <p className="hint">Three copies trained on different resamples. Where they disagree, the model is unsure: that spread is shown, not hidden.</p>
        </div>
      </div>

      <div className="pl-model-grid">
        <section>
          <h3>How the networks learned</h3>
          <TrainingCurves members={card.heads.members} />
          <p className="hint">Real training history from the handoff. {card.heads.train_samples?.toLocaleString()} training samples from {roles.train} simulated incident groups; {roles.validation} groups held apart for validation, {roles.calibration_fit} + {roles.calibration_conformal} for calibration. Early stopping (patience {spec.patience}); the dot is the epoch kept.</p>
        </section>
        <section>
          <h3>What the networks read ({card.heads.feature_count} facts)</h3>
          <div className="pl-chips" role="tablist" aria-label="Feature groups">
            {card.heads.feature_groups.map((x, i) => <button key={x.title} type="button" role="tab" aria-selected={i === group} className={`pl-chip pl-chip--button${i === group ? ' is-active' : ''}`} onClick={() => setGroup(i)}>{x.title} ({x.features.length})</button>)}
          </div>
          {g && <div className="pl-card"><p>{g.about}</p><div className="pl-chips">{g.features.map(f => <code key={f} className="pl-chip">{f}</code>)}</div></div>}
          <h3>Why the agent reads, and code decides</h3>
          <p className="hint">On {ex.gold_items} test passages ({ex.review_type}), Gemini ({ex.vertex_model}) extracted {ex.vertex_correct} exactly; the rule-based literal extractor {ex.local_correct}, at no cost. So rules handle the regular formats and Gemini handles free prose and speech, and its output is always checked.</p>
        </section>
      </div>

      <div className="pl-card">
        <strong>What is not proven yet</strong>
        <ul className="plain-list">
          <li>Training: {card.status.training}. Relevance calibration: {card.status.relevance_calibration}. Interval calibration: {card.status.numeric_interval_calibration?.replaceAll('_', ' ')}.</li>
          <li>Held-out evaluation: {card.status.final_heldout_evaluation?.replaceAll('_', ' ')}. Transfer to real data (DART, Harvey): {card.status.dart_harvey_final_transfer?.replaceAll('_', ' ')}.</li>
          <li>So every score on this page is a labelled candidate, shown beside the rule-based age check, never instead of it.</li>
        </ul>
      </div>
    </div>
  );
}
