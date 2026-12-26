import type {
  AllowedCommandsWriteAnswerView,
  AllowedCommandWriteParams,
  GitHubTokenAnswerView,
  GitHubTokenSaveParams,
  ProviderKeyRemoveParams,
  ProviderKeySaveParams,
  ProviderKeysAnswerView,
  SubscriptionLabelParams,
  SubscriptionOrderParams,
} from "@repo/features/agent-view";
import { samePrefix } from "@repo/features/allowed-command-model";
import type { AllowedCommand } from "@repo/features/allowed-command-wire";
import { GITHUB_TOKEN_STATUS, pastedTokenHint } from "@repo/features/github-token-wire";
import type { McpClientsView } from "@repo/features/mcp-client-view";
import type { McpClientsAnswer } from "@repo/features/mcp-client-wire";
import {
  gatewayTokenHint,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_SCOPE,
  PROVIDER_KEY_STATUS,
  type ProviderKeySummary,
  pastedKeyHint,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import type { Refused, WriteDeclaration } from "@repo/sync";
import { Effect } from "effect";
import type {
  AppAllowedCommandList,
  AppGitHubToken,
  AppProviderKeyList,
  AppSending,
} from "./app-state.js";
import {
  type FetchedChange,
  type FetchedWrite,
  fetchedKind,
  type KeyedFetchedWrite,
  keyedFetchedKind,
} from "./fetch-beside.js";

export const PROVIDER_KEYS_KIND = keyedFetchedKind<AppProviderKeyList>();

export type InWorkspace<Params> = Params & { readonly workspaceId: string };

export const ALLOWED_COMMANDS_KIND = fetchedKind<AppAllowedCommandList>();

export const GITHUB_TOKEN_KIND = fetchedKind<AppGitHubToken>();

export const MCP_CLIENTS_KIND = fetchedKind<McpClientsAnswer>();

const TOKEN_KEY = "token";

const COMMANDS_KEY = "commands";

export interface AskedAs<Input> {
  readonly input: Input;
  readonly accountId: string | undefined;
}

export function heldToAccount<Row extends object, Change, Input, Answer>(
  declaration: WriteDeclaration<Row, Change, Input, Answer>,
  accountId: () => string | undefined,
  elsewhere: Answer,
): WriteDeclaration<Row, Change, AskedAs<Input>, Answer> {
  return {
    kind: declaration.kind,
    keys: ({ input }) => declaration.keys(input),
    change: ({ input }) => declaration.change(input),
    send: ({ input, accountId: askedAs }, sent) =>
      Effect.suspend(() =>
        askedAs !== undefined && accountId() === askedAs
          ? declaration.send(input, sent)
          : Effect.succeed<Refused<Answer, Change>>({ refused: elsewhere }),
      ),
  };
}

export interface MadeNow {
  readonly now: () => number;
  readonly createId: () => string;
}

function lastPlace(rows: AppProviderKeyList, provider: string): number {
  const places = [...rows.keys, ...(rows.subscriptions ?? [])].flatMap((each) =>
    each.provider === provider && each.position !== undefined ? [each.position] : [],
  );

  return places.length === 0 ? 0 : Math.max(...places) + 1;
}

function targetOf<Row extends { readonly id?: string | undefined }>(
  rows: readonly Row[],
  subscriptionId: string | undefined,
): number {
  return subscriptionId === undefined
    ? rows.length === 0
      ? -1
      : 0
    : rows.findIndex((each) => each.id === subscriptionId);
}

function placed<Row>(
  rows: readonly Row[],
  mine: readonly Row[],
  index: number,
  drawn: (was: Row | undefined) => Row,
): readonly Row[] {
  const was = mine[index];

  return was === undefined
    ? [...rows, drawn(undefined)]
    : rows.map((each) => (each === was ? drawn(was) : each));
}

function savedOver(save: ProviderKeySaveParams, made: MadeNow): FetchedChange<AppProviderKeyList> {
  const { provider, kind, subscriptionId, add, baseUrl } = save;
  const hint = pastedKeyHint(save.key);
  const at = made.now();
  const id = made.createId();

  const apiKey = kind === undefined || kind === PROVIDER_KEY_KIND.API_KEY;

  const index = (mine: readonly { readonly id?: string | undefined }[]) =>
    add === true || (apiKey && subscriptionId === undefined) ? -1 : targetOf(mine, subscriptionId);

  const base = {
    provider,
    hint,
    addedAt: at,
    status: PROVIDER_KEY_STATUS.UNVERIFIED,
    statusAt: at,
    sending: true as const,
  };

  return (rows) => {
    if (save.scope === PROVIDER_KEY_SCOPE.WORKSPACE) {
      const workspaceKeys = rows.workspaceKeys ?? [];
      const mine = workspaceKeys.filter((each) => each.provider === provider);

      return {
        ...rows,
        workspaceKeys: placed(
          workspaceKeys,
          mine,
          index(mine),
          (was): AppSending<ProviderKeySummary> => {
            const keptBaseUrl = (baseUrl === undefined ? was?.baseUrl : baseUrl) ?? undefined;

            return {
              ...base,
              hint: keptBaseUrl === undefined ? hint : gatewayTokenHint(save.key),
              id: was?.id ?? id,
              position: was?.position ?? Math.max(-1, ...mine.map((row) => row.position ?? 0)) + 1,
              ...(keptBaseUrl === undefined ? undefined : { baseUrl: keptBaseUrl }),
            };
          },
        ),
      };
    }

    if (apiKey) {
      const mine = rows.keys.filter((each) => each.provider === provider);

      return {
        ...rows,
        keys: placed(rows.keys, mine, index(mine), (was): AppSending<ProviderKeySummary> => {
          const keptBaseUrl = (baseUrl === undefined ? was?.baseUrl : baseUrl) ?? undefined;

          return {
            ...base,
            hint: keptBaseUrl === undefined ? hint : gatewayTokenHint(save.key),
            id: was?.id ?? id,
            position: was?.position ?? lastPlace(rows, provider),
            ...(keptBaseUrl === undefined ? undefined : { baseUrl: keptBaseUrl }),
          };
        }),
      };
    }

    const plans = rows.subscriptions ?? [];
    const mine = plans.filter((each) => each.provider === provider && each.kind === kind);

    return {
      ...rows,
      subscriptions: placed(
        plans,
        mine,
        index(mine),
        (was): AppSending<SubscriptionKeySummary> => ({
          ...was,
          ...base,
          kind,
          id: was?.id ?? id,
          position: was?.position ?? lastPlace(rows, provider),
        }),
      ),
    };
  };
}

function removedOver(removal: ProviderKeyRemoveParams): FetchedChange<AppProviderKeyList> {
  return (rows) => {
    if (removal.scope === PROVIDER_KEY_SCOPE.WORKSPACE) {
      const workspaceKeys = rows.workspaceKeys ?? [];
      const mine = workspaceKeys.filter((each) => each.provider === removal.provider);
      const gone = mine[targetOf(mine, removal.subscriptionId)];

      return { ...rows, workspaceKeys: workspaceKeys.filter((each) => each !== gone) };
    }

    if (removal.kind === undefined || removal.kind === PROVIDER_KEY_KIND.API_KEY) {
      const mine = rows.keys.filter((each) => each.provider === removal.provider);
      const gone = mine[targetOf(mine, removal.subscriptionId)];

      return { ...rows, keys: rows.keys.filter((each) => each !== gone) };
    }

    const plans = rows.subscriptions ?? [];

    const mine = plans.filter(
      (each) => each.provider === removal.provider && each.kind === removal.kind,
    );

    const gone = mine[targetOf(mine, removal.subscriptionId)];

    return { ...rows, subscriptions: plans.filter((each) => each !== gone) };
  };
}

function reorderedOver(order: SubscriptionOrderParams): FetchedChange<AppProviderKeyList> {
  const place = new Map(order.subscriptionIds.map((id, index) => [id, index]));

  const moved = <Row extends { readonly provider: string; readonly id?: string | undefined }>(
    row: Row,
  ): Row => {
    const at = row.id === undefined ? undefined : place.get(row.id);

    return row.provider !== order.provider || at === undefined ? row : { ...row, position: at };
  };

  return (rows) => ({
    ...rows,
    keys: rows.keys.map(moved),
    ...(rows.subscriptions !== undefined && { subscriptions: rows.subscriptions.map(moved) }),
  });
}

function keysAnswered(answer: ProviderKeysAnswerView) {
  return "failure" in answer || answer.rejected !== undefined
    ? { refused: answer }
    : { answer, txid: undefined };
}

export function providerKeySaved(
  send: (save: InWorkspace<ProviderKeySaveParams>) => Effect.Effect<ProviderKeysAnswerView>,
  made: MadeNow,
): KeyedFetchedWrite<
  AppProviderKeyList,
  InWorkspace<ProviderKeySaveParams>,
  ProviderKeysAnswerView
> {
  return {
    kind: PROVIDER_KEYS_KIND,
    keys: (save) => [save.provider],
    change: (save) => ({ key: save.workspaceId, change: savedOver(save, made) }),
    send: (save) => Effect.map(send(save), keysAnswered),
  };
}

export function providerKeyRemoved(
  send: (removal: InWorkspace<ProviderKeyRemoveParams>) => Effect.Effect<ProviderKeysAnswerView>,
): KeyedFetchedWrite<
  AppProviderKeyList,
  InWorkspace<ProviderKeyRemoveParams>,
  ProviderKeysAnswerView
> {
  return {
    kind: PROVIDER_KEYS_KIND,
    keys: (removal) => [removal.provider],
    change: (removal) => ({ key: removal.workspaceId, change: removedOver(removal) }),
    send: (removal) => Effect.map(send(removal), keysAnswered),
  };
}

export function subscriptionsReordered(
  send: (order: InWorkspace<SubscriptionOrderParams>) => Effect.Effect<ProviderKeysAnswerView>,
): KeyedFetchedWrite<
  AppProviderKeyList,
  InWorkspace<SubscriptionOrderParams>,
  ProviderKeysAnswerView
> {
  return {
    kind: PROVIDER_KEYS_KIND,
    keys: (order) => [order.provider],
    change: (order) => ({ key: order.workspaceId, change: reorderedOver(order) }),
    send: (order) => Effect.map(send(order), keysAnswered),
  };
}

function renamedOver(rename: SubscriptionLabelParams): FetchedChange<AppProviderKeyList> {
  const named = (row: { readonly provider: string; readonly id?: string | undefined }) =>
    row.provider === rename.provider && row.id === rename.subscriptionId;

  const key = (row: AppSending<ProviderKeySummary>): AppSending<ProviderKeySummary> => {
    if (!named(row)) return row;
    const { label: _was, ...bare } = row;

    return rename.label === null ? bare : { ...bare, label: rename.label };
  };

  const plan = (row: AppSending<SubscriptionKeySummary>): AppSending<SubscriptionKeySummary> => {
    if (!named(row)) return row;
    const { label: _was, ...bare } = row;

    return rename.label === null ? bare : { ...bare, label: rename.label };
  };

  return (rows) =>
    rename.kind === PROVIDER_KEY_KIND.API_KEY
      ? { ...rows, keys: rows.keys.map(key) }
      : {
          ...rows,
          ...(rows.subscriptions !== undefined && { subscriptions: rows.subscriptions.map(plan) }),
        };
}

export function subscriptionRenamed(
  send: (rename: InWorkspace<SubscriptionLabelParams>) => Effect.Effect<ProviderKeysAnswerView>,
): KeyedFetchedWrite<
  AppProviderKeyList,
  InWorkspace<SubscriptionLabelParams>,
  ProviderKeysAnswerView
> {
  return {
    kind: PROVIDER_KEYS_KIND,
    keys: (rename) => [rename.provider],
    change: (rename) => ({ key: rename.workspaceId, change: renamedOver(rename) }),
    send: (rename) => Effect.map(send(rename), keysAnswered),
  };
}

function tokenAnswered(answer: GitHubTokenAnswerView) {
  return "failure" in answer || answer.rejected !== undefined
    ? { refused: answer }
    : { answer, txid: undefined };
}

function tokenSavedOver(save: GitHubTokenSaveParams, made: MadeNow): FetchedChange<AppGitHubToken> {
  const hint = pastedTokenHint(save.token);
  const at = made.now();

  return () => ({
    token: {
      login: "",
      hint,
      status: GITHUB_TOKEN_STATUS.VERIFIED,
      statusAt: at,
      addedAt: at,
      expiresAt: null,
      sending: true,
    },
  });
}

export function githubTokenSaved(
  send: (save: GitHubTokenSaveParams) => Effect.Effect<GitHubTokenAnswerView>,
  made: MadeNow,
): FetchedWrite<AppGitHubToken, GitHubTokenSaveParams, GitHubTokenAnswerView> {
  return {
    kind: GITHUB_TOKEN_KIND,
    keys: () => [TOKEN_KEY],
    change: (save) => tokenSavedOver(save, made),
    send: (save) => Effect.map(send(save), tokenAnswered),
  };
}

export function githubTokenRemoved(
  send: () => Effect.Effect<GitHubTokenAnswerView>,
): FetchedWrite<AppGitHubToken, undefined, GitHubTokenAnswerView> {
  return {
    kind: GITHUB_TOKEN_KIND,
    keys: () => [TOKEN_KEY],
    change: () => () => ({ token: null }),
    send: () => Effect.map(send(), tokenAnswered),
  };
}

function commandAdded(
  commands: readonly AppSending<AllowedCommand>[],
  prefix: readonly string[],
  id: string,
  at: number,
): readonly AppSending<AllowedCommand>[] {
  return commands.some((each) => samePrefix(each.prefix, prefix))
    ? commands
    : [...commands, { id, prefix, agentId: null, addedAt: at, sending: true }];
}

function commandsOver(
  write: AllowedCommandWriteParams,
  made: MadeNow,
): FetchedChange<AppAllowedCommandList> {
  const id = made.createId();
  const at = made.now();

  return ({ commands }) => {
    if ("add" in write) return { commands: commandAdded(commands, write.add, id, at) };

    if ("remove" in write) {
      return { commands: commands.filter((each) => !samePrefix(each.prefix, write.remove)) };
    }

    return commands.some((each) => samePrefix(each.prefix, write.edit))
      ? {
          commands: commands.map((each) =>
            samePrefix(each.prefix, write.edit) ? { ...each, prefix: write.to } : each,
          ),
        }
      : { commands: commandAdded(commands, write.to, id, at) };
  };
}

export function allowedCommandWritten(
  send: (write: AllowedCommandWriteParams) => Effect.Effect<AllowedCommandsWriteAnswerView>,
  made: MadeNow,
): FetchedWrite<AppAllowedCommandList, AllowedCommandWriteParams, AllowedCommandsWriteAnswerView> {
  return {
    kind: ALLOWED_COMMANDS_KIND,
    keys: () => [COMMANDS_KEY],
    change: (write) => commandsOver(write, made),
    send: (write) =>
      Effect.map(send(write), (answer) =>
        "failure" in answer ? { refused: answer } : { answer, txid: undefined },
      ),
  };
}

export function mcpClientRevoked(
  send: (clientId: string) => Effect.Effect<McpClientsView>,
): FetchedWrite<McpClientsAnswer, string, McpClientsView> {
  return {
    kind: MCP_CLIENTS_KIND,
    keys: (clientId) => [clientId],
    change: (clientId) => (rows) => ({
      ...rows,
      clients: rows.clients.filter((each) => each.clientId !== clientId),
    }),
    send: (clientId) =>
      Effect.map(send(clientId), (answer) =>
        "failure" in answer ? { refused: answer } : { answer, txid: undefined },
      ),
  };
}
