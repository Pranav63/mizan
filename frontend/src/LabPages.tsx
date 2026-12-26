import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, ChevronDown, ChevronRight, X } from 'lucide-react';
import { api } from './api';
import { ClauseDialog, ClauseList } from './Clauses';
import type { Config, DatasetMeta, Run, Sample } from './types';
import { LANGUAGES, LABEL_NAMES, ModelName, Select, Switch, Tag, date, ms, nameOf, pct } from './ui';

export function DatasetPage({ samples, meta }: { samples: Sample[]; meta: DatasetMeta }) {
  const [chosen, setChosen] = useState('obligation');
  const [language, setLanguage] = useState('en');
  const [index, setIndex] = useState(0);
  const [browsing, setBrowsing] = useState(false);
  const [clause, setClause] = useState<string | null>(null);
  const inClass = samples.filter(s => s.label === chosen);
  const pairs = [...new Set(inClass.map(s => s.pair_id))];
  const at = index % Math.max(pairs.length, 1);
  const preview = inClass.find(s => s.pair_id === pairs[at] && s.language === language);

  return <div className="page dataset-page">
    <header className="page-heading"><h1>Dataset</h1><p>{meta.pair_count} policy clauses, each written three ways. Only the language changes, so the right label never does.</p></header>
    <section className="specimen" aria-label="Clause preview">
      <div className="class-picker" role="group" aria-label="Preview policy class">{Object.keys(LABEL_NAMES).map(id => <button key={id} aria-pressed={chosen === id} onClick={() => { setChosen(id); setIndex(0); }}>{LABEL_NAMES[id]}</button>)}</div>
      <div className="specimen-body">
        <Switch label="Preview language" options={Object.entries(LANGUAGES)} value={language} onChange={setLanguage} />
        {preview ? <p key={preview.id} className="dataset-specimen-text" lang={preview.language === 'mixed' ? undefined : preview.language} dir={preview.language === 'ar' ? 'rtl' : 'auto'}>{preview.text}</p> : <p className="dataset-specimen-text">No clause is available in this language.</p>}
        <div className="specimen-foot"><p>{meta.labels[chosen]}</p><button className="button secondary" disabled={pairs.length < 2} onClick={() => setIndex(i => i + 1)}>Next clause <ChevronRight size={16} /></button></div>
      </div>
    </section>
    <div className="page-actions"><button className="button primary" aria-expanded={browsing} aria-controls="dataset-browser" onClick={() => setBrowsing(v => !v)}>{browsing ? 'Close clause browser' : 'Browse all clauses'}</button></div>
    {browsing && <section id="dataset-browser" className="dataset-browser-content" aria-label="Selected policy clauses"><ClauseList samples={samples} run={null} meta={meta} open={setClause} /></section>}
    <section className="provenance"><h2>Where the clauses come from</h2><p>{meta.provenance} The labels and translations still need a review by a bilingual expert. Negation, exceptions and quoted instructions appear in the challenge subset.</p><dl className="hashes"><div><dt>Dataset version</dt><dd>{meta.version}</dd></div><div><dt>Dataset hash</dt><dd><code>{meta.hash}</code></dd></div></dl></section>
    {clause && <ClauseDialog id={clause} samples={samples} run={null} meta={meta} open={setClause} close={() => setClause(null)} />}
  </div>;
}

const signed = (n: number, show: (n: number) => string) => (n === 0 ? 'No change' : `${n > 0 ? '+' : '-'}${show(Math.abs(n))}`);

function Compare({ run, runs }: { run: Run; runs: Run[] }) {
  const others = runs.filter(r => r.id !== run.id && r.providers.some(p => run.providers.includes(p)));
  const [other, setOther] = useState('');
  const [pair, setPair] = useState<[Run, Run] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!other) return;
    let stale = false;
    setPair(null); setError('');
    Promise.all([api<Run>(`/runs/${run.id}`), api<Run>(`/runs/${other}`)]).then(both => { if (!stale) setPair(both); }, e => { if (!stale) setError((e as Error).message); });
    return () => { stale = true; };
  }, [run.id, other]);
  if (!others.length) return <p className="empty">No other saved run uses the same models.</p>;
  const shared = pair ? pair[0].providers.filter(p => pair[1].providers.includes(p)) : [];
  const answers = (r: Run) => new Map(r.results?.map(x => [`${x.provider}/${x.id}`, x]));
  const before = pair && answers(pair[1]);
  const both = pair ? (pair[0].results ?? []).filter(r => before!.has(`${r.provider}/${r.id}`)) : [];
  const changed = both.filter(r => before!.get(`${r.provider}/${r.id}`)!.predicted !== r.predicted);
  return <div className="compare">
    <Select label="Compare with run" value={other} onChange={setOther}><option value="">Choose an earlier or later run</option>{others.map(r => <option key={r.id} value={r.id}>{r.mode === 'demo' ? 'Demo' : 'Live'}, {date(r.created_at)}, {r.completed} answers</option>)}</Select>
    {error && <p className="error-text" role="alert">{error}</p>}
    {pair && <><table className="compare-table"><thead><tr><th scope="col">Model</th><th scope="col">Accuracy</th><th scope="col">Median response</th></tr></thead><tbody>{shared.map(p => { const [now, then] = [pair[0].summary[p], pair[1].summary[p]]; return <tr key={p}><th scope="row"><ModelName provider={p} index={pair[0].providers.indexOf(p)} /></th><td>{pct(now?.accuracy)}<small>{now?.accuracy != null && then?.accuracy != null ? signed(now.accuracy - then.accuracy, n => `${(n * 100).toFixed(1)} pp`) : 'No earlier score'}</small></td><td>{ms(now?.p50_latency_ms)}<small>{now?.p50_latency_ms != null && then?.p50_latency_ms != null ? signed(Math.round(now.p50_latency_ms - then.p50_latency_ms), ms) : 'No earlier time'}</small></td></tr>; })}</tbody></table>
      <h3>{changed.length ? `${changed.length} of ${both.length} shared answers changed` : `All ${both.length} shared answers are the same`}</h3>
      {changed.length > 0 && <ul className="changes">{changed.slice(0, 8).map(r => <li key={`${r.provider}/${r.id}`}><span>{nameOf(r.provider)}, {r.id}</span><span><Tag label={before!.get(`${r.provider}/${r.id}`)!.predicted} /> to <Tag label={r.predicted} /></span></li>)}</ul>}
      {pair[0].dataset_hash !== pair[1].dataset_hash && <p className="small-note">These runs used different versions of the dataset, so the scores are not directly comparable.</p>}
      {pair[0].prompt_hash !== pair[1].prompt_hash && <p className="small-note">These runs used different prompts.</p>}</>}
  </div>;
}

export function RunsPage({ runs, running, onNew, onSelect }: { runs: Run[]; running: boolean; onNew?: () => void; onSelect: (id: string) => void }) {
  const [mode, setMode] = useState('all');
  const [count, setCount] = useState(6);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState('results');
  const list = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLElement>(null);
  const filtered = runs.filter(run => mode === 'all' || run.mode === mode);
  const selected = filtered.find(run => run.id === selectedId);
  const live = runs.filter(run => run.mode === 'live').length;
  useEffect(() => {
    if (!selectedId || !matchMedia('(max-width: 1000px)').matches) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'paused';
    pane.current?.scrollIntoView({ block: 'nearest', behavior: calm ? 'instant' : 'smooth' });
  }, [selectedId]);

  return <div className="page runs-page">
    <header className="page-heading"><h1>Runs</h1><p>{runs.length} saved, {live} with live models. Demo scores are fixture replays, not measurements of actual models.</p></header>
    <Switch label="Filter run history" options={[['all', 'All runs'], ['live', 'Live models'], ['demo', 'Demo fixtures']]} value={mode} onChange={id => { setMode(id); setCount(6); setSelectedId(null); }} />
    <div className={`run-split ${selected ? 'has-selection' : ''}`}>
      <div>
        {filtered.length > 0 && <div className="run-list" ref={list} role="group" aria-label="Saved runs">{filtered.slice(0, count).map(run => <button className="run-row" key={run.id} aria-label={`Inspect run ${run.id}`} aria-pressed={selectedId === run.id} onClick={() => { setSelectedId(run.id); setDetail('results'); }}>
          <span className="run-when"><strong>{run.mode === 'demo' ? 'Demo replay' : 'Live run'}</strong><small>{date(run.created_at)}</small></span>
          <span className="run-scores">{run.providers.map((provider, index) => <span key={provider}><ModelName provider={provider} index={index} /><strong>{pct(run.summary[provider]?.accuracy)}</strong></span>)}</span>
          <small className="run-state">{run.completed} answers{run.status !== 'completed' && `, ${run.status.replaceAll('_', ' ')}`}</small>
        </button>)}</div>}
        {!filtered.length && <div className="empty"><h2>{mode === 'all' ? 'No runs yet' : 'No runs in this view'}</h2><p>{mode === 'all' ? 'Run a benchmark to compare predictions and save the conditions behind each score.' : onNew ? 'Choose another filter or start a new run.' : 'Choose another filter.'}</p>{onNew && <button className="button primary" disabled={running} onClick={onNew}>Start a run</button>}</div>}
        {filtered.length > 0 && <div className="more"><span>{Math.min(count, filtered.length)} of {filtered.length} runs shown</span>{count < filtered.length && <button className="button secondary" onClick={() => setCount(c => c + 6)}>Show {Math.min(6, filtered.length - count)} more runs <ChevronDown size={15} /></button>}</div>}
      </div>

      {selected && <section className="run-detail" ref={pane} aria-label="Selected run details">
        <div className="run-detail-heading"><div><h2>{selected.mode === 'demo' ? 'Demo replay' : 'Live run'}</h2><p>{date(selected.created_at)}</p></div><button className="icon-button" aria-label="Close run details" onClick={() => { list.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus(); setSelectedId(null); }}><X size={18} /></button></div>
        <Switch label="Run detail view" options={[['results', 'Results'], ['compare', 'Compare'], ['conditions', 'Conditions']]} value={detail} onChange={setDetail} />
        <div key={`${selected.id}-${detail}`} className="run-detail-content">
          {detail === 'results' && <><div className="run-provider-grid">{selected.providers.map((provider, index) => <div key={provider}><ModelName provider={provider} index={index} /><strong>{pct(selected.summary[provider]?.accuracy)}</strong><small>{selected.summary[provider]?.correct ?? 0} of {selected.summary[provider]?.total ?? 0} correct, {selected.summary[provider]?.error_count ?? 0} failed</small></div>)}</div><p className="small-note">{selected.mode === 'demo' ? 'Illustrative fixtures. These scores are not measurements of actual models.' : selected.cost_note}</p></>}
          {detail === 'compare' && <Compare run={selected} runs={runs} />}
          {detail === 'conditions' && <dl className="hashes">{selected.providers.map(provider => <div key={provider}><dt>{nameOf(provider)}</dt><dd><code>{selected.models[provider] || 'Version not reported'}</code></dd></div>)}<div><dt>Dataset hash</dt><dd><code>{selected.dataset_hash}</code></dd></div><div><dt>Prompt hash</dt><dd><code>{selected.prompt_hash}</code></dd></div><div><dt>Run ID</dt><dd><code>{selected.id}</code></dd></div></dl>}
          {selected.failure && <p className="error-text" role="status">{selected.failure}</p>}
        </div>
        <div className="run-actions"><button className="button primary" aria-label={`Open run ${selected.id}`} onClick={() => onSelect(selected.id)}>Open on the balance</button><a className="button secondary" aria-label={`Export ${selected.id} as CSV`} href={`/api/runs/${selected.id}/export?format=csv`} download><ArrowDownToLine size={16} /> CSV</a></div>
      </section>}
    </div>
  </div>;
}

const CHAPTERS: [string, string, string][] = [
  ['overview', 'Overview', 'A comparison you can inspect'], ['dataset', 'Dataset', 'The dataset'], ['models', 'Models', 'The model comparison'], ['scoring', 'Scoring', 'How scores are calculated'], ['provenance', 'Provenance', 'Reproducibility and costs'], ['rubric', 'Rubric', 'The classification rubric'], ['sources', 'Sources', 'Sources and next steps'],
];

export function Method({ config }: { config: Config }) {
  const [chapter, setChapter] = useState('overview');
  return <div className="page method-page">
    <header className="page-heading"><h1>Method</h1><p>How the comparison works, and what it cannot tell you.</p></header>
    <div className="method-reader"><nav aria-label="Method chapters">{CHAPTERS.map(([id, name]) => <button key={id} aria-pressed={chapter === id} aria-controls="method-reading-pane" onClick={() => setChapter(id)}>{name}</button>)}</nav>
      <article id="method-reading-pane" key={chapter} className="method-reading-pane" aria-labelledby="method-chapter-title"><h2 id="method-chapter-title">{CHAPTERS.find(c => c[0] === chapter)![2]}</h2>
        {chapter === 'overview' && <><p className="method-lead">Does a classifier keep the same understanding when a policy clause changes language?</p><ol className="method-steps"><li><strong>Start with one meaning</strong><p>English, Arabic and mixed-language clauses share an intended policy label.</p></li><li><strong>Ask each model separately</strong><p>Each model receives one clause, the same task and the same class definitions.</p></li><li><strong>Check correctness and agreement</strong><p>Measure whether the label is right, and whether predictions match across languages.</p></li></ol></>}
        {chapter === 'dataset' && <><p>Each source clause has English, Modern Standard Arabic and mixed-language versions, with the same intended label. We test translation consistency and correctness separately.</p><p className="method-stat">{config.dataset.pair_count} triplets, {config.dataset.sample_count} clauses, {Object.keys(config.dataset.labels).length} classes</p></>}
        {chapter === 'models' && <><p>SemIf scores option logits locally with Qwen3.5-4B. GPT returns a strict JSON label. Both receive the same task instructions and class definitions; their prompt wrappers differ. Each sees only the clause being classified.</p><p className="notice"><span>No ground-truth labels or translated counterparts are sent to either provider.</span></p></>}
        {chapter === 'scoring' && <dl className="definitions"><div><dt>Accuracy</dt><dd>Correct answers divided by all requests. Failed requests count as misses.</dd></div><div><dt>Macro F1</dt><dd>The average of the F1 score for each of the five classes, with equal weight.</dd></div><div><dt>Language agreement</dt><dd>All three versions of a clause get the same prediction, and all three requests succeed. Agreement does not imply correctness.</dd></div><div><dt>The balance</dt><dd>The heavier pan holds the larger number for the chosen measure. The beam angle follows the difference divided by the sum, so equal values are level and a zero against anything is a full tilt.</dd></div></dl>}
        {chapter === 'provenance' && <><p>Runs retain the dataset hash, prompt hash, requested and returned model versions, per-clause predictions, token usage and rates. Latency uses sequential calls with no automatic retries.</p><p>Local timings use a warm resident model on this Mac. GPT timings include network and hosted inference. SemIf has no API fee; hardware and electricity are excluded. Failed hosted calls may have unreported billable usage. Option probabilities are uncalibrated.</p><dl className="hashes"><div><dt>Current dataset hash</dt><dd><code>{config.dataset.hash}</code></dd></div><div><dt>Current prompt hash</dt><dd><code>{config.dataset.prompt_hash}</code></dd></div></dl></>}
        {chapter === 'rubric' && <dl className="rubric-list definitions">{Object.entries(config.dataset.labels).map(([id, description]) => <div key={id}><dt>{LABEL_NAMES[id]}</dt><dd>{description}</dd></div>)}</dl>}
        {chapter === 'sources' && <><p>Small samples, one prompt and one run cannot establish a universal model ranking. Bilingual review, repeated runs and a held-out corpus are the next research steps.</p><p className="source-links"><a href="https://github.com/TheoLeeCJ/SemIf" target="_blank" rel="noreferrer">SemIf source and method <ArrowUpRight size={15} /></a><a href="https://developers.openai.com/api/docs/guides/structured-outputs" target="_blank" rel="noreferrer">GPT structured outputs <ArrowUpRight size={15} /></a></p></>}
        <p className="small-note">Synthetic starter corpus, bilingual expert review pending. Results describe this workload.</p>
      </article>
    </div>
  </div>;
}
