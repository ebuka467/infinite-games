/** Tiny DOM helpers for the HUD and panels. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | number | boolean | ((e: Event) => void)> = {}, children: (Node | string | null | undefined)[] = []): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = String(v);
    else if (k === 'html') e.innerHTML = String(v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (typeof v === 'boolean') { if (v) e.setAttribute(k, ''); }
    else e.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined) e.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return e;
}
export const text = (s: string) => document.createTextNode(s);
export function clear(node: HTMLElement) { while (node.firstChild) node.removeChild(node.firstChild); }
export function fmtMoney(n: number) { const neg = n < 0; const v = Math.abs(Math.round(n)); return `${neg ? '-' : ''}$${v.toLocaleString('en-US')}`; }
export function fmtTime(hour: number) { const h = Math.floor(hour) % 24, m = Math.floor((hour % 1) * 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
export function keyLabel(code: string | undefined): string {
  if (!code) return '?';
  const map: Record<string, string> = { Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'RShift', ControlLeft: 'Ctrl', ControlRight: 'RCtrl', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', AltLeft: 'Alt' };
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3); if (code.startsWith('Digit')) return code.slice(5);
  return code;
}
