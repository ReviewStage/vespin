import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, noMatchWords, readFailedWords, TERM } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { type MenuRow as MenuRowChoice, RepositoryPicture, repositoryMenuRow } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import {
  repositoryListsQuery,
  repositoryListsRetryMutation,
  repositoryScope,
} from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { PickerRow } from "./picker-row.js";

const NONE_ROW = "none";

const WORDS = {
  DEFAULT_LABEL: "Default repository",
  NONE: "None",
  REPOSITORY_SEARCH: "Search repositories",
} as const;

function useRepositoryRows(workspaceId: string) {
  const pictures = useRepositoryPictures();
  const list = useQuery(repositoryListsQuery(workspaceId));
  const { mutate: retry } = useMutation(repositoryListsRetryMutation());
  const listed = list.data;

  const rows: readonly MenuRowChoice[] = useMemo(
    () => listed?.repositories.map((one) => repositoryMenuRow(one.fullName, pictures)) ?? [],
    [listed, pictures],
  );

  const failed = list.isError;

  const note = failed
    ? readFailedWords(TERM.REPOSITORY.many)
    : listed === undefined
      ? loadingWords(TERM.REPOSITORY.many)
      : undefined;

  return {
    read: failed ? () => retry(repositoryScope(workspaceId)) : () => undefined,
    note,
    pictures,
    rows,
  };
}

export function SlackDefaultRepositoryRow({
  workspaceId,
  chosen,
}: {
  workspaceId: string;
  chosen: string | undefined;
}): React.JSX.Element {
  const { mutateAsync: sendWorkspaceSlackBotRepository } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_REPOSITORY),
  );

  const repositories = useRepositoryRows(workspaceId);
  const [refusal, setRefusal] = useState<string>();
  const [saves, setSaves] = useState(0);

  const pick = (id: string) => {
    setRefusal(undefined);
    const repository = id === NONE_ROW ? null : id;
    sendWorkspaceSlackBotRepository({ workspaceId, repository }).then(
      () => setSaves((count) => count + 1),
      (refused: Error) => setRefusal(refused.message),
    );
  };

  return (
    <PickerRow
      label={WORDS.DEFAULT_LABEL}
      labelReplayUnmasked
      value={chosen ?? NONE_ROW}
      valueLabel={chosen ?? WORDS.NONE}
      valueReplayMasked={chosen !== undefined}
      valueIcon={
        chosen === undefined ? undefined : (
          <RepositoryPicture repository={chosen} pictures={repositories.pictures} />
        )
      }
      rows={[{ id: NONE_ROW, label: WORDS.NONE }, ...repositories.rows]}
      placeholder={WORDS.REPOSITORY_SEARCH}
      noMatch={noMatchWords(TERM.REPOSITORY)}
      note={repositories.note}
      onOpen={repositories.read}
      onPick={pick}
      saves={saves}
      error={refusedShown(refusal, FAILURE_SURFACE.WORKSPACE_SLACK_BOT_REPOSITORY)}
    />
  );
}
