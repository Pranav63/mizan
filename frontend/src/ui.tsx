import { useEffect, useRef, type KeyboardEventHandler, type ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import type { Run } from './types';

export const LANGUAGES: Record<string, string> = { en: 'English', ar: 'العربية', mixed: 'Mixed' };
export const LABEL_NAMES: Record<string, string> = { obligation: 'Obligation', prohibition: 'Prohibition', permission: 'Permission', definition: 'Definition', procedure: 'Procedure' };
export const MODEL_NAMES: Record<string, string> = { semif: 'SemIf', jev: 'Jev', openai: 'GPT', demo_a: 'Demo A', demo_b: 'Demo B' };
export const nameOf = (provider: string) => MODEL_NAMES[provider] || provider;
export const pct = (n: number | null | undefined) => n == null ? '—' : `${(n * 100).toFixed(1)}%`;
export const ms = (n: number | null | undefined) => n == null ? '—' : n >= 1000 ? `${(n / 1000).toFixed(2)} s` : `${Math.round(n)} ms`;
export const usd = (n: number | null | undefined) => n == null ? '—' : n === 0 ? '$0' : `$${n.toFixed(n < 0.001 ? 5 : 3)}`;
export const date = (s: string) => new Date(s).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
export const active = (run: Run | null) => !!run && ['queued', 'running'].includes(run.status);

export function Tag({ label }: { label: string | null }) {
  return <span className={`tag ${label ?? 'error'}`}>{label ? LABEL_NAMES[label] || label : 'Error'}</span>;
}

// Model A is always the green sphere and model B the copper one, on every view.
export function ModelName({ provider, index }: { provider: string; index: number }) {
  return <span className={`model-name ${index % 2 ? 'b' : 'a'}`}>{nameOf(provider)}</span>;
}

export function Switch({ label, options, value, onChange }: { label: string; options: [string, string][]; value: string; onChange: (id: string) => void }) {
  return <div className="switch" role="group" aria-label={label}>{options.map(([id, name]) => <button key={id} lang={id === 'ar' ? 'ar' : undefined} aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}</div>;
}

export function Select({ label, value, onChange, children, disabled }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode; disabled?: boolean }) {
  return <span className="select"><select aria-label={label} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>{children}</select><ChevronDown size={15} aria-hidden="true" /></span>;
}

export function Modal({ title, wide, actions, children, close, onKeyDown }: { title: string; wide?: boolean; actions?: ReactNode; children: ReactNode; close: () => void; onKeyDown?: KeyboardEventHandler }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const trigger = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className={`modal ${wide ? 'wide' : ''}`} aria-labelledby="modal-title" onKeyDown={onKeyDown} onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === ref.current) { const bounds = ref.current.getBoundingClientRect(); if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) close(); } }}>
    <div className="modal-heading"><h2 id="modal-title">{title}</h2><div className="modal-tools">{actions}<button className="icon-button" aria-label="Close dialog" onClick={close}><X size={20} /></button></div></div>{children}
  </dialog>;
}
