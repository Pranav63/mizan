import { useMemo, useState } from 'react';
import { ArrowDownToLine, FlaskConical, LoaderCircle } from 'lucide-react';
import { Balance } from './Balance';
import { ClauseDialog, ClauseList, ClauseMap } from './Clauses';
import type { DatasetMeta, Run, Sample, Summary } from './types';
import { LANGUAGES, LABEL_NAMES, ModelName, Select, Switch, active, date, ms, nameOf, pct, usd } from './ui';

type Part = Partial<Summary> | undefined;
const MEASURES: { id: string; name: string; read: (s: Part) => number | null | undefined; show: (n: number | null | undefined) => string }[] = [
  { id: 'accuracy', name: 'Accuracy', read: s => (s?.total ? s.accuracy : null), show: pct },
  { id: 'time', name: 'Response time', read: s => s?.p50_latency_ms, show: ms },
  { id: 'cost', name: 'API cost', read: s => (s?.total ? s.estimated_cost_usd : null), show: usd },
  { id: 'agreement', name: 'Language agreement', read: s => s?.consistency, show: pct },
];

function explain(id: string, run: Run, a: number | null | undefined, b: number | null | undefined) {
  const [one, two] = run.providers;
  if (!two) return 'This run has one model, so there is nothing on the other pan.';
  if (a == null || b == null) return active(run) ? 'Waiting for the first answers.' : 'One model was not evaluated, so the beam stays level.';
  const [A, B] = [run.summary[one]!, run.summary[two]!];
  const heavy = nameOf(a > b ? one : two);
  if (id === 'accuracy') return a === b ? `Both models labelled ${A.correct} of ${A.total} clauses correctly. The beam stays level.` : `${heavy} labelled more clauses correctly: ${Math.max(A.correct!, B.correct!)} against ${Math.min(A.correct!, B.correct!)} of ${A.total}.`;
  if (id === 'time') return a === b ? 'Both models take the same time to answer.' : `${heavy} takes ${(Math.max(a, b) / Math.min(a, b)).toFixed(1)} times as long to answer, so its pan sinks.`;
  if (id === 'cost') return a === b ? (a === 0 ? 'Neither model spent anything on an API in this run.' : 'Both models cost the same.') : Math.min(a, b) === 0 ? `Only ${heavy} has an API fee: ${usd(Math.max(a, b))} for ${A.total} clauses.` : `${heavy} costs ${(Math.max(a, b) / Math.min(a, b)).toFixed(1)} times as much.`;
  return a === b ? `Both models give all three languages the same label in ${Math.round(a * (A.pair_count ?? 0))} of ${A.pair_count} clauses.` : `${heavy} keeps its answer across languages more often. Agreement alone does not mean the answer is right.`;
}

function Languages({ run }: { run: Run }) {
  return <><div className="language-grid">{run.providers.map((provider, index) => {
    const summary = run.summary[provider];
    return <article className="language-result" key={provider}><h3><ModelName provider={provider} index={index} /></h3>
      <div className={`bars ${index % 2 ? 'b' : 'a'}`}>{Object.entries(LANGUAGES).map(([language, name]) => <div className="bar-row" key={language}><span lang={language === 'ar' ? 'ar' : undefined}>{name}</span><i style={{ '--share': summary?.per_language?.[language]?.accuracy || 0 } as React.CSSProperties} /><strong>{pct(summary?.per_language?.[language]?.accuracy)}</strong></div>)}</div>
      <dl className="measures"><div><dt>English to Arabic gap</dt><dd>{summary?.language_gap == null ? '—' : `${(summary.language_gap * 100).toFixed(1)} pp`}</dd></div><div><dt>Triplet agreement</dt><dd>{pct(summary?.consistency)}</dd></div><div><dt>Macro F1</dt><dd>{summary?.macro_f1 == null ? '—' : summary.macro_f1.toFixed(3)}</dd></div></dl>
    </article>;
  })}</div><p className="small-note">Failed requests count as misses. Agreement does not imply correctness. Macro F1 weights all five classes equally.</p></>;
}

function Timing({ run, open }: { run: Run; open: (id: string) => void }) {
  const good = (run.results ?? []).filter(r => !r.error);
  const top = Math.max(...good.map(r => r.latency_ms), 1);
  const nice = [1, 2, 2.5, 5, 10].map(n => n * 10 ** Math.floor(Math.log10(top))).find(n => n >= top) ?? top;
  const [at, setAt] = useState<string | null>(null);
  if (!good.length) return <p className="empty">No successful answers to time yet.</p>;
  const shown = good.find(r => `${r.provider}/${r.id}` === at);
  return <div className="timing">
    {run.providers.map((provider, index) => {
      const rows = good.filter(r => r.provider === provider).sort((a, b) => a.latency_ms - b.latency_ms);
      const summary = run.summary[provider], stacks = new Map<number, number>();
      const dots = rows.map(r => {
        const slot = Math.round(r.latency_ms / nice * 110), n = stacks.get(slot) ?? 0;
        stacks.set(slot, n + 1);
        return { r, slot, lift: (n % 2 ? 1 : -1) * Math.ceil(n / 2) };
      });
      return <section key={provider} className={index % 2 ? 'b' : 'a'}><h3><ModelName provider={provider} index={index} /></h3>
        <p>{rows.length ? <>Half the answers arrive within <strong>{ms(summary?.p50_latency_ms)}</strong>, and 95% within <strong>{ms(summary?.p95_latency_ms)}</strong>.</> : 'No successful answers.'}</p>
        <div className="strip" aria-hidden="true" style={{ '--step': `${Math.min(13, 176 / Math.max(1, ...stacks.values()))}px` } as React.CSSProperties}>{dots.map(({ r, slot, lift }) =>
          <i key={r.id} className={at === `${provider}/${r.id}` ? 'on' : ''} style={{ left: `${slot / 1.1}%`, '--lift': lift } as React.CSSProperties} onPointerEnter={() => setAt(`${provider}/${r.id}`)} onClick={() => open(r.id)} />
        )}{summary?.p50_latency_ms != null && <b style={{ left: `${summary.p50_latency_ms / nice * 100}%` }} />}</div>
      </section>;
    })}
    <div className="time-axis" aria-hidden="true">{[0, .25, .5, .75, 1].map(t => <span key={t}>{t ? ms(t * nice) : '0'}</span>)}</div>
    <div className="map-reading">{shown ? <><p dir="auto" lang={shown.language === 'ar' ? 'ar' : undefined}>{shown.text}</p><div><span>{nameOf(shown.provider)} answered in {ms(shown.latency_ms)}</span></div></> : <p className="quiet">One dot is one answer. The line marks the middle one.</p>}</div>
    <p className="small-note">{run.mode === 'demo' ? 'Fixture timings are illustrative. No model was called.' : 'Local times are from a warm model on this Mac. GPT times include the network, so this is not a hardware comparison.'}</p>
  </div>;
}

function Matrix({ run }: { run: Run }) {
  const [provider, setProvider] = useState(run.providers[0]);
  const chosen = run.providers.includes(provider) ? provider : run.providers[0];
  const counts = run.summary[chosen]?.confusion_matrix;
  const labels = Object.keys(LABEL_NAMES);
  const wrong = labels.reduce((sum, l) => sum + [...labels, 'error'].reduce((n, k) => n + (k === l ? 0 : counts?.[l]?.[k] || 0), 0), 0);
  return <><div className="map-bar"><Switch label="Confusion matrix model" options={run.providers.map(p => [p, nameOf(p)])} value={chosen} onChange={setProvider} /><p className="map-key"><span>{wrong ? `${wrong} ${wrong === 1 ? 'answer sits' : 'answers sit'} off the diagonal.` : 'Every evaluated answer sits on the diagonal.'}</span></p></div>
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable confusion matrix"><table className={`matrix-table ${run.providers.indexOf(chosen) % 2 ? 'b' : 'a'}`}><thead><tr><th scope="col">Expected / predicted</th>{[...labels, 'error'].map(l => <th scope="col" key={l}>{LABEL_NAMES[l] || 'Error'}</th>)}</tr></thead><tbody>{labels.map(l => <tr key={l}><th scope="row">{LABEL_NAMES[l]}</th>{[...labels, 'error'].map(k => { const n = counts?.[l]?.[k] || 0; return <td className={n ? (l === k ? 'right' : 'wrong') : ''} key={k}>{n}</td>; })}</tr>)}</tbody></table></div>
    <p className="small-note">Rows are expected labels. Columns are predictions. Failed requests have their own column.</p></>;
}

function Details({ run }: { run: Run }) {
  return <><div className="run-detail-models">{run.providers.map((provider, index) => { const summary = run.summary[provider]; return <article key={provider}><h3><ModelName provider={provider} index={index} /></h3><code>{run.models[provider]}</code><dl className="measures"><div><dt>Median response</dt><dd>{ms(summary?.p50_latency_ms)}</dd></div><div><dt>95% within</dt><dd>{ms(summary?.p95_latency_ms)}</dd></div><div><dt>{run.mode === 'demo' ? 'API spend' : 'Estimated API cost'}</dt><dd>{run.mode === 'demo' ? 'No API calls' : summary?.estimated_cost_usd == null ? '—' : usd(summary.estimated_cost_usd)}</dd></div></dl></article>; })}</div>
    <p className="small-note">{run.mode === 'demo' ? 'Fixture scores and timings are illustrative; these are not measurements of SemIf or GPT.' : run.cost_note}</p>
    <dl className="hashes"><div><dt>Run ID</dt><dd><code>{run.id}</code></dd></div><div><dt>Dataset version</dt><dd>{run.dataset.version}</dd></div><div><dt>Dataset hash</dt><dd><code>{run.dataset_hash}</code></dd></div><div><dt>Prompt hash</dt><dd><code>{run.prompt_hash}</code></dd></div></dl></>;
}

export function Overview({ run, runs, samples, meta, still, onSelect, onCancel, onExample }: { run: Run; runs: Run[]; samples: Sample[]; meta: DatasetMeta; still: boolean; onSelect: (id: string) => void; onCancel: () => void; onExample: () => void }) {
  const [weigh, setWeigh] = useState('accuracy');
  const [view, setView] = useState('map');
  const [clause, setClause] = useState<string | null>(null);
  const measure = MEASURES.find(m => m.id === weigh)!;
  const [one, two] = run.providers;
  const values = useMemo(() => Object.fromEntries(MEASURES.map(m => [m.id, [m.read(run.summary[one]), two ? m.read(run.summary[two]) : null]])), [run, one, two]);
  const [a, b] = values[weigh];
  const tilt = a == null || b == null || a + b === 0 ? 0 : (b - a) / (a + b);
  const evaluated = samples.filter(s => run.results?.some(r => r.id === s.id));
  const pan = (index: number) => run.providers[index] && <><strong>{measure.show(values[weigh][index])}</strong><ModelName provider={run.providers[index]} index={index} /></>;

  return <div className="overview">
    <section className="hero">
      <div className="hero-copy">
        <h1>Compare meaning, across languages.</h1>
        <p className="lead">Two models label the same policy clauses in English, Arabic and a mix of both. <button className="text-button" onClick={onExample}>What are we testing?</button></p>
        <fieldset className="weigh"><legend>Weigh them by</legend>
          {MEASURES.map(m => <label key={m.id} className="weigh-row"><input type="radio" name="weigh" value={m.id} checked={weigh === m.id} onChange={() => setWeigh(m.id)} /><span>{m.name}</span>{run.providers.map((p, i) => <strong key={p} className={i % 2 ? 'b' : 'a'}><span className="sr-only">{nameOf(p)} </span>{m.id === 'cost' && run.mode === 'demo' ? 'None' : m.show(values[m.id][i])}</strong>)}</label>)}
        </fieldset>
        <p className="explain" role="status">{explain(weigh, run, a, b)}</p>
      </div>
      <Balance tilt={tilt} still={still} left={pan(0)} right={pan(1)} />
    </section>

    <div className="run-bar">
      <Select label="Selected benchmark run" value={run.id} onChange={onSelect}>{!runs.some(r => r.id === run.id) && <option value={run.id}>{run.mode === 'demo' ? 'Demo' : 'Live'}, {run.id}</option>}{runs.map(r => <option key={r.id} value={r.id}>{r.mode === 'demo' ? 'Demo' : 'Live'}, {date(r.created_at)}, {r.completed} answers</option>)}</Select>
      <p>{run.completed} classifications, {run.mode === 'demo' ? 'fixture replay' : 'live run'}, {run.status.replaceAll('_', ' ')}. Synthetic corpus, bilingual review pending.</p>
      <a className="button secondary" aria-label="Export" title="Export the complete run as JSON" href={`/api/runs/${run.id}/export`} download><ArrowDownToLine size={16} /> Export</a>
    </div>
    {run.mode === 'demo' && <p className="notice"><FlaskConical size={17} /><span><strong>Demo fixtures.</strong> Illustrative predictions and latency. No model measurements.</span></p>}
    {active(run) && <div className="progress" role="status"><LoaderCircle size={17} className="spinning" /><strong>Running benchmark</strong><span>{run.completed} / {run.expected} classifications</span><progress aria-label="Benchmark progress" value={run.completed} max={run.expected} /><button className="button secondary" onClick={onCancel}>Cancel run</button></div>}
    {run.status === 'completed_with_errors' && <p className="error-banner" role="status">This run includes provider errors. They are counted as misses. Open the clause list to see the affected clauses.</p>}
    {['failed', 'interrupted', 'cancelled'].includes(run.status) && <p className="error-banner" role="status">Run {run.status}. These are partial results ({run.completed} / {run.expected} classifications). {run.failure}</p>}

    <section className="evidence" aria-labelledby="evidence-title">
      <h2 id="evidence-title">{evaluated.length} clauses, every answer</h2>
      <Switch label="Result views" options={[['map', 'Clause map'], ['list', 'Clause list'], ['languages', 'Languages'], ['timing', 'Response time'], ['errors', 'Label errors'], ['conditions', 'Run details']]} value={view} onChange={setView} />
      <div className="result-view" key={`${run.id}-${view}`}>
        {view === 'map' && <ClauseMap samples={samples} run={run} open={setClause} />}
        {view === 'list' && <ClauseList samples={samples} run={run} meta={meta} open={setClause} />}
        {view === 'languages' && <Languages run={run} />}
        {view === 'timing' && <Timing run={run} open={setClause} />}
        {view === 'errors' && <Matrix run={run} />}
        {view === 'conditions' && <Details run={run} />}
      </div>
    </section>
    {clause && <ClauseDialog id={clause} samples={evaluated} run={run} meta={meta} open={setClause} close={() => setClause(null)} />}
  </div>;
}
