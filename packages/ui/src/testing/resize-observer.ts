/**
 * resize-observer.ts -- the browser's ResizeObserver, which jsdom lacks, reporting when a test says the layout changed.
 *
 * jsdom lays out nothing, so nothing it holds ever resizes of its own accord:
 * an observer here is silent until a test that has staged a layout calls
 * `relayout`, as the window would report a resize. Installed wherever the
 * environment has none of its own: for every test file by the panel's
 * setup, and for a test of `@repo/ui`'s by importing it, since a chart there
 * measures itself differently where one stands.
 */

/** Every observer still watching something, across the window. */
const watching = new Set<StandInResizeObserver>();

class StandInResizeObserver implements ResizeObserver {
  readonly #callback: ResizeObserverCallback;
  readonly #targets = new Set<Element>();

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
  }

  observe(target: Element): void {
    this.#targets.add(target);
    watching.add(this);
  }

  unobserve(target: Element): void {
    this.#targets.delete(target);

    if (this.#targets.size === 0) watching.delete(this);
  }

  disconnect(): void {
    this.#targets.clear();
    watching.delete(this);
  }

  report(changed: readonly Element[] | undefined): void {
    const targets = [...this.#targets].filter(
      (target) => changed === undefined || changed.includes(target),
    );

    if (targets.length === 0) return;
    // SAFETY: jsdom lays nothing out, so an entry has no box to carry but its
    // target, and the observers under test read nothing from an entry.
    const entries = targets.map((target) => ({ target }) as ResizeObserverEntry);
    this.#callback(entries, this);
  }
}

/** Reports a resize to every observer watching, as the window does once a layout has changed; where `changed` names the boxes whose size changed, only to the observers watching one of them. */
export function relayout(changed?: readonly Element[]): void {
  for (const observer of [...watching]) observer.report(changed);
}

globalThis.ResizeObserver ??= StandInResizeObserver;
