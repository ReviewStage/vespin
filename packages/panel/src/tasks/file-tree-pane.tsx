import type { TasksTreeAnswer } from "@repo/features/tasks-view";
import { loadingWords, TERM } from "@repo/features/words";
import {
  cssCustomProperties,
  Fill,
  OVER_PANE_WIDTH,
  OverPane,
  PanePin,
  ResizeEdge,
  type ResizeEdgeHandle,
  SearchField,
  Skeleton,
  SkeletonRegion,
} from "@repo/ui";
import { useEffect, useRef, useState } from "react";
import type { FolderEntry } from "../file-tree/contract.js";
import { usePhoneRoom } from "../stage-room.js";
import { FileTreeRows, type FileTreeRowsProps } from "./file-tree-rows.js";
import type { PaneOver } from "./file-view.js";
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
} as const;

const FILE_TREE_SKELETON_ROWS = ["46%", "58%", "72%", "64%", "52%", "80%", "60%", "68%"] as const;

function FileTreeRowsSkeleton({ rows }: { rows: number }): React.JSX.Element {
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

type FileTreeBodyProps = Omit<FileTreeRowsProps, "query" | "everything" | "focus"> & {
  search?: { readonly query: string; readonly onQuery: (query: string) => void } | undefined;
  readWhole?: (() => Promise<TasksTreeAnswer>) | undefined;
  reading?: number | undefined;
};

function FileTreeBody({
  search,
  readWhole,
  reading,
  field,
  floating,
  ...tree
}: FileTreeBodyProps & {
  field: React.RefObject<HTMLInputElement | null>;
  floating: boolean;
}): React.JSX.Element {
  const [ownQuery, setOwnQuery] = useState("");
  const query = search?.query ?? ownQuery;
  const setQuery = search?.onQuery ?? setOwnQuery;
  const [scope, setScope] = useState<SearchScope>(SEARCH_SCOPE.UNREAD);
  const [everything, setEverything] = useState<readonly FolderEntry[] | undefined>(undefined);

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
        setEverything(entriesOf(answer.folder.entries));
        setScope(SEARCH_SCOPE.WHOLE);
      },
      () => setScope(SEARCH_SCOPE.MISSED),
    );
  }, [query, scope, readWhole]);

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
          <TreeSearch
            field={field}
            query={query}
            scope={scope}
            floating={floating}
            onQuery={setQuery}
          />
        </Fill>
      </search>
      {reading === undefined ? (
        <FileTreeRows {...tree} query={query} everything={everything} />
      ) : (
        <FileTreeRowsSkeleton rows={reading} />
      )}
    </Fill>
  );
}

export function FileTreePane({
  label = "Files",
  over,
  narrow = false,
  pane,
  width,
  edge,
  ...tree
}: FileTreeBodyProps & {
  label?: string;
  over?: PaneOver | undefined;
  narrow?: boolean;
  pane?: React.Ref<HTMLElement> | undefined;
  width?: number | undefined;
  edge?: ResizeEdgeHandle | undefined;
}): React.JSX.Element {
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
        <FileTreeBody {...tree} field={field} floating />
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
      <FileTreeBody {...tree} field={field} floating={false} />
    </PanePin>
  );
}
