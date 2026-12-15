import { fileName } from "@repo/features/code-ref-words";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { RepositoryFileAnswer } from "@repo/features/tasks-view";
import { loadingWords } from "@repo/features/words";
import { HELD_STANDING, type HeldRead } from "@repo/host/held-read";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { EmptyState, ERROR_STATE_PLACEMENT, ErrorState, FILL_ELEMENT, Fill } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { useAppCommand } from "../app-commands.js";
import { unreadShown } from "../failure-report.js";
import {
  repositoryFileQuery,
  repositoryFileRetryMutation,
  repositoryReadPlace,
  useHeld,
} from "../live-reads.js";
import {
  FILE_READ,
  type FileRead,
  type FileText,
  lineCountOf,
  refusalLine,
  refusalPasses,
} from "./file-tab-model.js";
import { useMentionDrop, useTaskMentions } from "./task-mentions.js";
import type { OpenFile, RepositoryFilePlace } from "./use-side-panel.js";
import {
  WholeFile,
  type WholeFileHandle,
  type WholeFileNote,
  WholeFileSkeleton,
} from "./whole-file.js";

function fileReadOf(held: HeldRead<RepositoryFileAnswer>): FileRead {
  if (held.standing === HELD_STANDING.NEVER) return { kind: FILE_READ.READING };

  if (held.standing === HELD_STANDING.NEVER_FAILED) return { kind: FILE_READ.FAILED };
  const answer = held.value;

  if ("refusal" in answer) {
    return { kind: FILE_READ.REFUSED, refusal: answer.refusal, branch: answer.branch };
  }

  const { repository, branch, text } = answer.text;

  return {
    kind: FILE_READ.READY,
    repository,
    branch,
    commit: answer.commit,
    text,
    lineCount: lineCountOf(text),
  };
}

const NO_NOTES: readonly WholeFileNote[] = [];

function FileTextView({
  file,
  held,
  handleRef,
}: {
  file: OpenFile;
  held: FileText;
  handleRef: React.RefObject<WholeFileHandle | null>;
}): React.JSX.Element {
  return (
    <WholeFile
      name={file.path}
      text={held.text}
      revision={held.commit ?? held.branch}
      lit={file.range}
      notes={NO_NOTES}
      findFrom={file.range?.startLine ?? 1}
      reveal={{ range: file.range ?? { startLine: 1, endLine: 1 }, at: file.opened }}
      handleRef={handleRef}
    />
  );
}

function ReadNotice({
  read,
  commit,
  onRetry,
}: {
  read: Exclude<FileRead, { kind: typeof FILE_READ.READY | typeof FILE_READ.READING }>;
  commit: string | undefined;
  onRetry: () => void;
}): React.JSX.Element {
  if (read.kind === FILE_READ.FAILED || refusalPasses(read.refusal)) {
    const line =
      read.kind === FILE_READ.FAILED
        ? "The file could not be read."
        : refusalLine(read.refusal, read.branch, commit);

    return (
      <ErrorState
        failure={unreadShown(FAILURE_SURFACE.FILE_READ)}
        onRetry={onRetry}
        placement={ERROR_STATE_PLACEMENT.CENTERED}
      >
        {line}
      </ErrorState>
    );
  }

  return <EmptyState alert>{refusalLine(read.refusal, read.branch, commit)}</EmptyState>;
}

function linesName(path: string, lines: { readonly startLine: number; readonly endLine: number }) {
  const span =
    lines.startLine === lines.endLine
      ? String(lines.startLine)
      : `${lines.startLine}–${lines.endLine}`;

  return `${fileName(path)}:${span}`;
}

export function FileTab({
  place,
  repository,
  file,
  onRead,
}: {
  place: RepositoryFilePlace;
  repository: string | null;
  file: OpenFile;
  onRead: (read: FileRead) => void;
}): React.JSX.Element {
  const page = useTaskMentions();
  const drop = useMentionDrop();
  const handle = useRef<WholeFileHandle | null>(null);
  const pinned = file.commit;

  const at = repositoryReadPlace(place, repository);
  const held = useHeld(repositoryFileQuery(at, file.path, pinned));
  const read = useMemo(() => fileReadOf(held), [held]);
  const retry = useMutation(repositoryFileRetryMutation());

  const readAgain = () =>
    retry.mutate({
      ...at,
      path: file.path,
      ...(pinned === undefined ? undefined : { ref: pinned }),
    });

  const told = useRef(onRead);
  told.current = onRead;
  useEffect(() => {
    told.current(read);
  }, [read]);

  const commit = read.kind === FILE_READ.READY ? (read.commit ?? file.commit) : undefined;

  const mentionLines =
    page === undefined || drop === undefined || commit === undefined
      ? undefined
      : () => {
          const lines = handle.current?.pickedLines();

          if (lines === undefined) return;
          const mention = { kind: MENTION_KIND.FILE, path: file.path, lines: { commit, ...lines } };
          drop({
            name: linesName(file.path, lines),
            target: encodeMention(mention, page.doors.place),
          });
        };

  useAppCommand(APP_COMMAND.MENTION_LINES, mentionLines);

  return (
    <Fill as={FILL_ELEMENT.SECTION} className="file-tab bg-card-code" aria-label={file.path}>
      {read.kind === FILE_READ.READY ? (
        <FileTextView file={file} held={read} handleRef={handle} />
      ) : read.kind === FILE_READ.READING ? (
        <WholeFileSkeleton label={loadingWords("the file")} />
      ) : (
        <ReadNotice read={read} commit={file.commit} onRetry={readAgain} />
      )}
    </Fill>
  );
}
