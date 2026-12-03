import { signedInAccountId } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  RUN_ACTION_WORDS,
  repositoryRunActions,
  runActionsAsked,
  runningActions,
  SHELLS_LOOK_EVERY_MS,
  sandboxStopped,
} from "@repo/features/run-actions-model";
import type { TerminalsAnswer } from "@repo/features/terminal-wire";
import {
  RUN_ACTION_PLACE,
  type RunAction,
  runActionsIn,
} from "@repo/features/workspace-sandbox-setup-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectWorkspaceExperiment } from "@repo/host/app-state-reads";
import type { ActPortClient } from "@repo/host/contract";
import { heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import { BUZZ } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { useWrite } from "../use-write.js";
import { useFollowedAgent } from "./use-agent.js";

const QUERY_ROOT = {
  SETUP: "workspace-sandbox-setup",
  SHELLS: "agent-shells",
} as const;

type ShellsRead = Awaited<ReturnType<ActPortClient[typeof ACT_KIND.TERMINAL_LIST]>>;

function shellsOf(read: ShellsRead | undefined): TerminalsAnswer | undefined {
  return read !== undefined && "terminals" in read ? read : undefined;
}

export interface OfferedRunAction {
  readonly action: RunAction;
  readonly runs: boolean;
  /** Whether its Run or Stop is under way, which its answer settles or a refusal takes back; never under `main`'s behavior, outside Instant surfaces. */
  readonly pending: boolean;
  readonly onPress: () => void;
}

export function useAgentRun(agentId: string): readonly OfferedRunAction[] {
  const acts = useHostActs();
  const write = useWrite();
  const queries = useQueryClient();
  const focused = useRef(false);
  const agent = useFollowedAgent(agentId);
  const workspaceId = agent?.workspaceId;

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const asks =
    agent !== undefined &&
    workspaceId !== undefined &&
    runActionsAsked({ machine: agent.machine, repository: agent.repository });

  // Note that under Instant surfaces the setup is the host's held read, as the panel's run actions button reads it: drawn at once from what the phone kept, and asked again as a teammate saves it.
  const experimentSelect = useMemo(
    () => selectWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES),
    [workspaceId],
  );

  const { data: instant = false } = useQuery({ ...appStateQuery, select: experimentSelect });
  const heldId = asks && instant ? workspaceId : undefined;

  useLiveFollow(heldId, (id) => acts[ACT_KIND.WORKSPACE_SANDBOX_SETUP_FOLLOW]({ workspaceId: id }));

  const held = heldValue(
    useHeld(
      useCallback(
        (state: AppStateSnapshot) =>
          heldId === undefined ? undefined : state[LIVE_READ.WORKSPACE_SANDBOX_SETUP][heldId],
        [heldId],
      ),
    ),
  );

  const { data: asked } = useQuery({
    queryKey: [QUERY_ROOT.SETUP, accountId, workspaceId],
    enabled: asks && !instant,
    queryFn: () => acts[ACT_KIND.WORKSPACE_SANDBOX_SETUP_READ]({ workspaceId: workspaceId ?? "" }),
  });

  const setup = instant ? held : asked;

  const actions = asks
    ? runActionsIn(
        repositoryRunActions(setup?.runActions, agent?.repository),
        RUN_ACTION_PLACE.CLOUD,
      )
    : [];

  const offered = actions.length > 0;
  const shellsKey = [QUERY_ROOT.SHELLS, accountId, agentId];
  const pressing = useRef(new Set<string>());
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());

  const settlePending = (actionId: string) =>
    setPendingIds((now) => {
      if (!now.has(actionId)) return now;
      const next = new Set(now);
      next.delete(actionId);

      return next;
    });

  const { data: shellsRead, refetch: refetchShells } = useQuery({
    queryKey: shellsKey,
    enabled: offered,
    refetchInterval: (query) => {
      const read = shellsOf(query.state.data);

      return offered &&
        focused.current &&
        (read === undefined || query.state.status === "error" || runningActions(read).size > 0)
        ? SHELLS_LOOK_EVERY_MS
        : false;
    },
    retry: false,
    queryFn: () => acts[ACT_KIND.TERMINAL_LIST]({ agentId }),
  });

  const shells = shellsOf(shellsRead);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;

      if (offered) void refetchShells();

      return () => {
        focused.current = false;
      };
    }, [offered, refetchShells]),
  );
  const running = runningActions(shells);
  const stopped = sandboxStopped(shells);

  const run = (action: RunAction, sandboxIsStopped: boolean) =>
    write(
      async () => {
        if (sandboxIsStopped)
          await acts[ACT_KIND.TERMINAL_RESUME]({ agentId }).catch(() => undefined);

        return acts[ACT_KIND.AGENTS_RUN_ACTION]({ agentId, actionId: action.id }).finally(() =>
          queries.invalidateQueries({ queryKey: shellsKey }),
        );
      },
      {
        refused: (answer) => ("terminal" in answer ? undefined : RUN_ACTION_WORDS.NOT_RUN),
        unanswered: RUN_ACTION_WORDS.NOT_RUN,
        went: BUZZ.SUCCESS,
      },
    );

  const stop = (action: RunAction) =>
    write(
      () =>
        acts[ACT_KIND.AGENTS_RUN_ACTION_STOP]({ agentId, actionId: action.id }).then(
          async (answer) => {
            if ("terminals" in answer) {
              await queries.cancelQueries({ queryKey: shellsKey });
              queries.setQueryData(shellsKey, answer);
            }

            return answer;
          },
        ),
      {
        refused: (answer) => ("terminals" in answer ? undefined : RUN_ACTION_WORDS.NOT_STOPPED),
        unanswered: RUN_ACTION_WORDS.NOT_STOPPED,
        retry: true,
        went: BUZZ.SUCCESS,
      },
    );

  // Note that a Run pressed before the shells were first read reads them first, so it resumes a stopped sandbox, and runs nothing for an action already running, which the read now draws as running, rather than guessing from nothing.
  const pressFromRead = async (action: RunAction): Promise<boolean> => {
    const read = shellsOf(
      await queries
        .fetchQuery({
          queryKey: shellsKey,
          queryFn: () => acts[ACT_KIND.TERMINAL_LIST]({ agentId }),
        })
        .catch(() => undefined),
    );

    return runningActions(read).has(action.id) ? true : run(action, sandboxStopped(read));
  };

  const offer = (action: RunAction): OfferedRunAction => {
    const runs = running.has(action.id);

    const onPress = () => {
      if (pressing.current.has(action.id)) return;
      pressing.current.add(action.id);

      // Note that the press stands pending until its write settles: a Run's once its shells are read again, a Stop's once its answer's shells are laid down, and either at once on a refusal, so the row says how it stands with no gap between.
      if (instant) setPendingIds((now) => new Set(now).add(action.id));

      const press =
        instant && shells === undefined
          ? pressFromRead(action)
          : runs
            ? stop(action)
            : run(action, stopped);

      void press.finally(() => {
        pressing.current.delete(action.id);
        settlePending(action.id);
      });
    };

    return { action, runs, pending: instant && pendingIds.has(action.id), onPress };
  };

  // Note that under Instant surfaces the actions are drawn from the held setup at once, each read as not running, and the polled shells lay how each runs over them as they answer.
  if (instant) return actions.map(offer);

  return shells === undefined ? [] : actions.map(offer);
}
