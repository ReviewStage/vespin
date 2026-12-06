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

export function relayout(changed?: readonly Element[]): void {
  for (const observer of [...watching]) observer.report(changed);
}

globalThis.ResizeObserver ??= StandInResizeObserver;
