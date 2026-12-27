import type { AgentChangedFile, ReviewThread } from "@repo/features/agent-wire";
import { countWords, loadingWords, noMatchWords, TERM } from "@repo/features/words";
import { FILES_CHANGED_KEY, filesChangedKeyFor } from "@repo/settings/shortcuts";
import {
  FileTree,
  FileTreeFile,
  FileTreeFolder,
  NOTE_LINE_LOOK,
  NoteLine,
  ScrollArea,
  Skeleton,
  SkeletonRegion,
} from "@repo/ui";
import { MessageSquareIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { centerWithin } from "../scroll-within.js";

import { LIST_WORDS, StatusLetter } from "./changes-list.js";
import { CHANGED_NODE, type ChangedNode, changedTree } from "./changes-model.js";
import { FilesPane, type FilesPaneFrame, FilesSearched } from "./file-tree-pane.js";
import { FileTypeIcon } from "./file-type-icon.js";
import { LinesChanged } from "./lines-changed.js";

const SKELETON_ROWS = ["46%", "58%", "72%", "64%", "52%", "80%", "60%", "68%"] as const;

function ChangedFilesSkeleton({ rows }: { rows: number }): React.JSX.Element {
  return (
    <SkeletonRegion label={loadingWords(TERM.FILE.many)} delay>
      <div className="file-tree-skeleton">
        {Array.from({ length: rows }, (_, at) => (
          <Skeleton key={at} width={SKELETON_ROWS[at % SKELETON_ROWS.length]} />
        ))}
      </div>
    </SkeletonRegion>
  );
}

export interface ChangedFilesShown {
  readonly files: readonly AgentChangedFile[];
  readonly current: string;
  readonly threads?: readonly ReviewThread[] | undefined;
  readonly viewed?: ((path: string) => boolean) | undefined;
  readonly onViewed?: ((path: string) => void) | undefined;
  readonly onOpen: (path: string, newTab: boolean) => void;
}

const ChangedFile = memo(function ChangedFile({
  file,
  name,
  comments,
  current,
  viewed,
  onViewed,
  onOpen,
}: Pick<ChangedFilesShown, "onViewed" | "onOpen"> & {
  file: AgentChangedFile;
  name: string;
  comments: number;
  current: boolean;
  viewed: boolean | undefined;
}): React.JSX.Element {
  const toggle = onViewed === undefined ? undefined : () => onViewed(file.path);

  return (
    <FileTreeFile
      name={name}
      icon={<FileTypeIcon name={name} />}
      current={current}
      check={
        toggle === undefined || viewed === undefined
          ? undefined
          : { label: LIST_WORDS.VIEWED, checked: viewed, onToggle: toggle }
      }
      detail={<LinesChanged additions={file.additions} deletions={file.deletions} />}
      marks={
        comments === 0 ? null : (
          <>
            <MessageSquareIcon role="img" aria-label={countWords(comments, TERM.COMMENT)} />
            <span aria-hidden="true">{comments}</span>
          </>
        )
      }
      end={<StatusLetter status={file.status} />}
      onPress={(event) => onOpen(file.path, event.metaKey || event.ctrlKey)}
      onKeyDown={(event) => {
        if (toggle === undefined || filesChangedKeyFor(event) !== FILES_CHANGED_KEY.MARK_VIEWED) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        toggle();
      }}
    />
  );
});

export function ChangedFilesTree({
  query,
  shown,
}: {
  query: string;
  shown: ChangedFilesShown;
}): React.JSX.Element {
  const { files, current, threads, viewed, onViewed, onOpen } = shown;
  const box = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const nodes = useMemo(() => changedTree(files), [files]);

  useEffect(() => {
    const row = box.current?.querySelector<HTMLElement>('[aria-current="true"]');

    if (box.current !== null && row != null) centerWithin(box.current, row);
  }, [current]);

  if (files.length === 0) {
    return <NoteLine look={NOTE_LINE_LOOK.LIST}>{noMatchWords(TERM.FILE)}</NoteLine>;
  }

  const drawn = (node: ChangedNode): ReactNode => {
    if (node.kind === CHANGED_NODE.FILE) {
      return (
        <ChangedFile
          key={node.file.path}
          file={node.file}
          name={node.name}
          comments={threads?.filter((thread) => thread.path === node.file.path).length ?? 0}
          current={node.file.path === current}
          viewed={viewed?.(node.file.path)}
          onViewed={onViewed}
          onOpen={onOpen}
        />
      );
    }

    const fold = `${query.trim()}\n${node.path}`;

    return (
      <FileTreeFolder
        key={node.path}
        name={node.name}
        open={!folded.has(fold)}
        onOpenChange={(open) =>
          setFolded((was) => {
            const next = new Set(was);

            if (open) next.delete(fold);
            else next.add(fold);

            return next;
          })
        }
      >
        {node.children.map(drawn)}
      </FileTreeFolder>
    );
  };

  return (
    <ScrollArea ref={box}>
      <ReplayPrivate>
        <FileTree>{nodes.map(drawn)}</FileTree>
      </ReplayPrivate>
    </ScrollArea>
  );
}

export function ChangedFilesPane({
  search,
  reading,
  tree,
  ...frame
}: FilesPaneFrame & {
  search: { readonly query: string; readonly onQuery: (query: string) => void };
} & (
    | { readonly reading: number; readonly tree?: undefined }
    | { readonly reading?: undefined; readonly tree: ChangedFilesShown }
  )): React.JSX.Element {
  return (
    <FilesPane
      {...frame}
      body={(at) => (
        <FilesSearched at={at} {...search}>
          {tree === undefined ? (
            <ChangedFilesSkeleton rows={reading} />
          ) : (
            <ChangedFilesTree query={search.query} shown={tree} />
          )}
        </FilesSearched>
      )}
    />
  );
}
