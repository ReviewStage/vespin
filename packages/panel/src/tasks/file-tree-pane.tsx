import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TasksTreeAnswer } from "@repo/features/tasks-view";
import { loadingWords, noMatchWords, TERM } from "@repo/features/words";
import {
  cssCustomProperties,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  Fill,
  NOTE_LINE_LOOK,
  NoteLine,
  OVER_PANE_WIDTH,
  OverPane,
  PanePin,
  ResizeEdge,
  type ResizeEdgeHandle,
  SearchField,
  Skeleton,
  SkeletonRegion,
  SpinnerRegion,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { TREE_LOAD_FAILED, useSideBundles } from "../bundle-loader.js";
import { unreadShown } from "../failure-report.js";
import {
  type FileTreeHandle,
  type FileTreeModule,
  type FolderEntry,
  type ReadFolder,
  TREE_STANDING,
  type TreeStanding,
} from "../file-tree/contract.js";
import { usePhoneRoom } from "../stage-room.js";
import { useRegained } from "../use-regained.js";
import type { PaneOver } from "./file-view.js";
import type { FollowFolders } from "./folder-follow.js";
import { entriesOf } from "./folder-listings.js";

const SEARCH_SCOPE = {
  UNREAD: "unread",
  READING: "reading",
  WHOLE: "whole",
  OPENED: "opened",
  MISSED: "missed",
} as const;

type SearchScope = (typeof SEARCH_SCOPE)[keyof typeof SEARCH_SCOPE];

const SEARCH_LABEL = "Search files";

export const TREE_WORDS = {
  READING: loadingWords(TERM.FILE.many),
  NO_MATCH: noMatchWords(TERM.FILE),
  CUT_SHORT: "Some folders hold more than the tree lists. Open them on GitHub to see the rest.",
} as const;

export const TREE_READING: TreeStanding = { kind: TREE_STANDING.READING };

export function FileTreeStage({
  module,
  missed,
  host,
  standing,
  onRetry,
  onRetryBundle,
}: {
  module: FileTreeModule | undefined;
  missed: boolean;
  host: React.Ref<HTMLElement>;
  standing: TreeStanding;
  onRetry: () => void;
  onRetryBundle: () => void;
}): React.JSX.Element {
  if (module === undefined) {
    return missed ? (
      <ErrorState
        failure={unreadShown(FAILURE_SURFACE.BUNDLE_LOAD)}
        placement={ERROR_STATE_PLACEMENT.ROWS}
        onRetry={onRetryBundle}
      >
        {TREE_LOAD_FAILED}
      </ErrorState>
    ) : (
      <SpinnerRegion delay label={TREE_WORDS.READING} />
    );
  }

  const drawn = standing.kind === TREE_STANDING.DRAWN;

  return (
    <>
      {standing.kind === TREE_STANDING.READING ? (
        <SpinnerRegion delay label={TREE_WORDS.READING} />
      ) : null}
      {standing.kind === TREE_STANDING.FAILED ? (
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.FILE_TREE_READ)}
          placement={ERROR_STATE_PLACEMENT.ROWS}
          onRetry={standing.retry ? onRetry : undefined}
        >
          {standing.notice}
        </ErrorState>
      ) : null}
      {standing.kind === TREE_STANDING.NO_MATCH ? (
        <NoteLine look={NOTE_LINE_LOOK.LIST}>{TREE_WORDS.NO_MATCH}</NoteLine>
      ) : null}
      <Fill className="file-tree-host" ref={host} hidden={!drawn} />
      {"cut" in standing && standing.cut ? (
        <NoteLine look={NOTE_LINE_LOOK.LIST}>{TREE_WORDS.CUT_SHORT}</NoteLine>
      ) : null}
    </>
  );
}

const FILE_TREE_SKELETON_ROWS = ["46%", "58%", "72%", "64%", "52%", "80%", "60%", "68%"] as const;

export function FileTreeRowsSkeleton({ rows }: { rows: number }): React.JSX.Element {
  return (
    <SkeletonRegion label={TREE_WORDS.READING} delay>
      <div className="file-tree-skeleton">
        {Array.from({ length: rows }, (_, at) => (
          <Skeleton key={at} width={FILE_TREE_SKELETON_ROWS[at % FILE_TREE_SKELETON_ROWS.length]} />
        ))}
      </div>
    </SkeletonRegion>
  );
}

interface TreePaneRoom {
  readonly field: React.RefObject<HTMLInputElement | null>;
  readonly floating: boolean;
}

export function TreeSearched({
  room: { field, floating },
  query,
  placeholder = SEARCH_LABEL,
  onQuery,
  children,
}: {
  room: TreePaneRoom;
  query: string;
  placeholder?: string | undefined;
  onQuery: (query: string) => void;
  children: ReactNode;
}): React.JSX.Element {
  const answerEscape =
    query.length === 0 && floating
      ? undefined
      : () => (query.length > 0 ? onQuery("") : field.current?.blur());

  return (
    <Fill
      onKeyDown={(event) => {
        if (event.key.toLowerCase() !== "f" || !(event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        event.stopPropagation();
        field.current?.focus();
        field.current?.select();
      }}
    >
      <search className="file-tree-search flex items-center gap-control-gap border-b border-border px-item-gap py-tight-gap">
        <Fill>
          <SearchField
            ref={field}
            label={SEARCH_LABEL}
            placeholder={placeholder}
            value={query}
            onChange={onQuery}
            onClear={() => onQuery("")}
            onEscape={answerEscape}
          />
        </Fill>
      </search>
      {children}
    </Fill>
  );
}

interface FileTreeBodyProps {
  file: string;
  listFolder: ReadFolder;
  followFolders?: FollowFolders | undefined;
  readWhole?: (() => Promise<TasksTreeAnswer>) | undefined;
  onOpen: (path: string, newTab: boolean) => void;
}

function FileTreeBody({
  file,
  listFolder,
  followFolders,
  readWhole,
  onOpen,
  room,
}: FileTreeBodyProps & { room: TreePaneRoom }): React.JSX.Element {
  const { fileTree } = useSideBundles();
  const loaded = useQuery(fileTree);
  const retryBundle = () => void loaded.refetch();
  const module = loaded.data;
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<FileTreeHandle | undefined>(undefined);
  const revealed = useRef<string | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>(SEARCH_SCOPE.UNREAD);
  const [standing, setStanding] = useState<TreeStanding>(TREE_READING);
  const everything = useRef<readonly FolderEntry[] | undefined>(undefined);
  const latest = useRef({ listFolder, followFolders, onOpen, file, query });
  latest.current = { listFolder, followFolders, onOpen, file, query };
  const following = followFolders !== undefined;

  useEffect(() => {
    const element = host.current;

    if (module === undefined || element === null) return undefined;

    const followed = following
      ? latest.current.followFolders?.((path, listing) => handle.current?.listed(path, listing))
      : undefined;

    const mounted = module.mount(element, {
      readFolder: (path) => followed?.read(path) ?? latest.current.listFolder(path),
      onStanding: setStanding,
      onOpen: (path, newTab) => latest.current.onOpen(path, newTab),
    });

    handle.current = mounted;

    if (everything.current !== undefined) mounted.within(everything.current);
    mounted.search(latest.current.query);
    revealed.current = latest.current.file;
    mounted.reveal(latest.current.file, { focus: false });

    return () => {
      handle.current = undefined;
      mounted.unmount();
      followed?.release();
    };
  }, [module, following]);

  useEffect(() => {
    if (handle.current === undefined || revealed.current === file) return;
    revealed.current = file;
    handle.current.reveal(file, { focus: false });
  }, [file]);

  useRegained(() => {
    if (standing.kind === TREE_STANDING.FAILED && standing.retry) handle.current?.relist();
  });

  useEffect(() => {
    if (query.trim() === "") {
      if (scope === SEARCH_SCOPE.MISSED) setScope(SEARCH_SCOPE.UNREAD);

      return;
    }

    if (scope !== SEARCH_SCOPE.UNREAD || readWhole === undefined) return;
    setScope(SEARCH_SCOPE.READING);
    readWhole().then(
      (answer) => {
        if (!("folder" in answer)) return setScope(SEARCH_SCOPE.MISSED);

        if (answer.folder.truncated) return setScope(SEARCH_SCOPE.OPENED);
        everything.current = entriesOf(answer.folder.entries);
        handle.current?.within(everything.current);
        setScope(SEARCH_SCOPE.WHOLE);
      },
      () => setScope(SEARCH_SCOPE.MISSED),
    );
  }, [query, scope, readWhole]);

  useEffect(() => {
    handle.current?.search(query);
  }, [query]);

  return (
    <TreeSearched
      room={room}
      query={query}
      placeholder={scope === SEARCH_SCOPE.OPENED ? "Search opened folders" : undefined}
      onQuery={setQuery}
    >
      <FileTreeStage
        module={module}
        missed={loaded.isError}
        host={host}
        standing={standing}
        onRetry={() => handle.current?.relist()}
        onRetryBundle={retryBundle}
      />
    </TreeSearched>
  );
}

export interface TreePaneFrame {
  readonly label?: string;
  readonly over?: PaneOver | undefined;
  readonly narrow?: boolean;
  readonly pane?: React.Ref<HTMLElement> | undefined;
  readonly width?: number | undefined;
  readonly edge?: ResizeEdgeHandle | undefined;
}

export function TreePane({
  label = "Files",
  over,
  narrow = false,
  pane,
  width,
  edge,
  children,
}: TreePaneFrame & { children: (room: TreePaneRoom) => ReactNode }): React.JSX.Element {
  const field = useRef<HTMLInputElement>(null);
  const phone = usePhoneRoom();

  if (over !== undefined) {
    return (
      <OverPane
        open={over.open}
        peek={over.peek}
        onClose={over.onClose}
        onPointerLeave={over.onPointerLeave}
        toggle={over.toggle}
        initialFocus={field}
        label={label}
        width={
          phone ? OVER_PANE_WIDTH.FULL : narrow ? OVER_PANE_WIDTH.SHEET : OVER_PANE_WIDTH.COLUMN
        }
      >
        {children({ field, floating: true })}
      </OverPane>
    );
  }

  return (
    <PanePin
      ref={pane}
      className="file-tree-pane relative flex w-file-tree min-w-0 flex-none flex-col border-l border-border"
      aria-label={label}
      style={
        width === undefined ? undefined : cssCustomProperties({ "--file-tree-width": `${width}px` })
      }
      onPin={undefined}
    >
      {edge === undefined ? null : <ResizeEdge edge={edge} />}
      {children({ field, floating: false })}
    </PanePin>
  );
}

export function FileTreePane({
  file,
  listFolder,
  followFolders,
  readWhole,
  onOpen,
  ...frame
}: FileTreeBodyProps & TreePaneFrame): React.JSX.Element {
  return (
    <TreePane {...frame}>
      {(room) => (
        <FileTreeBody
          file={file}
          listFolder={listFolder}
          followFolders={followFolders}
          readWhole={readWhole}
          onOpen={onOpen}
          room={room}
        />
      )}
    </TreePane>
  );
}
