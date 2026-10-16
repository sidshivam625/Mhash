// Step 1 of the live page: choose what goes in. Sample files of every kind, your own file, or a message typed on the spot.
import { AudioLines, Brain, Database, FileSpreadsheet, FileText, Newspaper, Play, Rss, Sparkles, TrendingUp, Upload, X, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import type { StartBody } from './live';

export interface PipelineStatus {
  incidents: { key: string; name: string; mode: string; places: number }[];
  default_incident: string | null;
  database: { ok: boolean; error: string | null };
  samples: { name: string; bytes: number; title: string; about: string }[];
  gemini: { available: boolean; models: { fast: string; main: string }; budget: number };
  model: { state: 'cold' | 'loading' | 'ready' | 'error'; ms: number | null; error: string | null; label: string | null; found: boolean };
  busy: boolean;
}

export interface Vocabulary { places: { key: string; name: string; type: string }[]; properties: { key: string; name: string; unit: string | null; kind: string; allowed: string[] }[] }

const SAMPLE_ICON: Record<string, LucideIcon> = { txt: FileText, xml: Rss, pdf: Newspaper, wav: AudioLines, csv: FileSpreadsheet, xlsx: FileSpreadsheet, json: TrendingUp };
const DEFAULT_SAMPLES = ['district_bulletin.txt', 'field_voice_note.wav', 'mainao_gauge_series.json', 'shelter_status.csv'];

/** The current minute as the exact timestamp the extraction policy accepts (a claim only gets an exact time when its own sentence
 *  states one; "10:40" or a time in a header is kept as "time not stated", and the forecaster cannot place it on its grid). */
const isoNow = () => `${new Date().toISOString().slice(0, 16)}:00Z`;

/** Messages a presenter can drop in with one click. Written for the simulated Rangapani flood: place names must be ones it tracks. */
function examples(): { label: string; text: string }[] {
  const t = isoNow();
  return [
    { label: 'Field SMS (timestamped)', text: `Volunteer update. Embankment road is closed at ${t}, water over the road near the bridge. Temple compound has 6 spaces left at ${t}. Mainao river gauge reads 7.2 m at ${t}.` },
    { label: 'WhatsApp, no times', text: 'Embankment road is closed, water over the road. Temple compound has 6 spaces left. Mainao river gauge reads 7.2 m.' },
    { label: 'A rumour', text: 'Forwarded many times: Is Market road closed? Someone said the relief camp at the college hostel is full, not confirmed.' }
  ];
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function Composer({ status, vocabulary, canWrite, running, onRun, onIncident }: {
  status: PipelineStatus; vocabulary: Vocabulary | null; canWrite: boolean; running: boolean; onRun: (body: StartBody) => void; onIncident: (key: string) => void;
}) {
  const [incident, setIncident] = useState(status.default_incident ?? status.incidents[0]?.key ?? '');
  const [picked, setPicked] = useState<string[]>(() => DEFAULT_SAMPLES.filter(n => status.samples.some(s => s.name === n)));
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [llm, setLlm] = useState(status.gemini.available);
  const [model, setModel] = useState(status.model.found && status.model.state !== 'error');
  const [commit, setCommit] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { onIncident(incident); }, [incident, onIncident]);
  useEffect(() => { if (!canWrite) setCommit(false); }, [canWrite]);

  const count = picked.length + files.length + (text.trim() ? 1 : 0);
  const estimate = useMemo(() => {
    let s = 3;
    if (llm) s += picked.filter(n => /\.(txt|xml|pdf)$/.test(n)).length * 8 + (picked.includes('field_voice_note.wav') ? 15 : 0) + (text.trim() ? 6 : 0) + files.length * 8;
    if (model) s += status.model.state === 'ready' ? 25 : 80;
    return s;
  }, [llm, model, picked, text, files, status.model.state]);

  async function run() {
    setProblem(null);
    if (!count) { setProblem('Pick a sample, add a file, or type a message.'); return; }
    try {
      const uploads = await Promise.all(files.map(async f => ({ name: f.name, data: await toBase64(f) })));
      onRun({ incident, samples: picked, uploads, text: text.trim() || undefined, llm, model, commit });
    } catch {
      setProblem('A file could not be read.');
    }
  }

  const toggle = (name: string) => setPicked(p => (p.includes(name) ? p.filter(n => n !== name) : [...p, name]));
  return (
    <div className="pl-composer">
      <div className="pl-composer__row">
        <label className="field">
          <span className="field__label">Incident</span>
          <select className="select" value={incident} onChange={e => setIncident(e.target.value)} disabled={running}>
            {status.incidents.map(i => <option key={i.key} value={i.key}>{i.name} ({i.places} places)</option>)}
          </select>
        </label>
      </div>

      <div>
        <p className="field__label">Sample inputs, every kind the pipeline reads <span className="hint">(simulated)</span></p>
        <ul className="pl-samples">
          {status.samples.map(s => {
            const Icon = SAMPLE_ICON[s.name.split('.').pop() ?? ''] ?? FileText;
            const on = picked.includes(s.name);
            return (
              <li key={s.name}>
                <button type="button" className={`pl-sample${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => toggle(s.name)} disabled={running}>
                  <Icon size={18} aria-hidden />
                  <span className="pl-sample__text"><strong>{s.title}</strong><span className="hint">{s.about}</span><code>{s.name}</code></span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="pl-composer__two">
        <div>
          <div className="row row--between"><span className="field__label">Or type a message, as it would arrive</span>
            <span className="row">{examples().map(x => <button key={x.label} type="button" className="pl-chip pl-chip--button" onClick={() => setText(x.text)} disabled={running}>{x.label}</button>)}</span></div>
          <p className="hint">A claim gets an exact time only when its own sentence states one (<button type="button" className="pl-linkbtn" onClick={() => setText(t => `${t}${t && !t.endsWith(' ') ? ' ' : ''}at ${isoNow()}`)} disabled={running}>insert the time now</button>). Without one it is kept, marked “time not stated”, and the model does not score it.</p>
          <textarea className="textarea pl-message" rows={4} value={text} onChange={e => setText(e.target.value)} disabled={running} maxLength={4000}
            placeholder="e.g. Embankment road is closed near the bridge. Temple compound has 6 spaces left." />
          {vocabulary && <details className="hint"><summary>Places this incident tracks ({vocabulary.places.length}). Anything else is rejected, with a “did you mean”.</summary>
            <div className="pl-chips">{vocabulary.places.map(p => <span key={p.key} className="pl-chip">{p.name}</span>)}</div></details>}
        </div>
        <div>
          <span className="field__label">Or your own files</span>
          <label className={`pl-drop${running ? ' is-disabled' : ''}`}>
            <Upload size={18} aria-hidden /><span>Choose files (PDF, spreadsheet, CSV, feed, text, audio)</span>
            <input type="file" multiple disabled={running} onChange={e => setFiles(prev => [...prev, ...Array.from(e.target.files ?? [])].slice(0, 6))} />
          </label>
          {files.length > 0 && <ul className="pl-files">{files.map((f, i) => <li key={`${f.name}${i}`}><span>{f.name}</span><button type="button" className="btn btn--sm btn--quiet" aria-label={`Remove ${f.name}`} onClick={() => setFiles(fs => fs.filter((_, j) => j !== i))}><X size={12} aria-hidden /></button></li>)}</ul>}
        </div>
      </div>

      <div className="pl-switches" role="group" aria-label="What runs">
        <label className={`pl-switch pl-switch--gemini${llm ? ' is-on' : ''}`}>
          <input type="checkbox" checked={llm} disabled={running || !status.gemini.available} onChange={e => setLlm(e.target.checked)} />
          <Sparkles size={16} aria-hidden /><span><strong>Gemini agent</strong><span className="hint">{status.gemini.available ? `reads prose and speech (${status.gemini.models.main})` : 'not configured on this server'}</span></span>
        </label>
        <label className={`pl-switch pl-switch--chronos${model ? ' is-on' : ''}`}>
          <input type="checkbox" checked={model} disabled={running || !status.model.found || status.model.state === 'error'} onChange={e => setModel(e.target.checked)} />
          <Brain size={16} aria-hidden /><span><strong>Chronos-2 + freshness networks</strong><span className="hint">{!status.model.found ? 'model files not on this server' : status.model.state === 'ready' ? 'loaded and warm' : status.model.state === 'loading' ? 'loading (about a minute)…' : status.model.state === 'error' ? 'could not load' : 'loads on first use'}</span></span>
        </label>
        <label className={`pl-switch pl-switch--write${commit ? ' is-on' : ''}`} title={canWrite ? '' : 'Switch to the Analyst role to write evidence'}>
          <input type="checkbox" checked={commit} disabled={running || !canWrite} onChange={e => setCommit(e.target.checked)} />
          <Database size={16} aria-hidden /><span><strong>Write to the evidence ledger</strong><span className="hint">{canWrite ? 'claims appear in the review queue' : 'analyst only; off = dry run, nothing written'}</span></span>
        </label>
      </div>

      <div className="row row--between pl-composer__go">
        <span className="hint">{count} input{count === 1 ? '' : 's'} · about {estimate < 60 ? `${estimate} s` : `${Math.round(estimate / 60)} min`}{commit ? ' · will write to the database' : ' · dry run'}</span>
        <Button variant="primary" onClick={run} disabled={running || !incident}><Play size={14} aria-hidden /> {running ? 'Running…' : 'Run the pipeline'}</Button>
      </div>
      {problem && <p className="field__error" role="alert">{problem}</p>}
    </div>
  );
}
