import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { LIST_VARIANT, List, ListRow } from "../list-row/list-row.js";
import { Menu, type MenuEntry, useMenu } from "../menu/menu.js";
import { splitBarFit } from "./split-bar-model.js";

export interface SplitBarMore<Item> {
  readonly icon: ReactNode;
  readonly words: (count: number) => string;
  readonly label: string;
  readonly entries: (folded: readonly Item[]) => readonly MenuEntry[];
}

const SEGMENT_FLOOR_EM = 9;

const MORE_GUESS_EM = 7;

const DEFAULT_EM = 16;

interface Measured {
  readonly width: number;
  readonly em: number;
  readonly gap: number;
  readonly more: number | undefined;
}

function measure(bar: HTMLElement, more: HTMLElement | null): Measured {
  const style = getComputedStyle(bar);

  return {
    width: bar.clientWidth,
    em: Number.parseFloat(style.fontSize) || DEFAULT_EM,
    gap: Number.parseFloat(style.columnGap) || 0,
    more: more?.offsetWidth,
  };
}

function sameMeasure(a: Measured, b: Measured): boolean {
  return a.width === b.width && a.em === b.em && a.gap === b.gap && a.more === b.more;
}

function MoreSegment<Item>({
  folded,
  more,
  measured,
}: {
  folded: readonly Item[];
  more: SplitBarMore<Item>;
  measured: React.RefObject<HTMLDivElement | null>;
}): React.JSX.Element {
  const menu = useMenu(true);
  const trigger = menu.trigger();

  return (
    <div ref={measured} className="ui-split-bar-more">
      <List label={more.label} variant={LIST_VARIANT.CARD}>
        <ListRow
          leading={more.icon}
          title={more.words(folded.length)}
          onPress={(event) => trigger.onClick(event)}
          more={false}
        />
      </List>
      {menu.drawn === undefined ? null : (
        <Menu
          menu={menu.drawn}
          label={more.label}
          groups={[more.entries(folded)]}
          onClose={menu.close}
          replayUnmasked
        />
      )}
    </div>
  );
}

export function SplitBar<Item>({
  label,
  items,
  keyOf,
  segment,
  more,
  roomy,
}: {
  label: string;
  items: readonly Item[];
  keyOf: (item: Item) => string;
  segment: (item: Item, roomy: boolean) => ReactNode;
  more: SplitBarMore<Item>;
  roomy: number;
}): React.JSX.Element {
  const bar = useRef<HTMLDivElement | null>(null);
  const moreSegment = useRef<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState<Measured | undefined>(undefined);

  const settle = useRef(() => {
    const element = bar.current;

    if (element === null) return;
    const next = measure(element, moreSegment.current);
    setMeasured((was) => (was !== undefined && sameMeasure(was, next) ? was : next));
  });

  useLayoutEffect(() => settle.current());
  useLayoutEffect(() => {
    const element = bar.current;

    if (element === null) return;
    const observer = new ResizeObserver(() => settle.current());
    observer.observe(element);

    return () => observer.disconnect();
  }, []);
  const em = measured?.em ?? DEFAULT_EM;

  const fit = splitBarFit({
    width: measured?.width ?? Number.POSITIVE_INFINITY,
    count: items.length,
    floor: SEGMENT_FLOOR_EM * em,
    gap: measured?.gap ?? 0,
    more: measured?.more ?? MORE_GUESS_EM * em,
  });

  const shownRoomy = fit.segment >= roomy * em;

  return (
    <div ref={bar} className="ui-split-bar">
      {items.slice(0, fit.shown).map((item) => (
        <div key={keyOf(item)} className="ui-split-bar-segment">
          <List label={label} variant={LIST_VARIANT.CARD}>
            {segment(item, shownRoomy)}
          </List>
        </div>
      ))}
      {fit.shown < items.length ? (
        <MoreSegment folded={items.slice(fit.shown)} more={more} measured={moreSegment} />
      ) : null}
    </div>
  );
}
