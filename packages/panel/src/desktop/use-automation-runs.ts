import {
  AUTOMATION_CALL_FAILURE,
  AUTOMATION_FOLLOW,
  type AutomationFollow,
  type AutomationRunView,
} from "@repo/features/automation-view";
import {
  AUTOMATION_BOUNDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  type AutomationRunSummary,
  type AutomationWorkspaceRun,
} from "@repo/features/automation-wire";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import { type UseQueryResult, useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { actMutation } from "../act-mutations.js";
import {
  automationRunsQuery,
  automationsRetryMutation,
  automationWorkspaceRunsQuery,
} from "../live-reads.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";

/**
 * use-automation-runs.ts -- one automation's runs as its page's panel draws them, held while the page stands, and its Run now; and a workspace's runs as the Runs tab draws them.
 *
 * The runs are a read the host holds while a page holds it and a while
 * after (`automationRunsQuery`, `automationWorkspaceRunsQuery`), so a run's agent moving on, and the run a Run now
 * made, reach it without a clock here or a read after the press. A read
 * that fails once it has answered keeps the runs it held, as the list
 * does, and only a failure with nothing held yet is said as one.
 */

/** The runs as the panel draws them: read, failed, or not yet read. */
export type RunsRead =
  | {
      readonly runs: readonly AutomationRunSummary[];
      /** The runs a Run now still out is drawn as, by the press's key, which name no run the service holds, so nothing links to them. */
      readonly starting?: ReadonlySet<string>;
    }
  | { readonly failed: true }
  | undefined;

const RUNS_FAILED = { failed: true } as const;

const UNANSWERED = { failure: AUTOMATION_CALL_FAILURE.UNANSWERED } as const;

const NO_RUNS: readonly AutomationRunSummary[] = [];

/** The run a Run now still out is drawn as, queued, under the press's own key until the service answers. */
function startingRun(key: string, firedAt: number): AutomationRunSummary {
  return {
    id: key,
    firing: { kind: AUTOMATION_FIRING.MANUAL },
    status: AUTOMATION_RUN_STATUS.QUEUED,
    reason: null,
    agent: null,
    firedAt,
    settledAt: null,
  };
}

/** `read` as its newest page of runs alone, the very read where it holds no more. */
function withinPage(read: { readonly runs: readonly AutomationRunSummary[] }): {
  readonly runs: readonly AutomationRunSummary[];
} {
  return read.runs.length > AUTOMATION_BOUNDS.RUNS_PAGE
    ? { runs: read.runs.slice(0, AUTOMATION_BOUNDS.RUNS_PAGE) }
    : read;
}

/** A held read of runs as the panel draws them, none while it names nothing, with its Try again on the history `kind` names. */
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

  // Note that a Try again the port refuses settles as one that landed, since the read's own failure is what the panel draws.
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

/**
 * One automation's runs, none held before it exists, with its Run now.
 * With Instant surfaces on in `workspaceId`, a Run now is drawn at once as a
 * queued run atop the runs, until the service answers: the run it made then
 * stands in the read, and a refusal takes it back, its caller saying why.
 */
export function useAutomationRuns(automationId: string | undefined, workspaceId?: string) {
  const { mutateAsync: runAutomation } = useMutation(actMutation(ACT_KIND.AUTOMATIONS_RUN));
  const instant = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);
  const [starting, setStarting] = useState<readonly AutomationRunSummary[]>(NO_RUNS);

  const held = useRunsRead(
    AUTOMATION_FOLLOW.RUNS,
    automationId,
    useQuery(automationRunsQuery(automationId)),
  );

  // Note that older runs a page laid draw only while Instant surfaces is on, so turned off it draws no more than the newest page at once, as the host lets them go with the read's next answer.
  const heldRead = useMemo(
    () =>
      !instant && held.read !== undefined && "runs" in held.read
        ? withinPage(held.read)
        : held.read,
    [instant, held.read],
  );

  const read = useMemo((): RunsRead => {
    if (starting.length === 0) return heldRead;
    const keys = new Set(starting.map((run) => run.id));

    return heldRead !== undefined && "runs" in heldRead
      ? { runs: [...starting, ...heldRead.runs], starting: keys }
      : { runs: starting, starting: keys };
  }, [heldRead, starting]);

  /** Runs it now under a key of the press's own; the run it made is laid on the held runs as it lands. */
  const runNow = useCallback((): Promise<AutomationRunView> => {
    if (automationId === undefined) return Promise.resolve(UNANSWERED);
    const idempotencyKey = crypto.randomUUID();

    if (instant) setStarting((was) => [startingRun(idempotencyKey, Date.now()), ...was]);

    return runAutomation({ automationId, idempotencyKey })
      .catch((): AutomationRunView => UNANSWERED)
      .finally(() => {
        if (instant) setStarting((was) => was.filter((run) => run.id !== idempotencyKey));
      });
  }, [runAutomation, automationId, instant]);

  const drawn = heldRead !== undefined && "runs" in heldRead ? heldRead.runs : NO_RUNS;
  const older = useOlderRuns(automationId, instant ? workspaceId : undefined, drawn.at(-1)?.id);

  return {
    read,
    reload: held.reload,
    runNow,
    loadOlder: older.load,
    olderFailed: older.failed,
    retryOlder: older.retry,
  };
}

/** The door to an automation's older runs: asks one page, none where it pages nothing, and where the last ask failed, that failure with its retry. */
interface OlderRuns {
  readonly load: (() => void) | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

/**
 * The door that reads an automation's runs older than those drawn, laid on
 * its held runs by the host (`automations.runsOlder`), one page out at a
 * time; none unless Instant surfaces is on in `workspaceId`, so a page drawn
 * without it pages nothing. Note that once the host says no older run
 * stands it stops at the oldest run drawn, so a foot left near asks nothing
 * more until another run is drawn oldest. A page the host could not read
 * stops it there too, and says so (`failed`) until a retry reads it again,
 * so a foot left near does not ask a failing page over and over. Paging is
 * Instant surfaces', so the failure row is too, and a page drawn without it
 * says nothing, as before.
 */
function useOlderRuns(
  automationId: string | undefined,
  workspaceId: string | undefined,
  oldest: string | undefined,
): OlderRuns {
  const { mutate, isPending } = useMutation(actMutation(ACT_KIND.AUTOMATIONS_RUNS_OLDER));
  const [stoppedAt, setStoppedAt] = useState<string | undefined>(undefined);
  const [failedAt, setFailedAt] = useState<string | undefined>(undefined);

  // Note that paging turned off lets go of where it stopped, so turned on again it pages from the runs drawn, whatever stopped it before.
  if (workspaceId === undefined && (stoppedAt !== undefined || failedAt !== undefined)) {
    setStoppedAt(undefined);
    setFailedAt(undefined);
  }

  // Note that runs drawn while none is held, a Run now's alone, page nothing, as no page of the history stands under them.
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
          // Note that a page the host could not read answers as a result, not a rejection, and is a failure to retry, never the history's start.
          if ("failure" in answer) setFailedAt(oldest);
          else if (!answer.more) setStoppedAt(oldest);
        },
        onError: () => setFailedAt(oldest),
      },
    );
  }, [mutate, isPending, automationId, workspaceId, oldest]);

  return { load: paging && !failed ? ask : undefined, failed: paging && failed, retry: ask };
}

/** A workspace's runs as the Runs tab draws them: read, failed, or not yet read. */
export type WorkspaceRunsRead =
  | { readonly runs: readonly AutomationWorkspaceRun[] }
  | { readonly failed: true }
  | undefined;

/** Every run of a workspace's automations the account reads, held while the Runs tab stands, with Try again. */
export function useWorkspaceRuns(workspaceId: string | undefined) {
  const { read, reload } = useRunsRead(
    AUTOMATION_FOLLOW.WORKSPACE_RUNS,
    workspaceId,
    useQuery(automationWorkspaceRunsQuery(workspaceId)),
  );

  return { read: read satisfies WorkspaceRunsRead, reload };
}
