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
import { sameRepository } from "@repo/wire";
import { Effect } from "effect";
import {
  type FetchedChange,
  type KeyedChange,
  type KeyedFetchedKind,
  type KeyedFetchedWrite,
  keyedFetchedKind,
} from "./fetch-beside.js";

export const SANDBOX_SETUP_KIND = keyedFetchedKind<WorkspaceSandboxSetupAnswer>();

export const SANDBOX_SIZE_KIND = keyedFetchedKind<WorkspaceSandboxSizeAnswer>();

interface SandboxWrite {
  readonly workspaceId: string;
}

export interface InstallScriptPut extends SandboxWrite {
  readonly script: string;
}

export interface RepositorySetupPut extends SandboxWrite {
  readonly repository: string;
  readonly script: string;
}

export interface RunActionsPut extends SandboxWrite {
  readonly repository: string;
  readonly actions: readonly RunActionPut[];
}

export interface SandboxSizePut extends SandboxWrite {
  readonly vcpus: SandboxVcpus;
}

export type SandboxWritten<Answer> = WorkspaceCallResult<Answer>;

function removes(script: string): boolean {
  return script.trim().length === 0;
}

function byName<Row extends { readonly repository: string }>(rows: readonly Row[]): Row[] {
  return [...rows].sort((one, other) => {
    const [a, b] = [one.repository.toLowerCase(), other.repository.toLowerCase()];

    return a < b ? -1 : a > b ? 1 : 0;
  });
}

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

function setupOver(
  put: RepositorySetupPut,
  at: number,
): FetchedChange<WorkspaceSandboxSetupAnswer> {
  return (setup) => {
    const was = setup.setups.find((each) => sameRepository(each.repository, put.repository));
    const others = setup.setups.filter((each) => each !== was);

    if (removes(put.script)) return { ...setup, setups: others };

    if (was === undefined) return setup;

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

function actionOver(put: RunActionPut, standing: readonly RunAction[]): RunAction | undefined {
  return put.id === undefined ? undefined : standing.find((each) => each.id === put.id);
}

function runActionsOver(
  put: RunActionsPut,
  at: number,
): FetchedChange<WorkspaceSandboxSetupAnswer> {
  return (setup) => {
    const lists = setup.runActions ?? [];
    const was = lists.find((each) => sameRepository(each.repository, put.repository));
    const others = lists.filter((each) => each !== was);
    const actions = put.actions.flatMap((each) => actionOver(each, was?.actions ?? []) ?? []);

    if (actions.length === 0 && put.actions.length > 0) return setup;

    const list: RepositoryRunActions = {
      repository: was?.repository ?? put.repository,
      actions,
      updatedAt: at,
    };

    return { ...setup, runActions: byName(actions.length === 0 ? others : [...others, list]) };
  };
}

function answeredAs<Change, Answer>(
  written: SandboxWritten<Answer>,
): Written<Change, SandboxWritten<Answer>> | Refused<SandboxWritten<Answer>, Change> {
  return written.ok ? { answer: written, txid: undefined } : { refused: written };
}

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

function sizeOver(put: SandboxSizePut): FetchedChange<WorkspaceSandboxSizeAnswer> {
  return () => ({ vcpus: put.vcpus });
}

type SetupSend<Input> = (
  input: Input,
) => Effect.Effect<SandboxWritten<WorkspaceSandboxSetupAnswer>>;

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
