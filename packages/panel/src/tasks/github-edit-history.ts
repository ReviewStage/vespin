import type { ContentEdit } from "@repo/features/agent-wire";
import {
  EDIT_HISTORY_READ,
  type EditHistoryRead,
  type EditVersion,
} from "@repo/features/manager-chat-view";
import { ACT_KIND } from "@repo/host/acts";
import type { EditHistory } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { askAct } from "../act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { QUERY_ROOT } from "../query-keys.js";
import { renderEditHistoryMarkdown } from "./edit-history-body.js";
import { useGitHubAuthorChip } from "./pull-request-people.js";
import { usePullRequestSource } from "./pull-request-source.js";

export interface EditedGitHubBody {
  readonly subject: string | undefined;
  readonly by: string;
  readonly text: string;
  readonly editedAt: number | undefined;
}

function versionOf(edit: ContentEdit): EditVersion {
  return {
    text: edit.text ?? "",
    writtenAt: edit.at,
    by: edit.by,
    ...(edit.text === null ? { deleted: { by: edit.deletedBy } } : undefined),
  };
}

export function useGitHubEditHistory(body: EditedGitHubBody): EditHistory | undefined {
  const [opened, setOpened] = useState(false);
  const pullRequest = usePullRequestSource()?.pullRequest;
  const renderAuthor = useGitHubAuthorChip();
  const { subject, by, text, editedAt } = body;

  const edits = useQuery({
    queryKey: [QUERY_ROOT.GITHUB_EDIT_HISTORY, pullRequest, subject, editedAt],
    queryFn: () =>
      askAct(ACT_KIND.PULL_REQUESTS_EDIT_HISTORY, {
        workspaceId: pullRequest?.workspaceId ?? "",
        repository: pullRequest?.repository ?? "",
        number: pullRequest?.number ?? 0,
        subject: subject ?? "",
      }),
    enabled: opened && pullRequest !== undefined && subject !== undefined,
    retry: false,
  });

  if (editedAt === undefined || subject === undefined || pullRequest === undefined) {
    return undefined;
  }

  const answered = edits.data !== undefined && "edits" in edits.data ? edits.data.edits : undefined;
  const failed = edits.isError || (edits.data !== undefined && answered === undefined);
  const [newest, ...earlier] = (answered ?? []).map(versionOf);

  const read: EditHistoryRead =
    edits.isFetching || (!failed && answered === undefined)
      ? { state: EDIT_HISTORY_READ.READING }
      : answered === undefined
        ? { state: EDIT_HISTORY_READ.FAILED }
        : { state: EDIT_HISTORY_READ.READ, versions: earlier };

  const onOpen = () => {
    setOpened(true);

    if (failed) void edits.refetch();
  };

  return {
    by,
    renderAuthor,
    renderBody: renderEditHistoryMarkdown,
    current: newest ?? { text, writtenAt: editedAt },
    read,
    onOpen,
    onCopy: copyThroughShell,
  };
}
