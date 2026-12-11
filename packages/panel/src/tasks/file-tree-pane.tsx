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
  type FileMark,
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

const TREE_WORDS = {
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

function TreeSearch({
  field,
  query,
  scope,
  floating,
  onQuery,
}: {
  field: React.RefObject<HTMLInputElement | null>;
  query: string;
  scope: SearchScope;
  floating: boolean;
  onQuery: (query: string) => void;
}): React.JSX.Element {
  const answerEscape =
    query.length === 0 && floating
      ? undefined
      : () => (query.length > 0 ? onQuery("") : field.current?.blur());

  return (
    <SearchField
      ref={field}
      label="Search files"
      placeholder={scope === SEARCH_SCOPE.OPENED ? "Search opened folders" : "Search files"}
      value={query}
      onChange={onQuery}
      onClear={() => onQuery("")}
      onEscape={answerEscape}
    />
  );
}

function TreeSearchBar(props: Parameters<typeof TreeSearch>[0]): React.JSX.Element {
  return (
    <search className="file-tree-search flex items-center gap-control-gap border-b border-border px-item-gap py-tight-gap">
      <Fill>
        <TreeSearch {...props} />
      </Fill>
    </search>
  );
}

interface FileTreeBodyProps {
  file: string;
  only?: readonly string[] | undefined;
  marks?: readonly FileMark[] | undefined;
  search?: { readonly query: string; readonly onQuery: (query: string) => void } | undefined;
  listFolder: ReadFolder;
  followFolders?: FollowFolders | undefined;
  readWhole?: (() => Promise<TasksTreeAnswer>) | undefined;
  onOpen: (path: string, newTab: boolean) => void;
  onViewed?: ((path: string) => void) | undefined;
}

function FileTreeBody({
  file,
  only,
  marks,
  search,
  listFolder,
  followFolders,
  readWhole,
  onOpen,
  onViewed,
  field,
  floating,
}: FileTreeBodyProps & {
  field: React.RefObject<HTMLInputElement | null>;
  floating: boolean;
}): React.JSX.Element {
  const { fileTree } = useSideBundles();
  const loaded = useQuery(fileTree);
  const retryBundle = () => void loaded.refetch();
  const module = loaded.data;
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<FileTreeHandle | undefined>(undefined);
  const revealed = useRef<string | undefined>(undefined);
  const [ownQuery, setOwnQuery] = useState("");
  const query = search?.query ?? ownQuery;
  const setQuery = search?.onQuery ?? setOwnQuery;
  const [scope, setScope] = useState<SearchScope>(SEARCH_SCOPE.UNREAD);
  const [standing, setStanding] = useState<TreeStanding>(TREE_READING);
  const everything = useRef<readonly FolderEntry[] | undefined>(undefined);
  const latest = useRef({ listFolder, followFolders, onOpen, onViewed, file, query, only, marks });
  latest.current = { listFolder, followFolders, onOpen, onViewed, file, query, only, marks };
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
      onViewed: (path) => latest.current.onViewed?.(path),
    });

    handle.current = mounted;

    if (everything.current !== undefined) mounted.within(everything.current);
    mounted.search(latest.current.query);
    mounted.only(latest.current.only);
    mounted.mark(latest.current.marks ?? []);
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
  useEffect(() => {
    handle.current?.only(only);
  }, [only]);
  useEffect(() => {
    handle.current?.mark(marks ?? []);
  }, [marks]);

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
      <TreeSearchBar
        field={field}
        query={query}
        scope={scope}
        floating={floating}
        onQuery={setQuery}
      />
      <FileTreeStage
        module={module}
        missed={loaded.isError}
        host={host}
        standing={standing}
        onRetry={() => handle.current?.relist()}
        onRetryBundle={retryBundle}
      />
    </Fill>
  );
}

interface FileTreeFrameProps {
  label?: string | undefined;
  over?: PaneOver | undefined;
  narrow?: boolean | undefined;
  pane?: React.Ref<HTMLElement> | undefined;
  width?: number | undefined;
  edge?: ResizeEdgeHandle | undefined;
}

function FileTreeFrame({
  label = "Files",
  over,
  narrow = false,
  pane,
  width,
  edge,
  field,
  body,
}: FileTreeFrameProps & {
  field: React.RefObject<HTMLInputElement | null>;
  body: (floating: boolean) => ReactNode;
}): React.JSX.Element {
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
        {body(true)}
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
      {body(false)}
    </PanePin>
  );
}

export function FileTreePane({
  label,
  over,
  narrow,
  pane,
  width,
  edge,
  ...tree
}: FileTreeBodyProps & FileTreeFrameProps): React.JSX.Element {
  const field = useRef<HTMLInputElement>(null);

  return (
    <FileTreeFrame
      label={label}
      over={over}
      narrow={narrow}
      pane={pane}
      width={width}
      edge={edge}
      field={field}
      body={(floating) => <FileTreeBody {...tree} field={field} floating={floating} />}
    />
  );
}

const FILE_TREE_SKELETON_ROWS = ["46%", "58%", "72%", "64%", "52%", "80%", "60%", "68%"] as const;

export function FileTreePaneSkeleton({
  rows,
  search,
  ...frame
}: FileTreeFrameProps & {
  rows: number;
  search: { readonly query: string; readonly onQuery: (query: string) => void };
}): React.JSX.Element {
  const field = useRef<HTMLInputElement>(null);

  return (
    <FileTreeFrame
      {...frame}
      field={field}
      body={(floating) => (
        <Fill>
          <TreeSearchBar
            field={field}
            query={search.query}
            scope={SEARCH_SCOPE.UNREAD}
            floating={floating}
            onQuery={search.onQuery}
          />
          <SkeletonRegion label={TREE_WORDS.READING} delay>
            <div className="file-tree-skeleton">
              {Array.from({ length: rows }, (_, at) => (
                <Skeleton
                  key={at}
                  width={FILE_TREE_SKELETON_ROWS[at % FILE_TREE_SKELETON_ROWS.length]}
                />
              ))}
            </div>
          </SkeletonRegion>
        </Fill>
      )}
    />
  );
}
