/**
 * sandbox-writes.ts -- a workspace's sandbox setup and size writes drawn at once over the reads the host fetches of them: the install script and a repository's setup script saved or removed, a repository's run actions saved, and the size chosen.
 *
 * Each read is fetched whole by the workspace (`heldFetch`) and stands
 * beside the pool by its key (`besidePoolByKey`), so each write here is
 * drawn over that workspace's answer the moment it is asked, stands until
 * the service answers, and is taken back where the service refused it,
 * its caller hearing the refusal as it did before. The service answers
 * each with the setup or the size as it then stands, which the send lays
 * on the read before the write stands down (`answered`). A run action new
 * to its list names no id yet, so it is drawn only once the service has
 * named it: a list drawn with an id the host minted would be saved back
 * whole by the next edit with an id the service never made, and run from
 * the Run menu by it.
 */

import type { WorkspaceCallResult } from "@repo/features";
import type { SandboxVcpus } from "@repo/features/sandbox-size";
import type {
  RepositoryRunActions,
  RunAction,
  RunActionPut,
  WorkspaceSandboxSetupAnswer,
} from "@repo/features/workspace-sandbox-setup-wire";
import type { WorkspaceSandboxSizeAnswer } from "@repo/features/workspace-sandbox-size-wire";
import type { Refused, Written } from "@repo/sync";
import { Effect } from "effect";
import {
  type FetchedChange,
  type KeyedChange,
  type KeyedFetchedKind,
  type KeyedFetchedWrite,
  keyedFetchedKind,
} from "./fetch-beside.js";

/** A workspace's sandbox setup, as its fetched read stands beside the pool by the workspace. */
export const SANDBOX_SETUP_KIND = keyedFetchedKind<WorkspaceSandboxSetupAnswer>();

/** A workspace's sandbox size, as its fetched read stands beside the pool by the workspace. */
export const SANDBOX_SIZE_KIND = keyedFetchedKind<WorkspaceSandboxSizeAnswer>();

/** A sandbox write as it is asked: the workspace it writes and what it names. */
interface SandboxWrite {
  readonly workspaceId: string;
}

/** The install script saved, an empty one removing it. */
export interface InstallScriptPut extends SandboxWrite {
  readonly script: string;
}

/** A repository's setup script saved, an empty one removing it. */
export interface RepositorySetupPut extends SandboxWrite {
  readonly repository: string;
  readonly script: string;
}

/** A repository's whole list of run actions saved, an empty one removing it. */
export interface RunActionsPut extends SandboxWrite {
  readonly repository: string;
  readonly actions: readonly RunActionPut[];
}

/** The size chosen. */
export interface SandboxSizePut extends SandboxWrite {
  readonly vcpus: SandboxVcpus;
}

/** What a sandbox write's send answers: the service's answer, laid on the read already, or why it refused. */
export type SandboxWritten<Answer> = WorkspaceCallResult<Answer>;

/** Whether a script saved removes it, as the service reads one of nothing but blanks. */
function removes(script: string): boolean {
  return script.trim().length === 0;
}

/** Whether two repository names are one, as GitHub reads names whatever their case. */
function sameRepository(one: string, other: string): boolean {
  return one.toLowerCase() === other.toLowerCase();
}

/** `rows` in the order of their repositories' names, as the service lists them. */
function byName<Row extends { readonly repository: string }>(rows: readonly Row[]): Row[] {
  return [...rows].sort((one, other) => {
    const [a, b] = [one.repository.toLowerCase(), other.repository.toLowerCase()];

    return a < b ? -1 : a > b ? 1 : 0;
  });
}

/** The install script as `put` leaves it, saved at `at`, its last run kept, since it still says how the script as saved before ran. */
function installOver(
  put: InstallScriptPut,
  at: number,
): FetchedChange<WorkspaceSandboxSetupAnswer> {
  return (setup) => ({
    ...setup,
    install: removes(put.script)
      ? null
      : {
          ...(setup.install?.lastRun === undefined
            ? undefined
            : { lastRun: setup.install.lastRun }),
          script: put.script,
          updatedAt: at,
        },
  });
}

/** The repository's setup script as `put` leaves it, saved at `at`. */
function setupOver(
  put: RepositorySetupPut,
  at: number,
): FetchedChange<WorkspaceSandboxSetupAnswer> {
  return (setup) => {
    const was = setup.setups.find((each) => sameRepository(each.repository, put.repository));
    const others = setup.setups.filter((each) => each !== was);

    if (removes(put.script)) return { ...setup, setups: others };

    return {
      ...setup,
      setups: byName([
        ...others,
        {
          ...(was?.lastRun === undefined ? undefined : { lastRun: was.lastRun }),
          repository: put.repository,
          script: put.script,
          updatedAt: at,
        },
      ]),
    };
  };
}

/** One action as a save names it, drawn over the one it was read as; none for one new to the list, which the service names. */
function actionOver(put: RunActionPut, standing: readonly RunAction[]): RunAction | undefined {
  if (put.id === undefined || !standing.some((each) => each.id === put.id)) return undefined;

  return {
    id: put.id,
    label: put.label,
    command: put.command,
    ...(put.icon === undefined ? undefined : { icon: put.icon }),
    ...(put.isDefault === true ? { isDefault: true } : undefined),
    ...(put.availableIn === undefined ? undefined : { availableIn: put.availableIn }),
  };
}

/** The repository's run actions as `put` leaves them, saved at `at`: in its order, each it names drawn as it names it. */
function runActionsOver(
  put: RunActionsPut,
  at: number,
): FetchedChange<WorkspaceSandboxSetupAnswer> {
  return (setup) => {
    const lists = setup.runActions ?? [];
    const was = lists.find((each) => sameRepository(each.repository, put.repository));
    const others = lists.filter((each) => each !== was);
    const actions = put.actions.flatMap((each) => actionOver(each, was?.actions ?? []) ?? []);

    // Note that a list whose every action is new stands as it did until the service names them, rather than drawn gone.
    if (actions.length === 0 && put.actions.length > 0) return setup;

    const list: RepositoryRunActions = {
      repository: was?.repository ?? put.repository,
      actions,
      updatedAt: at,
    };

    return { ...setup, runActions: byName(actions.length === 0 ? others : [...others, list]) };
  };
}

/** A sandbox write's answer as the pool takes it: refused where the service refused it. */
function answeredAs<Change, Answer>(
  written: SandboxWritten<Answer>,
): Written<Change, SandboxWritten<Answer>> | Refused<SandboxWritten<Answer>, Change> {
  return written.ok ? { answer: written, txid: undefined } : { refused: written };
}

/**
 * A write on `kind` by its workspace, drawn as `over` draws it at the instant
 * it is asked, sent as `send` asks, which lays the service's answer on the
 * read before it answers.
 */
function sandboxWrite<Rows, Input extends SandboxWrite, Answer>(
  kind: KeyedFetchedKind<Rows>,
  over: (input: Input, at: number) => FetchedChange<Rows>,
  now: () => number,
  send: (input: Input) => Effect.Effect<SandboxWritten<Answer>>,
): KeyedFetchedWrite<Rows, Input, SandboxWritten<Answer>> {
  return {
    kind,
    keys: ({ workspaceId }) => [workspaceId],
    change: (input) => ({ key: input.workspaceId, change: over(input, now()) }),
    send: (input) => Effect.map(send(input), answeredAs<KeyedChange<Rows>, Answer>),
  };
}

/** The size as `put` chooses it. */
function sizeOver(put: SandboxSizePut): FetchedChange<WorkspaceSandboxSizeAnswer> {
  return () => ({ vcpus: put.vcpus });
}

/** What a setup write's send answers. */
type SetupSend<Input> = (
  input: Input,
) => Effect.Effect<SandboxWritten<WorkspaceSandboxSetupAnswer>>;

/** The sandbox writes, each drawn at the instant `now` reads as it is asked and sent as its `send` asks. */
export function sandboxWrites(now: () => number) {
  return {
    installScript: (send: SetupSend<InstallScriptPut>) =>
      sandboxWrite(SANDBOX_SETUP_KIND, installOver, now, send),
    repositorySetup: (send: SetupSend<RepositorySetupPut>) =>
      sandboxWrite(SANDBOX_SETUP_KIND, setupOver, now, send),
    runActions: (send: SetupSend<RunActionsPut>) =>
      sandboxWrite(SANDBOX_SETUP_KIND, runActionsOver, now, send),
    size: (
      send: (put: SandboxSizePut) => Effect.Effect<SandboxWritten<WorkspaceSandboxSizeAnswer>>,
    ) => sandboxWrite(SANDBOX_SIZE_KIND, sizeOver, now, send),
  };
}
