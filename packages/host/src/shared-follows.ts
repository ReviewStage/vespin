type Held = {
  holders: number;
  readonly release: () => void;
  letGo?: ReturnType<typeof setTimeout>;
};

export type SharedFollows = (key: string, open: () => () => void) => () => void;

export function sharedFollows(lingerMs: number): SharedFollows {
  const held = new Map<string, Held>();

  return (key, open) => {
    const was = held.get(key);
    const now = was ?? { holders: 0, release: open() };

    clearTimeout(now.letGo);
    now.holders += 1;
    held.set(key, now);
    let released = false;

    return () => {
      if (released) return;
      released = true;
      now.holders -= 1;

      if (now.holders > 0) return;

      now.letGo = setTimeout(() => {
        if (now.holders > 0 || held.get(key) !== now) return;
        held.delete(key);
        now.release();
      }, lingerMs);
    };
  };
}
