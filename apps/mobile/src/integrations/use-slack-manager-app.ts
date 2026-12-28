import {
  SLACK_HANDLE_TOO_LONG_WORDS,
  SLACK_MANAGER_APP_WORDS,
  type SlackManagerAppRenamed,
  slackManagerAppRenameRefusal,
  slackTokenFailureOf,
} from "@repo/features/slack-manager-app-view";
import { SLACK_MANAGER_HANDLE_MAX_CHARS } from "@repo/features/slack-manager-app-wire";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import { askForName, BUZZ, useAsyncAction } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";
import { heldNote } from "../refusal-place.js";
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

export function useSlackManagerAppRename(workspaceId: string, agentId: string) {
  const acts = useHostActs();
  const write = useWrite();
  const reread = useRereadSlackManagerApps(workspaceId);
  const renaming = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [needsTokens, setNeedsTokens] = useState(false);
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
      ).then(reread),
    );
  };

  return {
    note,
    needsTokens,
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
