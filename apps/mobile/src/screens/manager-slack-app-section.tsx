import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import {
  SLACK_HANDLE_TOO_LONG_WORDS,
  SLACK_MANAGER_APP_WORDS,
  type SlackManagerAppRenamed,
  slackManagerAppRenameRefusal,
  slackManagerAppStandingOf,
  slackTokenFailureOf,
} from "@repo/features/slack-manager-app-view";
import {
  SLACK_MANAGER_APP_ROW_STATE,
  SLACK_MANAGER_HANDLE_MAX_CHARS,
} from "@repo/features/slack-manager-app-wire";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId, selectWorkspaces } from "@repo/host/app-state-reads";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  ActionRow,
  askForName,
  BUZZ,
  FailedReadRow,
  FOOTER_TONE,
  GLYPH,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  TRY_AGAIN_WORDS,
  useAsyncAction,
  ValueRow,
} from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { openInSafari } from "../open-link.js";
import { heldNote } from "../refusal-place.js";
import { useWrite } from "../use-write.js";

const WORDS = {
  RENAME: "Rename",
  RENAMING: "Renaming…",
  TOKENS: "Slack settings",
} as const;

class SlackAppsUnread extends Error {}

export function ManagerSlackAppSection({
  workspaceId,
  agentId,
}: {
  readonly workspaceId: string;
  readonly agentId: string;
}) {
  const acts = useHostActs();
  const client = useQueryClient();
  const write = useWrite();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const renaming = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [needsTokens, setNeedsTokens] = useState(false);
  const [held] = useState(() => heldNote(setNote));
  useEffect(() => {
    held.hold();

    return held.letGo;
  }, [held]);

  const key = [ACT_KIND.SLACK_MANAGER_APP_LIST, workspaceId, accountId ?? ""] as const;

  const read = useQuery({
    queryKey: key,
    queryFn: async () => {
      const answer = await acts[ACT_KIND.SLACK_MANAGER_APP_LIST]({ workspaceId });

      if ("failure" in answer) throw new SlackAppsUnread(answer.failure);

      return answer;
    },
    enabled: accountId !== undefined,
    retry: false,
  });

  if (read.isError) {
    return (
      <ListSection
        title={SLACK_MANAGER_APP_WORDS.LABEL}
        footer={note}
        footerTone={FOOTER_TONE.FAILURE}
      >
        <FailedReadRow
          label={SLACK_MANAGER_APP_WORDS.READ_FAILED}
          act={TRY_AGAIN_WORDS}
          onPress={() => void read.refetch()}
        />
      </ListSection>
    );
  }

  const standing = slackManagerAppStandingOf(read.data, agentId);
  const handle = standing?.handle;

  if (standing === undefined || handle === undefined) return null;

  const rename = (picked: string) => {
    if (picked.length > SLACK_MANAGER_HANDLE_MAX_CHARS) {
      setNote(SLACK_HANDLE_TOO_LONG_WORDS);

      return;
    }

    setNote(undefined);
    setNeedsTokens(false);
    void renaming.run(() =>
      write<SlackManagerAppRenamed>(
        () => acts[ACT_KIND.SLACK_MANAGER_APP_RENAME]({ workspaceId, agentId, handle: picked }),
        {
          refused: slackManagerAppRenameRefusal,
          unanswered: SLACK_MANAGER_APP_WORDS.RENAME_FAILED,
          went: BUZZ.SUCCESS,
          inPlace: (words, noticed, failure) => {
            setNeedsTokens(slackTokenFailureOf(failure.answer) !== undefined);

            return held.inPlace(words, noticed, failure);
          },
        },
      ).then(() => client.invalidateQueries({ queryKey: key })),
    );
  };

  const openSlackSettings = () =>
    openInSafari(
      linkOf(
        {
          kind: LINK_DESTINATION.SETTINGS,
          page: SETTINGS_VIEW.CONNECTED_ACCOUNTS,
          sub: INTEGRATION_PROVIDER.SLACK,
        },
        linkWorkspaceStep(workspaceId, workspaces),
      ),
    );

  return (
    <ListSection
      title={SLACK_MANAGER_APP_WORDS.LABEL}
      footer={note}
      footerTone={FOOTER_TONE.FAILURE}
    >
      <ValueRow
        label={
          standing.state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED
            ? SLACK_MANAGER_APP_WORDS.INSTALLED_AS
            : SLACK_MANAGER_APP_WORDS.CREATED_AS
        }
        value={handle}
      />
      <ActionRow
        label={renaming.running ? WORDS.RENAMING : WORDS.RENAME}
        symbol={GLYPH.RENAME}
        disabled={renaming.running}
        onPress={() =>
          askForName({
            title: SLACK_MANAGER_APP_WORDS.RENAME_TITLE,
            act: WORDS.RENAME,
            name: handle,
            onName: rename,
          })
        }
      />
      {needsTokens ? (
        <PushRow label={WORDS.TOKENS} goes={PUSH_ROW_GOES.OUT} onPress={openSlackSettings} />
      ) : null}
    </ListSection>
  );
}
