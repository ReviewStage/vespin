import { fileRefText } from "@repo/features/code-ref-words";
import type { InboxCodeBlock } from "@repo/features/inbox-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { CodeRef } from "@repo/features/task-wire";
import { readingWords } from "@repo/features/words";
import { ANNOUNCE, ErrorState, FileCodeCard, SpinnerRegion, TabNotice } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { copyThroughShell } from "../copy-feedback.js";
import { unreadShown } from "../failure-report.js";
import {
  repositoryFileQuery,
  repositoryFileRetryMutation,
  repositoryReadPlace,
  useHeld,
} from "../live-reads.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { CodeSnippet } from "./code-snippet.js";
import { FileRef } from "./file-ref.js";
import { copiedLines } from "./file-ref-model.js";
import {
  CODE_READ,
  CODE_READ_FAILED,
  type CodeRead,
  codeNotice,
  codeReadOf,
} from "./inbox-model.js";
import type { FileReadPlace } from "./use-side-panel.js";

export interface InboxCodeDoors {
  readonly repository: string | null;
  readonly place: FileReadPlace | undefined;
  readonly onOpenFile: (ref: CodeRef, commit: string) => void;
}

export function InboxCodeCard({
  block,
  code,
}: {
  block: InboxCodeBlock;
  code: InboxCodeDoors;
}): React.JSX.Element {
  const unread = codeNotice(block, code.repository);
  const { path, sha, startLine, endLine } = block;
  const codeRef = { path, startLine, endLine };

  const place =
    unread === undefined && code.place !== undefined
      ? repositoryReadPlace(code.place, code.repository)
      : undefined;

  const held = useHeld(repositoryFileQuery(place, path, sha));
  const retry = useMutation(repositoryFileRetryMutation());
  const read = code.place === undefined ? CODE_READ_FAILED : codeReadOf(block, held);

  const readAgain = () => {
    if (place !== undefined) retry.mutate({ ...place, path, ref: sha });
  };

  const shown: CodeRead =
    unread === undefined ? read : { kind: CODE_READ.NOTICE, line: unread, again: false };

  useAnnounceShown(
    ANNOUNCE.ALERT,
    shown.kind === CODE_READ.NOTICE && !shown.again ? shown.line : "",
  );
  const onOpen = unread === undefined ? () => code.onOpenFile(codeRef, sha) : undefined;

  return (
    <FileCodeCard
      title={<FileRef codeRef={codeRef} repository={block.repo} onOpen={onOpen} />}
      label={fileRefText(codeRef)}
      data={{ "data-inbox-code": "" }}
      copied={shown.kind === CODE_READ.READY ? copiedLines(shown.code) : undefined}
      copy={copyThroughShell}
      onOpen={onOpen}
      body={
        shown.kind === CODE_READ.READY ? (
          <CodeSnippet code={shown.code} />
        ) : shown.kind === CODE_READ.READING ? (
          <SpinnerRegion delay label={readingWords("the lines")} />
        ) : (
          <TabNotice>
            {shown.again ? (
              <ErrorState
                failure={unreadShown(FAILURE_SURFACE.INBOX_CODE_READ)}
                onRetry={readAgain}
              >
                {shown.line}
              </ErrorState>
            ) : (
              <p>{shown.line}</p>
            )}
          </TabNotice>
        )
      }
    />
  );
}
