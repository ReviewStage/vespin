import type { ProductScrollList } from "@repo/features/analytics";

interface LateFrame {
  readonly lateMs: number;
  readonly frameMs: number;
}

export interface EndedScroll {
  readonly list: ProductScrollList;
  readonly frames: number;
  readonly durationMs: number;
  readonly late: readonly LateFrame[];
}

export type ScrollHitchesEvents = {
  onScrollEnded: (scroll: EndedScroll) => void;
};

interface NativeScrollWatch {
  readonly watch: (tag: number, list: ProductScrollList) => Promise<void>;
  readonly addListener: (
    name: keyof ScrollHitchesEvents,
    heard: ScrollHitchesEvents["onScrollEnded"],
  ) => { readonly remove: () => void };
}

interface ScrollWatch {
  readonly began: (list: ProductScrollList, tag: () => number | undefined) => void;
  readonly hear: (heard: (scroll: EndedScroll) => void) => () => void;
}

export function scrollWatch(native: () => NativeScrollWatch | null): ScrollWatch {
  let listening = 0;

  return {
    began: (list, tag) => {
      if (listening === 0) return;
      const scroller = tag();

      if (scroller === undefined) return;
      native()
        ?.watch(scroller, list)
        .catch((cause: unknown) => console.error("The scroll was not watched.", cause));
    },
    hear: (heard) => {
      const subscription = native()?.addListener("onScrollEnded", heard);

      if (subscription === undefined) return () => undefined;
      listening += 1;

      return () => {
        listening -= 1;
        subscription.remove();
      };
    },
  };
}
