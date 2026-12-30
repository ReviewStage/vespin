import {
  Children,
  type ComponentType,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

export const ROW_LIST_ITEM = {
  GAP: "gap",
  HEAD: "head",
  ROW: "row",
  FOOT: "foot",
} as const;

type RowListItemKind = (typeof ROW_LIST_ITEM)[keyof typeof ROW_LIST_ITEM];

export interface ListedSection {
  readonly title?: string | undefined;
  readonly footer?: string | undefined;
  readonly foldable?: boolean | undefined;
  readonly folded?: boolean | undefined;
  readonly children?: ReactNode;
}

interface ListedRun<Item> {
  readonly data: readonly Item[];
  readonly keyOf: (item: Item) => string;
  readonly children: (item: Item) => ReactElement;
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
}

interface ListedParts {
  readonly children?: ReactNode;
}

export interface RowListParts<Section extends ListedSection> {
  readonly section: ComponentType<Section>;
  readonly run: unknown;
  readonly parted: unknown;
  readonly home: unknown;
}

export interface RowListItem<Section extends ListedSection> {
  readonly kind: RowListItemKind;
  readonly key: string;
  readonly pool: string;
  readonly section: { readonly key: string; readonly props: Section } | undefined;
  readonly parted: boolean;
  readonly home: boolean;
  readonly folded: boolean;
  readonly first: boolean;
  readonly last: boolean;
  readonly draw: () => ReactNode;
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
}

interface Row {
  readonly key: string;
  readonly pool: string;
  readonly draw: () => ReactNode;
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
}

interface Around {
  readonly key: string;
  readonly parted: boolean;
  readonly home: boolean;
}

const KEY_PART = "/";

const DRAWS_NOTHING = (): ReactNode => null;

function keyIn(around: string, key: string): string {
  return `${around}${KEY_PART}${key}`;
}

function childKey(child: ReactNode, index: number): string {
  return isValidElement(child) && child.key !== null ? child.key : String(index);
}

function propsOf<Props>(element: ReactElement): Props {
  // SAFETY: the caller matched the element's type to the component these props belong to.
  return element.props as Props;
}

function runRows<Item>(run: ListedRun<Item>, around: string): readonly Row[] {
  return run.data.map((item, index) => ({
    key: keyIn(around, run.keyOf(item)),
    pool: ROW_LIST_ITEM.ROW,
    draw: () => run.children(item),
    onAtEnd: index === run.data.length - 1 ? run.onAtEnd : undefined,
  }));
}

function rowsOf<Section extends ListedSection>(
  children: ReactNode,
  parts: RowListParts<Section>,
  around: string,
): readonly Row[] {
  return Children.toArray(children).flatMap((child, index): readonly Row[] => {
    const key = keyIn(around, childKey(child, index));

    if (!isValidElement(child)) return [{ key, pool: key, draw: () => child, onAtEnd: undefined }];

    if (child.type === Fragment) return rowsOf(propsOf<ListedParts>(child).children, parts, key);

    if (child.type === parts.run) return runRows(propsOf<ListedRun<never>>(child), key);

    return [{ key, pool: key, draw: () => child, onAtEnd: undefined }];
  });
}

export function rowListItems<Section extends ListedSection>(
  children: ReactNode,
  parts: RowListParts<Section>,
  foldedOf: (sectionKey: string, props: Section) => boolean,
  gapOver: (props: Section) => boolean,
): readonly RowListItem<Section>[] {
  const sectionItems = (props: Section, around: Around): readonly RowListItem<Section>[] => {
    const { key, parted, home } = around;
    const folded = foldedOf(key, props);
    const rows = folded ? [] : rowsOf(props.children, parts, key);
    const shared = { section: { key, props }, parted, home, folded };
    const lone = { first: true, last: true, draw: DRAWS_NOTHING, onAtEnd: undefined };

    return [
      ...(props.title === undefined
        ? []
        : [
            ...(gapOver(props)
              ? [
                  {
                    ...shared,
                    ...lone,
                    kind: ROW_LIST_ITEM.GAP,
                    pool: ROW_LIST_ITEM.GAP,
                    key: keyIn(key, ROW_LIST_ITEM.GAP),
                  },
                ]
              : []),
            {
              ...shared,
              ...lone,
              kind: ROW_LIST_ITEM.HEAD,
              pool: ROW_LIST_ITEM.HEAD,
              key: keyIn(key, ROW_LIST_ITEM.HEAD),
            },
          ]),
      ...rows.map((row, index) => ({
        ...shared,
        ...row,
        kind: ROW_LIST_ITEM.ROW,
        first: index === 0,
        last: index === rows.length - 1,
      })),
      ...(props.footer === undefined
        ? []
        : [
            {
              ...shared,
              ...lone,
              kind: ROW_LIST_ITEM.FOOT,
              pool: ROW_LIST_ITEM.FOOT,
              key: keyIn(key, ROW_LIST_ITEM.FOOT),
            },
          ]),
    ];
  };

  const walk = (nodes: ReactNode, around: Around): readonly RowListItem<Section>[] =>
    Children.toArray(nodes).flatMap((child, index): readonly RowListItem<Section>[] => {
      const key = keyIn(around.key, childKey(child, index));

      if (isValidElement(child)) {
        if (child.type === Fragment) {
          return walk(propsOf<ListedParts>(child).children, { ...around, key });
        }

        if (child.type === parts.parted || child.type === parts.home) {
          const home = around.home || child.type === parts.home;

          return Children.toArray(propsOf<ListedParts>(child).children).flatMap((part, at) =>
            walk(part, { key, home, parted: at > 0 }),
          );
        }

        if (child.type === parts.section) {
          return sectionItems(propsOf<Section>(child), { ...around, key });
        }
      }

      return rowsOf(child, parts, around.key).map((row) => ({
        ...row,
        kind: ROW_LIST_ITEM.ROW,
        section: undefined,
        parted: around.parted,
        home: around.home,
        folded: false,
        first: true,
        last: true,
      }));
    });

  return walk(children, { key: "", parted: false, home: false });
}
