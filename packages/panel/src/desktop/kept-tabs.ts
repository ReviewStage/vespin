import { type StripTab, sameTab } from "@repo/ui/tab-strip-model";

const KEPT_TABS = 3;

export interface KeptTab<Tab extends StripTab> {
  readonly tab: Tab;
  readonly shown: number;
}

export function keptTabsAfter<Tab extends StripTab>(
  kept: readonly KeptTab<Tab>[],
  open: readonly Tab[],
  shown: Tab | undefined,
): readonly KeptTab<Tab>[] {
  const standing = kept.filter((each) => open.some((tab) => sameTab(tab, each.tab)));
  const latest = Math.max(0, ...standing.map((each) => each.shown));
  const at = standing.findIndex((each) => sameTab(each.tab, shown));
  let next = standing;

  if (shown !== undefined && at === -1) next = [...standing, { tab: shown, shown: latest + 1 }];
  else if (at !== -1 && standing[at]?.shown !== latest) {
    next = standing.map((each, index) => (index === at ? { ...each, shown: latest + 1 } : each));
  }

  if (next.length > KEPT_TABS) {
    const oldest = Math.min(...next.map((each) => each.shown));
    next = next.filter((each) => each.shown !== oldest);
  }

  const unchanged =
    next.length === kept.length && next.every((each, index) => each === kept[index]);

  return unchanged ? kept : next;
}
