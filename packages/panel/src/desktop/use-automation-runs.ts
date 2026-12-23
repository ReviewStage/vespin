import {
  AUTOMATION_CALL_FAILURE,
  AUTOMATION_FOLLOW,
  type AutomationFollow,
  type AutomationRunsDailyView,
  type AutomationRunView,
} from "@repo/features/automation-view";
import type {
  AutomationRunDailyAnswer,
  AutomationRunSummary,
  AutomationWorkspaceRun,
} from "@repo/features/automation-wire";
import type { DayRange } from "@repo/features/day-range";
import { ACT_KIND } from "@repo/host/acts";
import {
  queryOptions,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import {
  automationRunsQuery,
  automationsRetryMutation,
  automationWorkspaceRunsQuery,
} from "../live-reads.js";
import { QUERY_ROOT } from "../query-keys.js";

export type RunsRead =
  | {
      readonly runs: readonly AutomationRunSummary[];
      readonly starting?: ReadonlySet<string>;
    }
  | { readonly failed: true }
  | undefined;

const RUNS_FAILED = { failed: true } as const;

const UNANSWERED = { failure: AUTOMATION_CALL_FAILURE.UNANSWERED } as const;

const NO_RUNS: readonly AutomationRunSummary[] = [];

const RUNS_DAILY_FRESH_MS = 30_000;

function automationRunsDailyQuery(automationId: string, range: DayRange) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AUTOMATION_RUNS_DAILY, automationId, range.from, range.to],
    queryFn: (): Promise<AutomationRunsDailyView> =>
      askAct(ACT_KIND.AUTOMATIONS_RUNS_DAILY, {
        automationId,
        from: range.from,
        to: range.to,
      }),
    staleTime: RUNS_DAILY_FRESH_MS,
    retry: false,
    refetchOnWindowFocus: true,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === automationId ? previousData : undefined,
  });
}

export type RunsDailyRead =
  | { readonly answer: AutomationRunDailyAnswer }
  | { readonly failed: true }
  | undefined;

export function useAutomationRunsDaily(
  automationId: string | undefined,
  range: DayRange,
  latestRun?: AutomationRunSummary | undefined,
) {
  const queryClient = useQueryClient();

  const query = useQuery({
    ...automationRunsDailyQuery(automationId ?? "", range),
    enabled: automationId !== undefined,
  });

  const latestId = latestRun?.id;
  const latestStatus = latestRun?.status;
  const latestAgentStatus = latestRun?.agent?.status;

  const seen = useRef<{
    automationId: string | undefined;
    id: string | undefined;
    status: string | undefined;
    agentStatus: string | undefined;
  }>({
    automationId,
    id: latestId,
    status: latestStatus,
    agentStatus: latestAgentStatus,
  });

  useEffect(() => {
    const previous = seen.current;

    seen.current = {
      automationId,
      id: latestId,
      status: latestStatus,
      agentStatus: latestAgentStatus,
    };

    if (automationId === undefined || previous.automationId !== automationId) return;

    if (
      previous.id !== latestId ||
      previous.status !== latestStatus ||
      previous.agentStatus !== latestAgentStatus
    ) {
      void queryClient.invalidateQueries({
        queryKey: [QUERY_ROOT.AUTOMATION_RUNS_DAILY, automationId],
      });
    }
  }, [automationId, latestId, latestStatus, latestAgentStatus, queryClient]);

  const data = query.data;
  const isError = query.isError;
  const refetch = query.refetch;

  const read = useMemo((): RunsDailyRead => {
    if (automationId === undefined) return undefined;

    if (data !== undefined) {
      return "failure" in data ? RUNS_FAILED : { answer: data };
    }

    return isError ? RUNS_FAILED : undefined;
  }, [automationId, data, isError]);

  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);

  return { read, retry };
}

function useRunsRead<Run>(
  kind: AutomationFollow["kind"],
  id: string | undefined,
  held: UseQueryResult<readonly Run[]>,
) {
  const { mutateAsync: retry } = useMutation(automationsRetryMutation());
  const rows = held.data;
  const failed = held.isError;

  const read = useMemo((): { readonly runs: readonly Run[] } | typeof RUNS_FAILED | undefined => {
    if (id === undefined) return undefined;

    if (rows !== undefined) return { runs: rows };

    return failed ? RUNS_FAILED : undefined;
  }, [id, rows, failed]);

  const reload = useCallback(
    (): Promise<void> =>
      id === undefined
        ? Promise.resolve()
        : retry({ kind, id }).then(
            () => undefined,
            () => undefined,
          ),
    [retry, kind, id],
  );

  return { read, reload };
}

export interface RunNowOptions {
  readonly payload?: string | undefined;
  readonly replayRunId?: string | undefined;
}

export function useAutomationRuns(automationId: string | undefined, workspaceId?: string) {
  const { mutateAsync: runAutomation } = useMutation(actMutation(ACT_KIND.AUTOMATIONS_RUN));

  const held = useRunsRead(
    AUTOMATION_FOLLOW.RUNS,
    automationId,
    useQuery(automationRunsQuery(automationId)),
  );

  const heldRead = held.read;

  const read = useMemo((): RunsRead => {
    if (heldRead === undefined || !("runs" in heldRead)) return heldRead;
    const keys = new Set(heldRead.runs.filter((run) => run.pending === true).map((run) => run.id));

    return keys.size === 0 ? heldRead : { runs: heldRead.runs, starting: keys };
  }, [heldRead]);

  const runNow = useCallback(
    (options?: RunNowOptions): Promise<AutomationRunView> => {
      if (automationId === undefined) return Promise.resolve(UNANSWERED);
      const idempotencyKey = crypto.randomUUID();

      return runAutomation({
        automationId,
        idempotencyKey,
        ...(options?.payload === undefined ? undefined : { payload: options.payload }),
        ...(options?.replayRunId === undefined ? undefined : { replayRunId: options.replayRunId }),
      }).catch((): AutomationRunView => UNANSWERED);
    },
    [runAutomation, automationId],
  );

  const drawn = heldRead !== undefined && "runs" in heldRead ? heldRead.runs : NO_RUNS;
  const older = useOlderRuns(automationId, workspaceId, drawn.at(-1)?.id);

  return {
    read,
    reload: held.reload,
    runNow,
    loadOlder: older.load,
    olderFailed: older.failed,
    retryOlder: older.retry,
  };
}

interface OlderRuns {
  readonly load: (() => void) | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

function useOlderRuns(
  automationId: string | undefined,
  workspaceId: string | undefined,
  oldest: string | undefined,
): OlderRuns {
  const { mutate, isPending } = useMutation(actMutation(ACT_KIND.AUTOMATIONS_RUNS_OLDER));
  const [stoppedAt, setStoppedAt] = useState<string | undefined>(undefined);
  const [failedAt, setFailedAt] = useState<string | undefined>(undefined);

  const stopped = oldest === undefined || oldest === stoppedAt;
  const failed = oldest !== undefined && oldest === failedAt;
  const paging = automationId !== undefined && workspaceId !== undefined && !stopped;

  const ask = useCallback(() => {
    if (automationId === undefined || workspaceId === undefined || isPending) return;
    setFailedAt(undefined);

    mutate(
      { automationId, workspaceId },
      {
        onSuccess: (answer) => {
          if ("failure" in answer) setFailedAt(oldest);
          else if (!answer.more) setStoppedAt(oldest);
        },
        onError: () => setFailedAt(oldest),
      },
    );
  }, [mutate, isPending, automationId, workspaceId, oldest]);

  return { load: paging && !failed ? ask : undefined, failed: paging && failed, retry: ask };
}

export type WorkspaceRunsRead =
  | { readonly runs: readonly AutomationWorkspaceRun[] }
  | { readonly failed: true }
  | undefined;

export function useWorkspaceRuns(workspaceId: string | undefined) {
  return useRunsRead(
    AUTOMATION_FOLLOW.WORKSPACE_RUNS,
    workspaceId,
    useQuery(automationWorkspaceRunsQuery(workspaceId)),
  );
}

export interface OlderWorkspaceRuns {
  readonly load: (() => void) | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useWorkspaceOlderRuns(
  workspaceId: string | undefined,
  read: WorkspaceRunsRead,
): OlderWorkspaceRuns {
  const { mutate, isPending } = useMutation(actMutation(ACT_KIND.AUTOMATIONS_WORKSPACE_RUNS_OLDER));
  const [stoppedAt, setStoppedAt] = useState<string | undefined>(undefined);
  const [failedAt, setFailedAt] = useState<string | undefined>(undefined);
  const on = workspaceId !== undefined;
  const oldest = read !== undefined && "runs" in read ? read.runs.at(-1)?.id : undefined;

  const failed = oldest !== undefined && oldest === failedAt;
  const stopped = oldest === undefined || oldest === stoppedAt;

  const ask = useCallback(() => {
    if (!on || workspaceId === undefined || isPending || stopped) return;

    mutate(
      { workspaceId },
      {
        onSuccess: (answer) => {
          if (!("more" in answer)) setFailedAt(oldest);
          else if (!answer.more) setStoppedAt(oldest);
        },
        onError: () => setFailedAt(oldest),
      },
    );
  }, [mutate, isPending, stopped, on, workspaceId, oldest]);

  const retry = useCallback(() => {
    setFailedAt(undefined);
    ask();
  }, [ask]);

  return { load: !on || stopped || failed ? undefined : ask, failed: on && failed, retry };
}
