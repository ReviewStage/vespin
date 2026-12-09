import { useVirtualRuns, type VirtualRowsHandle } from "@repo/ui/virtual-rows";
import { type RefObject, useState } from "react";

export interface InboxRowPresses {
  readonly hold: (itemId: string) => React.RefCallback<HTMLElement>;
  readonly find: (itemId: string) => HTMLElement | undefined;
  readonly first: () => HTMLElement | undefined;
  readonly itemOf: (element: EventTarget) => string | undefined;
  readonly holdRun: (run: RefObject<VirtualRowsHandle | null>) => () => void;
  readonly bringIn: (itemId: string, then: () => void) => boolean;
}

export function useInboxRowPresses(): InboxRowPresses {
  const runs = useVirtualRuns();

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
      itemOf: (element: EventTarget) => [...held].find(([, press]) => press === element)?.[0],
      holdRun: runs.hold,
      bringIn: runs.bringIn,
    };
  });

  return presses;
}
