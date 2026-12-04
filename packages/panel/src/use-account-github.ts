import type { GitHubConnection } from "@repo/features/github-connection-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { STATUS_TONE } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { actMutation } from "./act-mutations.js";
import type { GitHubConnectControl } from "./github-connect.js";
import { useMutationCalls } from "./mutation-calls.js";
import { useToast } from "./toast.js";
import { appStateQuery, selectFixtureStaged, selectListedTasks } from "./use-app-state.js";

const selectListedGitHub = (state: AppStateSnapshot): GitHubConnection | undefined =>
  selectListedTasks(state).github;

export function useAccountGitHub(): GitHubConnectControl {
  const connection = useQuery({ ...appStateQuery, select: selectListedGitHub }).data;
  const staged = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;
  const { mutateAsync: sendConnect } = useMutationCalls(actMutation(ACT_KIND.GITHUB_CONNECT));
  const { mutateAsync: sendDisconnect } = useMutationCalls(actMutation(ACT_KIND.GITHUB_DISCONNECT));
  const toast = useToast();

  return useMemo(() => {
    const ask = (
      kind: typeof ACT_KIND.GITHUB_CONNECT | typeof ACT_KIND.GITHUB_DISCONNECT,
    ): Promise<boolean> => {
      if (staged) return Promise.resolve(false);
      const send = kind === ACT_KIND.GITHUB_CONNECT ? sendConnect : sendDisconnect;

      return send().then(
        () => true,
        (refused: Error) => {
          toast({
            words: refused.message,
            tone: STATUS_TONE.DANGER,
            failure: { surface: FAILURE_SURFACE.GITHUB_ACCOUNT, act: kind, cause: refused },
          });

          return false;
        },
      );
    };

    return {
      connection,
      connect: () => ask(ACT_KIND.GITHUB_CONNECT),
      disconnect: () => ask(ACT_KIND.GITHUB_DISCONNECT),
    };
  }, [connection, staged, sendConnect, sendDisconnect, toast]);
}
