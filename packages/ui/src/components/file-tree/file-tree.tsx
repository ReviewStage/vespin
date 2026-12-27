import { Collapsible } from "@base-ui/react/collapsible";
import {
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useContext,
  useMemo,
} from "react";
import { cn } from "../../cn.js";
import {
  ChevronRightIcon,
  CircleCheckIcon,
  CircleIcon,
  FolderIcon,
  FolderOpenIcon,
} from "../../icons/icons.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { OneLine } from "../one-line/one-line.js";
import { rovingItem, rovingItemIn, useRovingKeys } from "../roving-keys/roving-keys.js";

interface Tree {
  readonly expanded: ReadonlySet<string>;
  readonly onExpandedChange: (expanded: ReadonlySet<string>) => void;
  readonly selectedPath: string | undefined;
  readonly onSelect: (path: string, apart: boolean) => void;
}

const TreeContext = createContext<Tree | undefined>(undefined);

const LevelContext = createContext(1);

function useTree(): Tree {
  const tree = useContext(TreeContext);

  if (tree === undefined) throw new Error("A file tree's rows must be drawn inside one");

  return tree;
}

const ROW =
  "group/tree-row flex h-ui-24 w-full min-w-0 flex-none cursor-press items-center gap-ui-4 rounded-control border-0 bg-transparent px-ui-6 text-start font-ui text-caption text-foreground transition-[background-color] duration-(--ui-duration-hover) ease-plain [--ui-focus-ring-offset:var(--ui-focus-ring-inset)] hover:bg-fill-strong active:bg-fill-pressed";

const GLYPH = "inline-flex flex-none text-muted-foreground [&>svg]:size-control-icon";

function isApart(event: MouseEvent | KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey;
}

function stepAcross(event: KeyboardEvent<HTMLElement>): void {
  const row = event.target;

  if (!(row instanceof HTMLElement) || row.role !== "treeitem") return;

  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const expanded = row.ariaExpanded;

  if (event.key === "ArrowRight") {
    if (expanded === "false") row.click();
    else if (expanded === "true" && row.parentElement !== null) {
      rovingItemIn(row.nextElementSibling ?? row.parentElement)?.focus();
    }
  } else if (event.key === "ArrowLeft") {
    if (expanded === "true") row.click();
    else {
      const folder = row.closest('[role="group"]')?.previousElementSibling;

      if (folder instanceof HTMLElement) folder.focus();
    }
  } else return;

  event.preventDefault();
}

export function FileTree({
  label,
  expanded,
  onExpandedChange,
  selectedPath,
  onSelect,
  children,
}: {
  label: string;
  children: ReactNode;
} & Omit<Tree, "selectedPath"> & {
    selectedPath?: string | undefined;
  }): React.JSX.Element {
  const roving = useRovingKeys<HTMLDivElement>();

  const tree = useMemo(
    () => ({ expanded, onExpandedChange, selectedPath, onSelect }),
    [expanded, onExpandedChange, selectedPath, onSelect],
  );

  return (
    <TreeContext value={tree}>
      <div
        {...roving}
        className="ui-file-tree @container flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain p-ui-8"
        role="tree"
        aria-label={label}
        onKeyDown={(event) => {
          stepAcross(event);
          roving.onKeyDown(event);
        }}
      >
        {children}
      </div>
    </TreeContext>
  );
}

export function FileTreeIcon({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <span className={GLYPH} aria-hidden="true">
      {children}
    </span>
  );
}

export function FileTreeName({ children }: { children: string }): React.JSX.Element {
  return (
    <OneLine className="min-w-0 flex-1" words={children}>
      <ReplayPrivate>{children}</ReplayPrivate>
    </OneLine>
  );
}

export function FileTreeFolder({
  path,
  name,
  children,
}: {
  path: string;
  name: string;
  children: ReactNode;
}): React.JSX.Element {
  const { expanded, onExpandedChange } = useTree();
  const level = useContext(LevelContext);
  const open = expanded.has(path);

  const onOpenChange = (next: boolean) => {
    const paths = new Set(expanded);

    if (next) paths.add(path);
    else paths.delete(path);
    onExpandedChange(paths);
  };

  return (
    <Collapsible.Root open={open} onOpenChange={onOpenChange} role="none" className="min-w-0">
      <Collapsible.Trigger {...rovingItem()} role="treeitem" aria-level={level} className={ROW}>
        <FileTreeIcon>
          <ChevronRightIcon className={cn(open && "rotate-90")} />
        </FileTreeIcon>
        <FileTreeIcon>{open ? <FolderOpenIcon /> : <FolderIcon />}</FileTreeIcon>
        <FileTreeName>{name}</FileTreeName>
      </Collapsible.Trigger>
      <Collapsible.Panel
        role="group"
        className="ms-ui-12 min-w-0 border-0 border-s border-solid border-border ps-ui-4"
      >
        <LevelContext value={level + 1}>{children}</LevelContext>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

export function FileTreeFile({
  path,
  dimmed = false,
  onKeyDown,
  children,
}: {
  path: string;
  dimmed?: boolean | undefined;
  onKeyDown?: ((event: KeyboardEvent<HTMLElement>) => void) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const { selectedPath, onSelect } = useTree();
  const level = useContext(LevelContext);
  const selected = selectedPath === path;

  return (
    <div
      {...rovingItem()}
      className={cn(
        ROW,
        selected && "bg-fill-selected hover:bg-fill-selected",
        dimmed && !selected && "opacity-60",
      )}
      role="treeitem"
      tabIndex={-1}
      aria-level={level}
      aria-selected={selected}
      onClick={(event) => onSelect(path, isApart(event))}
      onKeyDown={(event) => {
        onKeyDown?.(event);

        if (event.defaultPrevented || event.target !== event.currentTarget) return;

        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onSelect(path, isApart(event));
      }}
    >
      {children}
    </div>
  );
}

function holdPress(event: MouseEvent): void {
  if (event.target instanceof Element && event.target.closest("button") !== null) {
    event.stopPropagation();
  }
}

export function FileTreeActions({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only keeps a press on the actions from opening the row's file.
    // biome-ignore lint/a11y/useKeyWithClickEvents: the actions inside take the keys.
    <span className="ms-auto flex flex-none items-center gap-ui-4" onClick={holdPress}>
      {children}
    </span>
  );
}

export function FileTreeCheck({
  label,
  checked,
  onToggle,
  children,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <>
      <span
        className={cn(
          "inline-flex items-center gap-ui-4 group-hover/tree-row:hidden group-focus/tree-row:hidden",
          checked && "hidden",
        )}
      >
        {children}
      </span>
      {/* biome-ignore lint/a11y/useSemanticElements: the tree's row is its one Tab stop, so the mark is a button out of the Tab order. */}
      <button
        type="button"
        role="checkbox"
        tabIndex={-1}
        aria-label={label}
        aria-checked={checked}
        className={cn(
          "hidden cursor-press items-center border-0 bg-transparent p-0 text-muted-foreground group-hover/tree-row:inline-flex group-focus/tree-row:inline-flex [&>svg]:size-icon-12",
          checked && "inline-flex text-complete",
        )}
        onClick={onToggle}
      >
        {checked ? <CircleCheckIcon aria-hidden="true" /> : <CircleIcon aria-hidden="true" />}
      </button>
    </>
  );
}
