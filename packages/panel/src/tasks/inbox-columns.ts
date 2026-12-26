import { useState } from "react";

export interface InboxRowPresses {
  readonly hold: (itemId: string) => React.RefCallback<HTMLElement>;
  readonly find: (itemId: string) => HTMLElement | undefined;
  readonly first: () => HTMLElement | undefined;
}

export function useInboxRowPresses(): InboxRowPresses {
  const [presses] = useState(() => {
    const held = new Map<string, HTMLElement>();
    const refs = new Map<string, React.RefCallback<HTMLElement>>();

    return {
      hold: (itemId: string) => {
        const known = refs.get(itemId);

        if (known !== undefined) return known;

        const ref = (element: HTMLElement | null) => {
          if (element !== null) {
            held.set(itemId, element);

            return;
          }

          held.delete(itemId);
          refs.delete(itemId);
        };

        refs.set(itemId, ref);

        return ref;
      },
      find: (itemId: string) => held.get(itemId),
      first: () =>
        [...held.values()].reduce<HTMLElement | undefined>(
          (top, each) =>
            top === undefined ||
            each.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING
              ? each
              : top,
          undefined,
        ),
    };
  });

  return presses;
}
