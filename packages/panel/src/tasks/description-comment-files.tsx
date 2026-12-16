import { type AgentAttachment, agentAttachmentTypeOf } from "@repo/features/agent-wire";
import { chipBase64, type FileChip } from "@repo/features/attachment-model";
import type { DescriptionCommentFile } from "@repo/features/description-comment-wire";
import { ACT_KIND } from "@repo/host/acts";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { useQueries } from "@tanstack/react-query";
import { useRef } from "react";
import { sendAct } from "../act.js";
import { pictureQuery } from "../picture-query.js";
import { AttachedFileChips } from "./attached-file-chips.js";

const COMMENT_FILE_OWNER = "comment-file";

function readDescriptionFile(taskId: string, attachmentId: string) {
  return sendAct(ACT_KIND.TASKS_PICTURE_READ, { taskId, attachmentId });
}

function readCommentFile(_owner: string, fileId: string) {
  return sendAct(ACT_KIND.TASKS_COMMENT_FILE_READ, { fileId });
}

function useCommentFileReads(
  taskId: string | undefined,
  files: readonly DescriptionCommentFile[],
): string[] {
  const reads = useQueries({
    queries: files.map((file) =>
      taskId === undefined
        ? pictureQuery(COMMENT_FILE_OWNER, file.attachmentId, readCommentFile)
        : pictureQuery(taskId, file.attachmentId, readDescriptionFile),
    ),
    combine: (results) => results.map((result) => result.data),
  });

  return files.map((_, index) => {
    const read = reads[index];

    return read?.kind === PICTURE_STATE.READY ? read.url : "";
  });
}

export function useCommentFileChips(
  taskId: string | undefined,
  files: readonly DescriptionCommentFile[],
): FileChip[] {
  const urls = useCommentFileReads(taskId, files);

  return files.map((file, index) => ({
    name: file.name,
    mediaType: file.mediaType,
    url: urls[index] ?? "",
  }));
}

export function CommentFiles({ chips }: { chips: readonly FileChip[] }): React.ReactNode {
  if (chips.length === 0) return null;

  return (
    <div className="comment-files mx-0 mt-tight-gap mb-item-gap">
      <AttachedFileChips files={chips} />
    </div>
  );
}

type UseCommentFileEntriesResult = {
  readonly entries: readonly AgentAttachment[];
  readonly idOf: (entry: AgentAttachment) => string | undefined;
};

export function useCommentFileEntries(
  taskId: string | undefined,
  files: readonly DescriptionCommentFile[],
): UseCommentFileEntriesResult {
  const urls = useCommentFileReads(taskId, files);
  const known = useRef(new Map<string, AgentAttachment>());

  const entries = files.flatMap((file, index) => {
    const mediaType = agentAttachmentTypeOf(file.mediaType);
    const data = chipBase64({ name: file.name, mediaType, url: urls[index] ?? "" });
    const was = known.current.get(file.attachmentId);

    if (was?.name === file.name && was.mediaType === mediaType && was.data === data) return [was];
    const entry: AgentAttachment = { name: file.name, mediaType, data };
    known.current.set(file.attachmentId, entry);

    return [entry];
  });

  const idOf = (entry: AgentAttachment) =>
    [...known.current].find(([, each]) => each === entry)?.[0];

  return { entries, idOf };
}
