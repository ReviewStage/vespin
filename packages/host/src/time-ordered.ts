interface Entry {
  readonly key: string;
  readonly at: number;
}

export interface TimeOrdered {
  readonly set: (key: string, at: number) => void;
  readonly delete: (key: string) => void;
  readonly before: (at: number) => readonly string[];
}

export function timeOrdered(): TimeOrdered {
  const heap: Entry[] = [];
  const place = new Map<string, number>();

  const put = (at: number, entry: Entry) => {
    heap[at] = entry;
    place.set(entry.key, at);
  };

  const up = (from: number): number => {
    let at = from;
    const entry = heap[at];

    if (entry === undefined) return at;

    while (at > 0) {
      const parentAt = (at - 1) >> 1;
      const parent = heap[parentAt];

      if (parent === undefined || parent.at <= entry.at) break;
      put(at, parent);
      at = parentAt;
    }

    put(at, entry);

    return at;
  };

  const down = (from: number) => {
    let at = from;
    const entry = heap[at];

    if (entry === undefined) return;

    for (;;) {
      const left = 2 * at + 1;
      const right = left + 1;
      let least = at;
      let leastAt = entry.at;
      const leftEntry = heap[left];
      const rightEntry = heap[right];

      if (leftEntry !== undefined && leftEntry.at < leastAt) {
        least = left;
        leastAt = leftEntry.at;
      }

      if (rightEntry !== undefined && rightEntry.at < leastAt) least = right;

      if (least === at) break;
      const child = heap[least];

      if (child === undefined) break;
      put(at, child);
      at = least;
    }

    put(at, entry);
  };

  const settle = (at: number) => {
    if (up(at) === at) down(at);
  };

  const remove = (key: string) => {
    const at = place.get(key);

    if (at === undefined) return;
    place.delete(key);
    const last = heap.pop();

    if (last === undefined || at === heap.length) return;
    put(at, last);
    settle(at);
  };

  return {
    set: (key, at) => {
      const was = place.get(key);

      if (was === undefined) {
        heap.push({ key, at });
        up(heap.length - 1);

        return;
      }

      if (heap[was]?.at === at) return;
      put(was, { key, at });
      settle(was);
    },
    delete: remove,
    before: (at) => {
      const keys: string[] = [];
      const open = heap.length > 0 ? [0] : [];

      for (let next = open.pop(); next !== undefined; next = open.pop()) {
        const entry = heap[next];

        if (entry === undefined || entry.at >= at) continue;
        keys.push(entry.key);
        open.push(2 * next + 1, 2 * next + 2);
      }

      return keys;
    },
  };
}
