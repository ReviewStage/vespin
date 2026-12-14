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
import type { ActPortClient } from "@repo/host/contract";
import { heldValue } from "@repo/host/held-read";
import { BUZZ } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { useWrite } from "../use-write.js";
import { useFollowedAgent } from "./use-agent.js";

const QUERY_ROOT = {
  SHELLS: "agent-shells",
} as const;

export const RUN_PRESS = {
  RUN: "run",
  STOP: "stop",
} as const;

type RunPress = (typeof RUN_PRESS)[keyof typeof RUN_PRESS];

type ShellsRead = Awaited<ReturnType<ActPortClient[typeof ACT_KIND.TERMINAL_LIST]>>;

function shellsOf(read: ShellsRead | undefined): TerminalsAnswer | undefined {
  return read !== undefined && "terminals" in read ? read : undefined;
}

export interface OfferedRunAction {
  readonly action: RunAction;
  readonly runs: boolean;
  readonly pending: RunPress | undefined;
  readonly onPress: () => void;
}

const NO_RUN_ACTIONS: readonly OfferedRunAction[] = [];

function selectNothing(): undefined {
  return undefined;
}

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

export function useAgentRun(agentId: string | undefined): readonly OfferedRunAction[] {
  const acts = useHostActs();
  const write = useWrite();
  const queries = useQueryClient();
  const focused = useRef(false);
  const agent = useFollowedAgent(agentId);
  const workspaceId = agent?.workspaceId;

  const { data: accountId } = useQuery({
    ...appStateQuery,
    enabled: agentId !== undefined,
    select: agentId === undefined ? selectNothing : selectAccountId,
  });

  const asks =
    agentId !== undefined &&
    agent !== undefined &&
    workspaceId !== undefined &&
    runActionsAsked({ machine: agent.machine, repository: agent.repository });

  const heldId = asks ? workspaceId : undefined;

  useLiveFollow(heldId, (id) => acts[ACT_KIND.WORKSPACE_SANDBOX_SETUP_FOLLOW]({ workspaceId: id }));

  const setup = heldValue(
    useHeld(
      useCallback(
        (state: AppStateSnapshot) =>
          heldId === undefined ? undefined : state[LIVE_READ.WORKSPACE_SANDBOX_SETUP][heldId],
        [heldId],
      ),
    ),
  );

  const actions = asks
    ? runActionsIn(
        repositoryRunActions(setup?.runActions, agent?.repository),
        RUN_ACTION_PLACE.CLOUD,
      )
    : [];

  const offered = actions.length > 0;
  const shellsKey = [QUERY_ROOT.SHELLS, accountId, agentId];
  const pressing = useRef(new Set<string>());

  const [pendingPresses, setPendingPresses] = useState<ReadonlyMap<string, RunPress>>(
    () => new Map(),
  );

  const settlePending = (actionId: string) =>
    setPendingPresses((now) => {
      if (!now.has(actionId)) return now;
      const next = new Map(now);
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
    queryFn: () => acts[ACT_KIND.TERMINAL_LIST]({ agentId: agentId ?? "" }),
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

  const run = (action: RunAction, sandboxIsStopped: boolean) => {
    const id = agentId ?? "";

    return write(
      async () => {
        if (sandboxIsStopped)
          await acts[ACT_KIND.TERMINAL_RESUME]({ agentId: id }).catch(() => undefined);

        return acts[ACT_KIND.AGENTS_RUN_ACTION]({ agentId: id, actionId: action.id }).then(
          async (answer) => {
            const reread = queries.invalidateQueries({ queryKey: shellsKey });

            if ("terminal" in answer) await reread;

            return answer;
          },
          (cause: unknown) => {
            void queries.invalidateQueries({ queryKey: shellsKey });

            throw cause;
          },
        );
      },
      {
        refused: (answer) => ("terminal" in answer ? undefined : RUN_ACTION_WORDS.NOT_RUN),
        unanswered: RUN_ACTION_WORDS.NOT_RUN,
        went: BUZZ.SUCCESS,
      },
    );
  };

  const stop = (action: RunAction) => {
    const id = agentId ?? "";

    return write(
      () =>
        acts[ACT_KIND.AGENTS_RUN_ACTION_STOP]({ agentId: id, actionId: action.id }).then(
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
  };

  const pressFromRead = async (action: RunAction): Promise<boolean> => {
    const id = agentId ?? "";

    const read = shellsOf(
      await queries
        .fetchQuery({
          queryKey: shellsKey,
          queryFn: () => acts[ACT_KIND.TERMINAL_LIST]({ agentId: id }),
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

      setPendingPresses((now) =>
        new Map(now).set(action.id, runs ? RUN_PRESS.STOP : RUN_PRESS.RUN),
      );

      const press =
        shells === undefined ? pressFromRead(action) : runs ? stop(action) : run(action, stopped);

      void press.finally(() => {
        pressing.current.delete(action.id);
        settlePending(action.id);
      });
    };

    return { action, runs, pending: pendingPresses.get(action.id), onPress };
  };

  return actions.length === 0 ? NO_RUN_ACTIONS : actions.map(offer);
}
