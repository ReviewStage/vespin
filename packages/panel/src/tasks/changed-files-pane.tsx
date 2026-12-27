import type { AgentChangedFile } from "@repo/features/agent-wire";
import { STATUS_LETTER, STATUS_WORDS } from "@repo/features/changed-files";
import { fileName } from "@repo/features/code-ref-words";
import { countWords, TERM } from "@repo/features/words";
import { Fill, NOTE_LINE_LOOK, NoteLine } from "@repo/ui";
import {
  FileTree,
  FileTreeActions,
  FileTreeCheck,
  FileTreeFile,
  FileTreeFolder,
  FileTreeIcon,
  FileTreeName,
} from "@repo/ui/file-tree";
import { MessageSquareIcon } from "@repo/ui/icons";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { revealWithin, scrollerOf } from "../scroll-within.js";
import {
  CHANGED_NODE,
  type ChangedNode,
  changedFolderPaths,
  changedTree,
  threadCounts,
} from "./changes-model.js";
import { statusTone } from "./changes-strip.js";
import {
  FileTreeRowsSkeleton,
  TREE_WORDS,
  TreePane,
  type TreePaneFrame,
  TreeSearched,
} from "./file-tree-pane.js";
import { FileTypeIcon } from "./file-type-icon.js";
import { LinesChanged } from "./lines-changed.js";

const VIEWED_KEY = "v";

const VIEWED_LABEL = "Viewed";

const NONE_CLOSED: ReadonlySet<string> = new Set();

interface FileMarks {
  readonly threads: ReadonlyMap<string, number>;
  readonly viewed: ((path: string) => boolean) | undefined;
  readonly onViewed: ((path: string) => void) | undefined;
}

function pressesViewed(event: React.KeyboardEvent): boolean {
  const held = event.metaKey || event.ctrlKey || event.altKey || event.shiftKey;

  return !held && !event.nativeEvent.isComposing && event.key.toLowerCase() === VIEWED_KEY;
}

function ChangedFileRow({
  file,
  marks: { threads, viewed, onViewed },
}: {
  file: AgentChangedFile;
  marks: FileMarks;
}): React.JSX.Element {
  const comments = threads.get(file.path) ?? 0;
  const seen = viewed?.(file.path) === true;
  const toggle = onViewed === undefined ? undefined : () => onViewed(file.path);
  const tone = statusTone(file.status);
  const name = fileName(file.path);

  const counts = (
    <>
      {comments === 0 ? null : (
        <span className="inline-flex items-center gap-ui-2 text-muted-foreground [&>svg]:size-icon-12">
          <MessageSquareIcon aria-hidden="true" />
          <span aria-hidden="true">{comments}</span>
          <span className="sr-only">{countWords(comments, TERM.COMMENT)}</span>
        </span>
      )}
      <span className="hidden @min-[320px]:inline">
        <LinesChanged additions={file.additions} deletions={file.deletions} />
      </span>
    </>
  );

  return (
    <FileTreeFile
      path={file.path}
      dimmed={seen}
      onKeyDown={(event) => {
        if (toggle === undefined || !pressesViewed(event)) return;
        event.preventDefault();
        event.stopPropagation();
        toggle();
      }}
    >
      <FileTreeIcon>
        <FileTypeIcon name={name} />
      </FileTreeIcon>
      <span className="flex min-w-0 flex-1 text-tone-ink" data-tone={tone}>
        <FileTreeName>{name}</FileTreeName>
      </span>
      <FileTreeActions>
        {toggle === undefined ? (
          counts
        ) : (
          <FileTreeCheck label={VIEWED_LABEL} checked={seen} onToggle={toggle}>
            {counts}
          </FileTreeCheck>
        )}
        <span
          className="w-ui-12 text-center font-ui-medium text-tone-ink"
          data-tone={tone}
          role="img"
          aria-label={STATUS_WORDS[file.status]}
        >
          {STATUS_LETTER[file.status]}
        </span>
      </FileTreeActions>
    </FileTreeFile>
  );
}

function rowsOf(nodes: readonly ChangedNode[], marks: FileMarks): ReactNode {
  return nodes.map((node) =>
    node.kind === CHANGED_NODE.FOLDER ? (
      <FileTreeFolder key={`${node.path}/`} path={node.path} name={node.name}>
        {rowsOf(node.children, marks)}
      </FileTreeFolder>
    ) : (
      <ChangedFileRow key={node.file.path} file={node.file} marks={marks} />
    ),
  );
}

function ChangedFilesTree({
  label,
  files,
  current,
  closed,
  onClosed,
  threads,
  viewed,
  onViewed,
  onOpen,
}: {
  label: string;
  files: readonly AgentChangedFile[];
  current: string;
  closed: ReadonlySet<string>;
  onClosed: (closed: ReadonlySet<string>) => void;
  onOpen: (path: string, newTab: boolean) => void;
} & FileMarks): React.JSX.Element {
  const box = useRef<HTMLElement>(null);
  const nodes = useMemo(() => changedTree(files), [files]);
  const folders = useMemo(() => changedFolderPaths(nodes), [nodes]);

  const expanded = useMemo(
    () => new Set(folders.filter((folder) => !closed.has(folder))),
    [folders, closed],
  );

  const rows = useMemo(
    () => rowsOf(nodes, { threads, viewed, onViewed }),
    [nodes, threads, viewed, onViewed],
  );

  useEffect(() => {
    const row = box.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    const scroller = row == null ? undefined : scrollerOf(row);

    if (row != null && scroller !== undefined) revealWithin(scroller, row);
  }, [current]);

  return (
    <Fill ref={box}>
      <FileTree
        label={label}
        expanded={expanded}
        onExpandedChange={(next) =>
          onClosed(new Set(folders.filter((folder) => !next.has(folder))))
        }
        selectedPath={current}
        onSelect={onOpen}
      >
        {rows}
      </FileTree>
    </Fill>
  );
}

export function ChangedFilesPane({
  files,
  current,
  threads,
  viewed,
  search,
  onOpen,
  onViewed,
  reading,
  ...frame
}: TreePaneFrame & {
  label: string;
  files: readonly AgentChangedFile[];
  current: string;
  threads?: Parameters<typeof threadCounts>[0];
  viewed?: ((path: string) => boolean) | undefined;
  search: { readonly query: string; readonly onQuery: (query: string) => void };
  onOpen: (path: string, newTab: boolean) => void;
  onViewed?: ((path: string) => void) | undefined;
  reading?: number | undefined;
}): React.JSX.Element {
  const counts = useMemo(() => threadCounts(threads), [threads]);
  const query = search.query.trim();
  const [closed, setClosed] = useState(NONE_CLOSED);
  const [found, setFound] = useState({ query, closed: NONE_CLOSED });
  const foundClosed = found.query === query ? found.closed : NONE_CLOSED;

  const tree =
    files.length === 0 ? (
      <NoteLine look={NOTE_LINE_LOOK.LIST}>{TREE_WORDS.NO_MATCH}</NoteLine>
    ) : (
      <ChangedFilesTree
        label={frame.label}
        files={files}
        current={current}
        closed={query === "" ? closed : foundClosed}
        onClosed={query === "" ? setClosed : (next) => setFound({ query, closed: next })}
        threads={counts}
        viewed={viewed}
        onViewed={onViewed}
        onOpen={onOpen}
      />
    );

  return (
    <TreePane {...frame}>
      {(room) => (
        <TreeSearched room={room} query={search.query} onQuery={search.onQuery}>
          {reading === undefined ? tree : <FileTreeRowsSkeleton rows={reading} />}
        </TreeSearched>
      )}
    </TreePane>
  );
}
