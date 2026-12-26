import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import type { DatasetMeta, Result, Run, Sample } from './types';
import { LANGUAGES, LABEL_NAMES, Modal, ModelName, Select, Switch, Tag, active, ms, nameOf, pct } from './ui';

const ORDER = Object.keys(LANGUAGES);
const missed = (r: Result) => !!r.error || r.predicted !== r.label;
const byId = (results: Result[] = []) => new Map(results.map(r => [`${r.provider}/${r.id}`, r]));
// How far the chosen label's option score sits ahead of the runner-up.
const margin = (r?: Result) => { if (!r?.probabilities) return null; const [first, second = 0] = Object.values(r.probabilities).sort((a, b) => b - a); return first - second; };

function Answer({ result, provider, index, waiting }: { result?: Result; provider: string; index: number; waiting: string }) {
  return <div className="answer"><div className="answer-line"><ModelName provider={provider} index={index} />{result ? <span className={`verdict ${missed(result) ? 'miss' : ''}`}>{missed(result) ? <X size={14} aria-label="Miss" /> : <Check size={14} aria-label="Correct" />}<Tag label={result.error ? null : result.predicted} /></span> : <span>{waiting}</span>}<span className="answer-time">{result ? ms(result.latency_ms) : '—'}</span></div>
    {result?.error && <p className="error-text">{result.error}</p>}
    {result?.probabilities && <dl className="scores" aria-label={`${nameOf(provider)} option scores`}>{Object.entries(result.probabilities).sort((a, b) => b[1] - a[1]).map(([label, value]) => <div key={label}><dt>{LABEL_NAMES[label]}</dt><dd><i style={{ width: `${Math.max(1, value * 100)}%` }} />{pct(value)}</dd></div>)}</dl>}
  </div>;
}

export function ClauseDialog({ id, samples, run, meta, open, close }: { id: string; samples: Sample[]; run: Run | null; meta: DatasetMeta; open: (id: string) => void; close: () => void }) {
  const chosen = samples.find(s => s.id === id)!;
  const pairs = [...new Set(samples.map(s => s.pair_id))];
  const step = (by: number) => {
    const next = pairs[(pairs.indexOf(chosen.pair_id) + by + pairs.length) % pairs.length];
    open((samples.find(s => s.pair_id === next && s.language === chosen.language) ?? samples.find(s => s.pair_id === next)!).id);
  };
  const results = useMemo(() => byId(run?.results), [run]);
  const scored = run?.providers.some(p => ORDER.some(l => results.get(`${p}/${chosen.pair_id}-${l}`)?.probabilities));
  const keys = (event: KeyboardEvent) => { if (event.key === 'ArrowLeft') step(-1); if (event.key === 'ArrowRight') step(1); };
  return <Modal wide title="One clause, three languages" close={close} onKeyDown={keys} actions={pairs.length > 1 && <><button className="icon-button" aria-label="Previous clause" onClick={() => step(-1)}><ChevronLeft size={20} /></button><button className="icon-button" aria-label="Next clause" onClick={() => step(1)}><ChevronRight size={20} /></button></>}>
    <div>
      <p className="clause-expected"><Tag label={chosen.label} /> {meta.labels[chosen.label]}</p>
      <div className="variants" key={chosen.pair_id}>{ORDER.flatMap(l => samples.filter(s => s.pair_id === chosen.pair_id && s.language === l)).map(sample => <article key={sample.id} className={sample.id === chosen.id ? 'chosen' : ''}>
        <h3 lang={sample.language === 'ar' ? 'ar' : undefined}>{LANGUAGES[sample.language]}</h3>
        <p className="variant-text" dir="auto" lang={sample.language === 'mixed' ? undefined : sample.language}>{sample.text}</p>
        {run?.providers.map((provider, index) => <Answer key={provider} provider={provider} index={index} result={results.get(`${provider}/${sample.id}`)} waiting={active(run) ? 'Pending' : 'Not evaluated'} />)}
        <code>{sample.id}</code>
      </article>)}</div>
      {scored && <p className="small-note">Conditional option scores, not calibrated confidence.</p>}
    </div>
  </Modal>;
}

const SHADES: [string, string][] = [['result', 'Result'], ['time', 'Response time'], ['margin', 'Margin']];

export function ClauseMap({ samples, run, open }: { samples: Sample[]; run: Run; open: (id: string) => void }) {
  const [shade, setShade] = useState('result');
  const [at, setAt] = useState<string | null>(null);
  const [stop, setStop] = useState<string | null>(null);
  const results = useMemo(() => byId(run.results), [run]);
  const evaluated = samples.filter(s => run.providers.some(p => results.has(`${p}/${s.id}`)));
  const groups = Object.keys(LABEL_NAMES).map(label => ({ label, pairs: [...new Set(evaluated.filter(s => s.label === label).map(s => s.pair_id))] })).filter(g => g.pairs.length);
  const times = (run.results ?? []).filter(r => !r.error).map(r => r.latency_ms);
  const slow = Math.log(Math.max(...times, 2)), fast = Math.log(Math.max(1, Math.min(...times)));
  const strength = (r?: Result) => {
    if (!r) return 0;
    if (shade === 'time') return r.error ? 0 : 0.34 + 0.66 * (Math.log(Math.max(1, r.latency_ms)) - fast) / Math.max(0.01, slow - fast);
    if (shade === 'margin') return margin(r) == null ? 0 : 0.34 + 0.66 * margin(r)!;
    return 1;
  };
  const shown = evaluated.find(s => s.id === at);
  const misses = (run.results ?? []).filter(missed).length;
  const close = (run.results ?? []).filter(r => margin(r) != null).sort((a, b) => margin(a)! - margin(b)!).slice(0, 5);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!by || !(event.target instanceof HTMLElement) || !event.target.dataset.id) return;
    event.preventDefault();
    const pairs = groups.flatMap(g => g.pairs);
    const sample = evaluated.find(s => s.id === (event.target as HTMLElement).dataset.id)!;
    const pair = pairs[Math.max(0, Math.min(pairs.length - 1, pairs.indexOf(sample.pair_id) + by[0]))];
    const language = ORDER[Math.max(0, Math.min(2, ORDER.indexOf(sample.language) + by[1]))];
    event.currentTarget.querySelector<HTMLElement>(`[data-id="${pair}-${language}"]`)?.focus();
  };
  if (!evaluated.length) return <p className="empty">{active(run) ? 'The first answers will appear here.' : 'This run stopped before any clause was classified.'}</p>;
  const first = `${groups[0].pairs[0]}-${ORDER.find(l => evaluated.some(s => s.id === `${groups[0].pairs[0]}-${l}`))}`;
  return <div className="clause-map" data-shade={shade}>
    <div className="map-bar"><Switch label="Show in each square" options={SHADES} value={shade} onChange={setShade} />
      <p className="map-key">{run.providers.map((p, i) => <ModelName key={p} provider={p} index={i} />)}<span>{shade === 'result' ? (misses ? 'A solid ball is correct. A crossed ring is a miss.' : 'A solid ball is correct. This run has no misses.') : shade === 'time' ? 'A bigger ball took longer.' : 'A smaller ball was a closer call. Only the local model reports a margin.'}</span></p></div>
    <div className="map" role="group" aria-label="Every clause in this run" onKeyDown={move} onPointerLeave={() => setAt(null)}>
      {groups.map(({ label, pairs }) => <section key={label} style={{ '--pairs': pairs.length } as React.CSSProperties}><h3>{LABEL_NAMES[label]}</h3>
        <div className="map-cells">{ORDER.flatMap(language => pairs.map(pair => {
          const id = `${pair}-${language}`;
          const answers = run.providers.map(p => results.get(`${p}/${id}`));
          return <button key={id} data-id={id} className="cell" tabIndex={(stop ?? first) === id ? 0 : -1} onFocus={() => { setAt(id); setStop(id); }} onPointerEnter={() => setAt(id)} onClick={() => open(id)}
            aria-label={`${id}. ${answers.map((r, i) => `${nameOf(run.providers[i])}: ${r ? `${r.error ? 'error' : LABEL_NAMES[r.predicted!]}, ${missed(r) ? 'miss' : 'correct'}, ${ms(r.latency_ms)}` : 'not evaluated'}`).join('. ')}`}>
            {answers.map((r, i) => <i key={i} className={`${i % 2 ? 'b' : 'a'} ${!r ? 'none' : missed(r) ? 'miss' : ''}`} style={{ '--strength': strength(r) } as React.CSSProperties} />)}
          </button>;
        }))}</div></section>)}
      <ul className="map-rows" aria-hidden="true">{ORDER.map(l => <li key={l} lang={l === 'ar' ? 'ar' : undefined}>{LANGUAGES[l]}</li>)}</ul>
    </div>
    <div className="map-reading" aria-live="off">{shown ? <><p dir="auto" lang={shown.language === 'ar' ? 'ar' : undefined}>{shown.text}</p><div>{run.providers.map((p, i) => { const r = results.get(`${p}/${shown.id}`); return <span key={p}><ModelName provider={p} index={i} /> {r ? <>{r.error ? 'failed' : LABEL_NAMES[r.predicted!]}, {ms(r.latency_ms)}{shade === 'margin' && margin(r) != null && `, ${pct(margin(r))} ahead`}</> : 'not evaluated'}</span>; })}</div></> : <p className="quiet">Point at a square to read the clause. Select it to compare the three languages.</p>}</div>
    {shade === 'margin' && close.length > 0 && <div className="close-calls"><h3>The closest calls</h3><ol>{close.map(r => <li key={r.id}><button onClick={() => open(r.id)}><span dir="auto" lang={r.language === 'ar' ? 'ar' : undefined}>{r.text}</span><strong>{pct(margin(r))}</strong></button></li>)}</ol><p className="small-note">Margin is the gap between the top two option scores. These are conditional option scores, not calibrated confidence.</p></div>}
  </div>;
}

export function ClauseList({ samples, run, meta, open }: { samples: Sample[]; run: Run | null; meta: DatasetMeta; open: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [language, setLanguage] = useState('all');
  const [label, setLabel] = useState('all');
  const [missesOnly, setMissesOnly] = useState(false);
  const [count, setCount] = useState(6);
  useEffect(() => setCount(6), [query, language, label, missesOnly]);
  const results = useMemo(() => byId(run?.results), [run]);
  const providers = run?.providers ?? [];
  const rows = samples.filter(s => (!run || providers.some(p => results.has(`${p}/${s.id}`)))
    && (language === 'all' || s.language === language) && (label === 'all' || s.label === label)
    && `${s.id} ${s.text} ${s.tags.join(' ')}`.toLowerCase().includes(query.toLowerCase())
    && (!missesOnly || providers.some(p => { const r = results.get(`${p}/${s.id}`); return r && missed(r); })));
  return <div className="clause-list">
    <div className="filters"><label className="search"><Search size={17} aria-hidden="true" /><input aria-label="Search policy clauses" placeholder="Search a clause, ID or tag" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <Select label="Filter by language" value={language} onChange={setLanguage}><option value="all">All languages</option>{ORDER.map(id => <option key={id} value={id}>{LANGUAGES[id]}</option>)}</Select>
      <Select label="Filter by policy class" value={label} onChange={setLabel}><option value="all">All classes</option>{Object.keys(meta.labels).filter(id => samples.some(s => s.label === id)).map(id => <option key={id} value={id}>{LABEL_NAMES[id]}</option>)}</Select>
      {run && <label className="check"><input type="checkbox" checked={missesOnly} onChange={e => setMissesOnly(e.target.checked)} /> Show misses</label>}
    </div>
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable policy clauses"><table className="clause-table"><thead><tr><th scope="col">Policy clause</th><th scope="col">Language</th><th scope="col">Expected</th>{providers.map((p, i) => <th key={p} scope="col"><ModelName provider={p} index={i} /></th>)}<th scope="col"><span className="sr-only">Inspect clause</span></th></tr></thead>
      <tbody>{rows.slice(0, count).map(s => <tr key={s.id}><td><p dir="auto" lang={s.language === 'ar' ? 'ar' : undefined}>{s.text}</p><small>{s.id}{s.difficulty === 'challenge' && ', challenge'}</small></td><td lang={s.language === 'ar' ? 'ar' : undefined}>{LANGUAGES[s.language]}</td><td><Tag label={s.label} /></td>{providers.map(p => {
        const r = results.get(`${p}/${s.id}`);
        return <td key={p}>{r ? <span className={`verdict ${missed(r) ? 'miss' : ''}`}>{missed(r) ? <X size={14} aria-label="Miss" /> : <Check size={14} aria-label="Correct" />}<Tag label={r.error ? null : r.predicted} /></span> : active(run) ? 'Pending' : 'Not evaluated'}</td>;
      })}<td><button className="icon-button" aria-label={`Inspect ${s.id}`} onClick={() => open(s.id)}><ArrowUpRight size={17} /></button></td></tr>)}</tbody></table></div>
    {!rows.length && <p className="empty">No clauses match these filters. Try another search or language.</p>}
    {rows.length > 0 && <div className="more"><span>{Math.min(count, rows.length)} of {rows.length} clauses shown</span>{count < rows.length && <button className="button secondary" onClick={() => setCount(c => c + 6)}>Show {Math.min(6, rows.length - count)} more clauses <ChevronDown size={15} /></button>}</div>}
  </div>;
}
