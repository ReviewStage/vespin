/**
 * settings-writes.ts -- the Settings writes drawn at once over the fetched reads they change: a provider key saved, removed, reordered, or renamed, the GitHub token saved or removed, an always-allowed command written, and an MCP client revoked.
 *
 * Each read is fetched whole (`heldFetch`) and stands beside the pool
 * (`fetch-beside.ts`) on a kind of its own, so each write here is drawn
 * over it the moment it is asked, stands until the service answers, and is
 * taken back where the service refused it, its caller hearing the refusal
 * as it did before. A key saved is drawn by its hint alone
 * (`pastedKeyHint`), as a GitHub token is (`pastedTokenHint`), never the
 * key, so its secret never stands over a row.
 * A row the service has not made yet is drawn under an id the host mints,
 * and the service's answer, laid on the read whole, replaces it.
 */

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
  PROVIDER_KEY_KIND,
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
import { type FetchedChange, type FetchedWrite, fetchedKind } from "./fetch-beside.js";

/** The account's provider keys and plans, as their fetched read stands beside the pool. */
export const PROVIDER_KEYS_KIND = fetchedKind<AppProviderKeyList>();

/** The account's always-allowed commands, as their fetched read stands beside the pool. */
export const ALLOWED_COMMANDS_KIND = fetchedKind<AppAllowedCommandList>();

/** The account's GitHub token, as its fetched read stands beside the pool. */
export const GITHUB_TOKEN_KIND = fetchedKind<AppGitHubToken>();

/** The account's MCP clients, as their fetched read stands beside the pool. */
export const MCP_CLIENTS_KIND = fetchedKind<McpClientsAnswer>();

/** The one key every token write stands on, so a save and a removal reach the service in the order asked. */
const TOKEN_KEY = "token";

/** The one key every command write stands on, so they reach the service in the order asked. */
const COMMANDS_KEY = "commands";

/** A write as the pool holds it: its input, and the account signed in as it was asked. */
export interface AskedAs<Input> {
  readonly input: Input;
  readonly accountId: string | undefined;
}

/**
 * `declaration` held to the account that asked it: sent only while that
 * account is still the one signed in, and refused as `elsewhere` once
 * another is, since a write waits its turn behind earlier ones on its keys
 * and is never carried under another account's credential.
 */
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

/** What a row the service has not made yet is drawn with: the instant, and an id minted for it. */
export interface MadeNow {
  readonly now: () => number;
  readonly createId: () => string;
}

/** The place after every credential `provider` holds, where one added lands. */
function lastPlace(rows: AppProviderKeyList, provider: string): number {
  const places = [...rows.keys, ...(rows.subscriptions ?? [])].flatMap((each) =>
    each.provider === provider && each.position !== undefined ? [each.position] : [],
  );

  return places.length === 0 ? 0 : Math.max(...places) + 1;
}

/** The index in `rows` a write naming `subscriptionId` moves: that one, or where it names none, the first. */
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

/** `rows` with the credential at `index` among `mine` put in `drawn`'s place, or `drawn` added where none is. */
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

/** The key or plan `save` keeps, drawn by its hint and unchecked over where it lands. */
function savedOver(save: ProviderKeySaveParams, made: MadeNow): FetchedChange<AppProviderKeyList> {
  // Note that the hint is taken as the write is asked and the change holds only what it names, so nothing of the key stands past it.
  const hint = pastedKeyHint(save.key);
  const { provider, kind, subscriptionId, add } = save;
  const at = made.now();
  const id = made.createId();

  // Note that an API key naming no key to replace is added, as the service adds it, and a plan naming none lands on the first of its kind.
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
    if (apiKey) {
      const mine = rows.keys.filter((each) => each.provider === provider);

      return {
        ...rows,
        keys: placed(
          rows.keys,
          mine,
          index(mine),
          (was): AppSending<ProviderKeySummary> => ({
            ...base,
            id: was?.id ?? id,
            position: was?.position ?? lastPlace(rows, provider),
          }),
        ),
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

/** The key or plan `removal` names, gone. */
function removedOver(removal: ProviderKeyRemoveParams): FetchedChange<AppProviderKeyList> {
  return (rows) => {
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

/** The provider's credentials at the places `order` names, each by its id. */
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

/** A provider-key write's answer as the pool takes it: refused where the service refused it or kept nothing. */
function keysAnswered(answer: ProviderKeysAnswerView) {
  return "failure" in answer || answer.rejected !== undefined
    ? { refused: answer }
    : { answer, txid: undefined };
}

/** A key or plan saved, drawn by its hint at once, sent as `send` asks, which lays the service's answer on the read. */
export function providerKeySaved(
  send: (save: ProviderKeySaveParams) => Effect.Effect<ProviderKeysAnswerView>,
  made: MadeNow,
): FetchedWrite<AppProviderKeyList, ProviderKeySaveParams, ProviderKeysAnswerView> {
  return {
    kind: PROVIDER_KEYS_KIND,
    keys: (save) => [save.provider],
    change: (save) => savedOver(save, made),
    send: (save) => Effect.map(send(save), keysAnswered),
  };
}

/** A key or plan removed, gone at once, sent as `send` asks. */
export function providerKeyRemoved(
  send: (removal: ProviderKeyRemoveParams) => Effect.Effect<ProviderKeysAnswerView>,
): FetchedWrite<AppProviderKeyList, ProviderKeyRemoveParams, ProviderKeysAnswerView> {
  return {
    kind: PROVIDER_KEYS_KIND,
    keys: (removal) => [removal.provider],
    change: removedOver,
    send: (removal) => Effect.map(send(removal), keysAnswered),
  };
}

/** A provider's credentials reordered, at their new places at once, sent as `send` asks. */
export function subscriptionsReordered(
  send: (order: SubscriptionOrderParams) => Effect.Effect<ProviderKeysAnswerView>,
): FetchedWrite<AppProviderKeyList, SubscriptionOrderParams, ProviderKeysAnswerView> {
  return {
    kind: PROVIDER_KEYS_KIND,
    keys: (order) => [order.provider],
    change: reorderedOver,
    send: (order) => Effect.map(send(order), keysAnswered),
  };
}

/** The credential `rename` names given its new name, or its default where it names none. */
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

/** A key or plan renamed, under its new name at once, sent as `send` asks. */
export function subscriptionRenamed(
  send: (rename: SubscriptionLabelParams) => Effect.Effect<ProviderKeysAnswerView>,
): FetchedWrite<AppProviderKeyList, SubscriptionLabelParams, ProviderKeysAnswerView> {
  return {
    kind: PROVIDER_KEYS_KIND,
    keys: (rename) => [rename.provider],
    change: renamedOver,
    send: (rename) => Effect.map(send(rename), keysAnswered),
  };
}

/** A token write's answer as the pool takes it: refused where the service refused it or GitHub kept nothing. */
function tokenAnswered(answer: GitHubTokenAnswerView) {
  return "failure" in answer || answer.rejected !== undefined
    ? { refused: answer }
    : { answer, txid: undefined };
}

/**
 * The token `save` keeps, drawn by its hint and sending, under no login
 * until GitHub names whose it is. Note that the hint is taken as the write
 * is asked, so nothing of the token stands in the change.
 */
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

/** The account's GitHub token saved, drawn by its hint at once, sent as `send` asks, which lays the service's answer on the read. */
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

/** The account's GitHub token removed, gone at once, sent as `send` asks, which lays the service's answer on the read. */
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

/** The commands with `prefix` among them, added under a minted id where none has its words. */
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

/** The commands as `write` leaves them. */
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

    // Note that an edit of a command no longer held adds it, as the service does.
    return commands.some((each) => samePrefix(each.prefix, write.edit))
      ? {
          commands: commands.map((each) =>
            samePrefix(each.prefix, write.edit) ? { ...each, prefix: write.to } : each,
          ),
        }
      : { commands: commandAdded(commands, write.to, id, at) };
  };
}

/** An always-allowed command added, edited, or removed, drawn at once, sent as `send` asks, which lays the service's answer on the read. */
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

/** An MCP client revoked, gone from the list at once, sent as `send` asks, which lays the service's answer on the read. */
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
