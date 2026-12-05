export interface ItemInboxes<Control, Held> {
  readonly get: (itemId: string) => Control | undefined;
  readonly set: (itemId: string, control: Control) => void;
  readonly letGo: (itemId: string, control: Control) => void;
  readonly subscribe: (itemId: string, heard: () => void) => () => void;
  readonly claim: (itemId: string, held: Held) => () => void;
  readonly hide: () => void;
  readonly show: () => void;
}

type Claimed<Held> = (
  change: (was: ReadonlyMap<string, Held>) => ReadonlyMap<string, Held>,
) => void;

export function itemInboxes<Control, Held>(
  onClaimed: Claimed<Held>,
  sameHeld: (one: Held, other: Held) => boolean,
): ItemInboxes<Control, Held> {
  const held = new Map<string, Control>();
  const ears = new Map<string, Set<() => void>>();
  const claims = new Map<string, number>();
  const parkedClaims: string[] = [];
  const parkedLetGos = new Map<string, Control>();
  let hidden = false;

  const tell = (itemId: string) => {
    for (const heard of ears.get(itemId) ?? []) heard();
  };

  const release = (itemId: string) => {
    const left = (claims.get(itemId) ?? 1) - 1;

    if (left > 0) {
      claims.set(itemId, left);

      return;
    }

    claims.delete(itemId);
    onClaimed((was) => {
      const next = new Map(was);
      next.delete(itemId);

      return next;
    });
  };

  const drop = (itemId: string, control: Control) => {
    if (held.get(itemId) !== control) return;
    held.delete(itemId);
    tell(itemId);
  };

  return {
    get: (itemId) => held.get(itemId),
    set: (itemId, control) => {
      parkedLetGos.delete(itemId);

      if (held.get(itemId) === control) return;
      held.set(itemId, control);
      tell(itemId);
    },
    letGo: (itemId, control) => {
      if (hidden) parkedLetGos.set(itemId, control);
      else drop(itemId, control);
    },
    subscribe: (itemId, heard) => {
      const heardHere = ears.get(itemId) ?? new Set();
      heardHere.add(heard);
      ears.set(itemId, heardHere);

      return () => {
        heardHere.delete(heard);

        if (heardHere.size === 0) ears.delete(itemId);
      };
    },
    claim: (itemId, at) => {
      const count = claims.get(itemId) ?? 0;
      claims.set(itemId, count + 1);

      onClaimed((was) => {
        const standing = was.get(itemId);

        return standing !== undefined && sameHeld(standing, at)
          ? was
          : new Map(was).set(itemId, at);
      });

      return () => {
        if (hidden) parkedClaims.push(itemId);
        else release(itemId);
      };
    },
    hide: () => {
      hidden = true;
    },
    show: () => {
      hidden = false;

      for (const itemId of parkedClaims.splice(0)) release(itemId);

      for (const [itemId, control] of [...parkedLetGos]) drop(itemId, control);
      parkedLetGos.clear();
    },
  };
}
