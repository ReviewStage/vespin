import {
  type KeyboardEvent,
  type ReactNode,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isComposingKey } from "../../composing-key.js";
import { cssCustomProperties } from "../../css.js";

export type TreeNode = {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly openIcon?: ReactNode;
  readonly meta?: ReactNode;
  readonly disabled?: boolean;
  readonly children?: readonly TreeNode[] | undefined;
};

export type TreeViewProps = {
  items: readonly TreeNode[];
  expanded?: readonly string[] | undefined;
  defaultExpanded?: readonly string[];
  onExpandedChange?: (expanded: readonly string[]) => void;
  selected?: string | null | undefined;
  defaultSelected?: string | null;
  onSelect?: (id: string, node: TreeNode) => void;
  yieldsKey?: (event: KeyboardEvent, id: string) => boolean;
  guides?: boolean;
  emptyText?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  className?: string;
};

const TYPING_LAPSE_MS = 700;

type Entry = {
  node: TreeNode;
  id: string;
  n: number;
  depth: number;
  parent: string | null;
  pos: number;
  size: number;
  kids: Entry[] | null;
};

export function TreeView({
  items,
  expanded: expandedProp,
  defaultExpanded = [],
  onExpandedChange,
  selected: selectedProp,
  defaultSelected = null,
  onSelect,
  yieldsKey,
  guides = true,
  emptyText = "Empty",
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
  className,
}: TreeViewProps): React.JSX.Element {
  const uid = useId();
  const root = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLDivElement>());
  const { roots, byId } = useMemo(() => normalize(items), [items]);

  const [innerOpen, setInnerOpen] = useState(defaultExpanded);
  const openList = expandedProp ?? innerOpen;
  const open = useMemo(() => new Set(openList), [openList]);

  const [innerSel, setInnerSel] = useState<string | null>(defaultSelected);
  const selected = selectedProp !== undefined ? selectedProp : innerSel;

  const [focused, setFocused] = useState<string | null>(null);
  const seen = useRef(new Set<string>());

  const visible = useMemo(() => {
    const out: Entry[] = [];

    const walk = (list: Entry[]) => {
      for (const e of list) {
        out.push(e);

        if (e.kids && open.has(e.id)) walk(e.kids);
      }
    };

    walk(roots);

    return out;
  }, [roots, open]);

  const nav = visible.filter((e) => !e.node.disabled);

  const setOpen = (id: string, to: boolean) => {
    if (open.has(id) === to) return;
    const next = to ? [...openList, id] : openList.filter((x) => x !== id);

    if (expandedProp === undefined) setInnerOpen(next);
    onExpandedChange?.(next);
  };

  const openMany = (ids: string[]) => {
    const add = ids.filter((id) => !open.has(id));

    if (!add.length) return;
    const next = [...openList, ...add];

    if (expandedProp === undefined) setInnerOpen(next);
    onExpandedChange?.(next);
  };

  const select = (e: Entry) => {
    if (e.node.disabled) return;

    if (selectedProp === undefined) setInnerSel(e.id);
    onSelect?.(e.id, e.node);
  };

  const focusId = (id: string | undefined) => {
    const item = id === undefined ? undefined : els.current.get(id);

    if (item === undefined) return;
    item.focus({ preventScroll: true });
    item.firstElementChild?.scrollIntoView({ block: "nearest" });
  };

  const stop = (nav.find((e) => e.id === focused) ?? nav.find((e) => e.id === selected) ?? nav[0])
    ?.id;

  useLayoutEffect(() => {
    const active = document.activeElement;

    if (!(active instanceof HTMLElement) || !root.current?.contains(active)) return;

    if (active.getAttribute("role") !== "treeitem") return;
    let id: string | null | undefined = active.dataset.id;
    const shown = new Set(visible.map((e) => e.id));

    if (id && shown.has(id)) return;

    while (id && !shown.has(id)) id = byId.get(id)?.parent;

    if (id) focusId(id);
  }, [visible, byId]);

  const typed = useRef({ text: "", at: 0 });

  const typeAhead = (key: string, from: number) => {
    const now = Date.now();
    const t = typed.current;
    t.text = now - t.at > TYPING_LAPSE_MS ? key : t.text + key;
    t.at = now;
    const q = t.text.toLocaleLowerCase();
    const same = [...q].every((c) => c === q[0]);
    const needle = same ? q.slice(0, 1) : q;
    const start = same ? from + 1 : from;

    for (let k = 0; k < nav.length; k++) {
      const e = nav[(start + k + nav.length) % nav.length];

      if (e?.node.label.trimStart().toLocaleLowerCase().startsWith(needle)) return focusId(e.id);
    }
  };

  const onKeyDown = (ev: KeyboardEvent<HTMLDivElement>) => {
    const el = ev.target;

    if (!(el instanceof HTMLElement) || el.getAttribute("role") !== "treeitem") return;

    if (ev.ctrlKey || ev.metaKey || ev.altKey || isComposingKey(ev)) return;
    const e = byId.get(el.dataset.id ?? "");

    if (!e) return;
    const typing = typed.current.text !== "" && Date.now() - typed.current.at <= TYPING_LAPSE_MS;

    if (!typing && yieldsKey?.(ev, e.id) === true) return;
    const at = nav.indexOf(e);
    const rtl = root.current ? getComputedStyle(root.current).direction === "rtl" : false;
    const inward = rtl ? "ArrowLeft" : "ArrowRight";
    const outward = rtl ? "ArrowRight" : "ArrowLeft";
    const isOpen = e.kids !== null && open.has(e.id);
    let done = true;

    switch (ev.key) {
      case "ArrowDown":
        focusId(nav[at + 1]?.id);
        break;
      case "ArrowUp":
        focusId(nav[at - 1]?.id);
        break;
      case "Home":
        focusId(nav[0]?.id);
        break;
      case "End":
        focusId(nav[nav.length - 1]?.id);
        break;
      case inward:
        if (e.kids && !e.node.disabled) {
          if (!isOpen) setOpen(e.id, true);
          else focusId(e.kids.find((k) => !k.node.disabled)?.id);
        }

        break;
      case outward:
        if (isOpen) setOpen(e.id, false);
        else focusId(e.parent ?? undefined);
        break;
      case "Enter":
        select(e);

        if (e.kids && !e.node.disabled) setOpen(e.id, !isOpen);
        break;
      case " ":
        select(e);
        break;
      case "*": {
        const siblings = e.parent ? (byId.get(e.parent)?.kids ?? []) : roots;
        openMany(siblings.filter((s) => s.kids && !s.node.disabled).map((s) => s.id));
        break;
      }

      default:
        if (ev.key.length === 1 && /\S/u.test(ev.key)) typeAhead(ev.key, at);
        else done = false;
    }

    if (done) ev.preventDefault();
  };

  const level = (list: Entry[]): ReactNode =>
    list.map((e) => {
      const kids = e.kids;
      const branch = kids !== null;
      const isOpen = branch && open.has(e.id);

      if (isOpen) seen.current.add(e.id);
      const disabled = !!e.node.disabled;
      const labelId = `${uid}-l${e.n}`;
      const metaId = `${uid}-m${e.n}`;
      const icon = isOpen && e.node.openIcon != null ? e.node.openIcon : e.node.icon;

      return (
        <div
          key={e.id}
          ref={(el) => {
            if (el) els.current.set(e.id, el);
            else els.current.delete(e.id);
          }}
          role="treeitem"
          className="ui-tv__item"
          data-id={e.id}
          aria-level={e.depth + 1}
          aria-posinset={e.pos}
          aria-setsize={e.size}
          aria-expanded={branch ? isOpen : undefined}
          aria-selected={e.id === selected}
          aria-disabled={disabled || undefined}
          aria-labelledby={labelId}
          aria-describedby={e.node.meta != null ? metaId : undefined}
          tabIndex={e.id === stop ? 0 : -1}
          onFocus={(ev) => {
            if (ev.target === ev.currentTarget) setFocused(e.id);
          }}
        >
          {/* biome-ignore lint/a11y/noStaticElementInteractions: the row's face takes the pointer alone; its treeitem holds the focus and the keys. */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: Enter and Space reach the row through the tree's own key handler. */}
          <div
            className="ui-tv__row"
            style={cssCustomProperties({ "--ui-tv-d": e.depth })}
            onMouseDown={disabled ? (ev) => ev.preventDefault() : undefined}
            onClick={() => {
              if (disabled) return;
              select(e);

              if (branch) setOpen(e.id, !isOpen);
            }}
          >
            <span
              className="ui-tv__chev"
              aria-hidden="true"
              onClick={
                branch
                  ? (ev) => {
                      ev.stopPropagation();

                      if (!disabled) setOpen(e.id, !isOpen);
                    }
                  : undefined
              }
            >
              {branch && <Chevron />}
            </span>
            {icon != null && (
              <span className="ui-tv__icon" aria-hidden="true">
                {icon}
              </span>
            )}
            <span className="ui-tv__label" id={labelId} dir="auto" title={e.node.label}>
              {e.node.label}
            </span>
            {e.node.meta != null && (
              <span className="ui-tv__meta" id={metaId} dir="auto">
                {e.node.meta}
              </span>
            )}
          </div>
          {branch && (
            <div className="ui-tv__fold" data-open={isOpen || undefined}>
              {/* biome-ignore lint/a11y/useSemanticElements: a treeitem's children are a tree's group, not a form's fields, so they are no `<fieldset>`. */}
              <div
                role="group"
                className="ui-tv__group"
                data-lit={kids.some((kid) => kid.id === selected) || undefined}
                style={cssCustomProperties({ "--ui-tv-d": e.depth + 1 })}
              >
                {(isOpen || seen.current.has(e.id)) &&
                  (kids.length ? (
                    level(kids)
                  ) : (
                    <div
                      className="ui-tv__empty"
                      style={cssCustomProperties({ "--ui-tv-d": e.depth + 1 })}
                    >
                      {emptyText}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      );
    });

  return (
    <div
      ref={root}
      role="tree"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledby}
      className={["ui-tv", className].filter(Boolean).join(" ")}
      data-guides={guides || undefined}
      onKeyDown={onKeyDown}
    >
      {level(roots)}
    </div>
  );
}

function normalize(items: readonly TreeNode[]) {
  const byId = new Map<string, Entry>();
  let n = 0;

  const walk = (list: readonly TreeNode[], depth: number, parent: string | null): Entry[] => {
    const out: Entry[] = [];

    for (const node of list) {
      const id = node.id;

      if (byId.has(id)) continue;
      const e: Entry = { node, id, n: n++, depth, parent, pos: 0, size: 0, kids: null };
      byId.set(id, e);
      out.push(e);
    }

    out.forEach((e, i) => {
      e.pos = i + 1;
      e.size = out.length;
      e.kids = e.node.children ? walk(e.node.children, depth + 1, e.id) : null;
    });

    return out;
  };

  return { roots: walk(items, 0, null), byId };
}

const Chevron = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M9 6c0 0 6 4.42 6 6s-6 6-6 6"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
