/**
 * Dialogue box with speaker line and up to four numbered choices (keys 1–4 / click / tap).
 * Used by NPC conversations and story scenes. Blocks movement input while open.
 */
import { el, clear, keyLabel } from './dom';
import type { Input } from '../core/Input';
import { DEFAULT_BINDINGS } from '../core/Input';

export type Tone = 'kind' | 'neutral' | 'rude' | 'joke' | 'flirt' | 'ask' | 'leave' | 'story';
export interface Choice { text: string; tone?: Tone; disabled?: boolean; hint?: string }

export class DialogueUI {
  readonly root: HTMLElement; private lineEl: HTMLElement; private choicesEl: HTMLElement; private hintEl: HTMLElement;
  private resolveChoice: ((i: number) => void) | null = null; private resolveLine: (() => void) | null = null;
  private choiceCount = 0; private autoTimer = 0; private timed: { total: number; left: number; bar: HTMLElement | null } | null = null;
  private wasBlocked = false; open = false; private typing: { full: string; shown: number; el: HTMLElement } | null = null;
  constructor(parent: HTMLElement, private input: Input) {
    this.lineEl = el('div', { class: 'line', role: 'status', 'aria-live': 'polite' }); this.choicesEl = el('div', { class: 'choices' }); this.hintEl = el('div', { class: 'muted', style: 'text-align:center;font-size:12px;margin-top:6px' });
    this.root = el('div', { class: 'dialogue ui hidden' }, [this.lineEl, this.choicesEl, this.hintEl]);
    parent.appendChild(this.root);
  }
  private show() { if (!this.open) { this.wasBlocked = this.input.blocked; this.input.blocked = true; this.open = true; } this.root.classList.remove('hidden'); }
  close() { if (!this.open) return; this.open = false; this.root.classList.add('hidden'); this.input.blocked = this.wasBlocked; clear(this.choicesEl); this.resolveChoice = null; this.resolveLine = null; this.timed = null; this.typing = null; }
  private setLine(speaker: string, text: string) {
    clear(this.lineEl); const sp = el('span', { class: 'speaker' }, [speaker]); const body = el('span', {}, ['']); this.lineEl.append(sp, body);
    this.typing = { full: text, shown: 0, el: body };
    // the panel itself shows the line — no HUD subtitle, which would sit under the wheel as a sticky duplicate
  }
  /** A line the player dismisses (or auto-advances after `auto` seconds). */
  say(speaker: string, text: string, auto = 0): Promise<void> {
    this.show(); this.setLine(speaker, text); clear(this.choicesEl); this.choiceCount = 0; this.autoTimer = auto;
    this.hintEl.textContent = `${keyLabel(DEFAULT_BINDINGS.interact[0])} / click to continue`;
    this.lineEl.onclick = () => this.continueLine();
    return new Promise((r) => { this.resolveLine = r; });
  }
  /** A question with choices; resolves with the index picked. */
  choose(speaker: string, text: string, choices: Choice[], timeoutSec = 0): Promise<number> {
    this.show(); this.setLine(speaker, text); clear(this.choicesEl); this.lineEl.onclick = null;
    this.choiceCount = choices.length; this.hintEl.textContent = 'Press 1–4 or click';
    choices.forEach((c, i) => {
      const btn = el('button', { class: 'choice' + (timeoutSec ? ' timed' : ''), disabled: !!c.disabled, onclick: () => this.pick(i) }, [el('span', { class: 'num' }, [`${i + 1}`]), el('span', {}, [c.text, c.tone && c.tone !== 'neutral' && c.tone !== 'story' ? el('span', { class: 'tone' }, [c.hint ?? c.tone]) : null])]);
      this.choicesEl.append(btn);
    });
    this.timed = timeoutSec ? { total: timeoutSec, left: timeoutSec, bar: null } : null;
    if (this.timed) { const bar = el('div', { class: 'choice-timer' }); this.choicesEl.append(bar); this.timed.bar = bar; }
    return new Promise((r) => { this.resolveChoice = r; });
  }
  private pick(i: number) { const r = this.resolveChoice; if (!r) return; this.resolveChoice = null; clear(this.choicesEl); r(i); }
  private continueLine() { if (this.typing && this.typing.shown < this.typing.full.length) { this.typing.shown = this.typing.full.length; this.typing.el.textContent = this.typing.full; return; } const r = this.resolveLine; if (!r) return; this.resolveLine = null; r(); }
  update(dt: number) {
    if (!this.open) return;
    if (this.typing && this.typing.shown < this.typing.full.length) { this.typing.shown = Math.min(this.typing.full.length, this.typing.shown + dt * 60); this.typing.el.textContent = this.typing.full.slice(0, Math.floor(this.typing.shown)); }
    if (this.resolveLine) {
      if (this.input.consume('interact') || this.input.consume('skip') || this.input.consume('jump') || this.input.consume('choice1')) this.continueLine();
      else if (this.autoTimer > 0) { this.autoTimer -= dt; if (this.autoTimer <= 0) this.continueLine(); }
    } else if (this.resolveChoice) {
      const keys = ['choice1', 'choice2', 'choice3', 'choice4'] as const;
      for (let i = 0; i < this.choiceCount && i < 4; i++) if (this.input.consume(keys[i])) { const btn = this.choicesEl.children[i] as HTMLButtonElement | undefined; if (btn && !btn.disabled) this.pick(i); break; }
      if (this.timed) { this.timed.left -= dt; if (this.timed.bar) this.timed.bar.style.width = `${Math.max(0, (this.timed.left / this.timed.total) * 100)}%`; if (this.timed.left <= 0) { this.timed = null; this.pick(this.choiceCount - 1); } }
    }
  }
}
