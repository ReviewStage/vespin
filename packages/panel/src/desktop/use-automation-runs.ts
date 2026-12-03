import {
  AUTOMATION_CALL_FAILURE,
  AUTOMATION_FOLLOW,
  type AutomationFollow,
  type AutomationRunView,
} from "@repo/features/automation-view";
import {
  AUTOMATION_BOUNDS,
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

/** `read` as its newest page of runs alone, `size` long, the very read where it holds no more. */
function withinPage<Run>(
  read: { readonly runs: readonly Run[] },
  size: number = AUTOMATION_BOUNDS.RUNS_PAGE,
): { readonly runs: readonly Run[] } {
  return read.runs.length > size ? { runs: read.runs.slice(0, size) } : read;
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
 * With Instant surfaces on in `workspaceId`, the host draws a Run now at
 * once as a queued run atop the runs under the press's key, as it draws it
 * on the automation's row, until the service answers: the run it made then
 * stands in its place, and a refusal takes it back, its caller saying why.
 */
export function useAutomationRuns(automationId: string | undefined, workspaceId?: string) {
  const { mutateAsync: runAutomation } = useMutation(actMutation(ACT_KIND.AUTOMATIONS_RUN));
  const instant = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);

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

  // Note that a Run now's run, whoever pressed it, names no run the service holds until it answers, so the host marks it pending and it links nowhere.
  const read = useMemo((): RunsRead => {
    if (heldRead === undefined || !("runs" in heldRead)) return heldRead;
    const keys = new Set(heldRead.runs.filter((run) => run.pending === true).map((run) => run.id));

    return keys.size === 0 ? heldRead : { runs: heldRead.runs, starting: keys };
  }, [heldRead]);

  /** Runs it now under a key of the press's own; the run it made is laid on the held runs as it lands. */
  const runNow = useCallback((): Promise<AutomationRunView> => {
    if (automationId === undefined) return Promise.resolve(UNANSWERED);
    const idempotencyKey = crypto.randomUUID();

    return runAutomation({ automationId, idempotencyKey }).catch(
      (): AutomationRunView => UNANSWERED,
    );
  }, [runAutomation, automationId]);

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

/**
 * Every run of a workspace's automations the account reads, held while the
 * Runs tab stands, with Try again. Note that older runs a page laid draw only
 * while Instant surfaces is on in the workspace, so turned off it draws no
 * more than the newest page at once, as the host lets them go with the
 * read's next answer.
 */
export function useWorkspaceRuns(workspaceId: string | undefined) {
  const instant = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);

  const { read: held, reload } = useRunsRead(
    AUTOMATION_FOLLOW.WORKSPACE_RUNS,
    workspaceId,
    useQuery(automationWorkspaceRunsQuery(workspaceId)),
  );

  const read = useMemo(
    (): WorkspaceRunsRead =>
      !instant && held !== undefined && "runs" in held
        ? withinPage(held, AUTOMATION_BOUNDS.WORKSPACE_RUNS_PAGE)
        : held,
    [instant, held],
  );

  return { read, reload };
}

/** The door that reads a workspace's runs older than those drawn, and where its last ask stands. */
export interface OlderWorkspaceRuns {
  /** Asks the next page; none where nothing older stands, the last ask failed, one is out, or Instant surfaces is off. */
  readonly load: (() => void) | undefined;
  /** Whether the last ask, below the oldest run drawn, failed, so its Retry stands where the next page would. */
  readonly failed: boolean;
  /** Asks the page that failed again, as Retry does. */
  readonly retry: () => void;
}

/**
 * The door that reads a workspace's runs older than those drawn, laid on its
 * held runs by the host (`automations.workspaceRunsOlder`), one page out at a
 * time, with Instant surfaces on in `workspaceId`, as an automation's own are
 * (`useOlderRuns`). Note that where the host says no older run stands, it
 * stops at the oldest run drawn, and where the page was not read, it says so
 * there with a Retry, so a foot left near asks nothing more until another
 * run is drawn oldest or the reader asks again.
 */
export function useWorkspaceOlderRuns(
  workspaceId: string | undefined,
  read: WorkspaceRunsRead,
): OlderWorkspaceRuns {
  const instant = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);
  const { mutate, isPending } = useMutation(actMutation(ACT_KIND.AUTOMATIONS_WORKSPACE_RUNS_OLDER));
  const [stoppedAt, setStoppedAt] = useState<string | undefined>(undefined);
  const [failedAt, setFailedAt] = useState<string | undefined>(undefined);
  const on = instant && workspaceId !== undefined;
  const oldest = read !== undefined && "runs" in read ? read.runs.at(-1)?.id : undefined;

  // Note that paging turned off lets go of where it stopped or failed, so turned on again it pages from the runs drawn.
  if (!on && (stoppedAt !== undefined || failedAt !== undefined)) {
    setStoppedAt(undefined);
    setFailedAt(undefined);
  }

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
