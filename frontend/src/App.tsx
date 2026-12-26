import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ArrowUpRight, LoaderCircle, Moon, Pause, Play, Plug, Sun } from 'lucide-react';
import { api } from './api';
import type { Config, Run, Sample } from './types';
import { LANGUAGES, Modal, Switch, Tag, active } from './ui';
import { Overview } from './Overview';
import { DatasetPage, RunsPage, Method } from './LabPages';

const TABS = [['overview', 'Overview'], ['dataset', 'Dataset'], ['runs', 'Runs'], ['method', 'Method']];
const EXAMPLES: Record<string, string> = {
  en: 'All departments must retain approved expense records.',
  ar: 'يجب على جميع الإدارات الاحتفاظ بسجلات المصروفات المعتمدة.',
  mixed: 'يجب على جميع departments الاحتفاظ بـ approved expense records.',
};
const SOURCE = 'https://github.com/Pranav63/mizan';
// Open on the largest finished run with real models. Demos and quick checks come after it.
const firstChoice = (runs: Run[]) => runs.filter(r => r.mode === 'live' && r.status === 'completed').sort((a, b) => b.completed - a.completed)[0] ?? runs[0];

function ExampleDialog({ close }: { close: () => void }) {
  const [language, setLanguage] = useState('en');
  return <Modal title="One meaning, three languages" close={close}>
    <p>Mizan tests whether a model keeps the right policy label when the language changes.</p>
    <Switch label="Example language" options={Object.entries(LANGUAGES)} value={language} onChange={setLanguage} />
    <div className="example" key={language}><p dir="auto" lang={language === 'en' ? 'en' : 'ar'}>{EXAMPLES[language]}</p><Tag label="obligation" /></div>
    <p className="small-note">Original synthetic example. Each variant is evaluated separately; the model never sees the expected label or the paired translations.</p>
  </Modal>;
}

function RunDialog({ config, close, onCreated }: { config: Config; close: () => void; onCreated: (run: Run) => void }) {
  const [mode, setMode] = useState<'demo' | 'live'>('demo');
  const [selected, setSelected] = useState(['semif', 'openai']);
  const [pairLimit, setPairLimit] = useState(20);
  const [budget, setBudget] = useState(config.default_budget_usd);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const unavailable = mode === 'live' && selected.some(p => !config.providers.find(v => v.id === p)?.configured);
  async function start() {
    setPending(true); setError('');
    try { const run = await api<Run>('/runs', { method: 'POST', body: JSON.stringify({ mode, providers: selected, pair_limit: pairLimit, budget_usd: budget }) }); onCreated(run); }
    catch (e) { setError((e as Error).message); setPending(false); }
  }
  return <Modal title="Start a run" close={close}>
    <fieldset className="choices two"><legend>Run mode</legend>{([['demo', 'Demo fixtures', 'Illustrative results, no API calls'], ['live', 'Live models', 'Local inference and hosted API']] as const).map(([id, name, note]) => <label key={id}><input type="radio" name="run-mode" value={id} checked={mode === id} onChange={() => setMode(id)} /><span><strong>{name}</strong><small>{note}</small></span></label>)}</fieldset>
    <fieldset className="choices"><legend>Models to compare</legend>{config.providers.map((p, i) => <label key={p.id}><input type="checkbox" checked={selected.includes(p.id)} onChange={() => setSelected(s => s.includes(p.id) ? s.filter(v => v !== p.id) : [...s, p.id])} /><span><strong>{mode === 'demo' ? `Demo ${i === 0 ? 'A' : 'B'}` : p.name}</strong><small>{mode === 'demo' ? 'Fixture replay, not a model measurement' : p.model}</small></span><small className="connection">{mode === 'demo' ? 'No key needed' : p.id === 'semif' ? 'Local · no key' : p.configured ? 'Key configured' : 'Key needed'}</small></label>)}</fieldset>
    <div className="fields"><label>Dataset size<select value={pairLimit} onChange={e => setPairLimit(Number(e.target.value))}><option value={5}>Quick check, 15 clauses</option><option value={20}>Full starter corpus, 60 clauses</option></select></label><label>Budget ceiling (USD)<input type="number" min="0.001" max="5" step="0.01" value={budget} disabled={mode === 'demo'} onChange={e => setBudget(Number(e.target.value))} /></label></div>
    {unavailable && <p className="notice"><span>Configure the selected providers in the backend .env, or run the demo.</span></p>}
    <p className="small-note">{mode === 'demo' ? 'Demo predictions and latency are illustrative fixtures. They say nothing about actual SemIf or GPT performance.' : 'The budget uses a conservative token-cost estimate before execution. Keys remain on the backend.'}</p>
    {error && <p className="error-text" role="alert">{error}</p>}
    <div className="modal-actions"><span>{pairLimit * 3 * selected.length} classifications</span><button className="button secondary" onClick={close}>Cancel</button><button className="button primary" disabled={pending || !selected.length || unavailable || !(budget > 0 && budget <= 5)} onClick={start}>{pending ? 'Starting…' : mode === 'demo' ? 'Run demo benchmark' : 'Run live benchmark'}</button></div>
  </Modal>;
}

export default function App() {
  const [tab, setTab] = useState('overview');
  const [config, setConfig] = useState<Config | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<'run' | 'connections' | 'example' | null>(null);
  const [motionPaused, setMotionPaused] = useState(false);
  const [dark, setDark] = useState(() => (localStorage.getItem('mizan-theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark');
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, [dark]);

  async function load() {
    try {
      const [c, d, history] = await Promise.all([api<Config>('/config'), api<{ samples: Sample[] }>('/dataset'), api<Run[]>('/runs')]);
      const first = history.length ? await api<Run>(`/runs/${firstChoice(history).id}`) : null;
      setConfig(c); setSamples(d.samples); setRuns(history); setRun(chosen => chosen ?? first); setError('');
    } catch (e) { setError(`Cannot connect to the benchmark backend. ${(e as Error).message}`); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!active(run)) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try { const updated = await api<Run>(`/runs/${run!.id}`); if (!cancelled) { setRun(updated); if (!active(updated)) setRuns(await api<Run[]>('/runs')); } }
      catch (e) { if (!cancelled) setError((e as Error).message); }
    }, 800);
    return () => { cancelled = true; clearInterval(timer); };
  }, [run?.id, run?.status]);

  const transition = useRef<ReturnType<Document['startViewTransition']> | null>(null);
  function change(update: () => void) {
    transition.current?.skipTransition();
    if (document.startViewTransition && !motionPaused && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      transition.current = document.startViewTransition(() => flushSync(update));
      void transition.current.finished.catch(() => {});
    } else update();
  }
  const navigate = (next: string) => { if (next !== tab) change(() => { setTab(next); window.scrollTo({ top: 0, behavior: 'instant' }); }); };
  useEffect(() => {
    document.documentElement.dataset.motion = motionPaused ? 'paused' : 'playing';
    if (motionPaused) transition.current?.skipTransition();
    return () => { delete document.documentElement.dataset.motion; };
  }, [motionPaused]);

  async function selectRun(id: string) {
    try { setRun(await api<Run>(`/runs/${id}`)); navigate('overview'); } catch (e) { setError((e as Error).message); }
  }
  async function cancelRun() { if (run) { try { setRun(await api<Run>(`/runs/${run.id}/cancel`, { method: 'POST' })); setRuns(await api<Run[]>('/runs')); } catch (e) { setError((e as Error).message); } } }

  return <div className="app"><a href="#main-content" className="skip-link">Skip to content</a>
    <header className="topbar">
      <button className="brand" aria-label="Mizan overview" onClick={() => navigate('overview')}>mizan<span lang="ar" dir="rtl">ميزان</span></button>
      <nav aria-label="Main navigation">{TABS.map(([id, name]) => <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => navigate(id)}>{name}</button>)}</nav>
      <div className="tools">
        <button className="icon-button" aria-label={dark ? 'Use the light theme' : 'Use the dark theme'} onClick={() => { localStorage.setItem('mizan-theme', dark ? 'light' : 'dark'); change(() => setDark(!dark)); }}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
        <button className="icon-button" aria-label="Pause decorative motion" title={motionPaused ? 'Resume motion' : 'Pause motion'} aria-pressed={motionPaused} onClick={() => setMotionPaused(v => !v)}>{motionPaused ? <Play size={17} /> : <Pause size={17} />}</button>
        {config?.read_only ? <a className="button primary" href={SOURCE}>Get the code <ArrowUpRight size={16} /></a> : <>
          <button className="icon-button" aria-label="Model connections" title="Model connections" onClick={() => setDialog('connections')}><Plug size={18} /></button>
          <button className="button primary" disabled={!config || active(run)} onClick={() => setDialog('run')}>New run</button></>}
      </div>
    </header>
    <main id="main-content" tabIndex={-1}>
      {error && <div className="error-banner" role="alert"><span>{error}</span><button className="button secondary" onClick={() => void load()}>Retry connection</button></div>}
      {!config && !error && <p className="loading"><LoaderCircle className="spinning" size={22} /> Opening the benchmark</p>}
      {config && <div key={tab} className="surface">
        {tab === 'overview' && (run ? <Overview run={run} runs={runs} samples={samples} meta={config.dataset} still={motionPaused} onSelect={id => void selectRun(id)} onCancel={() => void cancelRun()} onExample={() => setDialog('example')} />
          : <section className="first-run"><h1>Compare meaning, across languages.</h1><p className="lead">Try the illustrative fixtures without any API call, or choose a local and a hosted model.</p><button className="button primary" onClick={() => setDialog('run')}>Start the first run</button></section>)}
        {tab === 'dataset' && <DatasetPage samples={samples} meta={config.dataset} />}
        {tab === 'runs' && <RunsPage runs={runs} running={active(run)} onNew={config.read_only ? undefined : () => setDialog('run')} onSelect={id => void selectRun(id)} />}
        {tab === 'method' && <Method config={config} />}
        {config.read_only && <p className="public-note">This is a public copy with saved runs. The scores are real unless a run is marked as a demo. New runs need the models, so they work only in your own copy.</p>}
      </div>}
    </main>
    {dialog === 'example' && <ExampleDialog close={() => setDialog(null)} />}
    {dialog === 'run' && config && <RunDialog config={config} close={() => setDialog(null)} onCreated={r => { setRun(r); setRuns(old => [r, ...old]); setDialog(null); navigate('overview'); }} />}
    {dialog === 'connections' && <Modal title="Model connections" close={() => setDialog(null)}>
      <p>SemIf runs locally without a key. GPT credentials stay on the backend. Starting a live run checks the local scorer.</p>
      <ul className="connections">{config?.providers.map(p => <li key={p.id}><span><strong>{p.name}</strong><small>{p.model}</small></span><small>{p.id === 'semif' ? 'Local · no key' : p.configured ? 'Key configured' : 'Key needed'}</small></li>)}</ul>
      <h3>Local setup</h3><p>Set <code>SEMIF_PYTHON</code> to the Python interpreter in your SemIf environment. <code>make dev</code> starts its local scorer. GPT uses <code>OPENAI_API_KEY</code> or an existing file via <code>OPENAI_ENV_FILE</code>. Restart after changing configuration.</p>
      <p className="small-note">Demo fixtures work without loading a model.</p>
    </Modal>}
  </div>;
}
