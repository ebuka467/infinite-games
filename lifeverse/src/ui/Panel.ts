/**
 * Generic modal panel used by shops, banks, services, job boards and simple choice prompts.
 * Blocks game input while open; closes on Escape / backdrop click / close button.
 */
import { el, clear, fmtMoney } from './dom';
import type { Input } from '../core/Input';

export interface PanelAction { label: string; primary?: boolean; danger?: boolean; disabled?: boolean; hint?: string; onClick: () => void | 'keep' }
export interface ListItem { id: string; label: string; sub?: string; price?: number; swatch?: string; disabled?: boolean; badge?: string; onPick: () => void | 'keep' }

let openPanel: Panel | null = null;
export const anyPanelOpen = () => openPanel !== null;

export class Panel {
  readonly root: HTMLElement; readonly body: HTMLElement; private titleEl: HTMLElement; private subEl: HTMLElement;
  private keyHandler: (e: KeyboardEvent) => void;
  closed = false; onClose: (() => void) | null = null;
  constructor(private parent: HTMLElement, private input: Input, title: string, sub = '') {
    openPanel?.close(); openPanel = this;
    this.titleEl = el('h2', {}, [title]); this.subEl = el('div', { class: 'muted' }, [sub]);
    this.body = el('div', { class: 'panel-body' });
    const closeBtn = el('button', { class: 'close', onclick: () => this.close(), 'aria-label': 'Close' }, ['✕']);
    const panel = el('div', { class: 'panel ui', role: 'dialog', 'aria-label': title }, [el('header', {}, [el('div', {}, [this.titleEl, this.subEl]), closeBtn]), this.body]);
    this.root = el('div', { class: 'panel-backdrop ui', onclick: (e) => { if (e.target === this.root) this.close(); } }, [panel]);
    parent.appendChild(this.root);
    this.input.blocked = true;
    this.keyHandler = (e) => { if (e.code === 'Escape') { e.preventDefault(); this.close(); } };
    window.addEventListener('keydown', this.keyHandler);
  }
  setTitle(t: string, sub?: string) { this.titleEl.textContent = t; if (sub !== undefined) this.subEl.textContent = sub; }
  clearBody() { clear(this.body); return this; }
  text(s: string, cls = '') { this.body.appendChild(el('p', { class: cls }, [s])); return this; }
  kv(rows: [string, string][]) { this.body.appendChild(el('div', { class: 'kv' }, rows.flatMap(([k, v]) => [el('span', { class: 'muted' }, [k]), el('b', {}, [v])]))); return this; }
  actions(list: PanelAction[]) {
    this.body.appendChild(el('div', { class: 'opt-row', style: 'margin-top:12px' }, list.map((a) => el('button', { class: a.primary ? 'primary' : a.danger ? 'danger' : '', disabled: !!a.disabled, title: a.hint ?? '', onclick: () => { const r = a.onClick(); if (r !== 'keep') this.close(); } }, [a.label]))));
    return this;
  }
  list(items: ListItem[], money?: number) {
    this.body.appendChild(el('div', { class: 'grid' }, items.map((it) => {
      const unaffordable = it.price !== undefined && money !== undefined && it.price > money;
      const card = el('div', { class: 'card' + (it.disabled || unaffordable ? ' off' : ''), tabindex: 0, role: 'button', onclick: () => { if (it.disabled || unaffordable) return; const r = it.onPick(); if (r !== 'keep') this.close(); }, onkeydown: (e) => { if ((e as KeyboardEvent).code === 'Enter') (e.target as HTMLElement).click(); } }, [
        it.swatch ? el('div', { class: 'swatch', style: `background:${it.swatch}` }) : null,
        el('div', { class: 'name' }, [it.label]), it.sub ? el('div', { class: 'muted', style: 'font-size:0.85em' }, [it.sub]) : null,
        it.price !== undefined ? el('div', { class: 'price' + (it.price < 0 ? ' earn' : '') }, [it.price === 0 ? 'Free' : it.price < 0 ? `+${fmtMoney(-it.price)}` : fmtMoney(it.price)]) : null, it.badge ? el('div', { class: 'muted', style: 'font-size:0.75em' }, [it.badge]) : null
      ]);
      if (it.disabled || unaffordable) card.style.opacity = '0.45';
      return card;
    })));
    return this;
  }
  numberInput(label: string, initial: number, min: number, max: number, onChange: (v: number) => void) {
    const inp = el('input', { type: 'number', min, max, value: initial, step: 10, oninput: () => onChange(Number((inp as HTMLInputElement).value)) }) as HTMLInputElement;
    this.body.appendChild(el('div', { class: 'row' }, [el('label', {}, [label]), el('div', { class: 'ctl' }, [inp])]));
    return inp;
  }
  logBox(lines: string[]) { this.body.appendChild(el('div', { class: 'log' }, [lines.join('\n')])); return this; }
  close() { if (this.closed) return; this.closed = true; this.root.remove(); window.removeEventListener('keydown', this.keyHandler); if (openPanel === this) openPanel = null; this.input.blocked = false; this.onClose?.(); }
}
