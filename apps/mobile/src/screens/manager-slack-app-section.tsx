import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import {
  SLACK_HANDLE_TOO_LONG_WORDS,
  SLACK_MANAGER_APP_WORDS,
  type SlackManagerAppRenamed,
  type SlackTokenFailure,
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
import { selectAccountId } from "@repo/host/app-state-reads";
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
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { useHostActs } from "../host/host-provider.js";
import { useAppState, useWorkspaces } from "../host/use-app-state.js";
import { heldNote } from "../refusal-place.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { useWrite } from "../use-write.js";

export const RENAME_SLACK_APP = "Rename";

class SlackAppsUnread extends Error {}

function slackManagerAppsKey(workspaceId: string) {
  return [ACT_KIND.SLACK_MANAGER_APP_LIST, workspaceId] as const;
}

export function useSlackManagerApps(workspaceId: string) {
  const acts = useHostActs();
  const accountId = useAppState(selectAccountId);

  return useQuery({
    queryKey: [...slackManagerAppsKey(workspaceId), accountId ?? ""],
    queryFn: async () => {
      const answer = await acts[ACT_KIND.SLACK_MANAGER_APP_LIST]({ workspaceId });

      if ("failure" in answer) throw new SlackAppsUnread(answer.failure);

      return answer;
    },
    enabled: accountId !== undefined,
    retry: false,
    refetchOnWindowFocus: "always",
  });
}

export function useRereadSlackManagerApps(workspaceId: string): () => Promise<void> {
  const client = useQueryClient();

  return () => client.invalidateQueries({ queryKey: slackManagerAppsKey(workspaceId) });
}

export function useSlackManagerAppRename(
  workspaceId: string,
  agentId: string,
  onTokenFailure: (failure: SlackTokenFailure) => void,
) {
  const acts = useHostActs();
  const write = useWrite();
  const reread = useRereadSlackManagerApps(workspaceId);
  const renaming = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [held] = useState(() => heldNote(setNote));
  useEffect(() => {
    held.hold();

    return held.letGo;
  }, [held]);

  const rename = (picked: string) => {
    if (picked.length > SLACK_MANAGER_HANDLE_MAX_CHARS) {
      setNote(SLACK_HANDLE_TOO_LONG_WORDS);

      return;
    }

    setNote(undefined);
    void renaming.run(() =>
      write<SlackManagerAppRenamed>(
        () => acts[ACT_KIND.SLACK_MANAGER_APP_RENAME]({ workspaceId, agentId, handle: picked }),
        {
          refused: slackManagerAppRenameRefusal,
          unanswered: SLACK_MANAGER_APP_WORDS.RENAME_FAILED,
          went: BUZZ.SUCCESS,
          inPlace: (words, noticed, failure) => {
            const tokenFailure = slackTokenFailureOf(failure.answer);

            if (tokenFailure !== undefined) onTokenFailure(tokenFailure);

            return held.inPlace(words, noticed, failure);
          },
        },
      ).then(reread),
    );
  };

  return {
    note,
    running: renaming.running,
    ask: (handle: string) =>
      askForName({
        title: SLACK_MANAGER_APP_WORDS.RENAME_TITLE,
        act: RENAME_SLACK_APP,
        name: handle,
        onName: rename,
      }),
  };
}

const WORDS = {
  RENAMING: "Renaming…",
  TOKENS: "Slack settings",
} as const;

export function ManagerSlackAppSection({
  workspaceId,
  agentId,
}: {
  readonly workspaceId: string;
  readonly agentId: string;
}) {
  const router = useRouter();
  const { choose } = useChosenWorkspace(useWorkspaces());
  const read = useSlackManagerApps(workspaceId);
  const [tokenFailure, setTokenFailure] = useState<SlackTokenFailure | undefined>(undefined);
  const rename = useSlackManagerAppRename(workspaceId, agentId, setTokenFailure);

  if (read.isError) {
    return (
      <ListSection
        title={SLACK_MANAGER_APP_WORDS.LABEL}
        footer={rename.note}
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

  const openSlackSettings = () => {
    choose(workspaceId);
    router.push(
      {
        pathname: SETTINGS_ROUTE.INTEGRATION,
        params: { provider: INTEGRATION_PROVIDER.SLACK, tokens: tokenFailure },
      },
      { withAnchor: true },
    );
  };

  return (
    <ListSection
      title={SLACK_MANAGER_APP_WORDS.LABEL}
      footer={rename.note}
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
        label={rename.running ? WORDS.RENAMING : RENAME_SLACK_APP}
        symbol={GLYPH.RENAME}
        disabled={rename.running}
        onPress={() => {
          setTokenFailure(undefined);
          rename.ask(handle);
        }}
      />
      {tokenFailure !== undefined ? (
        <PushRow label={WORDS.TOKENS} goes={PUSH_ROW_GOES.PAGE} onPress={openSlackSettings} />
      ) : null}
    </ListSection>
  );
}
