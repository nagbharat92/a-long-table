type ListenerOptions = { signal?: AbortSignal };
type Wrapped<T extends HTMLElement> = { root: HTMLLabelElement; input: T };

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K, className?: string, text?: string,
): HTMLElementTagNameMap[K];
export function face(target: HTMLElement, framed?: boolean): HTMLSpanElement;
export function button(label: string, options?: ListenerOptions & {
  type?: 'button' | 'submit' | 'reset'; primary?: boolean; icon?: string;
  pressed?: boolean; disabled?: boolean; onClick?: (event: MouseEvent) => void;
}): HTMLButtonElement;
export function setPressed(node: HTMLButtonElement, pressed?: boolean): void;
export function group(label: string, options?: { toolbar?: boolean }): HTMLDivElement;
export function panel(label?: string): HTMLElement;
export function panel<K extends keyof HTMLElementTagNameMap>(label: string | undefined, options: { tag: K }): HTMLElementTagNameMap[K];
export function accordion(label: string, options?: { open?: boolean }): {
  root: HTMLDetailsElement; summary: HTMLElement; surface: HTMLSpanElement;
};
export function slider(label: string, options?: ListenerOptions & {
  min?: number; max?: number; step?: number; value?: number; disabled?: boolean;
  accessibleLabel?: string; format?: (value: number) => string; onInput?: (value: number) => void;
}): Wrapped<HTMLInputElement> & { setValue: (value: number) => void };
export function checkbox(label: string, options?: ListenerOptions & {
  checked?: boolean; disabled?: boolean; name?: string; onChange?: (checked: boolean) => void;
}): Wrapped<HTMLInputElement>;
export function inputField(label: string, options?: ListenerOptions & {
  type?: 'text' | 'number' | 'color'; value?: string | number; name?: string;
  min?: number; max?: number; step?: number; pattern?: string; inputMode?: string;
  required?: boolean; disabled?: boolean; onInput?: (value: string) => void;
} & ({ hint?: never; hintId?: never } | { hint: string; hintId: string })): Wrapped<HTMLInputElement>;
export function selectField(label: string, options: readonly (readonly [string, string])[], config?: ListenerOptions & {
  value?: string; disabled?: boolean; onChange?: (value: string) => void;
}): Wrapped<HTMLSelectElement>;
export function routeLink(label: string, href: string, options?: { current?: boolean }): HTMLAnchorElement;
export function status(text?: string, options?: { error?: boolean; visuallyHidden?: boolean }): HTMLDivElement;
export function loader(label: string): HTMLDivElement;
export function setBusy(region: HTMLElement, busy: boolean): void;
export function progress(label: string, options?: { value?: number; max?: number }): {
  root: HTMLLabelElement; control: HTMLProgressElement;
};
export function seedForm(options: ListenerOptions & {
  value: number; onSubmit?: (requestedSeed: number | undefined) => void;
}): {
  root: HTMLFormElement; input: HTMLInputElement; action: HTMLButtonElement;
  setSeed: (seed: number) => void; setPending: (pending: boolean) => void;
};
