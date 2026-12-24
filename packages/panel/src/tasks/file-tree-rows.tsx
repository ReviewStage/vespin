import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { countWords, loadingWords, noMatchWords, TERM } from "@repo/features/words";
import {
  ERROR_STATE_PLACEMENT,
  ErrorState,
  Fill,
  NOTE_LINE_LOOK,
  NoteLine,
  SpinnerRegion,
  TreeView,
  VisuallyHidden,
} from "@repo/ui";
import { CircleCheckIcon, CircleIcon, FolderIcon, FolderOpenIcon, GLYPH } from "@repo/ui/icons";
import { REPLAY_LEFT_OUT } from "@repo/ui/session-replay-marks";
import {
  type KeyboardEvent,
  type MouseEvent,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { unreadShown } from "../failure-report.js";
import {
  FILE_MARK,
  type FileMark,
  type FolderEntry,
  type ReadFolder,
  TREE_STANDING,
  type TreeStanding,
} from "../file-tree/contract.js";
import { browseFolders, type FolderBrowser, NOTHING_BROWSED } from "../file-tree/folder-browser.js";
import { listingsOf, matchingPaths, type RowLook, treeNodes } from "../file-tree/folder-tree.js";
import { useRegained } from "../use-regained.js";
import { FileTypeIcon } from "./file-type-icon.js";
import type { FollowFolders } from "./folder-follow.js";

const TREE_WORDS = {
  READING: loadingWords(TERM.FILE.many),
  NO_MATCH: noMatchWords(TERM.FILE),
  CUT_SHORT: "Some folders hold more than the tree lists. Open them on GitHub to see the rest.",
  VIEWED: "Viewed",
  lines: (additions: number, deletions: number) =>
    `${countWords(additions, { one: "line", many: "lines" })} added, ${deletions} removed`,
} as const;

const STATUS_LOOK = {
  [FILE_MARK.ADDED]: { letter: "A", ink: "text-complete" },
  [FILE_MARK.MODIFIED]: { letter: "M", ink: "text-attention" },
  [FILE_MARK.DELETED]: { letter: "D", ink: "text-danger" },
  [FILE_MARK.RENAMED]: { letter: "R", ink: "text-working" },
} as const;

const VIEWED_KEY = "v";

const VIEWED_MARK = "data-viewed-mark";

const STARTS_A_NAME = /^[\p{L}\p{N}._-]$/u;

function FileMarks({ mark, viewable }: { mark: FileMark; viewable: boolean }): React.JSX.Element {
  const { threads = 0, lines, viewed, status } = mark;
  const { letter, ink } = STATUS_LOOK[status];

  return (
    <span className="file-tree-marks">
      <VisuallyHidden>
        {[
          threads > 0 ? countWords(threads, TERM.COMMENT) : undefined,
          lines === undefined ? undefined : TREE_WORDS.lines(lines.additions, lines.deletions),
          status,
          viewed === true ? TREE_WORDS.VIEWED : undefined,
        ]
          .filter((words) => words !== undefined)
          .join(", ")}
      </VisuallyHidden>
      <span className="file-tree-counts" aria-hidden="true">
        {threads > 0 ? (
          <span>
            <GLYPH.COMMENT />
            {threads}
          </span>
        ) : null}
        {lines === undefined || lines.additions + lines.deletions === 0 ? null : (
          <span>
            {lines.additions > 0 ? <span className="text-complete">+{lines.additions}</span> : null}
            {lines.deletions > 0 ? <span className="text-danger">−{lines.deletions}</span> : null}
          </span>
        )}
      </span>
      <span className={ink} aria-hidden="true">
        {letter}
      </span>
      {viewed === undefined || !viewable ? null : (
        <span
          className={viewed ? "text-complete" : undefined}
          title={TREE_WORDS.VIEWED}
          aria-hidden="true"
          {...{ [VIEWED_MARK]: "" }}
        >
          {viewed ? <CircleCheckIcon /> : <CircleIcon />}
        </span>
      )}
    </span>
  );
}

const NEVER_HEARD = () => () => undefined;

function useBrowser(
  listFolder: ReadFolder | undefined,
  followFolders: FollowFolders | undefined,
): FolderBrowser | undefined {
  const [browser, setBrowser] = useState<FolderBrowser | undefined>(undefined);
  const latest = useRef({ listFolder, followFolders });
  latest.current = { listFolder, followFolders };
  const browsing = listFolder !== undefined;
  const following = followFolders !== undefined;

  useEffect(() => {
    const { listFolder: read, followFolders: follow } = latest.current;

    if (!browsing || read === undefined) return undefined;

    const followed = following
      ? follow?.((path, listing) => mounted.listed(path, listing))
      : undefined;

    const mounted = browseFolders(
      (path) => followed?.read(path) ?? (latest.current.listFolder ?? read)(path),
    );

    setBrowser(mounted);

    return () => {
      mounted.dispose();
      followed?.release();
    };
  }, [browsing, following]);

  return browser;
}

function rowIn(host: HTMLElement, id: string): HTMLElement | undefined {
  return [...host.querySelectorAll<HTMLElement>("[data-id]")].find((row) => row.dataset.id === id);
}

function bringIn(host: HTMLElement, row: HTMLElement): void {
  const face = row.firstElementChild?.getBoundingClientRect();
  const room = host.getBoundingClientRect();

  if (face === undefined || (face.top >= room.top && face.bottom <= room.bottom)) return;
  host.scrollTop += (face.top + face.bottom - room.top - room.bottom) / 2;
}

function rowPressed(event: MouseEvent | KeyboardEvent): HTMLElement | null {
  return event.target instanceof Element ? event.target.closest<HTMLElement>("[data-id]") : null;
}

export interface FileTreeRowsProps {
  file: string;
  focus?: boolean;
  only?: readonly string[] | undefined;
  everything?: readonly FolderEntry[] | undefined;
  listFolder?: ReadFolder | undefined;
  followFolders?: FollowFolders | undefined;
  query?: string;
  marks?: readonly FileMark[] | undefined;
  onOpen: (path: string, newTab: boolean) => void;
  onViewed?: ((path: string) => void) | undefined;
  isShortcut?: ((event: KeyboardEvent) => boolean) | undefined;
}

export function FileTreeRows({
  file,
  focus = false,
  only,
  everything,
  listFolder,
  followFolders,
  query = "",
  marks,
  onOpen,
  onViewed,
  isShortcut,
}: FileTreeRowsProps): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const browser = useBrowser(only === undefined ? listFolder : undefined, followFolders);

  const browsed = useSyncExternalStore(
    browser?.subscribe ?? NEVER_HEARD,
    browser?.now ?? (() => NOTHING_BROWSED),
  );

  const asked = useDeferredValue(query.trim());
  const [picked, setPicked] = useState({ file, path: file });
  const selected = picked.file === file ? picked.path : file;
  const [folds, setFolds] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
  const [revealed, setRevealed] = useState<string | undefined>(undefined);

  const whole = useMemo(
    () =>
      only === undefined
        ? everything && listingsOf(everything)
        : listingsOf(only.map((name) => ({ name, folder: false }))),
    [only, everything],
  );

  const spread = only !== undefined || asked !== "";
  const listings = (spread ? whole : undefined) ?? browsed.listings;

  const kept = useMemo(
    () => (asked === "" ? undefined : matchingPaths(listings, asked)),
    [listings, asked],
  );

  const markOf = useMemo(() => new Map(marks?.map((mark) => [mark.path, mark])), [marks]);
  const viewable = onViewed !== undefined;

  const items = useMemo(() => {
    const look: RowLook = {
      folder: { icon: <FolderIcon />, openIcon: <FolderOpenIcon /> },
      file: (path, name) => {
        const mark = markOf.get(path);

        return {
          icon: <FileTypeIcon name={name} className="text-current" />,
          meta: mark === undefined ? undefined : <FileMarks mark={mark} viewable={viewable} />,
        };
      },
    };

    return treeNodes(listings, look, kept);
  }, [listings, kept, markOf, viewable]);

  const folded = folds.get(asked);

  const expanded = useMemo(
    () =>
      spread
        ? [...listings.keys()].filter((folder) => folder !== "" && folded?.has(folder) !== true)
        : [...browsed.open],
    [spread, listings, folded, browsed.open],
  );

  const onExpandedChange = (next: readonly string[]) => {
    const open = new Set(next);

    if (!spread) return browser?.setOpen(open);
    const folders = [...listings.keys()].filter((folder) => folder !== "" && !open.has(folder));
    setFolds((held) => new Map(held).set(asked, new Set(folders)));
    const unread = next.filter((folder) => !listings.has(folder));

    if (unread.length > 0) browser?.setOpen([...browsed.open, ...unread]);
  };

  const drawn = browsed.standing.kind === TREE_STANDING.DRAWN;

  useEffect(() => {
    if (!drawn) return;
    void browser?.reveal(file).then((standing) => standing && setRevealed(file));
  }, [file, browser, drawn]);

  const shown = only === undefined ? revealed : file;

  useLayoutEffect(() => {
    if (shown === undefined || host.current === null) return;
    const row = rowIn(host.current, shown);

    if (row === undefined) return;
    bringIn(host.current, row);

    if (focus) row.focus({ preventScroll: true });
  }, [shown, focus]);

  const base: TreeStanding =
    only === undefined ? browsed.standing : { kind: TREE_STANDING.DRAWN, cut: false };

  const matchless = asked !== "" && items.length === 0;

  const standing: TreeStanding =
    matchless && base.kind === TREE_STANDING.DRAWN
      ? { kind: TREE_STANDING.NO_MATCH, cut: base.cut }
      : base;

  useRegained(() => {
    if (standing.kind === TREE_STANDING.FAILED && standing.retry) browser?.relist();
  });

  const openApart = (event: MouseEvent | KeyboardEvent) => {
    const row = rowPressed(event);
    const path = row?.dataset.id;

    if (!(event.metaKey || event.ctrlKey) || path === undefined) return;

    if (row?.hasAttribute("aria-expanded")) return;
    event.preventDefault();
    event.stopPropagation();
    onOpen(path, true);
  };

  const onPress = (event: MouseEvent) => {
    const path = rowPressed(event)?.dataset.id;
    const marking = event.target instanceof Element && event.target.closest(`[${VIEWED_MARK}]`);

    if (!marking || path === undefined) return openApart(event);
    event.stopPropagation();
    onViewed?.(path);
  };

  const yieldsKey = (event: KeyboardEvent, path: string): boolean => {
    if (event.key.length > 1 || event.key === " " || event.key === "*") return false;

    if (event.shiftKey || !STARTS_A_NAME.test(event.key)) return true;

    if (
      event.key.toLowerCase() === VIEWED_KEY &&
      onViewed !== undefined &&
      markOf.get(path)?.viewed !== undefined
    ) {
      event.preventDefault();
      onViewed(path);

      return true;
    }

    return isShortcut?.(event) === true;
  };

  return (
    <>
      {standing.kind === TREE_STANDING.READING ? (
        <SpinnerRegion delay label={TREE_WORDS.READING} />
      ) : null}
      {standing.kind === TREE_STANDING.FAILED ? (
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.FILE_TREE_READ)}
          placement={ERROR_STATE_PLACEMENT.ROWS}
          onRetry={standing.retry ? () => browser?.relist() : undefined}
        >
          {standing.notice}
        </ErrorState>
      ) : null}
      {standing.kind === TREE_STANDING.NO_MATCH ? (
        <NoteLine look={NOTE_LINE_LOOK.LIST}>{TREE_WORDS.NO_MATCH}</NoteLine>
      ) : null}
      {standing.kind === TREE_STANDING.DRAWN ? (
        <Fill
          className={`file-tree-host ${REPLAY_LEFT_OUT}`}
          ref={host}
          onClickCapture={onPress}
          onKeyDownCapture={(event) => {
            if (event.key === "Enter") openApart(event);
          }}
          onKeyDown={(event) => {
            if (event.defaultPrevented) event.stopPropagation();
          }}
        >
          <TreeView
            aria-label={TERM.FILE.many}
            items={items}
            expanded={expanded}
            onExpandedChange={onExpandedChange}
            selected={selected}
            onSelect={(path, node) => {
              setPicked({ file, path });

              if (node.children === undefined) onOpen(path, false);
            }}
            yieldsKey={yieldsKey}
            emptyText={TREE_WORDS.READING}
          />
        </Fill>
      ) : null}
      {"cut" in standing && standing.cut ? (
        <NoteLine look={NOTE_LINE_LOOK.LIST}>{TREE_WORDS.CUT_SHORT}</NoteLine>
      ) : null}
    </>
  );
}
