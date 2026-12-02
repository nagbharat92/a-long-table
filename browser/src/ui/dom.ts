export type ButtonFactory = (
  label: string,
  action: () => void,
  attributes?: Record<string, string>,
) => HTMLButtonElement;

export type Listen = (
  target: EventTarget,
  type: string,
  callback: EventListener,
  options?: AddEventListenerOptions,
) => void;

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function updateText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}
