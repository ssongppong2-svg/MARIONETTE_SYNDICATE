export const $ = <T extends HTMLElement = HTMLElement>(q: string, from: ParentNode = document) => from.querySelector<T>(q)!;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function el(html: string): HTMLElement { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; }
/** 바뀐 것만 다시 그린다. 같은 내용이면 손대지 않아 눌린 단추나 초점이 튀지 않는다. */
const seen = new WeakMap<Element, string>();
export function paint(node: Element, html: string) {
  if (seen.get(node) === html) return;
  seen.set(node, html);
  const key = (document.activeElement && node.contains(document.activeElement) ? document.activeElement : null)?.getAttribute('data-act');
  node.innerHTML = html;
  if (key) node.querySelector<HTMLElement>(`[data-act="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
