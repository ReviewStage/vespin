export const LOOP_TICK_MS = 100;

const STALL_HEARD_MS = 50;

const STALL_KEPT_MS = 5 * 60 * 1_000;

interface Stall {
  readonly from: number;
  readonly to: number;
}

function overlapOf(stall: Stall, from: number, to: number): number {
  return Math.max(0, Math.min(stall.to, to) - Math.max(stall.from, from));
}

export class LoopStalls {
  #ticked: number;
  #stalls: Stall[] = [];

  constructor(startedAt: number) {
    this.#ticked = startedAt;
  }

  heard(at: number): void {
    const due = this.#ticked + LOOP_TICK_MS;
    this.#ticked = at;

    if (at - due < STALL_HEARD_MS) return;
    this.#stalls.push({ from: due, to: at });
    const keptFrom = at - STALL_KEPT_MS;
    const first = this.#stalls.findIndex((stall) => stall.to >= keptFrom);

    this.#stalls = first <= 0 ? this.#stalls : this.#stalls.slice(first);
  }

  worstWithin(from: number, to: number, now: number): number {
    const due = this.#ticked + LOOP_TICK_MS;
    const standing = now - due >= STALL_HEARD_MS ? [{ from: due, to: now }] : [];

    const worst = [...this.#stalls, ...standing].reduce(
      (longest, stall) => Math.max(longest, overlapOf(stall, from, to)),
      0,
    );

    return Math.round(worst);
  }
}
